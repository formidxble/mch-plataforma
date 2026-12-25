# 09 · Libro de Clases completo (funciones de la Trayectoria anterior)

El Libro nuevo reemplaza por completo a la Trayectoria v1 y v2: no hay enlace a «versión anterior». Este documento fija
dónde vive cada función y el formato de los datos que comparten las áreas. Actualiza las decisiones de `docs/06 §2`: el
colegio pidió conservar todas las funciones, reescritas desde cero.

## Áreas (`apps/web/src/modules/libro/areas/<área>`)

| Área | Ruta | Reemplaza |
|---|---|---|
| Entrevistas | `/libro/entrevistas` | agenda, calendario, no asistió, registro por profesional, profesores jefes, metas, entrevistas previas y firmadas |
| Asistencia | `/libro/asistencia` | planilla mensual, panel por estudiante, justificación con respaldo, certificados, control |
| Enfermería | `/libro/enfermeria` | atención rápida, accidente escolar, declaraciones, estadísticas |
| Cartas y actas | `/libro/cartas` | formatos, cartas, actas firmadas |
| PIE y planes | `/libro/pie` | planes individuales y de curso, PAI/PACI, Decreto 67, documentos PIE |
| Ficha de traspaso | `/libro/traspaso` | ficha por secciones, asignaciones, plazo, curso nuevo, cierre de ciclo |
| Riesgos | `/libro/riesgos` | riesgos académicos y de convivencia del curso |
| Resultados | `/libro/resultados` | DIA, condiciones, dominio lector, prebásica |
| Reuniones | `/libro/reuniones` | reuniones de nivel con PIN, casos, acta, cierre |
| Consejo | `/libro/consejo` | consejo de promoción (Decreto 67), informe y acta |
| Cursos sin reportes | `/libro/sin-reportes` | estudiantes sin registros y resumen de cursos |
| Informes | `/libro/informes` | imprimir y reportes, presentaciones, historial de funcionario |
| Mis acciones | `/libro/mis-acciones` | lo registrado por cada persona |
| Cargas masivas | `/libro/cargas` | nómina, inasistencias, notas, resultados, funcionarios |
| Configuración | `/libro/configuracion` | plantillas, correos, firmantes, metas, normativas |

## Formatos compartidos

Todo registro nuevo usa las tablas existentes; no se crean tablas por función.

- **Entrevista agendada:** `agreements` con `kind: 'entrevista'`, `due_date`, `time`, `status` y, si no se realizó, `outcome: { asistio: false, motivo, reagendada_a }`.
- **Entrevistas en papel:** van en `results` con `kind: 'entrevistas_previas'`, `periodo: 'AAAA'` y `filas: [{ student_id, conteos: { profesor_jefe, inspectoria, utp, convivencia, pie, psicologia, otro } }]` por curso.
- **Accidente escolar:** `student_events` de enfermería con `flags.seguro_escolar: true` y `details.seguro` (hora, lugar, tipo, circunstancias, testigos, `activado`, `declaracion_evidence_id`).
- **Justificación de inasistencia:** en `attendance.days` el estado `J`; el respaldo en `evidences` (`kind: 'certificado_medico'` o `'justificativo'`, `cert_dates: { inicio, termino, dias_habiles }`). Los días justificados que solo existen como total van en `attendance.totals.justificados`.
- **Plan:** `plans` con `type` (`apoyo`, `pai`, `paci`, `dec67`, `convivencia`, `curso`…), `objective`, `actions: [{ texto, responsable_id, plazo, estado }]`, `strategies[]`, `evaluation[]`, `signatures: [{ cargo, nombre, fecha }]`, `approval`, `socializado_el`, `details` propio del tipo y `evidence_ids[]`.
- **Ficha de curso:** `course_sections`, una fila por sección. `ficha: 'traspaso_AAAA' | 'nuevo_AAAA' | 'riesgos_AAAA' | 'plan_AAAA'`, `seccion`, `responsible_id`, `colaborador_ids[]`, `status: 'pendiente' | 'en_proceso' | 'lista'`, `due_date`, `texto`, `items: [{ texto, student_id? }]`, `data`. La conclusión final sigue siendo un `course_events` `cierre_traspaso`. Detalle en «Ficha de traspaso» y «Riesgos del curso».
- **Curso nuevo:** `course_sections` con `ficha: 'nuevo_AAAA'` (AAAA = año en que empieza; se guarda en el libro del año anterior) y `course_id` = curso de destino. Usa las mismas secciones que la ficha de traspaso, más `seccion: 'curso_nuevo'` con `data: { nombre, student_ids[], profesor_jefe_id }`. Va en una ficha aparte porque el curso de destino ya tiene su propia `traspaso_AAAA`.
- **Resultados:** `results` con `kind: 'dia' | 'condiciones' | 'lector' | 'prebasica' | 'otro'`, `asignatura`, `periodo: 'inicial' | 'intermedia' | 'final' | 's1' | 's2'`, `fecha`, `ejes: [{ nombre, logro }]`, `filas: [{ student_id, nivel, valores }]`, `evidence_ids[]`, `external_url`, `conclusiones`. Las condiciones van solo agregadas, nunca por estudiante.
- **Reunión y consejo:** `course_events` `reunion_lineal` y `consejo_evaluacion` con `details.bloques: { [clave]: texto }`, `details.casos: [{ student_id, texto, resolucion, medidas }]`, `participants[]`, `closed_at`. PIN con `course.setPin` / `course.checkInPin`.
- **Configuración:** `libro_config`, id `lcf_<clave>`: `plantillas_cartas`, `plantillas_correos`, `firmantes`, `metas_entrevistas`, `normativas`, `traspaso`, `catalogo_prebasica`, `catalogos` y `calendario`.

## Datos migrados del sistema anterior

La etapa 6 completa lo cargado con los campos que siguen. Las pantallas deben tolerar que falten y no necesitan escribirlos.

- **`details` lleva textos planos** (las tarjetas muestran cada valor tal cual); lo estructurado va en la raíz. Excepción: `details.seguro`.
- **`student_events`, en `details`:** entrevista (`profesional`, `hora`, `lugar`, `citado`, `entrevistador`, `asistentes`, `apoyo`, `red_*`, `estado_agenda`); protocolo (`tipo_protocolo`, `acciones_inmediatas`, `estado_protocolo`, `fecha_cierre`, `activado_por`, `afectado`, `denunciado`, `denuncia`, `mediacion_*`); carta (`tipo_carta`, `titulo_carta`, `formato_carta`, `motivo_carta`, `estado_carta`, `carta_escaneada`, `apoderado`, `otro_firmante`); `ficha_firmada`.
- **`student_events`, en la raíz:** `professional_id` (quien atendió, si no es quien registró), `entrevistador_id`, `registrado_por_id`, `second_professional_ids[]` (informativo: **no** da acceso), `asistentes[]`, `apoyo[]`, `registro_rapido`, `origen_antiguo`, y `flags.requiere_seguimiento`.
- **`agreements`:** `due_type`, `gravedad_falta`, `external_party`, `history[]`.
- **`evidences`:** `archivado`, `observacion`, `paginas`, `transversal`, `anio`, `event_id`. `sin_archivo: true` es un justificativo del que solo se registraron las fechas.
- **`grades`:** `asistencia`, `columnas[]`, `informe`.
- **`attendance`:** `source: 'planilla_asistencia'` marca los meses que solo estaban en la planilla; `planilla_excedente`, los días que no caben en el total mensual registrado (se conserva el total).
- **`students`:** `matricula.historial[]`, `matricula.fecha_reincorporacion`, `contacto.otros[]`, `foto_drive_id`. `ficha_matricula` (salud, familia, retiro) solo la reciben admin, UTP y quien importa.
- **`plans`:** `type` con el código de arriba y el nombre original en `type_label`; `responsible_id`; en `actions[]`, además, `responsable`, `ambito` y `estrategia`; en `signatures[]`, `incluir`.
- **`results`:** además `columnas`, `preguntas`, `n_estudiantes`, `sin_vincular` (filas sin estudiante reconocido; no se guarda el nombre) y `conclusiones_detalle`.

Para agregar campos a registros ya cargados se usa `admin.completeBatch` (`docs/03 §2.7`), nunca `admin.importBatch`.

## Ficha de traspaso (`ficha: 'traspaso_AAAA'`)

El id de la fila es libre: la web la reconoce por `course_id` + `ficha` + `seccion` (si hubiera dos, usa la de `rev` mayor). No hay una fila «cabecera».

| Clave antigua (`secciones` / `asignaciones`) | `seccion` nueva | Contenido |
|---|---|---|
| `tray_ped`, `tray_conv` | igual | Trayectoria del curso (docente): `texto` |
| `fort_ped`, `fort_conv` | igual | Fortalezas (docente): `texto` |
| `des_ped`, `des_conv` | igual | Desafíos (docente): `texto` |
| `foco_ped`, `foco_disc` | igual | Estudiantes a focalizar (docente): `items`, sin `texto` |
| `matricula`, `rendimiento`, `dia`, `asistencia`, `disciplina`, `convivencia`, `socioemocional`, `pie`, `aprendizaje`, `talleres`, `otros` | igual | `texto` |
| `riesgo` | igual | Riesgo de repitencia: `texto` |
| `ritmo` | igual | `texto` y `data.ritmo: 'muy_bueno' \| 'bueno' \| 'apoyo'` (antes, `ritmo` en la raíz del documento) |
| (nueva) | `salud` | Salud en términos generales, sin diagnósticos: `texto` |
| `sugerencias[]` (raíz) | `sugerencias` | `items: [{ texto: titulo, detalle, ambito, elegida, origen: 'ia' \| 'propia' }]` |
| `analisis` (raíz) | `conclusion` | `texto` = `conclusion_general`; `data: { resumen, fortalezas[], desafios[], recomendaciones[], apoyos[], focos[], planes[], nivel_alerta, interpretaciones: { [seccion]: texto }, ia: { fecha, por, editado_por } }`. Los elementos que no eran texto se pasan a una frase («asignatura: sugerencia») |

Campos de cada fila a partir de los antiguos:

| Antes | Ahora |
|---|---|
| `course` (nombre) / `anio` | `course_id` / `ficha: 'traspaso_<anio>'` |
| `asignaciones[k].userId` | `responsible_id` (`''` si no hay) |
| `asignaciones[k].otros[].userId` | `colaborador_ids[]` (también pueden escribir la sección) |
| `asignaciones[k].fecha` / `.auto` | `data.asignado: { fecha, auto }` |
| `secciones[k].texto` | `texto` (en `foco_*` se omite: repetía la lista) |
| `secciones[k].estudiantes[]: { id, nombre, motivo }` | `items: [{ student_id, texto: motivo }]`. Si el id no se reconoce: `{ texto: 'nombre: motivo' }` |
| `secciones[k].ninguno` | `data.ninguno: true` |
| `secciones[k].estado` | `completo` → `lista`; `pendiente` con contenido → `en_proceso`; `pendiente` vacío → `pendiente` |
| `secciones[k].actualizado` / `.por` | `data.firma: { fecha, por }` (nombre de quien escribió; la web lo renueva al guardar) |
| `secciones[k].auto` | `data.auto: { fecha, revisado, revisado_por }` (borrador hecho con datos o IA, por revisar) |
| `secciones[k].mod` | se descarta |
| `profesorEspecialista` | `data.profesor_especialista` en la fila `pie` |

- `due_date` de la fila solo se usa como excepción de esa sección. La fecha tope común y las excepciones por curso o persona van en `libro_config`, id `lcf_traspaso`: `{ clave: 'traspaso', fecha_tope, excepciones: [{ tipo: 'usuario' | 'curso', id, fecha, motivo }], guias: { [seccion]: { preguntas[], ejemplo } } }` (antes, `variables.traspasoPlazo: { fecha, excepciones }`).
- Repitencia: se cuenta a quien `grades.situacion_final` lo indica (código, palabra o frase del informe) o a quien el paso de curso registró con «repite» (`paso_curso.accion`). El riesgo usa las notas `FINAL`; si no están, las del último período cargado, y la ficha lo advierte.
- En 4° medio (cierre de ciclo) solo se piden `tray_*`, `fort_*`, `matricula`, `rendimiento`, `riesgo`, `asistencia`, `convivencia` y `otros`. Las demás filas migradas se conservan y se muestran solo si tienen contenido.
- Al reiniciar una ficha se eliminan (soft-delete) sus filas y se crean otras con id nuevo: lo anterior queda en la planilla con `deleted_at`.
- Quién escribe: UTP (`libro.edit_fichas`) todo; el responsable y los `colaborador_ids[]`, solo su sección, sin cambiar la asignación ni el plazo (`backends/api-libro/src/traspaso_rules.ts`).
- `nuevo_AAAA` reúne estudiantes de otros cursos: solo la ven UTP, los perfiles de todo el colegio, quien tiene una sección y las personas de `lector_ids[]` (el profesor jefe que recibirá el curso, también con el año cerrado). `lector_ids` va en todas sus filas.
- Año cerrado: `course_sections` y `results` se leen con `sync` y `year` o con `archive.read`, según los cursos que cada persona tenía ese año. Un docente que recibe el curso y no lo tenía no abre la `traspaso_AAAA` anterior: la plataforma le indica a quién pedirla.
- Conclusión final: `course_events` `cierre_traspaso` con `summary` = conclusión y `details: { fortalezas, desafios, recomendaciones, sugerencias, ficha }`; su id queda en `data.evento_id` de la fila `conclusion`.

## Riesgos del curso (`ficha: 'riesgos_AAAA'`)

- `seccion: 'academico'` y `'convivencia'`: `items: [{ id, texto, nivel: 'alto' | 'medio' | 'bajo', evidencia, seguimiento, responsable, ia, medidas: [{ id, texto, responsable_id, plazo, agreement_id }] }]`. Antes: `titulo` → `texto`; `medidas` (texto) → una medida; `responsable` (texto) se conserva.
- `seccion: 'sintesis'`: `texto` = `resumen` y `data: { nivel_general, ia: { fecha, por }, revisado: { fecha, por } }`.
- Cada medida con responsable y plazo puede generar un `agreements` del curso (`scope_type: 'course'`, `origen: 'riesgos_AAAA'`); su estado se sigue desde Acuerdos. Si la medida se quita, su acuerdo abierto pasa a `anulado`.
- Los registra quien tiene `libro.course_events` en el curso; solo UTP (`libro.edit_fichas`) los elimina.

## Reglas

- La confidencialidad del servidor manda: un informe, resumen o texto para IA nunca incluye registros con `restricted: true`.
- IA solo con `ai.complete` y texto anonimizado (`lib/anonymize.ts`), con revisión humana antes de guardar.
- Se imprime con hojas de estilo de impresión (PDF del navegador). Sin OCR ni lectura de colores o negritas de Excel.
