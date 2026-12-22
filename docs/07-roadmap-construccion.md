# 07 · Hoja de Ruta de Construcción (`mch-plataforma`)

Plan incremental para construir la plataforma desde cero en un entorno limpio, entregando valor verificable en cada fase.

---

## Fase 0 · Cimientos y Motor Headless Compartido (`backends/shared`)
**Objetivo:** construir y probar localmente el motor reutilizable por los 3 backends Apps Script.

> **Estado:** implementados el motor (`sheets_engine.ts`), JWT HS256 + RBAC básico (`jwt_auth.ts`), `bootstrap.ts`, `audit.ts` (append), `router.ts` (`health`, `sync`, `mutate`; solo admin hasta definir políticas por servicio), simulador local y suite Vitest. `drive_v3.ts` (subida, lectura autorizada, reubicación y cuota) y proyectos `clasp` creados con el código subido. Pendientes: ejecutar `bootstrapSpreadsheets` en Google y la estructura de `apps/web` (Fase 4). Ver [`backends/README.md`](../backends/README.md).
- Configurar estructura de monorepo (`apps/web`, `backends/shared`, `backends/api-core`, `backends/api-libro`, `backends/api-material`) con `clasp` y `appsscript.json` habilitando **Sheets API v4** y **Drive API v3**.
- Implementar `backends/shared/`:
  - `sheets_engine.gs`: `batchGet`, `batchUpdate` (`RAW`), `append`, chunking >45k chars, manejo de `rev`, `expectedRev` (`409 CONFLICT`), soft-delete (`deleted_at`) e índices en `CacheService`.
  - `jwt_auth.gs`: firma y verificación HMAC-SHA256 stateless + chequeo de RBAC y alcance de cursos.
  - `drive_v3.gs`: subida, lectura autorizada, reubicación y cuota de almacenamiento.
  - `audit.gs`: escritura append-only en `DB_AUDIT_<AAAA>`.
  - `router.gs`: enrutador unificado `doPost`/`doGet` y formato de errores estándar.
- Implementar **simulador local del motor headless + suite Vitest** para probar concurrencia, conflictos `409`, delta sync y permisos sin depender de Google.
- Script `bootstrapSpreadsheets()` para aprovisionar automáticamente `DB_CORE`, `DB_GESTION_<AAAA>`, `DB_LIBRO_<AAAA>`, `DB_MATERIAL` y `DB_AUDIT_<AAAA>` a partir de `schemas/headless-tables.json`.

## Fase 1 · `API_CORE` (Gestión, Identidad y Mantenimiento)
> **Estado:** implementados `auth.*` (con primer admin por `BOOTSTRAP_ADMIN_EMAIL`), RBAC de `sync`/`mutate` (`policy.ts`), `coverage.candidates`, `leave.resolve`, `public.webFeed`, `admin.importBatch`, `admin.backup` (+ retención), `admin.closeYear`, `admin.promoteStudents`, `admin.audit`, `admin.accessSummary`, `files.quota`, `user_access_summary` y la tarea diaria (respaldo + alerta de cuota) con `instalarTriggers()`. Pendientes: `admin.restore`, compactación semanal de *tombstones* y parte diario por correo.
- Endpoints de autenticación (`auth.bootstrap`, `auth.loginGoogle`, `auth.refresh`, `auth.logout`).
- CRUD y `sync`/`mutate` para `DB_CORE` (`users`, `courses`, `students`, `spaces`, `variables`) y `DB_GESTION_<AAAA>` (`school_weeks`, `calendar_events`, `weekly_matrix`, `schedule_blocks`, `absences`, `leave_requests`, `space_bookings`, `class_suspensions`, `pme_projects`, `pme_tasks`).
- Lógica atómica `leave.resolve` y motor de cálculo de candidatos de cobertura.
- Endpoint público cacheado `public.webFeed` para `colegiomarinadechile.cl`.
- Endpoints `admin.*` (importación SIGE/notas/horarios, cierre de año con sharding, backup/restore, cuota Drive, auditoría y `user_access_summary`).
- Triggers automáticos (respaldo diario, alerta de cuota y compactación semanal).

## Fase 2 · `API_LIBRO` (Cursos y Estudiantes)
> **Estado:** implementados la política por curso y confidencialidad con redacción de reservados (`backends/api-libro/src/policy.ts`), sellado de autor y confidencialidad forzada, `course.setPin`/`course.checkInPin`, `archive.read`, `ai.complete` (pool Groq, anonimización obligatoria) y `mail.send` (solo dominio institucional), importación de notas/asistencia, respaldo y cierre de año. `libro.protocolos` nunca es implícito por ser admin.
- `sync`/`mutate` sobre `DB_LIBRO_<AAAA>`: `student_events`, `course_events`, `agreements`, `attendance`, `grades`, `plans`, `evidences`.
- Enforcement estricto server-side de confidencialidad (`normal` / `area` / `restricted`) y reemplazos (`replaces_user_id`).
- `course.checkInPin`, `archive.read` (consulta bajo demanda de años cerrados), `ai.complete` (pool multi-clave Groq con anonimización) y `mail.send`.

## Fase 3 · `API_MATERIAL` (Banco de Material y Planificación)
> **Estado:** implementados la política de material (`backends/api-material/src/policy.ts`): banco visible con `material.view`, propuestas docentes `pendiente`, planificaciones por autor con UTP/admin como revisores y `pii_quarantine` solo para admin con `material.quarantine_admin`; `files.upload`/`files.get` (compartidos con `evidences` de API_LIBRO), `files.relocate` atómico con reversión del movimiento en Drive ante `409`, `ai.complete` para planificar, importación y respaldo diario. El catálogo curricular oficial está cargado. Versión 2026.1: 1.603 OA en 518 unidades, 155 estándares SIMCE y 871 vínculos OA↔estándar. Se genera con `scripts/catalogo/importar-catalogo.ts` desde las planillas públicas exportadas a CSV, con validación de 0 enlaces, IDs ni datos personales. Se sirve como JSON estático versionado (`apps/web/public/catalogo/oa-catalog.json`); la estructura y los conteos están en `schemas/oa-catalog.json`. Falta Educación Parvularia.
- `sync`/`mutate` sobre `DB_MATERIAL`: `materials`, `unit_plannings`, `pii_quarantine` (solo admin).
- `files.relocate` autenticado con JWT + RBAC vía Drive API v3.
- Integración del catálogo curricular MINEDUC + Estándares y Trayectorias SIMCE (JSON estático versionado en el repo) con `school_weeks` de `API_CORE`.

## Fase 4 · Frontend Unificado (`apps/web`)
> **Estado:** implementado en `apps/web` (ver `apps/web/README.md`): shell con login Google, navegación por permisos, `Ctrl+K`, inactividad de 20 min y cliente `sync` con `IndexedDB`; módulos Gestión (Hoy, Semana imprimible, Permisos con material por bloque y resolución con coberturas, Coberturas, Espacios, PME), Libro, Material y Administración con carga diferida. Publicación automática en GitHub Pages (`.github/workflows/pages.yml`). «Currículo y SIMCE» muestra los OA por unidad y los estándares; el Planificador elige los OA desde el catálogo. Pendiente: vista previa embebida de Drive, cesta de clase, cobertura OA y Trayectorias SIMCE (ya pueden usar el catálogo) y reportes PDF dedicados (hoy se usa la impresión del navegador).
- Shell principal (Vite + TypeScript + React): login Google `@andaliensur.cl`, navegación adaptativa por rol, paleta de búsqueda rápida (`Ctrl+K`), cierre por inactividad (20 min) e `IndexedDB` + cliente `sync(sinceRev)`.
- **Módulo Gestión:** Hoy, Semana (+ PDF carta), Calendario mensual, Horarios, Espacios, Licencias/Permisos, Vista Docente y Carta Gantt PME.
- **Módulo Libro:**
  - Directorio y Ficha de Estudiante con **Formulario Único declarativo (`student_events`)** guiado por `schemas/event-catalog.json`, asistencia mensual, notas, planes y respaldos.
  - **Ficha de Curso (Paneo continuo + `course_events`):** muro de comentarios continuos, reuniones lineales, apoderados, consejo de evaluación, visor DIA (PDF/Google Sites) y cierre/traspaso anual.
  - Bandeja simple de **Acuerdos con fecha (`agreements`)** y reportes PDF esenciales.
- **Módulo Material:** Buscador visual del Banco, vista previa Drive, cesta de clase, cobertura OA, Trayectorias SIMCE y **Planificador de Unidades y Clases**.
- **Módulo Administración / Planificación (`React.lazy` solo admin):** usuarios/RBAC/reemplazos, cargas masivas (SIGE, notas, horarios), cierre de año, bitácora, cuota Drive y respaldos.

## Fase 5 · Migración de Datos, Pruebas E2E y Corte Productivo
> **Estado:** pruebas E2E con Playwright en `tests/e2e/` (escritorio y móvil 390 px) contra los routers reales sobre el simulador del motor (misma configuración que producción, vía `backends/*/src/service.ts`), en CI. Herramienta de migración idempotente en `scripts/migracion/` (ver su README). Pendiente de ejecución por el colegio: la migración con datos reales y el corte productivo (lista abajo).

**Lista de corte productivo**
1. Google Cloud del colegio: cliente OAuth «Aplicación web» con los orígenes de GitHub Pages / dominio propio → propiedad `GOOGLE_CLIENT_ID` en API_CORE.
2. Propiedades en los 3 proyectos (`backends/README.md`): `BOOTSTRAP_ADMIN_EMAIL`, `BACKUP_FOLDER_ID`, carpetas de evidencias y material, `GROQ_KEYS`, `DB_AUDIT_<AAAA>_ID` copiado a API_LIBRO y API_MATERIAL.
3. Publicar «Nueva versión» de las 3 implementaciones y ejecutar `instalarTriggers` en cada proyecto.
4. Primer ingreso del administrador inicial; crear funcionarios (o importarlos) y validar `ROLE_PERMS` con el colegio.
5. Migración con `scripts/migracion/importar.ts` y verificación de conteos por curso.
6. Marcha blanca con un grupo piloto de cada perfil.
7. Dominio `plataforma.colegiomarinadechile.cl` (CNAME a GitHub Pages) y aviso a la comunidad.
8. Cerrar el acceso humano a las planillas antiguas y dejarlas como respaldo de solo lectura.

**Decisiones pendientes con el colegio**
- **Qué áreas ven cada tipo de documento y registro.** Por ahora rige la confidencialidad por área (los documentos PIE los ve PIE y las atenciones de enfermería las ve enfermería); los demás perfiles con acceso al curso los ven como «reservado», sin contenido. Falta definir, por tipo de documento (informes PIE, evaluaciones, PACI, informes a la familia, atenciones de salud), si dirección/UTP u otras áreas deben verlos completos. El cambio se hace en `ROLE_AREAS` o en la confidencialidad de la migración (reimportable sin duplicar).
- **¿Los docentes toman la asistencia diaria?** Hoy solo admin y UTP tienen `libro.attendance_edit` (docs/05: el docente la consulta). Si el colegio quiere que cada docente la tome, se agrega el permiso a `docente` en `ROLE_PERMS` o por persona en «Usuarios y permisos» (`perms` extra); el servidor ya limita la edición a los cursos asignados.
- Ejecutar scripts de migración idempotente con los datos reales del colegio (en entorno local seguro, fuera de Git).
- Pruebas E2E con Playwright (escritorio + móvil 390 px) cubriendo todos los perfiles (`admin`, `directivo_utp`, `convivencia`, `pie`, `docente`, `asistente_enfermeria`).
- Despliegue en GitHub Pages (`plataforma.colegiomarinadechile.cl`) + publicación de las 3 Web Apps con `clasp` + marcha blanca + cierre de accesos humanos a las planillas antiguas.
