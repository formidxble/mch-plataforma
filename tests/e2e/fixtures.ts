import { test as base, expect, type Page } from '@playwright/test';
import { createBackend, idTokenFor, seedSchool, type Backend } from './backend';

const SERVICE_BY_PATH: Record<string, 'API_CORE' | 'API_LIBRO' | 'API_MATERIAL'> = { core: 'API_CORE', libro: 'API_LIBRO', material: 'API_MATERIAL' };

/** Stub de Google Identity Services: un botón que entrega el "ID token" fijado por la prueba. */
const GIS_STUB = `
window.google = { accounts: { id: {
  initialize: function (cfg) { window.__gisCfg = cfg; },
  renderButton: function (el) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Ingresar con Google (prueba)';
    b.onclick = function () { window.__gisCfg.callback({ credential: window.__e2eToken }); };
    el.replaceChildren(b);
  },
  disableAutoSelect: function () {}
} } };`;

export function todayParts(at = new Date()): { today: string; weekday: number } {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  const [y, m, d] = today.split('-').map(Number);
  const wd = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return { today, weekday: wd === 0 ? 7 : wd };
}

/** Fecha simulada (navegador y servidor) y año activo, para probar el cambio de año: `test.use({ momento: … })`. */
export interface Momento {
  today: string;
  activeYear: number;
}

/** `simulador`: `now` fija la fecha del servidor y del navegador (que avanza); `separate`, un juego de propiedades por servicio. */
export const test = base.extend<{ momento: Momento | null; simulador: { now?: number; separate?: boolean }; backend: Backend; login: (who: string) => Promise<void> }>({
  momento: [null, { option: true }],
  simulador: [{}, { option: true }],
  backend: async ({ page, momento, simulador }, use) => {
    const fixed = momento ? Date.parse(`${momento.today}T10:00:00-03:00`) : undefined;
    const backend = createBackend(fixed && momento ? { ...simulador, now: fixed, activeYear: momento.activeYear } : simulador);
    const { today, weekday } = momento ? { today: momento.today, weekday: new Date(`${momento.today}T12:00:00Z`).getUTCDay() || 7 } : todayParts(new Date(simulador.now ?? Date.now()));
    if (fixed) await page.clock.setFixedTime(fixed);
    else if (simulador.now) await page.clock.install({ time: simulador.now });
    seedSchool(backend, today, weekday);
    await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: GIS_STUB }));
    await page.route(/^https:\/\/e2e\.invalid\/(core|libro|material)$/, async (route) => {
      const service = SERVICE_BY_PATH[new URL(route.request().url()).pathname.slice(1)]!;
      const res = backend.handle(service, route.request().postData() ?? undefined);
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
    });
    await use(backend);
  },
  login: async ({ page, backend }, use) => {
    void backend;
    await use(async (who: string) => {
      await page.addInitScript((token) => ((window as unknown as { __e2eToken: string }).__e2eToken = token), idTokenFor(`${who}@example.cl`));
      await page.goto('/');
      await page.getByRole('button', { name: 'Ingresar con Google (prueba)' }).click();
      await expect(page.getByRole('heading', { name: 'Hoy', exact: true })).toBeVisible();
    });
  },
});

export { expect };

/** Aplicación de la barra superior a la que pertenece cada sección del menú. */
const APP_OF: Record<string, string> = {
  Hoy: 'Actividades',
  Semana: 'Actividades',
  Calendario: 'Actividades',
  'Parte diario': 'Actividades',
  Coberturas: 'Actividades',
  'Carta Gantt (PME)': 'Actividades',
  'Permisos administrativos': 'Actividades',
  'Licencias médicas': 'Actividades',
  'Datos y nóminas': 'Actividades',
  'Revisión de datos': 'Actividades',
  Espacios: 'Actividades',
  'Inicio y pendientes': 'Libro de Clases',
  Horarios: 'Actividades',
  'Actividades permanentes': 'Actividades',
  'Mi día': 'Actividades',
  'Mi semana': 'Actividades',
  'Pedir espacio': 'Actividades',
  Cursos: 'Libro de Clases',
  Estudiantes: 'Libro de Clases',
  Registrar: 'Libro de Clases',
  'Alertas y agenda': 'Libro de Clases',
  Acuerdos: 'Libro de Clases',
  'Mi planificación': 'Clases y Material',
  'Calendario Evaluaciones': 'Clases y Material',
  'Enviar material a copiar': 'Clases y Material',
  'Todos los ciclos': 'Clases y Material',
  '1° Ciclo': 'Clases y Material',
  '2° Ciclo': 'Clases y Material',
  'Enseñanza Media': 'Clases y Material',
  Profesores: 'Clases y Material',
  'Buscador global': 'Clases y Material',
  'Estándares SIMCE': 'Clases y Material',
  'Trayectorias SIMCE': 'Clases y Material',
  'Resultados DIA': 'Clases y Material',
  'Cobertura OA y privacidad': 'Clases y Material',
  'Revisión docente': 'Clases y Material',
  Reubicaciones: 'Clases y Material',
  'Usuarios y permisos': 'Mantenimiento',
  'Importar planillas': 'Mantenimiento',
  Bitácora: 'Mantenimiento',
  'Año, respaldo y plataforma': 'Mantenimiento',
  'Docentes y carga': 'Mantenimiento',
  'Asignación (SR)': 'Mantenimiento',
  'PIE (decreto 170)': 'Mantenimiento',
  'Cursos, sedes y bloques': 'Mantenimiento',
  'Actividades no lectivas': 'Mantenimiento',
  'Parámetros y FET': 'Mantenimiento',
  'Horarios por curso': 'Mantenimiento',
  'Horario del docente': 'Mantenimiento',
  'Ocupación de espacios': 'Mantenimiento',
  'Entrega de carga': 'Mantenimiento',
};

/**
 * Abre una sección: en escritorio elige la aplicación en la barra superior y luego la sección del menú
 * lateral; en móvil despliega el menú, elige la aplicación y luego la sección.
 */
export async function goTo(page: Page, label: string) {
  const app = APP_OF[label];
  if (!app) throw new Error(`Sección sin aplicación conocida: ${label}`);
  const toggle = page.getByRole('button', { name: 'Menú' });
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  // Tras recargar una sesión, la interfaz llega en un módulo diferido.
  await expect(nav).toBeAttached();
  if (await toggle.isVisible()) {
    await toggle.click();
    const switcher = nav.getByRole('button', { name: app, exact: true });
    if (await switcher.count()) await switcher.click();
  } else {
    await page.getByRole('navigation', { name: 'Aplicaciones' }).getByRole('link', { name: app, exact: true }).click();
  }
  await nav.getByRole('link', { name: label, exact: true }).click();
}
