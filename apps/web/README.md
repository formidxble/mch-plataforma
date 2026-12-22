# Frontend unificado (`apps/web`)

Vite + TypeScript + React. Un solo portal con ingreso Google `@andaliensur.cl` que habla con los 3 Web Apps
(`API_CORE`, `API_LIBRO`, `API_MATERIAL`) usando el contrato de `docs/03`.

## Estructura

| Ruta | Contenido |
| --- | --- |
| `src/lib/api.ts` | Cliente HTTP único (`POST text/plain`, errores tipados, `AUTH_*` cierra la sesión). |
| `src/lib/sync.ts` | Sincronización incremental: caché `IndexedDB`, `sync({ sinceRev })` con un `rev` por tabla, `mutate` con `expectedRev` y resincronización ante `409`. |
| `src/lib/session.ts` | JWT solo en `sessionStorage`, cierre por 20 min de inactividad (aviso 60 s antes) y renovación antes de expirar. |
| `src/lib/eventForm.ts` | Formulario único declarativo desde `schemas/event-catalog.json`. |
| `src/lib/nav.ts` | Navegación y búsqueda rápida (`Ctrl+K`) por permisos (el servidor vuelve a validar todo). |
| `src/lib/csv.ts`, `src/lib/anonymize.ts` | Cargas masivas leídas en el navegador; anonimización previa a la IA. |
| `src/modules/gestion` | Mi día, Semana (imprimible), Permisos y licencias (material por bloque + `leave.resolve`), Coberturas, Espacios y PME. |
| `src/modules/libro` *(lazy)* | Cursos, ficha de curso (paneo, reuniones con PIN, acuerdos, asistencia, documentos/DIA), ficha de estudiante (línea de tiempo, registro único, acuerdos, asistencia, notas, planes, documentos, años anteriores) y bandeja de acuerdos. |
| `src/modules/material` *(lazy)* | Banco (búsqueda, descarga, aportes, revisión UTP, archivo y cuarentena) y planificador de unidades y clases (con sugerencia IA opcional). |
| `src/modules/admin` *(lazy)* | Usuarios y permisos, cargas masivas, bitácora y sistema (diagnóstico, cuota, respaldos, cierre de año). |

## Desarrollo

```bash
cp apps/web/.env.example apps/web/.env.local   # URLs /exec de los 3 Web Apps (archivo ignorado por Git)
npm run dev:web
```

El origen local (`http://localhost:5173`) debe estar en los «Orígenes autorizados de JavaScript» del cliente OAuth
para que funcione el botón de Google.

## Publicación (GitHub Pages)

`.github/workflows/pages.yml` construye y publica en cada cambio de `main`. Requiere:

1. Variables del repositorio (Settings → Secrets and variables → Actions → Variables): `VITE_API_CORE_URL`,
   `VITE_API_LIBRO_URL`, `VITE_API_MATERIAL_URL`.
2. Settings → Pages → Source: «GitHub Actions».
3. En el cliente OAuth del proyecto de Google Cloud del colegio, agregar el origen publicado
   (`https://<usuario>.github.io` o el dominio propio) a «Orígenes autorizados de JavaScript».
4. Dominio propio (`plataforma.colegiomarinadechile.cl`): registro `CNAME` hacia `<usuario>.github.io` y luego
   Settings → Pages → Custom domain (con «Enforce HTTPS»).

## Seguridad

- CSP estricta en `index.html` (solo scripts propios y de Google Identity Services).
- Sin `dangerouslySetInnerHTML`, `eval` ni `localStorage` (lo verifica `tests/unit/repo_hygiene.test.ts`).
- Enlaces ingresados por usuarios: solo `http(s)` (`safeUrl`).
- `logout` borra token, `sessionStorage` e `IndexedDB`.
