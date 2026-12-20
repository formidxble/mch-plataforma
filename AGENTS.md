# `AGENTS.md` · Guía de contexto y reglas para construir `mch-plataforma`

Este archivo define el marco técnico y las reglas estrictas para cualquier persona o asistente de IA que trabaje en la construcción de `mch-plataforma`.

---

## 1. Contexto rápido del proyecto

- **Institución:** Colegio Marina de Chile (Concepción, Chile · RBD 4531 · dominio `@andaliensur.cl`).
- **Objetivo:** Construir desde cero la plataforma interna unificada (`plataforma.colegiomarinadechile.cl`) que integra:
  1. **`API_CORE`** — Gestión técnico-pedagógica, mantenimiento, usuarios/RBAC, matrícula/estudiantes, horarios, ausencias/coberturas, calendario, espacios, planeación PME, cargas masivas (solo admin), auditoría y feed público para `colegiomarinadechile.cl`.
  2. **`API_LIBRO`** — Seguimiento de cursos y estudiantes: `student_events`, `course_events` (reuniones lineales, apoderados, consejo de evaluación y paneo continuo), `agreements` (acuerdos con fecha), `attendance`, `grades`, `plans`, `evidences` y visor simple de DIA.
  3. **`API_MATERIAL`** — Banco de material docente en Google Drive, cobertura OA MINEDUC, Estándares/Trayectorias SIMCE y planificación de unidades y clases.
- **Idioma:** Todo en **español** (interfaz, documentación, mensajes de error y commits). El usuario prioriza respuestas claras, concretas y sin tecnicismos innecesarios cuando se discuten decisiones funcionales.

---

## 2. Reglas innegociables

1. **Construcción limpia (*clean-room*):**
   - **No copiar código, archivos ni textos protegidos** desde repositorios antiguos de terceros. Toda la implementación en este repo debe escribirse desde cero siguiendo las especificaciones de `docs/` y `schemas/`.
2. **Repositorio público · Cero PII / Cero secretos:**
   - Nunca subir archivos reales del colegio (`.xlsx`, `.csv`, `.pdf`, `.docx`), nombres de estudiantes/funcionarios reales, RUTs, diagnósticos, IDs de planillas privadas de producción, claves Groq ni `.clasp.json`.
   - Todos los IDs de planillas headless, carpetas Drive, `GOOGLE_CLIENT_ID`, secreto HMAC de JWT y claves IA viven exclusivamente en `PropertiesService` de Google Apps Script (o `.env` local ignorado por Git).
3. **Planillas 100% Headless (prohibido el diseño "para humanos"):**
   - **Prohibido** usar `SpreadsheetApp` para lecturas/escrituras masivas en rutas calientes; usar el servicio avanzado **`Sheets` (API v4)** con `batchGet`, `batchUpdate` y `append` en modo `valueInputOption: 'RAW'`.
   - **Prohibido** usar `deleteRow()` en tablas de dominio; usar soft-delete con columna `deleted_at` (*tombstone*) para soportar `delta sync` y auditoría.
   - **Prohibido** guardar imágenes o archivos en base64 dentro de celdas de Google Sheets (ni siquiera miniaturas). Todos los binarios van a Google Drive vía **`Drive` (API v3)**.
   - **Prohibido** agregar código de "detección de ediciones manuales en la hoja" o "parseo de colores/negritas de Excel". Las planillas headless son propiedad exclusiva del backend.
4. **Cero *bloat* y carga diferida de Admin:**
   - Todo módulo de importación masiva (SIGE, notas, respaldo/restauración, cierre de año, auditoría global) pertenece a **Administración / Planificación** y se carga con **lazy-loading** solo para usuarios autorizados.
   - No crear módulos separados para cada tipo de intervención de estudiante o reunión de curso: usar el motor declarativo de `student_events` y `course_events` definido en [`schemas/event-catalog.json`](./schemas/event-catalog.json).
5. **Control de concurrencia y sin `getAll` monolítico:**
   - Toda mutación en tablas headless debe soportar `expectedRev` (control optimista; responder `409 CONFLICT` si cambió) y emitir un incremento monotónico de `rev`.
   - Toda lectura periódica desde el frontend debe usar `sync({ sinceRev })` respaldado por `CacheService` e `IndexedDB` local (limpiado obligatoriamente en `logout`).
6. **Flujo Git y pruebas:**
   - Trabajar en ramas de característica (`feat/...`, `fix/...`) antes de integrar a `main`.
   - Toda regla crítica (RBAC, confidencialidad, cálculo de coberturas, conflictos `409`, delta sync, 0 PII) debe contar con pruebas automatizadas locales con un simulador del motor headless antes de desplegar a Apps Script.
   - Si se trabaja en una carpeta sincronizada con iCloud Drive, evitar dejar `node_modules/` pesados sin revisar o mantener herramientas pesadas como Playwright fuera de iCloud cuando corresponda.

---

## 3. Stack recomendado para la construcción

- **Frontend (`apps/web`):** Vite + TypeScript + React (o Preact) con code-splitting por ruta/rol (`React.lazy` para Administración/Planificación, Libro y Material) e `IndexedDB` para caché efímera de sesión. Despliegue estático en GitHub Pages (`plataforma.colegiomarinadechile.cl`).
  - *Ventaja:* comparte stack con el actual `mch-material` (Vite + React + TS), elimina el monkey-patching global de scripts y facilita mantener formularios tipados y pruebas unitarias.
- **Backends (`backends/`):** TypeScript compilado a Google Apps Script (o JS moderno ES2020 compatible con motor V8 de Apps Script) gestionado con **`clasp`**, compartiendo un núcleo común `backends/shared/` (motor Sheets v4, Drive v3, JWT HMAC-SHA256, RBAC, auditoría y validación de esquemas).
- **Motor de pruebas:** Vitest para lógica de dominio/motor headless + Playwright para flujos E2E (escritorio y móvil 390px).

---

## 4. Orden de lectura antes de escribir la primera línea de código

1. [`docs/01-arquitectura-headless.md`](./docs/01-arquitectura-headless.md)
2. [`docs/02-esquema-datos.md`](./docs/02-esquema-datos.md)
3. [`docs/03-contrato-api.md`](./docs/03-contrato-api.md)
4. [`docs/04-registro-unico-eventos.md`](./docs/04-registro-unico-eventos.md)
5. [`docs/05-roles-y-seguridad.md`](./docs/05-roles-y-seguridad.md)
6. [`docs/07-roadmap-construccion.md`](./docs/07-roadmap-construccion.md)
