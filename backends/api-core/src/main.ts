/**
 * API_CORE · Gestión, identidad y mantenimiento (DB_CORE + DB_GESTION_<AAAA> + DB_AUDIT_<AAAA>).
 * auth.*, RBAC por tabla, coberturas, leave.resolve, public.webFeed, administración y tarea diaria.
 * Solo desde el editor: bootstrapSpreadsheets(), emitirTokenPrueba(), reabrirAnio() e instalarTriggers().
 */
import { gasDrive, gasGoogleTokenInfo, gasMail } from '../../shared/gas_adapters';
import { createGasApp } from '../../shared/gas_app';
import { CORE_VERSION, coreService } from './service';

const app = createGasApp({
  service: 'API_CORE',
  version: CORE_VERSION,
  ...coreService({ tokenInfo: gasGoogleTokenInfo, drive: gasDrive, mail: gasMail }),
  dailyActions: ['admin.backup', 'files.quotaCheck'],
});

export const doGet = app.doGet;
export const doPost = app.doPost;
export const bootstrapSpreadsheets = app.bootstrapSpreadsheets;
export const emitirTokenPrueba = app.emitirTokenPrueba;
export const reabrirAnio = app.reabrirAnio;
export const tareaDiaria = app.tareaDiaria;
export const instalarTriggers = app.instalarTriggers;
