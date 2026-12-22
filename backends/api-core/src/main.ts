/**
 * API_CORE · Gestión, identidad y mantenimiento (DB_CORE + DB_GESTION_<AAAA> + DB_AUDIT_<AAAA>).
 * Fase 1: auth.* (ingreso con Google), RBAC por tabla en sync/mutate y admin.diagnostico.
 * Solo desde el editor: bootstrapSpreadsheets() y emitirTokenPrueba().
 */
import { gasGoogleTokenInfo } from '../../shared/gas_adapters';
import { createGasApp } from '../../shared/gas_app';
import { coreAuthActions } from './auth';
import { coreAuthorize, coreRecordFilter } from './policy';

const app = createGasApp({
  service: 'API_CORE',
  version: '0.2.0',
  servedBooks: ['DB_CORE', 'DB_GESTION'],
  authorize: coreAuthorize,
  recordFilter: coreRecordFilter,
  actions: coreAuthActions(gasGoogleTokenInfo),
});

export const doGet = app.doGet;
export const doPost = app.doPost;
export const bootstrapSpreadsheets = app.bootstrapSpreadsheets;
export const emitirTokenPrueba = app.emitirTokenPrueba;
