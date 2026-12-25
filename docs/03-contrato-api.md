# 03 · Contrato Unificado de API (`API_CORE`, `API_LIBRO`, `API_MATERIAL`)

Los tres Web Apps de Google Apps Script hablan el **mismo protocolo HTTP/JSON**, lo que permite compartir un único cliente HTTP en el frontend y un único motor `router + sheets_engine` en el backend.

---

## 1. Transporte y formato de mensajes

- **Endpoint:** `POST <API_URL>` con `Content-Type: text/plain;charset=utf-8` (evita preflight CORS innecesario en Google Apps Script Web Apps).
- **Excepción `GET`:**
  - `GET ?action=health` → `{ ok: true, service, version, time }`
  - `GET ?action=public.webFeed` *(solo `API_CORE`)* → feed público cacheado para `colegiomarinadechile.cl` (sin PII).

### Solicitud estándar (`POST`)
```json
{
  "action": "sync",
  "token": "<jwt_hs256>",
  "reqId": "c7f2...",
  "payload": {}
}
```

### Respuesta exitosa
```json
{
  "ok": true,
  "rev": 1482,
  "data": {}
}
```

### Respuesta de error estandarizada
```json
{
  "ok": false,
  "error": {
    "code": "CONFLICT",
    "message": "El registro fue modificado por otro usuario. Actualice antes de guardar.",
    "details": { "id": "cev_123", "serverRev": 1482 }
  }
}
```

### Códigos de error estándar
- `AUTH_REQUIRED` / `AUTH_EXPIRED` / `AUTH_INVALID` → fuerza re-login limpio en el frontend.
- `FORBIDDEN` → rol o alcance de curso/área insuficiente.
- `VALIDATION_ERROR` → payload incumple el esquema esperado.
- `CONFLICT` (equivalente HTTP 409) → `expectedRev` no coincide con el `rev` actual en la hoja.
- `READONLY_ARCHIVE` → intento de mutar un año escolar cerrado.
- `QUOTA_BLOCKED` → subidas binarias pausadas por umbral de Drive (registros de texto siguen operando).
- `RATE_LIMIT` / `UPSTREAM_ERROR` → cuota temporal de Groq, Mail o Google APIs, o lock del servidor ocupado (reintentar).
- `INTERNAL_ERROR` → error inesperado o configuración faltante (p. ej. `JWT_SECRET`, libro sin aprovisionar). Nunca incluye detalles internos.

---

## 2. Operaciones estándar (núcleo compartido)

### 2.1 Autenticación (solo `API_CORE`)
| Acción | Acceso | Entrada | Salida |
| --- | --- | --- | --- |
| `auth.bootstrap` | Público | `{}` | `{ appName, tagline, googleClientId, allowedDomain, soloGoogle, activeYear, archivedYears[] }`. **Nunca devuelve lista de usuarios ni correos.** |
| `auth.loginGoogle` | Público | `{ idToken }` | Verifica firma/aud/dominio `@andaliensur.cl` y vigencia en `DB_CORE.users`. Devuelve `{ token, expiresAt, user }`. |
| `auth.refresh` | Privado | `{}` | Revalida estado activo y permisos en `DB_CORE.users` y emite un JWT renovado. |
| `auth.logout` | Privado | `{}` | Registra cierre de sesión en `DB_AUDIT`. El cliente borra JWT + `IndexedDB`. |

**Implementado (Fase 1):**
- `auth.loginGoogle` valida el ID token con el endpoint `tokeninfo` de Google (firma y vigencia; Apps Script no verifica RS256) y exige `aud === GOOGLE_CLIENT_ID`, emisor de Google, `email_verified`, `hd` igual al dominio permitido (`ALLOWED_DOMAIN`, por defecto `andaliensur.cl`) y el mismo dominio en el correo.
- **Primer administrador:** si `DB_CORE.users` no tiene ningún admin activo, la cuenta de la propiedad `BOOTSTRAP_ADMIN_EMAIL` se crea como admin (`usr_admin_inicial`) en su primer ingreso. Con un admin activo, la propiedad deja de tener efecto.
- Los permisos del JWT son los del perfil + `users.perms[]` − `users.revoked_perms[]` (`backends/shared/rbac.ts`). Los cursos son `assigned_courses` (más los del titular si `replaces_user_id`); vacío equivale a todo el colegio solo para `admin`, `directivo_utp` y `convivencia`.
- `auth.refresh` relee el usuario: si está inactivo, cambió de correo o su `session_ver` es mayor que la del token, responde `AUTH_INVALID`.
- Bitácora: `auth.login`, `auth.login_denied` (con motivo), `auth.first_admin` y `auth.logout`.

### 2.2 Sincronización incremental (`sync` — en los 3 backends)
Reemplaza al antiguo `getAll` monolítico.

- **Entrada:**
  ```json
  {
    "year": 2026,
    "sinceRev": 1450,
    "tables": ["student_events", "course_events", "agreements", "attendance"]
  }
  ```
- **Comportamiento del servidor:**
  1. Lee `globalRev` desde `CacheService` (o `_meta`).
  2. Si `sinceRev > 0 && sinceRev === globalRev` → responde inmediatamente `{ unchanged: true, rev: globalRev }` **sin abrir Google Sheets**.
  3. Si hubo cambios → ejecuta un único `Sheets.Spreadsheets.Values.batchGet` sobre las tablas solicitadas, filtra las filas con `rev > sinceRev`, aplica filtrado RBAC / cursos asignados / confidencialidad en el servidor y devuelve:
     ```json
     {
       "unchanged": false,
       "full": false,
       "rev": 1482,
       "changes": {
         "student_events": {
           "upserts": [ /* registros con rev > sinceRev y deleted_at === "" */ ],
           "deletes": [ "sev_991" ]
         }
       }
     }
     ```
  4. Si `sinceRev === 0` (primera carga o caché invalidada por compactación), devuelve `full: true` con todos los registros activos filtrados por permisos del usuario.

### 2.3 Mutación atómica por lote (`mutate` — en los 3 backends)
Reemplaza `save`, `batch`, `remove` y decenas de endpoints ad-hoc.

- **Entrada:**
  ```json
  {
    "year": 2026,
    "ops": [
      {
        "table": "student_events",
        "op": "upsert",
        "id": "sev_01J...",
        "expectedRev": 1480,
        "data": { "student_id": "stu_...", "area": "enfermeria", "kind": "atencion", "..." : "..." }
      },
      {
        "table": "agreements",
        "op": "delete",
        "id": "agr_01J...",
        "expectedRev": 1475
      }
    ]
  }
  ```
- **Comportamiento del servidor:**
  1. Verifica que `year` no esté archivado (`READONLY_ARCHIVE`).
  2. Valida permisos RBAC por tabla, curso y confidencialidad **antes de tomar el lock**.
  3. Toma `LockService.getScriptLock().waitLock(15000)`.
  4. Revisa `expectedRev` contra la fila actual (si difiere → aborta el lote y retorna `CONFLICT`).
  5. Asigna `newRev = globalRev + 1`, construye las filas `RAW` (o marca `deleted_at` si `op === 'delete'`), ejecuta **1 solo `Sheets.Values.batchUpdate`** (updates) + **1 `Sheets.Values.append`** (altas nuevas), actualiza `_meta.global_rev` y `CacheService`.
  6. Libera el lock y escribe en `DB_AUDIT_<AAAA>` (append-only).

- **Reglas precisas (implementadas en Fase 0):**
  - `expectedRev` es **obligatorio** en toda operación: `0` = alta (el `id` no debe existir); mayor que `0` = el `rev` vigente que conoce el cliente. `delete` siempre exige `expectedRev > 0`.
  - `upsert` **reemplaza el registro completo** (no mezcla campos antiguos). Los campos de sistema (`rev`, `updated_at`, `updated_by`, `deleted_at`) los asigna el servidor y se ignoran si vienen en `data`.
  - Eliminar un registro ya eliminado es idempotente (`status: "noop"`). Un `upsert` con el `rev` vigente de un registro eliminado lo restaura.
  - Un `CONFLICT` informa todos los conflictos del lote en `details.conflicts[]` además de `details.id` y `details.serverRev` del primero.
  - Máximo 500 operaciones por lote.
- **Un libro por solicitud:** `rev` es independiente por libro, por eso todas las tablas de un mismo `sync` o `mutate` deben pertenecer a un mismo libro. En `API_CORE`, el cliente sincroniza `DB_CORE` y `DB_GESTION_<AAAA>` en llamadas separadas, cada una con su propio `sinceRev`.

### 2.4 Consulta histórica bajo demanda (`archive.read` — `API_CORE` y `API_LIBRO`)
- **Entrada:** `{ year: 2025, tables: ["student_events", "grades"], scope: { studentId: "stu_..." } }`
- Lee el libro congelado del año solicitado sin contaminar la caché ni la memoria del año activo.
- **Alcance por año:** se aplican los cursos que la persona tenía **ese año** (`coursesByYear` del JWT, desde `users.cursos_por_anio`), no los actuales: un docente del 1°A 2027 no lee el 1°A 2026. Lo mismo rige en `sync` con `year` anterior y en `files.get`. Las sesiones emitidas antes del cierre deben volver a ingresar.

### 2.5 Archivos y Drive API v3 (`files.*`)
- `files.upload`: verifica cuota (`QUOTA_BLOCKED`), sube archivo binario vía Drive API v3 a la carpeta estructurada correspondiente y registra metadatos en `evidences` (o `materials` en `API_MATERIAL`).
- `files.get`: valida permisos de acceso al registro padre (incluyendo confidencialidad) y retorna stream base64 o enlace autorizado.
- `files.relocate` *(solo `API_MATERIAL`)*: mueve/archiva/envía a cuarentena PII un recurso en Drive + actualiza `DB_MATERIAL.materials` de forma atómica con validación JWT + rol UTP/Admin.
- **Implementación:** `files.upload` recibe `{ id, name, mimeType, dataBase64, ...metadatos }` con `id` generado por el cliente (`mat_…` o `ev_…`). Valida permisos y metadatos **antes** de subir; si el registro falla, el archivo va a la papelera. En `API_MATERIAL` todo entra a la carpeta de entrada como `pendiente`; en `API_LIBRO` se aplican las mismas reglas que `mutate` (curso, autor sellado, confidencialidad). `drive_id` y los datos del archivo no se pueden cambiar por `mutate`. `files.get { id, year? }` (`year`: documento de un año cerrado, solo en libros anuales) responde `FORBIDDEN` sin distinguir inexistencia de falta de acceso y nunca lee la carpeta de cuarentena.
- **`files.relocate { id, expectedRev, destino: "banco" | "archivo" | "cuarentena", reason? }`:** `banco` → `status: activo`, `archivo` → `archivado`, `cuarentena` → `cuarentena` (exige `reason` y crea/actualiza `pii_quarantine` `qrn_<sufijo>`). Sacar de cuarentena exige admin con `material.quarantine_admin`. Si la escritura responde `409`, el archivo vuelve a sus carpetas originales.
- `files.quota` *(solo `API_CORE` admin)*: consulta `Drive.About.get({ fields: 'storageQuota' })`.

### 2.6 Acciones de dominio especializadas (mínimas y acotadas)
Solo para flujos que requieren lógica atómica de servidor más allá de `mutate`:
- `course.checkInPin` (`API_LIBRO`): valida PIN temporal de una reunión de curso abierta y marca asistencia del usuario autenticado sin exponer la edición completa de la reunión.
- `course.close { eventId, expectedRev }` y `course.reopen { eventId, expectedRev, reason }` (`API_LIBRO`): cierre (quien dirige; un consejo exige la resolución de cada estudiante) y reapertura (`libro.edit_fichas`) de una reunión de curso. Cerrada, no admite cambios, PIN ni asistencia, y sus acuerdos solo cambian de cumplimiento. En una reunión abierta, los participantes escriben solo `summary` y `details`, y una versión atrasada responde `CONFLICT`.
- `leave.resolve` (`API_CORE`): aprueba/rechaza una solicitud docente y crea atómicamente la ausencia + notas de material en los bloques afectados.
- `ai.complete` (`API_LIBRO` / `API_MATERIAL`): invoca pool multi-clave de Groq desde `PropertiesService`, exige bandera `anonymized: true` (sin nombres/RUTs) y registra uso en `DB_AUDIT`.
- `mail.send` (`API_CORE` / `API_LIBRO`): envía correos institucionales con control de cuota diaria (`MailApp.getRemainingDailyQuota()`).

- **Implementado:** `course.setPin` (`{ eventId, minutes? }` → PIN de 6 dígitos mostrado una vez; solo se guarda su HMAC) y `course.checkInPin` (`{ eventId, pin }`, máx. 5 intentos cada 10 min). `ai.complete`: `{ prompt, anonymized: true, purpose? }`, rechaza RUT, correos y teléfonos; claves en `GROQ_KEYS` (separadas por coma) y modelo en `GROQ_MODEL`. `mail.send`: `{ to[] ≤ 10, subject, body }` solo a cuentas del dominio permitido. `event.requestAccess` (`{ id, motivo }`) y `event.setAccess` (`{ id, user_id, allow }`): pedir y dar acceso a un registro reservado (docs/05 §3).

### 2.7 Administración y Mantenimiento (solo `API_CORE`, lazy-loaded en frontend)
- `admin.importBatch`: importación validada e idempotente (nómina SIGE, notas desde plataforma, horarios/espacios, catálogo de funcionarios).
- `admin.closeYear`: respaldo completo + creación de los libros del año siguiente + congelación de `DB_GESTION_<AAAA>` y `DB_LIBRO_<AAAA>` + cambio de `ACTIVE_YEAR`. El paso de curso es aparte (`admin.promoteStudents`), porque las decisiones de repitencia pueden llegar después.
- `admin.backup` / `admin.restore`: snapshot completo y restauración segura (no toca años cerrados).
- `admin.audit` / `admin.accessSummary`: lectura paginada de `DB_AUDIT_<AAAA>` y tabla O(1) `user_access_summary`.
- `admin.diagnostico` *(los 3 backends, desde Fase 0)*: solo administradores. Informa `service`, `version`, `activeYear`, qué libros atendidos tienen su ID configurado (`books`), si la bitácora del año está configurada (`audit`) y `jwt: true` (el token se verificó con el `JWT_SECRET` de ese backend). Nunca devuelve IDs ni secretos.
- **Implementado:** `admin.importBatch` (≤ 500 registros, idempotente: omite los que no cambian y usa el `rev` vigente; un registro eliminado no se recupera y el lote responde 409, salvo con `revive: true`, que solo admiten las tablas `staffing_*` de API_CORE desde 0.9.0 para restaurar un respaldo de la dotación y que usa el `rev` vigente de la fila eliminada; API_CORE: maestros, gestión, licencias, permisos, reservas, cursos sin clases y PME; API_LIBRO: registros de estudiantes y de curso, acuerdos, asistencia, notas, planes y evidencias), `admin.copyLegacyFiles` (API_LIBRO, solo admin, ≤ 25 ids: copia a `LIBRO_EVIDENCIAS_FOLDER_ID` documentos de otras cuentas para la migración; idempotente si ya están en la carpeta), `admin.backup` (JSON de todas las filas en `BACKUP_FOLDER_ID`, retención `BACKUP_RETENTION_DAYS`, por defecto 30, sin borrar respaldos `_cierre`), `admin.closeYear` (ver abajo), `admin.promoteStudents` y `admin.correctPromotion` (ver abajo) y `admin.audit` (`{ year?, offset?, limit? ≤ 500 }`, más reciente primero).
- **`admin.completeBatch { table, year?, items: [{ id, rev, add?, replace? }] }`** *(API_CORE desde 0.10.0, API_LIBRO desde 0.7.0; mismas tablas y permisos que `admin.importBatch`)*: completa hasta 500 registros existentes sin reemplazarlos. `add` solo entra donde no hay valor (los objetos, campo a campo); `replace: [{ path[], from, to }]` cambia un campo solo si conserva `from`. Si `rev` ya no es el vigente, el registro se omite. Responde `{ applied, unchanged, skipped: { id: "no_existe" | "modificado" | "distinto" }, rev }`, nunca contenido, por lo que sirve para registros reservados que quien migra no puede leer. No rebaja la confidencialidad y audita solo conteos.
- **`admin.closeYear { year, confirm: "CERRAR <AAAA>" }`** *(los 3 backends)*: rechaza un año que no sea el activo o que todavía no comienza en Chile. Antes de cambiar nada comprueba `BACKUP_FOLDER_ID`, los libros del año y sus propiedades. Luego, en orden: respaldo `_cierre` (no lo borra la retención) → libros del año siguiente → `readonly` → `ACTIVE_YEAR` al final. Se puede repetir tras cualquier corte: retoma lo que falta y, si ya terminó, responde `alreadyClosed: true`. Mientras corre queda la marca `CIERRE_EN_CURSO` (vence a los 7 minutos) y otro intento responde `RATE_LIMIT`.
- **`admin.diagnostico`** informa además `activeYearSet`, `calendarYear`, `yearly` (`abierto`/`congelado`/`falta`/`error` por libro y año), `audits` (bitácora por año), `backupFolder` y `closing`. Sin `ACTIVE_YEAR` se usa el último año, no posterior al calendario, cuyos libros existan.
- **`admin.promoteStudents { toYear, mapping, exceptions?, dryRun?, expectedRev }`** *(API_CORE)*: `toYear` debe ser el año activo, con el anterior cerrado. `mapping`: `{ crs_origen: crs_destino | "egresado" | "por_estudiante" }`. `exceptions`: `{ stu_id: { accion, destino? } }` con `promueve`, `cambia`, `repite`, `egresa`, `retira`, `nuevo` (matrícula del año nuevo) o `pendiente`. `dryRun` devuelve `{ rev, total, pending, done, moves[], result[] }` sin escribir. `expectedRev` es el `rev` de la vista previa o del lote anterior; `409` si alguien cambió estudiantes entre medio. Lotes de 500: repetir hasta `remaining: 0`.
- **`admin.correctPromotion { toYear, id, expectedRev, accion, destino? }`** *(API_CORE)*: cambia el paso de un estudiante; `pendiente` lo deshace y lo devuelve a su curso anterior.
- `coverage.candidates` *(API_CORE, `core.gestion_edit`)*: `{ date, userId }` → por bloque del ausente, candidatos libres ordenados por prioridad de perfil (`variables.coverage_priority`, por defecto PIE → Convivencia → Docentes) y menor carga del día.
- `admin.aiKeys`: gestión del pool de API Keys Groq en `PropertiesService` (nunca expone las claves completas).
