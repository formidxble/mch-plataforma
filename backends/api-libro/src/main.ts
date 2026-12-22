/**
 * API_LIBRO · Cursos y estudiantes (DB_LIBRO_<AAAA>).
 * RBAC por curso y confidencialidad, evidencias en Drive, PIN de asistencia, años cerrados, IA anonimizada, correo y administración.
 * Solo desde el editor: bootstrapSpreadsheets(), emitirTokenPrueba() e instalarTriggers().
 */
import { adminActions } from '../../shared/admin';
import { aiActions, mailActions } from '../../shared/ai_mail';
import { gasDrive, gasHttp, gasMail } from '../../shared/gas_adapters';
import { createGasApp } from '../../shared/gas_app';
import { libroActions } from './actions';
import { libroFileActions } from './files';
import { libroAuthorize, libroPrepareOps, libroRecordFilter } from './policy';

const served = ['DB_LIBRO'];

const app = createGasApp({
  service: 'API_LIBRO',
  version: '0.3.0',
  servedBooks: served,
  authorize: libroAuthorize,
  recordFilter: libroRecordFilter,
  prepareOps: libroPrepareOps,
  actions: {
    ...libroActions(),
    ...libroFileActions(gasDrive),
    ...aiActions({ perms: ['libro.create_events', 'libro.course_events'], http: gasHttp }),
    ...mailActions({ perms: ['libro.create_events'], mail: gasMail }),
    ...adminActions(served, { importTables: { grades: ['core.imports'], attendance: ['core.imports'] }, drive: gasDrive }),
  },
  dailyActions: ['admin.backup'],
});

export const doGet = app.doGet;
export const doPost = app.doPost;
export const bootstrapSpreadsheets = app.bootstrapSpreadsheets;
export const emitirTokenPrueba = app.emitirTokenPrueba;
export const tareaDiaria = app.tareaDiaria;
export const instalarTriggers = app.instalarTriggers;
