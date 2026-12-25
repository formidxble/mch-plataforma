# 02 · Esquema de Datos Headless

Este documento define todos los libros de Google Sheets headless y sus pestañas. La definición *machine-readable* equivalente vive en [`schemas/headless-tables.json`](../schemas/headless-tables.json).

---

## 1. Convención universal de columnas headless

Toda tabla de negocio en los libros headless comparte la misma estructura física:

1. **Columnas índice planas al inicio:** permiten filtrar por `rev`, curso, estudiante, fecha, área o confidencialidad **sin deserializar `payload_json`** y sin depender de encabezados visuales.
2. **Control de concurrencia y sincronización:**
   - `id`: identificador estable inmutable (UUID v4 o clave compuesta determinista según tabla).
   - `rev`: entero monotónico por libro (incrementado en cada mutación). Es la base de `sync(sinceRev)` y del control optimista `expectedRev`.
   - `updated_at`: timestamp UTC en milisegundos (`Date.now()`).
   - `updated_by`: `user_id` del último autor (o `'system'` para jobs).
   - `deleted_at`: vacío (`""`) si el registro está activo; timestamp UTC en ms si fue eliminado (*soft-delete / tombstone*). **Nunca se usa `deleteRow()` en operación normal.**
   - `schema_v`: versión entera del esquema del registro (parte en `1`) para migraciones progresivas sin downtime.
3. **Payload JSON (`payload_0`, `payload_1`, ...):**
   - Objeto JSON minificado con los campos detallados del registro.
   - Si excede 45.000 caracteres, el motor lo divide automáticamente en `payload_1`, `payload_2`, etc. Cada tabla tiene `engine.payloadColumns` columnas de payload (hoy 4 → máx. 180.000 caracteres por registro); un registro mayor se rechaza con `VALIDATION_ERROR`.
   - **Prohibido:** guardar imágenes/archivos en base64 dentro del payload. Todo archivo se almacena en Google Drive y se referencia por `drive_id`.
4. **Estructura física (implementada en `backends/shared/sheets_engine.ts`):**
   - Fila 1 = encabezado con los nombres de columna del esquema (lo escribe `bootstrapSpreadsheets()`); datos desde la fila 2, una fila por registro. Si el encabezado no coincide con el esquema, el motor se detiene en vez de leer columnas corridas.
   - `_meta` (clave/valor) contiene `global_rev`, `table_rev:<tabla>` (último `rev` que modificó cada tabla, permite que `sync` lea solo las tablas cambiadas), `readonly`, `schema_version`, `created_at` y, según el libro, `year` o `active_year`.
   - Grilla justa: cada pestaña se crea con exactamente sus columnas y sin filas extra; las altas usan `append` (`INSERT_ROWS`).

---

## 2. Libro `DB_CORE` (gestionado por `API_CORE`)

Maestros institucionales únicos compartidos por toda la plataforma. Se lee con altísima frecuencia y se cachea agresivamente en `CacheService`.

| Pestaña | Clave `id` | Columnas índice | Contenido principal en `payload_json` |
| --- | --- | --- | --- |
| `_meta` | clave fija | `key`, `value`, `updated_at` | `global_rev`, `active_year`, mapa de `spreadsheet_ids` por año (`gestion_2026`, `libro_2026`, `audit_2026`), estado (`active` / `archived`). |
| `users` | `usr_<uuid>` | `id`, `rev`, `email`, `role`, `status`, `updated_at`, `deleted_at`, `schema_v` | `nombres`, `apellidos`, `estamento` (`Docente`/`Asistente`/`Gestión`), `departamento`, `cargo`, `ciclos[]`, `perms[]` (permisos extra), `revoked_perms[]` (permisos quitados al perfil), `session_ver` (subirlo revoca las sesiones), `assigned_courses[]`, `cursos_por_anio` (cursos que tenía en cada año cerrado; interno, lo guarda `admin.closeYear`), `replaces_user_id`, `horas` (`contrato`/`lectivas`/`no_lectivas`, horas semanales en número decimal; se aceptan `HH:MM` del sistema anterior — solo visible con `core.users`), `cumpleanos` (`MM-DD`, sin año, normalizado por el servidor), `password_hash`/`salt` (solo rescate/fallback si aplica), `last_invite_at`. |
| `courses` | `crs_<slug>` | `id`, `rev`, `anio`, `ciclo`, `orden`, `status`, `updated_at`, `deleted_at`, `schema_v` | `name`, `jornada`, `sala_id`, `profesor_jefe_id`, `profesor_pie_id`, `equipo_pie_ids[]`, `es_cierre_ciclo` (ej. 4° medio). |
| `students` | `stu_<uuid>` | `id`, `rev`, `rut_norm`, `course_id`, `status`, `updated_at`, `deleted_at`, `schema_v` | Identidad única y matrícula integrada: `rut`, `rutes_anteriores[]`, `nombres`, `apellido_paterno`, `apellido_materno`, `fecha_nacimiento`, `sexo`, `direccion`, `comuna`, `contacto` (apoderado titular + suplente), `matricula` (estado, fecha ingreso/retiro, vive_con), `foto_drive_id`, `flags` (`pie`, `riesgo_repitencia`), `historial_cursos[]` (`anio`, `curso`, `curso_nombre`, `situacion`: `promovido`/`repitente`/`egresado`/`retirado`). Los escribe solo el paso de curso: `promoted_year` (año al que ya pasó) y `paso_curso` (`anio`, `desde`, `estado`, `accion`; permite corregir). Egresados y retirados quedan con `course_id` vacío. |
| `spaces` | `spc_<slug>` | `id`, `rev`, `edificio`, `reservable`, `orden`, `updated_at`, `deleted_at`, `schema_v` | `name`, `tipo`, `capacidad`, `encargado_id`, `ubicacion`. |
| `variables` | `var_<key>` | `id`, `rev`, `updated_at`, `deleted_at`, `schema_v` | Branding (`app_name`, `tagline`, `logo_drive_ids`), `dias_totales_clases`, `dias_sin_clases` (feriados/paros), `solo_google`, `event_catalog_overrides`, `mail_templates`, `storage_thresholds` (80%/95%). |
| `staffing_config` | `stc_<AAAA>` | `id`, `rev`, `anio`, `updated_at`, `deleted_at`, `schema_v` | Planificación de dotación del año `anio`: `tabla6535` (horas de contrato → máximo de horas pedagógicas de aula; si está vacía se usa la de referencia) y `cursos[]` del año (`id` corto como `1MA`, `nombre`, `ciclo`, `orden`, `jornada`, `horas_plan`, `sala` = id de espacio, `jefe` = `stt_…` cuando nadie tiene Orientación). Desde API_CORE 0.8.0 también guarda lo de «Mantenimiento → Cursos, sedes y bloques» y «PIE»: `jornadas[]` (`id`, `nombre`, `orden`, `periodos` [[`HH:MM`, `HH:MM`]…], hasta 12 jornadas y 16 bloques), `sedes[]` (`id`, `nombre`, `direccion`, `traslado` en minutos 0–240; `matriz` es la predeterminada), `espacios[]` (`id`, `nombre`, `sede`, `tipo` ∈ aula/gimnasio/laboratorio/computacion/musica/artes/cra/otro, `ubicacion`, `capacidad` 1–10 cursos a la vez, `reservable`), `asignaturas[]` (`id` corto, `nombre`, `corto`, `sala` = tipo de sala, `bloque` preferido 0–3), `pie` (`cursos`: `{curso: {activo, jec, neet, neep, base, h_neet}}`; `coord`: `{docente, horas}`, 44 h por defecto) y `pie_reglas` (`base_jec` 10, `base_sin_jec` 7, `por_neep` 3, `neet_jec` 8, `neet_sin_jec` 6). Desde API_CORE 0.9.0 también: `actividades[]` no lectivas (`id`, `titulo`, `tipo` ∈ consejo/depto/colab/apoderados/otro, `dias` 0–4, `ini`/`fin` `HH:MM`, `destino` `todos`/`lista`/`depto:X`/`ciclo:X`, `docentes` si es `lista`; hasta 60), `establecimiento` (`nombre`, `rbd`, `comuna`, `base_no_lectivas` `sr`/`total`, `recreo_min` 4,737, `prep_pct` 40, `firma1`, `firma2`, `texto_entrega`), `fet` (reglas de «Parámetros y FET»: `ventanas`, `bloques_dia`, `repartir` 0–100, `cambios_sede`, `cursos_sin_ventanas`, `salas`) y `cursos[].sin_clases` (bloques `día-bloque` sin clases). Como su id es fijo por año, no se elimina (el servidor lo rechaza): «Borrar todo» la reinicia con `{anio}`. Si faltan, la interfaz usa valores por defecto sin guardarlos. Solo `core.dotacion`. |
| `staffing_teachers` | `stt_<uuid>` | `id`, `rev`, `anio`, `user_id`, `vacante`, `updated_at`, `deleted_at`, `schema_v` | Docente del año planificado, con o sin cuenta (`user_id` o vacío; las vacantes no tienen): `nombre`, `depto`, `ciclo`, `horas` (`sr_tit`, `sr_cta`, `sep_tit`, `sep_cta`, `pie_tit`, `pie_cta`; cada una 0–44 y el total hasta 60, sobre 44 se advierte), `contrato_anterior`, `sep_funciones`, `otras`, `obs`, `jef_hist` (`{AAAA: curso}`), `codigo` (código corto de la hoja SR, opcional). Desde API_CORE 0.9.0: `bloques[]` del horario del docente (`id`, `tipo` ∈ NOLECT/COLAB/COLACION/OTRO, `dia`, `ini`, `fin`, `titulo`, `sala`), `no_disponible[]` (`dia`, `ini`, `fin`, `motivo`; hasta 30) y `fet` (`dias_max`, `bloques_dia`, `ventanas`). Sin RUT ni correo. Solo `core.dotacion`. |
| `staffing_assignments` | `sta_<uuid>` | `id`, `rev`, `anio`, `docente_id`, `asignatura`, `tipo`, `updated_at`, `deleted_at`, `schema_v` | Horas de una asignatura (código corto: `len`, `mat`, `ori`, `pie`…) en `cursos[]` (ids de `staffing_config.cursos`), `tipo` `SR`/`SEP`/`PIE`, `horas`, `docente_id` (`stt_…` del mismo año o vacío), `nombre` (electivo o taller), `franja` y `horas_franja` (grupos que van a la misma hora), `espacio`. El profesor jefe de un curso es quien tiene Orientación (`ori`). Solo `core.dotacion`. |
| `staffing_sessions` | `sts_<uuid>` | `id`, `rev`, `anio`, `unidad`, `dia`, `updated_at`, `deleted_at`, `schema_v` | Desde API_CORE 0.9.0 (pestaña nueva: requiere `bootstrap`). Una clase ubicada en el horario por curso del año planificado: `unidad` (`A:sta_…` para una asignación o `F:<franja>` para un grupo de electivos), `dia` 0–4, `p` bloque 0–15, `len` 1–4 bloques seguidos, `fijo` (no la mueve el generador). Se edita en «Horarios por curso» (a mano, con el generador o importando) o al traer el resultado de FET; la leen «Horario del docente», «Ocupación de espacios» y «Entrega de carga». Solo `core.dotacion`. |
| `libro_config` | `lcf_<clave>` | `id`, `rev`, `clave`, `updated_at`, `deleted_at`, `schema_v` | Desde API_CORE 0.10.0 (pestaña nueva: requiere `bootstrap`). Configuración del Libro que dura de un año a otro, **sin datos de estudiantes**: plantillas de cartas y correos, firmantes por función, metas de entrevistas, normativas y catálogos. La lee quien usa el Libro; la edita `libro.edit_fichas`. |

---

## 3. Libro `DB_GESTION_<AAAA>` (gestionado por `API_CORE`, sharding anual)

Operación técnico-pedagógica y de gestión diaria del año escolar (absorbe y optimiza lo de `mch-gestion` en formato headless).

| Pestaña | Clave `id` | Columnas índice | Contenido principal en `payload_json` |
| --- | --- | --- | --- |
| `school_weeks` | `wk_<YYYY>_<NN>` | `id`, `rev`, `semestre`, `inicio`, `fin`, `tipo`, `updated_at`, `deleted_at`, `schema_v` | `etiqueta` (semanas lectivas oficiales y recesos). Consumida también por `API_MATERIAL` para planificación por semanas. |
| `calendar_events` | `cal_<uuid>` | `id`, `rev`, `date`, `section`, `web`, `monthly`, `updated_at`, `deleted_at`, `schema_v` | `title`, `time`, `courses[]`, `space_id`, `detail_lines[]` (hora/curso/actividad/lugar/subsecciones), `origin`, `fixed_override_id`, `public_detail`. Secciones: `INFO`, `ESTUDIANTES`, `UTP`, `PIE`, `COLEGIO`, `EXTERNA`. |
| `weekly_matrix` | `mtx_<uuid>` | `id`, `rev`, `category`, `day`, `valid_from`, `valid_to`, `updated_at`, `deleted_at`, `schema_v` | Actividades permanentes (reuniones fijas, consejos, talleres ACLE, reforzamientos): `start`, `end`, `title`, `group`, `space_id`, `participant_ids[]`, `excluded_dates[]`. |
| `schedule_blocks` | `blk_<uuid>` | `id`, `rev`, `user_id`, `day`, `course_id`, `updated_at`, `deleted_at`, `schema_v` | Horario por bloques docentes/PIE: `start`, `end`, `type` (clase/colaborativo/recurso/no_lectivo), `subject`, `space_id`. |
| `absences` | `abs_<uuid>` | `id`, `rev`, `user_id`, `date_from`, `date_to`, `kind`, `updated_at`, `deleted_at`, `schema_v` | Licencias médicas, administrativos y coberturas: `jornada`, `note`, `replacement_mode` (`blocks` / `full_period` / `none`), `replacement_user_id`, `replacement_name`, `block_coverages[]`, `course_rules[]` y `name` (nombre libre cuando la persona no está en la nómina; entonces `user_id` va vacío). |
| `leave_requests` | `req_<uuid>` | `id`, `rev`, `user_id`, `status`, `date_from`, `updated_at`, `deleted_at`, `schema_v` | Solicitudes docentes de permiso con material obligatorio por bloque afectado: `date_to`, `jornada`, `kind`, `reason`, `block_materials[]` (`block_id`, `instructions`, `drive_id`, `link`), `resolution`, `absence_id`. |
| `space_bookings` | `res_<uuid>` | `id`, `rev`, `date`, `space_id`, `user_id`, `updated_at`, `deleted_at`, `schema_v` | Reservas puntuales de salas/espacios: `start`, `end`, `course_id`, `subject`, `activity`, `resources`. |
| `class_suspensions` | `sus_<uuid>` | `id`, `rev`, `date_from`, `date_to`, `updated_at`, `deleted_at`, `schema_v` | Cursos sin clases (salidas, jornadas): `courses[]`, `jornada` (`ambas`/`manana`/`tarde`), `reason` (≤ 200). El servidor valida fechas, cursos y motivo (`backends/api-core/src/gestion_rules.ts`). |
| `pme_projects` | `prj_<uuid>` | `id`, `rev`, `area`, `status`, `orden`, `updated_at`, `deleted_at`, `schema_v` | Proyectos PME (Gestión Pedagógica, Liderazgo, Convivencia, Gestión de Recursos): `name`, `responsible_id`, `doc_url`. |
| `pme_tasks` | `tsk_<uuid>` | `id`, `rev`, `project_id`, `responsible_id`, `status`, `date_start`, `date_end`, `updated_at`, `deleted_at`, `schema_v` | Tareas de carta Gantt PME: `title`, `milestone` (bool), `duration_min`, `scheduled`, `calendar_event_id`, `note`. |

---

## 4. Libro `DB_LIBRO_<AAAA>` (gestionado por `API_LIBRO`, sharding anual)

Todo lo relacionado con cursos y estudiantes del año escolar. Al ejecutar el cierre de año (`admin.closeYear`), este libro pasa a modo **solo lectura inmutable** y se crea `DB_LIBRO_<AAAA+1>` limpio.

| Pestaña | Clave `id` | Columnas índice | Contenido principal en `payload_json` |
| --- | --- | --- | --- |
| `_meta` | clave fija | `key`, `value`, `updated_at` | `global_rev`, `year`, `readonly` (`true`/`false`), `closed_at`, `closed_by`. |
| `student_events` | `sev_<uuid>` | `id`, `rev`, `student_id`, `course_id`, `date`, `area`, `kind`, `confidentiality`, `status`, `author_id`, `updated_at`, `deleted_at`, `schema_v` | Registro único polimórfico por estudiante (ver [`04-registro-unico-eventos.md`](./04-registro-unico-eventos.md)): `flags{}`, `summary`, `details{}` (entrevista, anotación, enfermería + Seguro Escolar ISL, protocolo + `shared_with[]`, suspensión, derivación), `evidence_ids[]`. |
| `course_events` | `cev_<uuid>` | `id`, `rev`, `course_id`, `date`, `area`, `kind`, `status`, `author_id`, `updated_at`, `deleted_at`, `schema_v` | Registro lineal colectivo por curso (ver [`04-registro-unico-eventos.md`](./04-registro-unico-eventos.md)): `title`, `flags{}`, `summary`, `details{}` (reunión lineal, reunión de apoderados, acta, consejo de evaluación/promoción D.67, comentario de paneo continuo, cierre/traspaso anual), `participants[]`, `pin_hash` (si tiene asistencia con PIN), `evidence_ids[]`. |
| `agreements` | `agr_<uuid>` | `id`, `rev`, `scope_type`, `scope_id`, `event_id`, `due_date`, `responsible_id`, `status`, `updated_at`, `deleted_at`, `schema_v` | Acuerdos con fecha de estudiantes (`scope_type='student'`) o de cursos (`scope_type='course'`): `text`, `responsible_name`, `external_party` (apoderado/red), `status` (`pendiente`/`en_proceso`/`cumplido`/`no_cumplido`/`reprogramado`), `history[]`, `notify_email`. |
| `attendance` | `att_<stuId>_<YYYYMM>` | `id`, `rev`, `course_id`, `student_id`, `month`, `updated_at`, `deleted_at`, `schema_v` | 1 fila por estudiante por mes (~8.000 filas/año total): `days` (`{ "03": { "st": "A", "just_ev": "ev_..." }, "12": { "st": "T" } }`), `totals` (`ausentes`, `atrasos`, `justificados`, `presentes`, `registrados`), calculados por el servidor (`backends/shared/attendance.ts`); `totals_base` guarda los totales migrados sin detalle diario para no perderlos al marcar días. `month` es `AAAA-MM`; los registros migrados usan otro id, por lo que el cliente los busca por `student_id` + `month`. |
| `grades` | `grd_<stuId>_<period>` | `id`, `rev`, `course_id`, `student_id`, `period`, `updated_at`, `deleted_at`, `schema_v` | Notas cargadas desde plataforma (`period`: `S1`, `S2`, `FINAL`): `promedio_general`, `asignaturas[]` (`nombre`, `notas[]`, `final`), `updated_source`. |
| `plans` | `pln_<uuid>` | `id`, `rev`, `scope_type`, `scope_id`, `area`, `status`, `updated_at`, `deleted_at`, `schema_v` | Planes de apoyo unificados (individuales, PIE y de curso): `type`, `objective`, `strategies[]`, `evaluation[]`, `evidence_ids[]`. |
| `evidences` | `ev_<uuid>` | `id`, `rev`, `scope_type`, `scope_id`, `event_id`, `kind`, `drive_id`, `updated_at`, `deleted_at`, `schema_v` | Archivos en Drive y visores externos: `title`, `file_name`, `mime_type`, `external_url` (para Google Sites / informes DIA), `cert_dates` (`inicio`, `termino`, `dias_habiles` si es certificado médico), `confidentiality`, `uploaded_by`. |
| `evaluations` | `evl_<uuid>` | `id`, `rev`, `date`, `course_id`, `asignatura`, `author_id`, `updated_at`, `updated_by`, `deleted_at`, `schema_v` | Calendario de evaluaciones por curso: `tipo` (`prueba`, `trabajo`, `disertacion`, `control`, `formativa`, `otra`), `titulo`, `notas` (sin datos de estudiantes), `oas` (≤30 OA del catálogo), `plan_id` opcional. Escriben quienes registran eventos del curso; cada autor edita lo suyo y UTP todo. Se advierte sobre 2 sumativas por curso y día. |
| `course_sections` | `cse_<uuid>` | `id`, `rev`, `course_id`, `ficha`, `seccion`, `responsible_id`, `status`, `updated_at`, `deleted_at`, `schema_v` | Desde API_LIBRO 0.7.0 (requiere `bootstrap`). Ficha de curso por secciones (`ficha`: `traspaso_<AAAA>`, `riesgos_<AAAA>`, `plan_<AAAA>`…): una fila por sección, para que nadie pise el trabajo de otro. UTP crea, asigna y edita; el responsable solo escribe la suya. |
| `results` | `res_<uuid>` | `id`, `rev`, `course_id`, `kind`, `asignatura`, `periodo`, `author_id`, `updated_at`, `deleted_at`, `schema_v` | Desde API_LIBRO 0.7.0 (requiere `bootstrap`). Resultados de evaluaciones externas o propias por curso (`kind`: `dia`, `condiciones`, `lector`, `prebasica`, `otro`): agregados y, si corresponde, filas por `student_id`. Los ve `libro.view_fichas` en sus cursos. |

---

## 5. Libro `DB_MATERIAL` (gestionado por `API_MATERIAL`)

Banco de material docente, catálogos curriculares y planificación de unidades/clases.

| Pestaña | Clave `id` | Columnas índice | Contenido principal en `payload_json` |
| --- | --- | --- | --- |
| `_meta` | clave fija | `key`, `value`, `updated_at` | `global_rev`, `catalog_version`. |
| `materials` | `mat_<uuid>` | `id`, `rev`, `drive_id`, `ciclo`, `curso`, `asignatura`, `unidad`, `kind`, `status`, `updated_at`, `deleted_at`, `schema_v` | `name`, `folder_id`, `ruta`, `anio`, `es_electivo`, `tipo`, `oas[]`, `extracto`, `version_group`, `version_tag`, `author_id`. `curso`, `asignatura` y `unidad` usan los id del catálogo de OA, y `oas[]` sus id (`oa_<curso>_<asignatura>_<n>`, hasta 80 caracteres). Del banco anterior: `file_kind` (`pdf`, `doc`, `ppt`, `xls`, `file`), `curso_label`, `asignatura_label` y `unidad_label` (etiquetas originales si no calzan con el catálogo), `oas_legacy[]` (códigos sin id), `origen`, `legacy_id` y `source: 'banco_anterior'` (se abren en Drive; no se descargan por la API). `relocation_log[]`: historial de reubicaciones hechas por UTP (`at`, `by`, `action`, `reason`, `reported_by` opcional, `from`, `to`; las 20 más recientes), para revisar y deshacer en «Reubicaciones». |
| `unit_plannings` | `upl_<uuid>` | `id`, `rev`, `anio`, `curso`, `asignatura`, `unidad`, `author_id`, `status`, `updated_at`, `deleted_at`, `schema_v` | Planificación de unidades y clases: `title`, `school_week_ids[]`, `oas[]`, `standards_simce[]`, `lessons[]` (`numero`, `fecha_estimada`, `objetivo`, `actividades`, `material_ids[]`, `evaluacion`), `observations`. |
| `material_reviews` | `mrv_<uuid>` | `id`, `rev`, `material_id`, `severity`, `anio`, `follow_up`, `updated_at`, `updated_by`, `deleted_at`, `schema_v` | Revisión de calidad del material por docente (solo UTP/admin): `drive_id`, `name`, `ciclo`, `curso`, `asignatura`, `tipo`, `teacher_ids[]` (y `teacher_names[]` si el docente no tiene cuenta), `severity` (`critico`, `moderado`, `limpio`), `categories[]`, `findings[]` (`categoria`, `severidad`, `titulo`, `evidencia`), `objetivo_declarado`, `contenido_real`, `recomendacion`, `highlighted[]` (copia con hallazgos destacados por docente), `source`, `reviewer_id`, seguimiento `follow_up` (`pendiente`, `conversado`, `corregido`, `descartado`), `follow_note`, `follow_by`. Sobre una revisión existente solo cambia el seguimiento. |
| `copy_requests` | `cpy_<uuid>` | `id`, `rev`, `status`, `needed_by`, `author_id`, `updated_at`, `updated_by`, `deleted_at`, `schema_v` | Solicitudes de fotocopiado: `material_id` (opcional, del banco), `recurso`, `enlace` (solo Drive/Docs), `curso`, `copias` (1–2000), `paginas`, `caras` (`doble`/`una`), `color` (`bn`/`color`), `terminacion` (`corchete`/`suelto`), `observaciones`, `status` (`pendiente`, `en_proceso`, `lista`, `entregada`, `rechazada`), `status_note`, `handled_by`, `status_at`. Quien solicita solo ve y edita las suyas mientras están pendientes; `material.copies` ve todas y cambia solo el estado. |
| `pii_quarantine` | `qrn_<uuid>` | `id`, `rev`, `drive_id`, `status`, `updated_at`, `deleted_at`, `schema_v` | Registro privado aislado (solo admin UTP, nunca expuesto a docentes ni exportado a GitHub): `reason`, `detected_at`, `reviewed_by`. |
| `oa_catalog` *(o JSON estático versionado)* | `oa_<code_slug>` | `id`, `curso`, `asignatura`, `unidad`, `eje` | Catálogo curricular MINEDUC + vínculos Estándares SIMCE. Por ser de solo lectura y peso estable, se sirve principalmente como JSON estático versionado en el frontend y espejo en `DB_MATERIAL`. |

---

## 6. Libro `DB_AUDIT_<AAAA>` (append-only, sharding anual)

Separado físicamente de los libros operativos para no consumir celdas ni bloquear escrituras de negocio.

| Pestaña | Estructura | Propósito |
| --- | --- | --- |
| `audit_log` | `timestamp \| service \| user_id \| email \| role \| action \| table \| record_id \| summary` | Append-only vía `Sheets.Values.append` (`RAW`). Registra ingresos, mutaciones, aperturas de archivos confidenciales, uso de IA y cambios de permisos. |
| `user_access_summary` | `user_id \| email \| last_login_at \| login_count \| last_failed_at \| last_failed_reason \| updated_at` | Tabla materializada (1 fila por funcionario) actualizada al autenticar: resuelve el estado de accesos en O(1) sin escanear `audit_log`. |
