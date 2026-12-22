/**
 * API_CORE · Gestión, identidad y mantenimiento (DB_CORE + DB_GESTION_<AAAA> + DB_AUDIT_<AAAA>).
 * Fase 0: health, sync y mutate (solo administradores) + bootstrapSpreadsheets() y emitirTokenPrueba() (solo editor).
 */
import { createGasApp } from '../../shared/gas_app';

const app = createGasApp({ service: 'API_CORE', version: '0.1.0', servedBooks: ['DB_CORE', 'DB_GESTION'] });

export const doGet = app.doGet;
export const doPost = app.doPost;
export const bootstrapSpreadsheets = app.bootstrapSpreadsheets;
export const emitirTokenPrueba = app.emitirTokenPrueba;
