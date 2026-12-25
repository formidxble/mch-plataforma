/** Entorno simulado completo del motor headless (sin Google). */
import { bootstrapSpreadsheets, type BookReport } from '../../../backends/shared/bootstrap';
import { loadSchema, type HeadlessSchema, type ServiceName } from '../../../backends/shared/schema';
import { HeadlessBook } from '../../../backends/shared/sheets_engine';
import { FakeSheetsApi } from './fake_sheets';
import { FakeCache, FakeClock, FakeDrive, FakeLock, FakeProperties, nodeHmac } from './fake_services';

export * from './fake_sheets';
export * from './fake_services';

export const TEST_YEAR = 2026;
/** Secreto de prueba (≥ 32 caracteres). Nunca usar en producción. */
export const TEST_SECRET = 'secreto-de-prueba-solo-local-0123456789';

export function createSimEnv() {
  const clock = new FakeClock();
  const sheets = new FakeSheetsApi();
  const cache = new FakeCache(clock);
  const lock = new FakeLock();
  const props = new FakeProperties();
  const drive = new FakeDrive();
  const schema: HeadlessSchema = loadSchema();
  return { clock, sheets, cache, lock, props, drive, schema, hmac: nodeHmac };
}

export type SimEnv = ReturnType<typeof createSimEnv>;

export function bootstrapService(env: SimEnv, service: ServiceName, year = TEST_YEAR): BookReport[] {
  return bootstrapSpreadsheets({ schema: env.schema, service, year }, { sheets: env.sheets, props: env.props, clock: env.clock, drive: env.drive });
}

/** Aprovisiona los libros de un servicio y abre uno con el motor. */
export function openBook(env: SimEnv, bookKey: string, service: ServiceName, year = TEST_YEAR): HeadlessBook {
  const report = bootstrapService(env, service, year).find((r) => r.book === bookKey);
  if (!report) throw new Error(`El servicio ${service} no aprovisiona ${bookKey}`);
  const book = env.schema.books[bookKey];
  if (!book) throw new Error(`Libro desconocido ${bookKey}`);
  return new HeadlessBook(book, report.spreadsheetId, env, env.schema.engine);
}

export const SERVICES: ServiceName[] = ['API_CORE', 'API_LIBRO', 'API_MATERIAL'];

/**
 * Los 3 servicios como en producción: comparten Sheets, Drive y reloj, pero cada uno tiene sus propias propiedades,
 * caché y lock. `DB_AUDIT` lo crea API_CORE y se copia a mano a los otros dos.
 */
export function createServiceEnvs(year = TEST_YEAR, nowMs?: number): Record<ServiceName, SimEnv> {
  const base = createSimEnv();
  if (nowMs !== undefined) base.clock.t = nowMs;
  const envs = Object.fromEntries(SERVICES.map((s) => [s, s === 'API_CORE' ? base : { ...base, props: new FakeProperties(), cache: new FakeCache(base.clock), lock: new FakeLock() }])) as Record<ServiceName, SimEnv>;
  for (const s of SERVICES) {
    envs[s].props.set('JWT_SECRET', TEST_SECRET);
    bootstrapService(envs[s], s, year);
    if (s !== 'API_CORE') copyAudit(envs, s, year);
  }
  return envs;
}

/** Paso manual del colegio: copiar `DB_AUDIT_<AAAA>_ID` de API_CORE a otro servicio. */
export function copyAudit(envs: Record<ServiceName, SimEnv>, to: ServiceName, year: number): void {
  envs[to].props.set(`DB_AUDIT_${year}_ID`, envs.API_CORE.props.get(`DB_AUDIT_${year}_ID`)!);
}
