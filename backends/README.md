# Backends Apps Script (`backends/`)

Tres proyectos `clasp` independientes (`api-core`, `api-libro`, `api-material`) que comparten el núcleo `shared/`, escrito en TypeScript y empaquetado con esbuild en un único `dist/Code.js` por backend.

## Núcleo compartido (`shared/`)

| Archivo | Responsabilidad |
| --- | --- |
| `sheets_engine.ts` | Motor headless: `sync(sinceRev)` y `mutate(ops)` sobre Sheets API v4 (`batchGet`, `batchUpdate` RAW, `append` RAW), `rev` monotónico, `expectedRev` → `CONFLICT`, soft-delete `deleted_at`, chunking de payload y caché de `_meta` + índices `id → fila` en `CacheService`. |
| `rbac.ts` | Perfiles base, permisos por defecto (`ROLE_PERMS`), permisos efectivos y alcance de cursos. |
| `google_auth.ts` | Validación del ID token de Google (audiencia, emisor, correo verificado, dominio `hd`). |
| `jwt_auth.ts` | Firma y verificación JWT HS256 (algoritmo fijo, comparación en tiempo constante, `exp` ≤ 6 h, emisor, revocación por `sessionVer`) y RBAC básico (`hasPerm`, `canAccessCourse`). |
| `drive_v3.ts` | Archivos sobre Drive API v3: subida validada (nombre, tipo permitido, ≤ 10 MiB, base64 canónico) con bloqueo `QUOTA_BLOCKED` al 95 %, lectura autorizada por carpeta, reubicación idempotente y nivel de cuota (`ok`/`warn`/`blocked`). |
| `files_actions.ts` | `files.upload` / `files.get` reutilizables: valida antes de subir, registra metadatos (nunca base64 en celdas), papelera si el registro falla y lectura solo con el registro visible. |
| `admin.ts`, `ai_mail.ts` | `admin.importBatch`, `admin.backup`, `admin.closeYear`; `ai.complete` (Groq, anonimizado) y `mail.send`. |
| `bootstrap.ts` | `bootstrapSpreadsheets()`: crea o repara los libros del servicio desde `schemas/headless-tables.json`. |
| `audit.ts` | Bitácora append-only en `DB_AUDIT_<AAAA>.audit_log` (sin contenido de registros). |
| `router.ts` | Contrato HTTP/JSON (`health`, `sync`, `mutate`, `admin.diagnostico`) con errores tipados. |
| `schema.ts`, `a1.ts`, `cache.ts`, `base64url.ts`, `errors.ts`, `types.ts` | Utilidades e interfaces. |
| `gas_adapters.ts`, `gas_app.ts` | **Únicos** archivos que tocan globales de Apps Script. |

El motor recibe interfaces (`SheetsApi`, `CacheStore`, `LockProvider`, `PropertyStore`, `Clock`), así que la misma lógica corre en Apps Script y en el simulador local de `tests/unit/simulator/`.

Cada backend separa su configuración (`src/service.ts`: libros, política y acciones) del punto de entrada de Apps Script (`src/main.ts`), así las pruebas E2E levantan exactamente la misma configuración sobre el simulador.

## Comandos

```bash
npm install          # dependencias de desarrollo (Vitest, esbuild, TypeScript)
npm test             # suite Vitest con el simulador local
npm run typecheck    # tipos (raíz + backends sin APIs de Node)
npm run build:gas    # genera backends/<api>/dist/{Code.js,appsscript.json}
npm run check        # todo lo anterior
```

## Despliegue con clasp (`@google/clasp` instalado como dependencia de desarrollo)

Los 3 proyectos Apps Script **pertenecen a la cuenta institucional `@andaliensur.cl`** y están compartidos como editor con la cuenta de desarrollo con la que se usa `clasp`. Así:

- `clasp` (cuenta de desarrollo) solo **sube código** (`push`).
- Desde la cuenta institucional, en el editor de Apps Script, se configuran las propiedades, se ejecuta `bootstrapSpreadsheets` y se **publica** la aplicación web. Con `executeAs: USER_DEPLOYING` los libros y la ejecución quedan en la cuenta institucional, nunca en una cuenta personal.

Cada `backends/<api>/.clasp.json` guarda su `scriptId` con `"rootDir": "dist"` y **no se versiona** (`.gitignore`). En otro equipo: `npx clasp login` y crear el `.clasp.json` de cada `backends/<api>/` con el `scriptId` del proyecto (Configuración del proyecto → IDs).

1. Subir el código: `npm run push:gas` (corre `check` y luego `clasp push -f` en los 3 proyectos).
2. En cada proyecto, **Configuración del proyecto → Propiedades del script**:
   - `JWT_SECRET`: el mismo valor aleatorio (≥ 32 caracteres) en los 3 backends. Generarlo en el Mac con `openssl rand -base64 48 | pbcopy` y pegarlo; nunca guardarlo en el repo ni en chats.
   - `ACTIVE_YEAR`: año escolar activo. Conviene fijarla en los 3 proyectos; el cierre de año la actualiza. Sin ella se usa el último año, no posterior al actual en Chile, cuyos libros existan.
   - `HEADLESS_FOLDER_ID` (opcional): carpeta restringida de Drive donde quedan los libros.
   - `BACKUP_FOLDER_ID`: carpeta restringida de Drive para los respaldos diarios (los 3 backends). `BACKUP_RETENTION_DAYS` (opcional, 30).
   - Solo en `api-core`:
     - `GOOGLE_CLIENT_ID`: ID de cliente OAuth «Aplicación web» del proyecto de Google Cloud del colegio (lo usa el frontend con Google Identity Services y el backend para validar la audiencia).
     - `BOOTSTRAP_ADMIN_EMAIL`: correo institucional del primer administrador. Se crea en su primer ingreso y deja de tener efecto cuando existe un admin activo.
     - `ALLOWED_DOMAIN` (opcional): por defecto `andaliensur.cl`.
   - En `api-libro` y `api-material`: `GROQ_KEYS` (claves Groq separadas por coma) y `GROQ_MODEL` (opcional). En `api-libro`, `ALLOWED_DOMAIN` también limita `mail.send`.
   - Solo en `api-libro`: `LIBRO_EVIDENCIAS_FOLDER_ID` (carpeta restringida de evidencias).
   - Solo en `api-material`: `MATERIAL_ENTRADA_FOLDER_ID` (subidas pendientes de revisión), `MATERIAL_BANCO_FOLDER_ID`, `MATERIAL_ARCHIVO_FOLDER_ID` y `MATERIAL_CUARENTENA_FOLDER_ID` (restringida: solo administración).
3. Con la cuenta institucional, ejecutar `bootstrapSpreadsheets` desde el editor de Apps Script en `api-core`, `api-libro` y `api-material` (la primera vez Google pide autorizar Sheets, Drive y solicitudes externas). Cada uno crea sus libros y guarda los IDs en sus propiedades (`DB_CORE_ID`, `DB_LIBRO_<AAAA>_ID`, ...).
4. Copiar la propiedad `DB_AUDIT_<AAAA>_ID` creada por `api-core` a `api-libro` y `api-material` para que también escriban la bitácora.
5. En cada proyecto, ejecutar `instalarTriggers` una vez: deja la `tareaDiaria` a las 03:00 (respaldo en Drive; en `api-core` además alerta de cuota por correo a los admins).
6. Publicar como aplicación web **desde la cuenta institucional** (Implementar → Nueva implementación → Aplicación web; ejecutar como «Yo», acceso «Cualquier usuario»): la autorización la hace el JWT.

**Después de cada `push`:** las aplicaciones web publicadas siguen sirviendo la versión anterior hasta que, desde la cuenta institucional, se actualice cada implementación (Implementar → Gestionar implementaciones → lápiz → Versión: «Nueva versión» → Implementar). La URL `/exec` no cambia. No actualizar implementaciones con `clasp` desde la cuenta de desarrollo: la aplicación pasaría a ejecutarse con esa cuenta.

**Verificar el despliegue:** en el editor de `api-core`, ejecutar `emitirTokenPrueba` (token de administrador que vence en 10 minutos, visible solo en el registro de ejecución) y llamar a cada backend con `{"action":"admin.diagnostico","token":"..."}`. Si los 3 responden `ok`, comparten el mismo `JWT_SECRET`; `audit: true` confirma que la bitácora está configurada.

Permisos (`oauthScopes`): `spreadsheets`, `drive` y `script.external_request` (la descarga de archivos usa el endpoint REST de Drive API v3 con el token del propio script).

> Cada backend aplica su política RBAC: `api-core/src/policy.ts` (por tabla), `api-libro/src/policy.ts` (por curso y confidencialidad) y `api-material/src/policy.ts` (banco, planificaciones y cuarentena PII).

## Cierre de año

Se hace en la plataforma, en **Mantenimiento → Año, respaldo y plataforma**, desde diciembre. Los 3 backends deben tener publicada la misma versión.

1. **Antes:** presionar «Revisar de nuevo». Cada servicio debe responder, sin avisos de `BACKUP_FOLDER_ID` ni de `ACTIVE_YEAR` sin fijar. Avisar que nadie registre mientras dura.
2. **«Cerrar año AAAA»** y escribir `CERRAR AAAA`. Se cierra API_LIBRO, luego API_MATERIAL y al final API_CORE, que es el año que ve la plataforma.
3. **Bitácora:** copiar en Apps Script el valor de `DB_AUDIT_<AAAA+1>_ID` de `api-core` a `api-libro` y `api-material`, antes del 1 de enero. No hay que publicar. «Revisar de nuevo» debe mostrarla «configurada». Mientras falte, la bitácora sigue en la del año anterior.
4. **Recargar** la plataforma. Todas las personas deben salir y volver a ingresar.
5. **Paso de curso:** en la misma pantalla, cuando estén las decisiones. Se puede hacer por cursos y en días distintos.

**Si se corta:** volver a la pantalla y presionar «Completar cierre de AAAA» (o «Reanudar»). Se hace solo lo que falta. Si un servicio aparece «cerrándose ahora», esperar hasta 7 minutos y volver a revisar.

**Volver atrás (último recurso, el mismo día):** con la cuenta institucional, ejecutar `reabrirAnio` desde el editor de Apps Script en los 3 proyectos. Reabre el año cerrado y vuelve `ACTIVE_YEAR` atrás; no borra nada, y los libros nuevos se reutilizan al cerrar otra vez. Se niega, sin cambiar nada, si ya hay registros en el año nuevo o estudiantes con el paso de curso hecho. No editar `_meta` a mano: su caché dura 6 horas y el cambio no se aplicaría.
