import { defineConfig, devices } from '@playwright/test';

// Varias copias del repo pueden correr pruebas a la vez: cada una con su puerto.
const PORT = Number(process.env.E2E_PORT) || 4310;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // La CSP real solo permite los Web Apps de Google; en E2E la red se intercepta hacia el simulador.
    bypassCSP: true,
    locale: 'es-CL',
    timezoneId: 'America/Santiago',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'escritorio', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'movil-390', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    command: `npx vite apps/web --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    env: {
      VITE_API_CORE_URL: 'https://e2e.invalid/core',
      VITE_API_LIBRO_URL: 'https://e2e.invalid/libro',
      VITE_API_MATERIAL_URL: 'https://e2e.invalid/material',
    },
  },
});
