/**
 * Bitácora append-only en `DB_AUDIT_<AAAA>.audit_log` (docs/02 §6, docs/05 §4).
 * Nunca registra el contenido de los registros (0 PII en `summary`): solo operación, tabla, id y rev.
 */
import { quoteSheet } from './a1';
import type { HeadlessSchema } from './schema';
import type { CellValue, SheetsApi } from './types';
import type { MutateResult } from './sheets_engine';

export interface AuditEntry {
  timestamp: number;
  service: string;
  user_id: string;
  email: string;
  role: string;
  action: string;
  table: string;
  record_id: string;
  summary: string;
}

const MAX_SUMMARY = 500;

export function appendAudit(sheets: SheetsApi, spreadsheetId: string, schema: HeadlessSchema, entries: AuditEntry[]): void {
  if (entries.length === 0) return;
  const table = schema.books.DB_AUDIT?.tables.audit_log;
  if (!table) throw new Error('El esquema no define DB_AUDIT.audit_log');
  const rows: CellValue[][] = entries.map((e) =>
    table.columns.map((c) => {
      const v = (e as unknown as Record<string, unknown>)[c];
      if (c === 'summary') return String(v ?? '').slice(0, MAX_SUMMARY);
      return typeof v === 'number' || typeof v === 'boolean' ? v : String(v ?? '');
    }),
  );
  sheets.append(spreadsheetId, `${quoteSheet('audit_log')}!A1`, rows);
}

export function mutationAuditEntries(
  service: string,
  user: { sub: string; email: string; role: string },
  result: MutateResult,
  timestamp: number,
): AuditEntry[] {
  return result.results.map((r) => ({
    timestamp,
    service,
    user_id: user.sub,
    email: user.email,
    role: user.role,
    action: `mutate.${r.op}`,
    table: r.table,
    record_id: r.id,
    summary: `${r.status} rev=${r.rev}`,
  }));
}
