# 01 · Arquitectura Headless y Concurrencia (`API_CORE`, `API_LIBRO`, `API_MATERIAL`)

## 1. Visión general

`mch-plataforma` reemplaza tres sistemas aislados (Gestión, Trayectoria y Banco de Material) con una arquitectura de **Frontend único + Backends Apps Script federados + Google Sheets Headless**:

```text
                    ┌──────────────────────────────────────────────────┐
                    │   Frontend Unificado (GitHub Pages / PWA)        │
                    │   plataforma.colegiomarinadechile.cl             │
                    │   • Shell + Auth Google (@andaliensur.cl)        │
                    │   • Módulo Gestión (Hoy, Semana, Horarios, PME)  │
                    │   • Módulo Libro (Estudiantes, Cursos, Acuerdos) │
                    │   • Módulo Material (Banco, SIMCE, Planif.)      │
                    │   • Módulo Admin/Import (lazy-load solo admin)   │
                    └───────┬──────────────────┬──────────────────┬────┘
                            │ JWT HMAC-SHA256  │ JWT HMAC-SHA256  │ JWT HMAC-SHA256
                            ▼                  ▼                  ▼
             ┌─────────────────────┐  ┌──────────────────┐  ┌────────────────────┐
             │      API_CORE       │  │    API_LIBRO     │  │    API_MATERIAL    │
             │ Gestión y Mantenim. │  │ Cursos y Estud.  │  │ Material y Planif. │
             │ Lock + Cache propios│  │ Lock + Cache pr. │  │ Lock + Cache pr.   │
             └──────────┬──────────┘  └────────┬─────────┘  └─────────┬──────────┘
                        │                      │                      │
           ┌────────────┴────────────┐         ▼                      ▼
           ▼                         ▼   ┌──────────────────┐  ┌─────────────────┐
  ┌─────────────────┐   ┌─────────────────┐ │ DB_LIBRO_2026    │  │ DB_MATERIAL     │
  │ DB_CORE         │   │ DB_GESTION_2026 │ │ (sharding anual) │  │ + Drive archivos│
  │ (maestros únicos│   │ (calend., aus., │ └──────────────────┘  └─────────────────┘
  │  + RBAC + alum.)│   │  horarios, PME) │
  └────────┬────────┘   └─────────────────┘
           │
           ▼
  ┌─────────────────┐     ┌────────────────────────────────────────┐
  │ DB_AUDIT_2026   │     │ Sitio público colegiomarinadechile.cl  │
  │ (append-only)   │     │ ◄── endpoint público sin PII (web=SI)  │
  └─────────────────┘     └────────────────────────────────────────┘
```

---

## 2. Por qué "Planillas Headless + Apps Script Avanzado"

Las versiones anteriores de los sistemas del colegio sufrían cinco problemas estructurales derivados de usar Google Sheets como planillas legibles y editables por personas:

1. **Lentitud de `SpreadsheetApp`:** lecturas pestaña por pestaña (`getDataRange().getValues()`), escrituras fila por fila dentro de `LockService`, `deleteRow()` desplazando miles de filas y formateo visual (`setNumberFormat('@')`, colores, congelación de encabezados).
2. **Complejidad accidental por ediciones humanas:** código dedicado a detectar cambios manuales en la hoja (`cambioExterno_`), corregir formatos de fecha escritos a mano, o parsear negritas/color rojo en texto libre de Excel.
3. **Descargas completas repetitivas (`getAll`):** traer todas las colecciones —incluidos años archivados y miniaturas en base64— al abrir la app y cada pocos minutos.
4. **Riesgo de exposición y corrupción de datos (Ley N° 21.719):** abrir las planillas directamente permitía ver registros confidenciales fuera de la bitácora o romper un JSON al ordenar una columna.
5. **Duplicación de nóminas y sincronizaciones frágiles:** mantener sincronizada la nómina de funcionarios y estudiantes entre Gestión, Trayectoria y Fichas de Matrícula.

### El cambio de paradigma Headless

En `mch-plataforma`:
- **Ningún humano abre jamás los libros de Google Sheets.** Son almacenamientos tabulares invisibles, propiedad de cuentas técnicas institucionales en una unidad/carpeta restringida de Google Drive.
- **Sin UI ni formato:** 0 fórmulas, 0 colores, 0 filas congeladas, 0 celdas combinadas, 0 columnas vacías extra.
- **Sheets API v4 (`Sheets`) como único motor de E/S:**
  - `Sheets.Spreadsheets.Values.batchGet`: lee múltiples pestañas en **1 sola llamada HTTP** (10× a 25× más rápido que `SpreadsheetApp`).
  - `Sheets.Spreadsheets.Values.batchUpdate` con `valueInputOption: 'RAW'`: escribe N filas dispersas en **1 llamada atómica**, sin auto-parseo de fechas/fórmulas y sin truco del apóstrofo `'`.
  - `Sheets.Spreadsheets.Values.append` (`RAW`): inserción pura al final para bitácora y altas nuevas.
- **Drive API v3 (`Drive`) como único motor de archivos:** subidas/descargas binarias, reubicación en `mch-material/archivos/`, consultas rápidas de carpeta y cuota real (`Drive.About.get`).
- **Vistas humanas bajo demanda:** si Dirección, UTP o SLEP requieren un Excel/PDF/Sheets, el sistema genera una **exportación desechable de solo lectura**; jamás se edita la base original en Sheets.

---

## 3. Estrategia de concurrencia y límites de Google Apps Script

Google Apps Script impone límites duros que esta arquitectura resuelve desde el diseño:

| Límite de Google | Mitigación en `mch-plataforma` |
| --- | --- |
| **~30 ejecuciones simultáneas por cuenta propietaria** | Separación en 3 Web Apps (`API_CORE`, `API_LIBRO`, `API_MATERIAL`). Pueden desplegarse bajo 3 cuentas técnicas `@andaliensur.cl` (triplicando el techo a ~90 simultáneas y 3× cuotas de Drive/Mail/UrlFetch) o partir en 1 cuenta manteniendo locks y cachés separados y migrar a 3 cuentas sin cambiar el frontend. |
| **Contención en `LockService.getScriptLock()`** | Lecturas (`sync`, `bootstrap`, consultas) **nunca toman lock**. Escrituras usan `Sheets.Values.batchUpdate` (duran milisegundos) y operaciones lentas (Drive, Groq IA, MailApp) se ejecutan **fuera del lock**. |
| **10 millones de celdas por libro** | **Sharding por dominio y por año escolar:** `DB_CORE` (maestros), `DB_GESTION_<AAAA>`, `DB_LIBRO_<AAAA>`, `DB_AUDIT_<AAAA>`, `DB_MATERIAL`. Al cerrar un año, los libros anuales se congelan en solo lectura y el año nuevo parte vacío. |
| **50.000 caracteres por celda** | Chunking automático de payloads mayores a 45.000 chars en columnas contiguas y prohibición estricta de base64/imágenes en Sheets (todo binario vive en Drive). |
| **`CacheService` (100 KB/clave, 6 h TTL)** | Se cachean `globalRev`, `bootstrap`, `variables`, índices `id -> rowNumber` (fragmentados si superan 80 KB) y catálogos de lectura frecuente. |
| **Latencia en frío de Apps Script (~0.8–1.5 s)** | **Delta Sync (`sync(sinceRev)`) + `IndexedDB` local:** al abrir la app se pinta desde caché local inmediata y se pide solo el delta; si `sinceRev === globalRev`, el servidor responde `{ unchanged: true }` desde `CacheService` sin tocar Sheets. |

---

## 4. Autenticación federada sin dependencias circulares (JWT HMAC-SHA256)

Para evitar que `API_LIBRO` y `API_MATERIAL` tengan que llamar a `API_CORE` en cada petición:

1. El usuario inicia sesión con **Google Identity Services (`@andaliensur.cl`)** contra `API_CORE` (`auth.loginGoogle`).
2. `API_CORE` valida el `id_token` con Google, verifica el correo en `DB_CORE.users`, registra el acceso en `DB_AUDIT` y emite un **JWT de sesión (HS256)** firmado con una clave simétrica `JWT_SECRET` compartida únicamente en `PropertiesService` de los 3 backends.
3. El payload del JWT incluye: `sub` (userId), `email`, `role`, `perms[]`, `courses[]`, `replacesUserId`, `sessionVer`, `iat`, `exp` (6 horas, renovable con `auth.refresh`).
4. `API_LIBRO` y `API_MATERIAL` verifican la firma HMAC-SHA256 y la expiración localmente en <5 ms. Si un administrador cambia el correo, permisos o desactiva un usuario, incrementa `users_rev` / revoca el `sessionVer` (verificado vía `CacheService` o TTL corto).

---

## 5. Integración con el sitio web público (`mch-web`)

El sitio público Astro (`colegiomarinadechile.cl`) permanece en su repositorio independiente y consume un único endpoint público `GET ?action=public.webFeed` en `API_CORE`:
- Cacheado en `CacheService` (TTL 15–30 min).
- Expone exclusivamente eventos de `DB_GESTION_<AAAA>.calendar_events` marcados con `web = true` y `deleted_at = ""`.
- Solo devuelve campos públicos sanitizados (`id`, `date`, `time`, `title`, `section`, `public_detail`) — **cero datos de funcionarios, estudiantes ni notas internas**.

---

## 6. Triggers headless programados (mantenimiento automático)

Cada backend configura triggers temporizados en Apps Script (independientes de que haya usuarios conectados):
- **Diario (03:00 America/Santiago):**
  - Respaldo automático comprimido (JSON/NDJSON) de los libros activos hacia la carpeta de respaldos en Drive con retención rotativa (ej. últimos 30 días + cierres anuales).
  - Medición de cuota de Drive (`Drive.About.get`) con alerta por correo a administradores si supera el umbral configurado (ej. 80%) y bloqueo automático de subidas binarias al llegar al umbral crítico (ej. 95%).
- **Semanal (domingo 04:00):**
  - Compactación de *tombstones* antiguos (filas con `deleted_at` > 90 días movidas a archivo histórico y compactación de filas vacías).
  - Envío opcional de resumen semanal de acuerdos vencidos/próximos por correo.
