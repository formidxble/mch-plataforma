/** Configuración de API_LIBRO independiente de Apps Script (la usan `main.ts` y las pruebas E2E). */
import { adminActions } from '../../shared/admin';
import { aiActions, mailActions } from '../../shared/ai_mail';
import type { DriveApi, HttpClient, MailSender } from '../../shared/types';
import { libroActions } from './actions';
import { accesoActions } from './entrevistas_rules';
import { libroFileActions } from './files';
import { legacyCopyActions } from './legacy';
import { confidentialAccess, libroAuthorize, libroPrepareOps, libroRecordFilter } from './policy';

export const LIBRO_VERSION = '0.7.1';

/** Tablas que admite `admin.importBatch` en API_LIBRO (migración y cargas masivas), además de admin. */
export const LIBRO_IMPORT_TABLES: Record<string, string[]> = {
  student_events: ['core.imports'],
  course_events: ['core.imports'],
  agreements: ['core.imports'],
  attendance: ['core.imports'],
  grades: ['core.imports'],
  plans: ['core.imports'],
  evidences: ['core.imports'],
  course_sections: ['core.imports'],
  results: ['core.imports'],
};

export function libroService(io: { drive: () => DriveApi; http: () => HttpClient; mail: () => MailSender }) {
  const servedBooks = ['DB_LIBRO'];
  return {
    servedBooks,
    authorize: libroAuthorize,
    recordFilter: libroRecordFilter,
    prepareOps: libroPrepareOps,
    actions: {
      ...libroActions(),
      ...accesoActions(confidentialAccess),
      ...libroFileActions(io.drive),
      ...aiActions({ perms: ['libro.create_events', 'libro.course_events'], http: io.http }),
      ...mailActions({ perms: ['libro.create_events'], mail: io.mail }),
      ...legacyCopyActions(io.drive),
      ...adminActions(servedBooks, { importTables: LIBRO_IMPORT_TABLES, drive: io.drive }),
    },
  };
}
