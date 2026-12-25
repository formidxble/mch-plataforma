# 06 · Mapa de Migración y Poda (*Clean-Room*)

Este documento resume qué capacidades reales de las plataformas anteriores del colegio se consolidan en `mch-plataforma`, cómo se transforman al modelo headless y qué *bloat* se descarta definitivamente.

> **Regla de construcción limpia:** este proyecto se programa desde cero en `mch-plataforma`. No se copian archivos, código ni autorías de plataformas previas; únicamente se migran los **datos institucionales propios del colegio** hacia los nuevos libros headless mediante scripts de ingesta idempotentes.

---

## 1. Mapa de consolidación de las 3 fuentes

### A. Desde **Gestión** (`mch-gestion` / ex SIG-UTP) → **`API_CORE`**
| Capacidad | Destino en `mch-plataforma` | Mejora clave en formato Headless |
| --- | --- | --- |
| Funcionarios, cursos, espacios, horarios y matriz fija | `DB_CORE` + `DB_GESTION_<AAAA>` | Fuente única para toda la plataforma. Se elimina `completarManuales_()` y `cambioExterno_()`. |
| Calendario (Año, Mes, Semana lectiva, Hoy) y PDF semanal carta | Módulo Gestión (`API_CORE`) | Delta sync + caché local; sin re-descargar la hoja completa cada 20 min. |
| Ausencias, licencias, coberturas por prioridad y parte diario 08:00 | Módulo Gestión (`API_CORE`) | Mantiene las reglas de prioridad PIE/Convivencia/Docentes y reemplazos por período completo. |
| Vista docente (Mi día, Mi semana, Pedir espacio, Permisos con material) | Shell unificado (perfil `docente`) | Integrado con el mismo login y navegación de Libro y Material. |
| Planeación PME (Proyectos y Carta Gantt) | Módulo Gestión / Planificación | Acceso restringido a equipo directivo/UTP (`core.pme_view`). |
| Publicación de eventos a `colegiomarinadechile.cl` (`web = SI`) | Endpoint público `public.webFeed` en `API_CORE` | Cacheado en `CacheService`, 0 PII, sin scripts manuales. |
| Modo revisión de datos (integridad) | Panel Admin (`API_CORE`, lazy-load) | Validación server-side al escribir evita la mayoría de inconsistencias de origen. |

### B. Desde **Trayectoria** → **`API_LIBRO`** + **`API_CORE`** (poda fuerte de *bloat*)
| Bloque original | Decisión | Cómo queda en `mch-plataforma` |
| --- | --- | --- |
| Intervenciones, protocolos, observaciones, enfermería, Seguro ISL, suspensiones | **Unificar en `student_events`** | 1 sola tabla + 1 formulario guiado por `area + kind + flags` (reemplaza >15 módulos). |
| Reuniones lineales, consejo de promoción (D.67), riesgos y Ficha de Traspaso (antes 14 archivos) | **Unificar en `course_events` + Paneo continuo** | 1 línea de tiempo por curso + muro de comentarios continuos todo el año + exportación de cierre/traspaso al final del año. |
| Acuerdos + Agenda/Calendario de entrevistas | **Simplificar en `agreements`** | Acuerdos con fecha (`due_date`) tanto de estudiantes como de cursos, con bandeja de pendientes y avisos. |
| Asistencia diaria/mensual + certificados médicos | **Conservar limpio en `attendance` + `evidences`** | 1 fila por estudiante/mes; certificados vinculados por `evidence_id`. |
| Notas del estudiante | **Cargar desde plataforma (Admin)** | Tabla `grades` cargada desde el módulo Admin/Planificación; visible en ficha y alertas. |
| Planes de curso, individuales y PIE | **Unificar en `plans`** | 1 editor limpio con `scope_type` (`student`\|`course`) y `area`. |
| Resultados DIA, Condiciones, Dominio Lector, Pre-básica | **Reemplazar por Visor Simple** | Pestaña que muestra PDF de Drive o enlace/embed a Google Sites (`evidences`), sin parsers complejos hasta sistematizarlo. |
| Cargas masivas (SIGE, notas, funcionarios), cierre de año, respaldos, auditoría, espacio Drive | **Mover a Admin/Planificación (lazy-load)** | Solo se descarga y muestra a administradores (`API_CORE`). |
| Fotos de estudiantes | **Optimizar** | Almacenadas en Drive (`foto_drive_id`); **0 base64 dentro de Sheets**. |

### C. Desde **Banco de Material** (`mch-material`) → **`API_MATERIAL`**
| Capacidad | Destino en `mch-plataforma` | Mejora clave en formato Headless |
| --- | --- | --- |
| Catálogo de recursos en Drive (`archivos/`), buscador, cesta de clase, cobertura OA | Módulo Material (`API_MATERIAL`) | Metadatos en `DB_MATERIAL.materials` + binarios intactos en Google Drive. |
| Bases MINEDUC, Estándares SIMCE y Trayectorias SIMCE | Módulo Material (JSON estático + `DB_MATERIAL`) | Catálogo curricular puro versionado en GitHub sin sobrecargar Apps Script. |
| Reubicación / archivo / cuarentena PII en Drive | `files.relocate` en `API_MATERIAL` | **Asegurado con JWT + RBAC** (antes `doPost` abierto) y escritura atómica con Sheets v4 + Drive v3. |
| **Nuevo:** Planificación de unidades y clases | `DB_MATERIAL.unit_plannings` | Conectado a `DB_GESTION_<AAAA>.school_weeks`, OAs MINEDUC, Estándares SIMCE y recursos del Banco. |

---

## 2. Lista explícita de *Bloat* que NO se traspasa

> **Actualización (25-12-2026):** el colegio pidió conservar todas las funciones del Libro anterior, reescritas desde cero. Lo vigente está en [`09-libro-completo.md`](./09-libro-completo.md); de esta lista siguen fuera el OCR, el editor de Word y la lectura de formatos de Excel.

Queda **eliminado de raíz** en `mch-plataforma`:
1. **Sincronización bidireccional contra planilla humana de Fichas de Matrícula** (la matrícula vive integrada en `DB_CORE.students`).
2. **Parser de negritas y color rojo en Excel de asistencia** y conciliadores de múltiples fuentes de asistencia.
3. **Conteos/planillas de entrevistas anteriores en papel** y **OCR de fichas de entrevista o actas escaneadas** (los profesores registran directamente en la plataforma; si existe un PDF firmado, se sube como respaldo simple a `evidences`).
4. **Editor de documentos Word embebido con versionado** y manipulador de plantillas `.docx` en cliente (para edición colaborativa se usa Google Docs / Drive).
5. **Generador de presentaciones PowerPoint (`.pptx`) en cliente.**
6. **Cualquier código de migración desde Firebase** y herramientas con credenciales antiguas.
7. **Detección de ediciones manuales en Google Sheets** (`cambioExterno_`, `completarManuales_`).
8. **Respaldos duplicados de scripts sueltos y monkey-patching global sobre `window.app`.**

---

## 3. Estrategia de migración de datos (sin corte de servicio)

1. **Extracción controlada (local, fuera de Git):** exportar snapshots limpios de:
   - Base actual de Gestión (funcionarios, cursos, espacios, horarios, matriz, calendario, PME).
   - Base actual de Trayectoria (estudiantes, historial de cursos, eventos vigentes, planes, referencias `drive_id` de respaldos, años cerrados).
   - Catálogo sanitizado de `mch-material` (`materiales`, vínculos OA/SIMCE).
2. **Transformación idempotente (script local/admin):**
   - Unificar identidad de `users` por correo `@andaliensur.cl` y de `students` por `rut_norm` (conservando `rutes_anteriores`).
   - Mapear intervenciones/observaciones/enfermería/suspensiones vigentes → `DB_LIBRO_<AAAA>.student_events`.
   - Mapear reuniones y traspasos vigentes → `DB_LIBRO_<AAAA>.course_events`.
   - Extraer acuerdos activos → `DB_LIBRO_<AAAA>.agreements`.
   - Conservar intactos todos los `drive_id` existentes (no se mueven ni duplican archivos binarios en Drive).
3. **Verificación previa al corte:** conteo cruzado por curso y estudiante, pruebas de permisos por rol (docente, PIE, convivencia, asistente, admin) y período de marcha blanca antes de redirigir `plataforma.colegiomarinadechile.cl`.
