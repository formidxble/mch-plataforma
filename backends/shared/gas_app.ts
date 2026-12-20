/**
 * Composición de un backend Apps Script: une router, motor y adaptadores reales.
 * Las dependencias se crean de forma diferida (en cada invocación), nunca al cargar el script.
 */
import { bootstrapSpreadsheets as runBootstrap, type BookReport } from './bootstrap';
import { gasCache, gasDrive, gasHmac, gasLock, gasProps, gasSheetsApi, systemClock } from './gas_adapters';
import { createRouter, santiagoYear, type ApiResponse, type RouterConfig } from './router';
import { loadSchema, type ServiceName } from './schema';

export interface GasAppConfig {
  service: ServiceName;
  version: string;
  servedBooks: string[];
  authorize?: RouterConfig['authorize'];
  recordFilter?: RouterConfig['recordFilter'];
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
    /** Ejecutar manualmente desde el editor de Apps Script. Año: propiedad ACTIVE_YEAR o año actual. */
    bootstrapSpreadsheets(): BookReport[] {
      const props = gasProps();
      const active = Number(props.get('ACTIVE_YEAR'));
      const year = Number.isInteger(active) && active > 2000 ? active : santiagoYear(systemClock.now());
      const report = runBootstrap(
        { schema, service: cfg.service, year, folderId: props.get('HEADLESS_FOLDER_ID') },
        { sheets: gasSheetsApi(), props, clock: systemClock, drive: gasDrive() },
      );
      console.log(JSON.stringify(report, null, 2));
      return report;
    },
  };
}
