/**
 * API_CORE · Gestión, identidad y mantenimiento (DB_CORE + DB_GESTION_<AAAA> + DB_AUDIT_<AAAA>).
 * auth.*, RBAC por tabla, coberturas, leave.resolve, public.webFeed, administración y tarea diaria.
 * Solo desde el editor: bootstrapSpreadsheets(), emitirTokenPrueba() e instalarTriggers().
 */
import { adminActions } from '../../shared/admin';
import { gasDrive, gasGoogleTokenInfo, gasMail } from '../../shared/gas_adapters';
import { createGasApp } from '../../shared/gas_app';
import { coreAdminActions } from './admin_core';
import { coreAuthActions } from './auth';
import { coreGestionActions, coreGetActions } from './gestion';
import { CORE_IMPORT_TABLES, coreAuthorize, coreRecordFilter } from './policy';

const served = ['DB_CORE', 'DB_GESTION'];

const app = createGasApp({
  service: 'API_CORE',
  version: '0.3.0',
  servedBooks: served,
  authorize: coreAuthorize,
  recordFilter: coreRecordFilter,
  actions: {
    ...coreAuthActions(gasGoogleTokenInfo),
    ...coreGestionActions(),
    ...coreAdminActions({ drive: gasDrive, mail: gasMail }),
    ...adminActions(served, { importTables: CORE_IMPORT_TABLES, drive: gasDrive }),
  },
  getActions: coreGetActions(),
  dailyActions: ['admin.backup', 'files.quotaCheck'],
});

export const doGet = app.doGet;
export const doPost = app.doPost;
export const bootstrapSpreadsheets = app.bootstrapSpreadsheets;
export const emitirTokenPrueba = app.emitirTokenPrueba;
export const tareaDiaria = app.tareaDiaria;
export const instalarTriggers = app.instalarTriggers;
