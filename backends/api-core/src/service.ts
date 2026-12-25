/** Configuración de API_CORE independiente de Apps Script (la usan `main.ts` y las pruebas E2E). */
import { adminActions } from '../../shared/admin';
import type { DriveApi, GoogleTokenInfo, MailSender } from '../../shared/types';
import { coreAdminActions } from './admin_core';
import { coreAuthActions } from './auth';
import { coreGestionActions, coreGetActions } from './gestion';
import { CORE_IMPORT_TABLES, CORE_REVIVE_TABLES, coreAuthorize, corePrepareOps, coreRecordFilter } from './policy';

export const CORE_VERSION = '0.9.0';

export function coreService(io: { tokenInfo: () => GoogleTokenInfo; drive: () => DriveApi; mail: () => MailSender }) {
  const servedBooks = ['DB_CORE', 'DB_GESTION'];
  return {
    servedBooks,
    authorize: coreAuthorize,
    recordFilter: coreRecordFilter,
    prepareOps: corePrepareOps,
    actions: {
      ...coreAuthActions(io.tokenInfo),
      ...coreGestionActions(),
      ...coreAdminActions({ drive: io.drive, mail: io.mail }),
      ...adminActions(servedBooks, { importTables: CORE_IMPORT_TABLES, reviveTables: CORE_REVIVE_TABLES, drive: io.drive }),
    },
    getActions: coreGetActions(),
  };
}
