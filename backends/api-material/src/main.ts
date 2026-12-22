/**
 * API_MATERIAL · Banco de material y planificación (DB_MATERIAL).
 * RBAC de material y planificación, archivos en Drive (subida, lectura, reubicación y cuarentena PII),
 * IA anonimizada para planificar, importación y respaldo diario.
 * Requiere además la propiedad DB_AUDIT_<AAAA>_ID (creada por API_CORE) para la bitácora.
 * Solo desde el editor: bootstrapSpreadsheets(), emitirTokenPrueba() e instalarTriggers().
 */
import { adminActions } from '../../shared/admin';
import { aiActions } from '../../shared/ai_mail';
import { gasDrive, gasHttp } from '../../shared/gas_adapters';
import { createGasApp } from '../../shared/gas_app';
import { materialActions } from './actions';
import { materialAuthorize, materialPrepareOps, materialRecordFilter } from './policy';

const served = ['DB_MATERIAL'];

const app = createGasApp({
  service: 'API_MATERIAL',
  version: '0.2.0',
  servedBooks: served,
  authorize: materialAuthorize,
  recordFilter: materialRecordFilter,
  prepareOps: materialPrepareOps,
  actions: {
    ...materialActions(gasDrive),
    ...aiActions({ perms: ['material.plan_edit'], http: gasHttp }),
    ...adminActions(served, { importTables: { materials: ['material.relocate'], unit_plannings: ['material.relocate'] }, drive: gasDrive }),
  },
  dailyActions: ['admin.backup'],
});

export const doGet = app.doGet;
export const doPost = app.doPost;
export const bootstrapSpreadsheets = app.bootstrapSpreadsheets;
export const emitirTokenPrueba = app.emitirTokenPrueba;
export const tareaDiaria = app.tareaDiaria;
export const instalarTriggers = app.instalarTriggers;
