/**
 * API_LIBRO · Cursos y estudiantes (DB_LIBRO_<AAAA>, sharding anual).
 * Fase 0: health, sync y mutate (solo administradores) + bootstrapSpreadsheets() y emitirTokenPrueba() (solo editor).
 * Requiere además la propiedad DB_AUDIT_<AAAA>_ID (creada por API_CORE) para la bitácora.
 */
import { createGasApp } from '../../shared/gas_app';

const app = createGasApp({ service: 'API_LIBRO', version: '0.1.0', servedBooks: ['DB_LIBRO'] });

export const doGet = app.doGet;
export const doPost = app.doPost;
export const bootstrapSpreadsheets = app.bootstrapSpreadsheets;
export const emitirTokenPrueba = app.emitirTokenPrueba;
export const tareaDiaria = app.tareaDiaria;
export const instalarTriggers = app.instalarTriggers;
