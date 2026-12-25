/**
 * Composición de un backend Apps Script: une router, motor y adaptadores reales.
 * Las dependencias se crean de forma diferida (en cada invocación), nunca al cargar el script.
 */
import { reopenYear } from './admin';
import { bootstrapSpreadsheets as runBootstrap, type BookReport } from './bootstrap';
import { relocateFile } from './drive_v3';
import { signJwt } from './jwt_auth';
import { gasCache, gasDrive, gasHmac, gasLock, gasProps, gasSheetsApi, systemClock } from './gas_adapters';
import { resolveActiveYear } from './school_year';
import { createRouter, SYSTEM_USER, type ApiResponse, type RouterConfig } from './router';
import { loadSchema, type ServiceName } from './schema';

export interface GasAppConfig {
  service: ServiceName;
  version: string;
  servedBooks: string[];
  authorize?: RouterConfig['authorize'];
  recordFilter?: RouterConfig['recordFilter'];
  actions?: RouterConfig['actions'];
  getActions?: RouterConfig['getActions'];
  prepareOps?: RouterConfig['prepareOps'];
  /** Acciones propias que ejecuta `tareaDiaria()` (03:00, America/Santiago) con el usuario de sistema. */
  dailyActions?: string[];
}

interface GasEvent {
  parameter?: Record<string, string>;
  postData?: { contents?: string };
}

export function createGasApp(cfg: GasAppConfig) {
  const schema = loadSchema();

  function router() {
    return createRouter({
      service: cfg.service,
      version: cfg.version,
      schema,
      servedBooks: cfg.servedBooks,
      deps: { sheets: gasSheetsApi(), cache: gasCache(), lock: gasLock(), clock: systemClock, props: gasProps(), hmac: gasHmac },
      ...(cfg.authorize ? { authorize: cfg.authorize } : {}),
      ...(cfg.recordFilter ? { recordFilter: cfg.recordFilter } : {}),
      ...(cfg.actions ? { actions: cfg.actions } : {}),
      ...(cfg.getActions ? { getActions: cfg.getActions } : {}),
      ...(cfg.prepareOps ? { prepareOps: cfg.prepareOps } : {}),
    });
  }

  function json(res: ApiResponse) {
    return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
  }

  return {
    doGet(e: GasEvent) {
      return json(router().handleGet(e?.parameter ?? {}));
    },
    doPost(e: GasEvent) {
      return json(router().handlePost(e?.postData?.contents));
    },
    /** Ejecutada por el trigger diario. Cada acción es independiente: una falla no detiene las demás. */
    tareaDiaria(): Record<string, ApiResponse> {
      const out: Record<string, ApiResponse> = {};
      const r = router();
      for (const action of cfg.dailyActions ?? []) {
        out[action] = r.invoke(action, {}, SYSTEM_USER);
        if (!out[action].ok) console.error(`[${cfg.service}] tareaDiaria ${action}:`, JSON.stringify(out[action]));
      }
      console.log(JSON.stringify(out));
      return out;
    },
    /** Solo desde el editor: (re)instala el trigger diario de las 03:00 (America/Santiago). Idempotente. */
    instalarTriggers(): string {
      for (const t of ScriptApp.getProjectTriggers()) if (t.getHandlerFunction() === 'tareaDiaria') ScriptApp.deleteTrigger(t);
      ScriptApp.newTrigger('tareaDiaria').timeBased().everyDays(1).atHour(3).inTimezone('America/Santiago').create();
      const msg = `Trigger diario instalado para ${cfg.service} (03:00, America/Santiago).`;
      console.log(msg);
      return msg;
    },
    /**
     * Solo desde el editor: token de administrador de prueba (10 min) firmado con `JWT_SECRET`, para verificar
     * los 3 backends antes de que exista `auth.loginGoogle` (Fase 1). No lo expone `doGet`/`doPost`.
     */
    emitirTokenPrueba(): string {
      const token = signJwt(
        {
          sub: 'usr_prueba_despliegue',
          email: 'prueba.despliegue@example.cl',
          role: 'admin',
          perms: ['core.admin'],
          courses: ['*'],
          replacesUserId: null,
          sessionVer: 0,
        },
        { secret: gasProps().get('JWT_SECRET') ?? '', hmac: gasHmac, nowMs: systemClock.now(), ttlSeconds: 600 },
      );
      console.log('Token de prueba (administrador, vence en 10 minutos). No lo compartas en chats ni lo guardes:');
      console.log(token);
      return token;
    },
    /** Solo desde el editor, último recurso: deshace el cierre del año en este servicio (ver `reopenYear`). */
    reabrirAnio(): ReturnType<typeof reopenYear> {
      const report = reopenYear({ sheets: gasSheetsApi(), cache: gasCache(), lock: gasLock(), clock: systemClock, props: gasProps() }, schema, cfg.servedBooks);
      console.log(`${cfg.service}: ${report.reopened} volvió a quedar abierto (${report.books.join(', ') || 'sin libros anuales'}).`);
      return report;
    },
    /** Ejecutar manualmente desde el editor de Apps Script. Año: propiedad ACTIVE_YEAR, el último con libros o el actual. */
    bootstrapSpreadsheets(): BookReport[] {
      const props = gasProps();
      const { year } = resolveActiveYear(props, schema, cfg.servedBooks, systemClock.now());
      const report = runBootstrap(
        { schema, service: cfg.service, year, folderId: props.get('HEADLESS_FOLDER_ID') },
        { sheets: gasSheetsApi(), props, clock: systemClock, drive: { moveToFolder: (id, folderId) => void relocateFile(gasDrive(), id, folderId) } },
      );
      console.log(JSON.stringify(report, null, 2));
      return report;
    },
  };
}
