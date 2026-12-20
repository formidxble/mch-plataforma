# Backends Apps Script (`backends/`)

Tres proyectos `clasp` independientes (`api-core`, `api-libro`, `api-material`) que comparten el núcleo `shared/`, escrito en TypeScript y empaquetado con esbuild en un único `dist/Code.js` por backend.

## Núcleo compartido (`shared/`)

| Archivo | Responsabilidad |
| --- | --- |
| `sheets_engine.ts` | Motor headless: `sync(sinceRev)` y `mutate(ops)` sobre Sheets API v4 (`batchGet`, `batchUpdate` RAW, `append` RAW), `rev` monotónico, `expectedRev` → `CONFLICT`, soft-delete `deleted_at`, chunking de payload y caché de `_meta` + índices `id → fila` en `CacheService`. |
| `jwt_auth.ts` | Firma y verificación JWT HS256 (algoritmo fijo, comparación en tiempo constante, `exp` ≤ 6 h, emisor, revocación por `sessionVer`) y RBAC básico (`hasPerm`, `canAccessCourse`). |
| `bootstrap.ts` | `bootstrapSpreadsheets()`: crea o repara los libros del servicio desde `schemas/headless-tables.json`. |
| `audit.ts` | Bitácora append-only en `DB_AUDIT_<AAAA>.audit_log` (sin contenido de registros). |
| `router.ts` | Contrato HTTP/JSON (`health`, `sync`, `mutate`) con errores tipados. |
| `schema.ts`, `a1.ts`, `cache.ts`, `base64url.ts`, `errors.ts`, `types.ts` | Utilidades e interfaces. |
| `gas_adapters.ts`, `gas_app.ts` | **Únicos** archivos que tocan globales de Apps Script. |

El motor recibe interfaces (`SheetsApi`, `CacheStore`, `LockProvider`, `PropertyStore`, `Clock`), así que la misma lógica corre en Apps Script y en el simulador local de `tests/unit/simulator/`.

## Comandos

```bash
npm install          # dependencias de desarrollo (Vitest, esbuild, TypeScript)
npm test             # suite Vitest con el simulador local
npm run typecheck    # tipos (raíz + backends sin APIs de Node)
npm run build:gas    # genera backends/<api>/dist/{Code.js,appsscript.json}
npm run check        # todo lo anterior
```

## Despliegue con clasp (manual, fuera de Git)

1. En cada `backends/<api>/` crear un `.clasp.json` local (está en `.gitignore`) con `"rootDir": "dist"` y el `scriptId` del proyecto:
   ```json
   { "scriptId": "<ID del proyecto Apps Script>", "rootDir": "dist" }
   ```
2. `npm run build:gas` y luego `clasp push` desde `backends/<api>/`.
3. En **Configuración del proyecto → Propiedades del script** definir:
   - `JWT_SECRET`: el mismo valor aleatorio (≥ 32 caracteres) en los 3 backends.
   - `ACTIVE_YEAR` (opcional): año escolar activo; por defecto, el año actual en Chile.
   - `HEADLESS_FOLDER_ID` (opcional): carpeta restringida de Drive donde quedan los libros.
4. Ejecutar `bootstrapSpreadsheets` desde el editor de Apps Script en `api-core`, `api-libro` y `api-material`. Cada uno crea sus libros y guarda los IDs en sus propiedades (`DB_CORE_ID`, `DB_LIBRO_<AAAA>_ID`, ...).
5. Copiar la propiedad `DB_AUDIT_<AAAA>_ID` creada por `api-core` a `api-libro` y `api-material` para que también escriban la bitácora.
6. Publicar como aplicación web (ejecutar como el propietario, acceso para cualquiera: la autorización la hace el JWT).

> En Fase 0, `sync` y `mutate` solo aceptan usuarios `admin` (o con `core.admin`). Cada servicio reemplazará esta política al implementar su RBAC por tabla, curso y confidencialidad (Fases 1–3).
