/**
 * API_MATERIAL · Banco de material y planificación (DB_MATERIAL).
 * RBAC de material y planificación, archivos en Drive (subida, lectura, reubicación y cuarentena PII),
 * IA anonimizada para planificar, importación y respaldo diario.
 * Requiere además la propiedad DB_AUDIT_<AAAA>_ID (creada por API_CORE) para la bitácora.
 * Solo desde el editor: bootstrapSpreadsheets(), emitirTokenPrueba(), reabrirAnio() e instalarTriggers().
 */
import { gasDrive, gasHttp } from '../../shared/gas_adapters';
import { createGasApp } from '../../shared/gas_app';
import { MATERIAL_VERSION, materialService } from './service';

const app = createGasApp({
  service: 'API_MATERIAL',
  version: MATERIAL_VERSION,
  ...materialService({ drive: gasDrive, http: gasHttp }),
  dailyActions: ['admin.backup'],
});

export const doGet = app.doGet;
export const doPost = app.doPost;
export const bootstrapSpreadsheets = app.bootstrapSpreadsheets;
export const emitirTokenPrueba = app.emitirTokenPrueba;
export const reabrirAnio = app.reabrirAnio;
export const tareaDiaria = app.tareaDiaria;
export const instalarTriggers = app.instalarTriggers;
