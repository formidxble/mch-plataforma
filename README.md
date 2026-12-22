# `mch-plataforma` · Plataforma Unificada Colegio Marina de Chile

Ecosistema digital unificado del **Colegio Marina de Chile** (`plataforma.colegiomarinadechile.cl`, RBD 4531, dominio institucional `@andaliensur.cl`), construido desde cero bajo una arquitectura de **planillas headless + Google Apps Script avanzado** con costo de operación **$0** sobre Google Workspace institucional.

Este repositorio contiene **exclusivamente arquitectura, especificación, código fuente y catálogos curriculares públicos** (0 datos personales, 0 PII, 0 credenciales).

---

## Qué unifica esta plataforma

Un solo portal web con ingreso único Google (`@andaliensur.cl`) que reemplaza y depura tres plataformas separadas sobre un núcleo común sin duplicar nóminas ni sincronizar planillas humanas:

| Servicio Backend | Dominio funcional | Libros Headless (Google Sheets v4) |
| --- | --- | --- |
| **`API_CORE`** | **Gestión y mantenimiento:** autenticación JWT, usuarios y RBAC, reemplazos docentes, nómina de cursos y estudiantes (con matrícula integrada), calendario escolar multi-escala, horarios, ausencias/coberturas, permisos administrativos, espacios/reservas, planeación PME (Gantt), cargas masivas (solo admin), cierre de año, bitácora y feed público para `colegiomarinadechile.cl`. | `DB_CORE` + `DB_GESTION_<AAAA>` + `DB_AUDIT_<AAAA>` |
| **`API_LIBRO`** | **Cursos y estudiantes:** registro único de eventos de estudiante por área/tipo/flags (entrevistas, anotaciones, enfermería + Seguro ISL, protocolos confidenciales, suspensiones, derivaciones), registro lineal colectivo de eventos de curso (reuniones lineales, apoderados, actas, consejo de evaluación y paneo continuo), acuerdos con fecha, asistencia mensual, notas, planes de apoyo, respaldos Drive y visor simple de DIA. | `DB_LIBRO_<AAAA>` *(sharding anual inmutable al cierre)* |
| **`API_MATERIAL`** | **Banco de material y planificación:** catálogo de recursos docentes en Google Drive, cobertura de OA MINEDUC, Estándares y Trayectorias SIMCE, planificación de unidades y clases vinculada a las semanas lectivas, reubicaciones seguras en Drive y cuarentena PII aislada. | `DB_MATERIAL` |

---

## Principios rectores

1. **Planillas 100% Headless:** ninguna persona abre, edita ni formatea las hojas de Google Sheets. Son tablas de datos puras sin fórmulas, sin colores y sin filas congeladas, operadas exclusivamente mediante **Sheets API v4** (`batchGet` / `batchUpdate` en modo `RAW`) y **Drive API v3**. Cualquier planilla que un humano necesite se exporta bajo demanda como copia desechable de solo lectura.
2. **Construcción limpia (*clean-room*):** arquitectura diseñada desde cero para evitar arrastrar *bloat*, parches históricos, código o autorías de plataformas anteriores.
3. **Frontend unificado, backends federados:** una sola experiencia de usuario con módulos de Administración/Planificación cargados bajo demanda (*lazy-loading*) solo para administradores; tres deployments de Apps Script independientes para aislar `LockService`, `CacheService` y cuotas de concurrencia/Drive.
4. **Registro único polimórfico:** tanto estudiantes (`student_events`) como cursos (`course_events`) usan un modelo unificado por `area + kind + flags` con formularios declarativos, eliminando decenas de módulos duplicados.
5. **Privacidad por diseño (Ley N° 21.719):** repositorio público con política estricta de **0 PII**. Los IDs de planillas reales, carpetas de Drive y secretos viven únicamente en `PropertiesService` de Apps Script.

---

## Identidad visual institucional

- **Azul marino institucional:** `#204070`
- **Dorado institucional:** `#f0c030`
- **Dominio institucional:** `@andaliensur.cl`
- **Sitio web público vinculado:** `colegiomarinadechile.cl` (consume únicamente eventos públicos sin PII con marca `web = true`).

---

## Mapa de documentación (leer en orden al iniciar el entorno)

| Documento | Contenido |
| --- | --- |
| [`AGENTS.md`](./AGENTS.md) | Reglas de trabajo, stack recomendado, prohibiciones y checklist para agentes IA / desarrolladores. |
| [`docs/01-arquitectura-headless.md`](./docs/01-arquitectura-headless.md) | Topología de los 3 backends, concurrencia en Apps Script, Sheets API v4, Drive API v3, delta sync y caché. |
| [`docs/02-esquema-datos.md`](./docs/02-esquema-datos.md) | Diccionario completo de libros, pestañas headless, columnas índice, payloads JSON y sharding anual. |
| [`docs/03-contrato-api.md`](./docs/03-contrato-api.md) | Protocolo unificado HTTP/JSON: auth JWT, `sync`, `mutate` con control de conflictos (`409`), archivos, IA y admin. |
| [`docs/04-registro-unico-eventos.md`](./docs/04-registro-unico-eventos.md) | Diseño declarativo de `student_events`, `course_events`, paneo continuo del curso, acuerdos con fecha y visor DIA. |
| [`docs/05-roles-y-seguridad.md`](./docs/05-roles-y-seguridad.md) | Modelo RBAC unificado, confidencialidad por área/protocolo, reemplazos temporales y cumplimiento Ley N° 21.719. |
| [`docs/06-migracion-y-poda.md`](./docs/06-migracion-y-poda.md) | Qué se traspasa desde Gestión, Trayectoria y Banco Material, qué se transforma y qué *bloat* se descarta. |
| [`docs/07-roadmap-construccion.md`](./docs/07-roadmap-construccion.md) | Plan ejecutable por fases desde el motor headless compartido hasta el corte productivo. |
| [`schemas/headless-tables.json`](./schemas/headless-tables.json) | Definición estructurada (*machine-readable*) de todas las tablas y columnas headless. |
| [`schemas/event-catalog.json`](./schemas/event-catalog.json) | Catálogo declarativo inicial de áreas, tipos y flags de eventos de estudiante y de curso. |
| [`apps/web/README.md`](./apps/web/README.md) | Frontend unificado: estructura, desarrollo local y publicación en GitHub Pages. |
| [`backends/README.md`](./backends/README.md) | Backends Apps Script: núcleo compartido, propiedades, despliegue con `clasp`, triggers y cierre de año. |
| [`estructura-objetivo/README.md`](./estructura-objetivo/README.md) | Estructura objetivo de monorepo (`apps/web` + `backends/` con `clasp`). |
