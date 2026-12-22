/** Configuración de API_LIBRO independiente de Apps Script (la usan `main.ts` y las pruebas E2E). */
import { adminActions } from '../../shared/admin';
import { aiActions, mailActions } from '../../shared/ai_mail';
import type { DriveApi, HttpClient, MailSender } from '../../shared/types';
import { libroActions } from './actions';
import { libroFileActions } from './files';
import { libroAuthorize, libroPrepareOps, libroRecordFilter } from './policy';

export const LIBRO_VERSION = '0.3.0';

export function libroService(io: { drive: () => DriveApi; http: () => HttpClient; mail: () => MailSender }) {
  const servedBooks = ['DB_LIBRO'];
  return {
    servedBooks,
    authorize: libroAuthorize,
    recordFilter: libroRecordFilter,
    prepareOps: libroPrepareOps,
    actions: {
      ...libroActions(),
      ...libroFileActions(io.drive),
      ...aiActions({ perms: ['libro.create_events', 'libro.course_events'], http: io.http }),
      ...mailActions({ perms: ['libro.create_events'], mail: io.mail }),
      ...adminActions(servedBooks, { importTables: { grades: ['core.imports'], attendance: ['core.imports'] }, drive: io.drive }),
    },
  };
}
