/** Configuración de API_MATERIAL independiente de Apps Script (la usan `main.ts` y las pruebas E2E). */
import { adminActions } from '../../shared/admin';
import { aiActions } from '../../shared/ai_mail';
import type { DriveApi, HttpClient } from '../../shared/types';
import { materialActions } from './actions';
import { materialAuthorize, materialPrepareOps, materialRecordFilter } from './policy';

export const MATERIAL_VERSION = '0.6.1';

export function materialService(io: { drive: () => DriveApi; http: () => HttpClient }) {
  const servedBooks = ['DB_MATERIAL'];
  return {
    servedBooks,
    authorize: materialAuthorize,
    recordFilter: materialRecordFilter,
    prepareOps: materialPrepareOps,
    actions: {
      ...materialActions(io.drive),
      ...aiActions({ perms: ['material.plan_edit'], http: io.http }),
      ...adminActions(servedBooks, { importTables: { materials: ['material.relocate'], unit_plannings: ['material.relocate'], material_reviews: ['material.relocate'] }, drive: io.drive }),
    },
  };
}
