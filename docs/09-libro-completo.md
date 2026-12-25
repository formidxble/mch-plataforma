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
- **Carta:** `student_events` `kind: 'carta'` con `status` `borrador` | `impresa` | `firmada` | `anulado`, `details: { tipo_carta, formato }` y, en la raíz, `carta: { plantilla_id, titulo, cuerpo, firmas: [{ funcion, cargo, nombre }], firma_papel? }`. Una carta está firmada si tiene un acta asociada o si se marcó firmada en papel; `registrado` y `vigente` cuentan como por firmar.
- **Acta firmada:** `evidences` `kind: 'acta_firmada'`. De un estudiante: `scope_type: 'student'`. De varios del mismo curso: `scope_type: 'course'` y `student_ids[]`. `carta_ids[]` son las cartas que respalda (la primera, también en `event_id`). Al cambiarla de estudiante se agrega a `historial_asignacion[]`: `{ at, by, student_ids, course_id, carta_ids }`.
- **Versiones de documentos:** `evidences` con `version`, `reemplaza_a` (en la nueva) y `reemplazado_por` (en la anterior, que se conserva). `vence` es la fecha de vencimiento.
- **Plan:** `plans` con `type` (`apoyo`, `pai`, `paci`, `dec67`, `convivencia`, `curso`), `area`, `status` (`borrador`, `vigente`, `cerrado`), `desde`, `hasta`, `responsible_id`, `objective`, `actions: [{ texto, indicador, responsable_id, responsable, plazo, estado, bitacora: [{ fecha, texto }] }]` con `estado` `pendiente` | `en_proceso` | `cumplida` | `no_cumplida`, `strategies[]`, `seguimiento: [{ fecha, asignatura, nivel, observacion }]`, `evaluation: [{ criterio, valores: { [user_id]: 1–5 } }]`, `evaluacion_final`, `signatures: [{ cargo, nombre, fecha }]`, `approval: { estado: 'aprobado' | 'observado', nombre, fecha, nota, by }`, `socializado_el`, `participantes[]`, `shared_with[]`, `details` propio del tipo (textos, más `asignaturas[]` por asignatura) y `evidence_ids[]`. Quién escribe y quién aprueba: `docs/05 §3`.
- **Ficha de curso:** `course_sections`, una fila por sección. `ficha: 'traspaso_AAAA' | 'riesgos_AAAA' | 'plan_AAAA'`, `seccion`, `status: 'pendiente' | 'en_proceso' | 'lista'`, `due_date`, `texto`, `items: [{ texto, student_id? }]`, `data`. La conclusión final sigue siendo un `course_events` `cierre_traspaso`.
- **Curso nuevo:** `course_sections` con `ficha: 'traspaso_AAAA'`, `seccion: 'curso_nuevo'` y `data: { nombre, course_id, student_ids[] }`.
- **Resultados:** `results` con `kind: 'dia' | 'condiciones' | 'lector' | 'prebasica' | 'otro'`, `asignatura`, `periodo: 'inicial' | 'intermedia' | 'final' | 's1' | 's2'`, `fecha`, `ejes: [{ nombre, logro }]`, `filas: [{ student_id, nivel, valores }]`, `evidence_ids[]`, `external_url`, `conclusiones`. Las condiciones van solo agregadas, nunca por estudiante.
- **Reunión y consejo:** `course_events` `reunion_lineal` y `consejo_evaluacion` con `details.bloques: { [clave]: texto }`, `details.casos: [{ student_id, texto, resolucion, medidas }]`, `participants[]`, `closed_at`. PIN con `course.setPin` / `course.checkInPin`.
- **Configuración:** `libro_config`, id `lcf_<clave>`: `plantillas_cartas`, `plantillas_correos`, `firmantes`, `metas_entrevistas`, `normativas`, `traspaso`, `catalogo_prebasica`, `catalogos` y `calendario`.
  - `plantillas_cartas`: `plantillas: [{ id, nombre, descripcion, titulo, cuerpo, firmas[], criterio }]`. El cuerpo admite `{{campo}}`, `{{normativa:Título}}`, `## ` para subtítulos y `- ` para listas. Sin registro se usan las tres de base.
  - `firmantes`: `funciones: { [funcion]: [{ user_id, nombre, cargo, course_ids[] }] }`; sin cursos, firma para todo el colegio. Se lee con `firmantesDe(config, courseId, funcion)` (`lib/libroFirmantes.ts`), que también acepta `directora`, `inspector` y `coordinador`.
  - `normativas`: `documentos: [{ id, titulo, texto, enlace, usos: ['cartas' | 'actas' | 'ia'] }]`. Solo lo marcado para `ia` se envía como contexto.
  - `variables`: `dias_clases`, `asistencia_minima`, `nota_riesgo`, `dias_aviso`, `tipos_documento: [{ id, label }]`. Sin `dias_clases` se usa `calendario.dias_totales_clases`.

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

## Reglas

- La confidencialidad del servidor manda: un informe, resumen o texto para IA nunca incluye registros con `restricted: true`.
- IA solo con `ai.complete` y texto anonimizado (`lib/anonymize.ts`), con revisión humana antes de guardar.
- Se imprime con hojas de estilo de impresión (PDF del navegador). Sin OCR ni lectura de colores o negritas de Excel.
