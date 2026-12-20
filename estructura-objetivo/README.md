# Estructura objetivo del monorepo (`mch-plataforma`)

Al iniciar la construcción del código en un nuevo entorno de trabajo, el repositorio debe seguir esta estructura limpia para mantener separados el frontend estático, el motor headless compartido y los tres despliegues de Apps Script (`clasp`):

```text
mch-plataforma/
├── README.md
├── AGENTS.md
├── CLAUDE.md
├── .gitignore
├── docs/                          # Arquitectura, esquemas, contrato API, RBAC, migración y roadmap
├── schemas/                       # Definiciones JSON compartidas por frontend y backends
│   ├── headless-tables.json       # Libros, pestañas y columnas índice de Sheets API v4
│   └── event-catalog.json         # Áreas, tipos y flags de student_events y course_events
├── apps/
│   └── web/                       # Frontend unificado (Vite + TypeScript + React → GitHub Pages)
│       ├── public/
│       │   └── curriculum/        # Catálogos públicos MINEDUC + Estándares/Trayectorias SIMCE (0 PII)
│       └── src/
│           ├── core/              # Auth Google, cliente HTTP/JWT, IndexedDB delta-sync, RBAC UI
│           ├── shell/             # Layout, navegación por rol, Ctrl+K, inactividad 20 min
│           ├── modules/
│           │   ├── gestion/       # Hoy, Semana, Calendario, Horarios, Espacios, Licencias, PME, Vista Docente
│           │   ├── libro/         # Estudiantes, Formulario único de eventos, Cursos/Paneo, Acuerdos, Asistencia, Notas, Planes, Visor DIA
│           │   ├── material/      # Banco de Material, Cobertura OA, Trayectorias SIMCE, Planificador de Unidades y Clases
│           │   └── admin/         # Lazy-loaded SOLO para admin: Usuarios/RBAC, Cargas masivas, Cierre de año, Bitácora, Respaldos
│           └── shared/            # Componentes UI, exportador PDF, formateadores
├── backends/
│   ├── shared/                    # Núcleo Apps Script compartido (copiado/compilado en cada backend)
│   │   ├── sheets_engine.ts       # Sheets API v4: batchGet, batchUpdate (RAW), rev, expectedRev, tombstones, CacheService
│   │   ├── drive_v3.ts            # Drive API v3: upload, get, relocate, quota
│   │   ├── jwt_auth.ts            # Firma/verificación HS256 y enforcement RBAC
│   │   ├── audit.ts               # Append-only hacia DB_AUDIT_<AAAA>
│   │   └── router.ts              # Entrada doPost/doGet y errores tipados
│   ├── api-core/                  # Proyecto clasp #1: Gestión y Mantenimiento (DB_CORE + DB_GESTION + DB_AUDIT)
│   │   ├── appsscript.json        # Scopes mínimos + servicios avanzados Sheets v4 y Drive v3
│   │   └── src/
│   ├── api-libro/                 # Proyecto clasp #2: Cursos y Estudiantes (DB_LIBRO_<AAAA>)
│   │   ├── appsscript.json
│   │   └── src/
│   └── api-material/              # Proyecto clasp #3: Banco de Material y Planificación (DB_MATERIAL)
│       ├── appsscript.json
│       └── src/
├── scripts/
│   └── build-gas.mjs              # esbuild: empaqueta cada backend en dist/Code.js (rootDir de clasp)
└── tests/
    ├── unit/                      # Vitest: motor headless simulado, conflictos 409, delta sync, RBAC, coberturas
    │   └── simulator/             # Simulador local de Sheets v4, CacheService, LockService y PropertiesService
    └── e2e/                       # Playwright: flujos completos escritorio + móvil (390 px)
```

> **Recordatorio:** `.clasp.json`, `.env`, respaldos y cualquier planilla con datos reales del colegio **nunca** se suben al repositorio (bloqueados en `.gitignore`).
