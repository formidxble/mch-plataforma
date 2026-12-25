# 08 · Paridad con la plataforma actual

Comparación entre la plataforma que el colegio usa hoy (`plataforma.colegiomarinadechile.cl`) y `mch-plataforma`. Sirve para decidir el orden de trabajo antes del corte.

- **Sin copiar código:** el inventario se hizo mirando módulos, pantallas y la marca de la plataforma actual. Todo se reescribe desde cero según `docs/` y `schemas/`.
- **Datos públicos:** los catálogos del MINEDUC (OA, ejes, estándares SIMCE) pueden importarse como datos.

Leyenda: ✅ existe · 🟡 parcial · ❌ falta.

## 1. Diseño y marca

La plataforma actual tiene una marca común definida en una sola hoja de variables. La plataforma nueva hoy usa una paleta parecida, pero no la misma: barra lateral, radio de 10 px y letra de 15 px.

| Elemento | Plataforma actual | `mch-plataforma` hoy |
|---|---|---|
| Navegación | Barra superior con pestañas por aplicación (Gestión · Material · Libro de Clases) y línea dorada bajo la barra | Barra lateral fija de 236 px |
| Colores | Azul marino `#1e3a68` / `#2d4f85` / `#152b4f`; dorado `#eab308` solo como acento; fondo `#f8fafc` | Azul `#204070`, sin dorado |
| Tarjetas | Blancas, borde fino `#e5e9f0`, radio 14 px, sombra mínima | Radio 10 px |
| Controles | 36 px de alto (40 px en celular), radio 9 px, foco con halo azul | Tamaños por defecto |
| Letra | Fuente del sistema, 14 px (13 px secundaria) | Fuente del sistema, 15 px |
| Estados | Fondo suave + texto + borde (ok, aviso, error, info) | Solo color de texto |
| App instalable | Manifiesto, íconos y color de tema `#152b4f` | ❌ |

**Hecho (ramas `feat/marca-navegacion` y `feat/estetica-anterior`):** la plataforma nueva debe verse igual que la actual; solo cambia la velocidad.
- Variables de marca con esos valores.
- Barra superior azul marino de 46 px: escudo y «Colegio Marina de Chile», pestañas por aplicación (Actividades · Clases y Material · Libro de Clases · Mantenimiento), nombre del usuario y «Salir».
- Menú lateral azul de 248 px por aplicación (Actividades, Clases y Material, Libro de Clases, Mantenimiento):
  - borde dorado de 3 px;
  - encabezado con escudo, título y subtítulo;
  - secciones en mayúsculas e ítems de 12,5 px con barra dorada en el activo;
  - tarjeta inferior con año escolar, perfil y acceso a Mantenimiento;
  - se puede contraer a 60 px.
- Libro de Clases con el menú lateral de la versión v2 publicada (rama `feat/paridad-libro`):
  - botón amarillo «Nuevo registro» sobre las secciones (acción principal por aplicación: `primaryAction` en `APPS`);
  - secciones «Principal» (Inicio y pendientes, Cursos, Estudiantes) y «Más herramientas» (Registrar, Alertas y agenda, Acuerdos);
  - pie «Libro de Clases · v2» con el nombre y el perfil del usuario.
- Encabezado de página con línea dorada; en «Hoy», flechas junto al título y la fecha larga.
- Botones, campos, tarjetas, tablas, avisos, pestañas segmentadas e indicadores de color (`.stats`/`.stat`).
- Menú móvil con selector de aplicación.
- Escudo e íconos del sitio colegiomarinadechile.cl en `apps/web/public/`: `escudo.png`, `favicon-32.png`, `apple-touch-icon.png` e `icon-192.png`. El color de tema es `#152b4f`.

Pendiente: el manifiesto para instalarla como app.

## 2. Libro de Clases (antes «Trayectoria Escolar»)

Es el módulo más grande de la plataforma actual: unas 80 piezas.

| Función actual | Estado | Nota |
|---|---|---|
| Inicio y pendientes, buscador de estudiantes | ✅ | «Hola, <nombre>», Pendientes (acuerdos propios, con vencidos), Registros (30 días), Registro rápido (Entrevista, Anotación positiva, Anotación negativa, Atraso, Observación), bandeja de pendientes con «Marcar como cumplido» y «Sus últimos registros». «Estudiantes»: búsqueda por nombre o RUN y filtro por curso. El panel con indicadores y alertas sigue en «Alertas y agenda» |
| Modal «Nuevo registro» | ✅ | Tipos de la versión anterior por grupo, montados sobre `student_events` y la asistencia mensual (atraso, inasistencia y justificación se guardan en el día de cada estudiante); hasta 8 estudiantes (60 en asistencia, con «Curso completo»), acuerdos con responsable y plazo, «Adjuntar archivo» (va a Drive con `files.upload`; en `evidences` solo queda el id del archivo, con la confidencialidad, el área y los destinatarios del registro), «Marcar para seguimiento» (`flags.requiere_seguimiento`, listado en «Alertas y agenda») y «Registro sensible» (solo mi área, que es donde se elige el área si el perfil tiene varias, o reservado). El protocolo siempre es reservado. Lógica en `lib/libroRegistro.ts`, probada contra la política del simulador |
| Editar, anular y cumplir | ✅ | Editar y anular (con motivo; queda `status: 'anulado'` y se ven con «Ver anulados») solo para el autor o `libro.edit_fichas`, nunca sobre registros reservados. Sin cambios en el backend |
| Cursos y ficha de curso | ✅ | Tarjetas con estudiantes y profesor jefe; tabla con A+ / A− / Atr. / Ina. / Ent., «Pasar inasistencias» y «Registrar atrasos» (solo `libro.attendance_edit`) y «Últimos registros del curso». Pestañas extra para conservar asistencia, paneo, acuerdos y documentos |
| Ficha del estudiante (línea de tiempo, documentos, planes, notas) | 🟡 | Resumen (contacto del apoderado, registros del año, acuerdos abiertos, último registro), Registros, Apoyos y Documentos como en la v2 (los documentos con confidencialidad «Área» quedan en el área de quien los sube); además Asistencia, Notas, Ficha y Años anteriores. Falta el historial de años anteriores en la misma línea de tiempo |
| Registro rápido por lista | ✅ | «Registrar → Registro rápido»: anotación positiva, negativa u observación para varios estudiantes del curso a la vez |
| Asistencia: rápida, panel, mensual, justificada, control | 🟡 | Toma del día (P/A/T/J) y grilla mensual; el servidor calcula los totales y conserva los migrados. La marcan el equipo directivo y los paradocentes; los docentes la consultan. Faltan el respaldo de la justificación y el control por curso |
| Enfermería: atención rápida, panel, estadísticas, seguro escolar (ISL), salud | 🟡 | Panel con estadísticas del día y del mes, atención desde la búsqueda y hoja imprimible del seguro escolar. Falta la ficha de salud |
| Entrevistas: agenda, calendario, registro, firmadas, previas, informe, metas | 🟡 | Agenda de entrevistas (acuerdo con fecha y hora) con próximas y pasadas sin cerrar; faltan la firma y el informe |
| Cartas con formatos y plantillas de correo | ❌ | |
| Acuerdos y alertas de acuerdos vencidos | ✅ | Alertas de acuerdos vencidos, 3+ anotaciones negativas en 30 días e inasistencias reiteradas |
| Actas y consejo de curso | ❌ | |
| Reuniones (incluye paneo) | 🟡 | Hay pestaña «Paneo y reuniones»; falta el flujo completo |
| PIE y planes (PAI, PACI, otros) | 🟡 | Hay planes; falta la vista PIE por curso |
| Traspaso de curso y cierre de ciclo | ❌ | Solo se migraron 2 traspasos con análisis |
| Cierre de año escolar y paso de curso | ✅ | «Mantenimiento → Año, respaldo y plataforma»: cierre reanudable de los 3 servicios, y paso de curso con propuesta por curso, excepciones por estudiante, vista previa y correcciones. «Años anteriores» en la ficha del estudiante muestra el curso, registros, acuerdos, asistencia, notas y documentos de ese año |
| Riesgos por curso, resumen de curso, cursos sin reportes | ❌ | |
| Reportes, presentaciones y exportaciones (PPT/PDF) | ❌ | |
| Prebásica (evaluación propia) | ❌ | |
| Cargas masivas, asignación de cursos por persona, accesos, auditoría | 🟡 | Hay importación y auditoría en Administración |
| Historial por funcionario y reporte de funcionarios | ❌ | |
| SIGE (exportación) | 🟡 | Hay importación de estudiantes «SIGE»; falta la exportación |
| Lector de atención (código o credencial) | ❌ | |

## 3. Gestión (actividades, personal y espacios)

| Función actual | Estado | Nota |
|---|---|---|
| Actividades del día y semana con PDF | ✅ | «Parte diario» (ausencias y coberturas, cursos sin clases, actividades, talleres y cumpleaños; imprimir o copiar texto) y «Hoja semanal» en carta apaisada con el formato del colegio |
| Semana (igual a la publicada) | ✅ | Barra del día compartida con Hoy, «Semana N de clases», ausencias por día, bandas de información y cumpleaños, estudiantes, funcionarios (reuniones fijas agrupadas por tipo) y talleres y reforzamientos de `weekly_matrix`. Orden cronológico, modo edición (mover de día o de sección, editar, eliminar con deshacer, posibles duplicados y «Unir repetidos»), arrastrar, «PDF carta», «Boletín del viernes» (copiar, WhatsApp, Gmail) y cumpleaños (`core.users`). Cada línea de una reunión fija, taller o reforzamiento abre «Quitar solo esta semana» (`excluded_dates`), «Terminar desde este día» (`valid_to`, o se elimina si no alcanzó a empezar), «Cambiar solo el día» (actividad con `fixed_override_id`) y «Cambiar todas las semanas», con deshacer y `expectedRev` |
| Calendario mensual | ✅ | «Calendario» (`/calendario`): hitos del mes (`monthly`), píldoras de meses con su cantidad, filtros por sección, «Ver rutina», etiquetas de semana lectiva arrastrar un evento para cambiarlo de día (`expectedRev`) y «Revisar y unir repetidos (N)», que aparece solo si hay repetidos: hitos del mensual que también están como actividad de la semana el mismo día; al unirlos queda el hito con la hora y el detalle semanal |
| Formulario de actividad | ✅ | El mismo en Hoy, Semana y Calendario: sección, hito del mes, página web, detalle por líneas y subsecciones, «Horarios de los cursos», «Duplicar +7 días» y el aviso «Cosas por resolver»: lugar ocupado (otra actividad, actividad fija, clase o reserva a la misma hora) y curso con evaluación ese día (calendario de evaluaciones, si el perfil lo ve, o una prueba del calendario) |
| Cursos sin clases | ✅ | Pantalla de gestión con validación en el servidor (`/sin-clases`, fuera del menú como en la publicada; se abre desde Hoy); se muestran en Hoy, Semana, el parte diario y la hoja semanal |
| Ausencias, permisos y reemplazos | ✅ | Formulario «Registrar ausencia» igual al publicado (persona de la nómina o nombre libre en `absences.name`, motivo, tramo día completo/mañana/tarde/por horas, días corridos, observación y aviso de bloques sin docente); conserva `jornada`, `replacement_mode`, `block_coverages` y `course_rules`. Ficha de la ausencia con reemplazo para todo el período (por bloques en Hoy, una persona o sin reemplazo). «Generar 08:00» abre el parte diario en una ventana: copiar la tabla o la imagen, descargarla, WhatsApp o Gmail |
| Permisos administrativos | ✅ | `/permisos-adm`: calendario lun–vie del mes, solicitudes por resolver (`leave.resolve`), permisos vigentes y próximos y días administrativos del año por funcionario (completos, medios, total, fechas y «Total colegio»), con toda la nómina activa aunque tenga 0 (igual en Licencias, solo si se consultó el libro de ese año; si no existe, dice «No hay datos de…»). El nombre del mes vuelve al mes actual. En el celular el calendario es una agenda vertical. Con el perfil Docente la misma entrada abre la solicitud con material por bloque. `/permisos` queda como alias |
| Licencias médicas | ✅ | `/licencias`: calendario con «Solo licencias médicas / Incluir otras ausencias», licencias del mes con reemplazos y estado, vigentes y próximas («en curso») y días de licencia del año (corridos y hábiles) de toda la nómina activa. Al incluir otras ausencias, también se suman a vigentes y próximas |
| Carta Gantt (PME) | ✅ | Áreas PME con color, filtros de año, semestre, área y responsable, «Mostrar tareas hechas», semanas 1–42 con recesos de `school_weeks`, fila «Hitos del calendario» (sección INFO) y modales de proyecto y tarea |
| Datos y nóminas | ✅ | `/datos` («Configuración»), abre en «Datos y conexión» como la publicada: Vista docente con «Ver como», «Descargar base unificada (.xlsx)» (libro armado en el navegador con `lib/xlsx.ts`: una hoja por tabla de Actividades que el rol puede leer + LEEME), «Agregar desde archivos originales» y «Actualizar / agregar a la base» (llevan a Mantenimiento → Importar planillas, con `core.imports`), Limpieza del calendario con «Revisar y unir repetidos», Conexión (Sincronizar ahora, Estado e historial de guardado, Recargar todo desde la Hoja, Cerrar sesión y borrar datos de este equipo), Roles e Ingresos a la plataforma (último ingreso y cantidad por persona, `admin.accessSummary`, con enlace a la Bitácora, `core.audit`). Pestañas Funcionarios, Cursos, Espacios, Matriz fija y Semanas lectivas con conteos, buscador y columnas ordenables; edición según permisos de cada tabla. Pestaña «Preparar año» (`/preparar-anio`, `core.gestion_edit`): semanas lectivas desde las fechas del colegio, copia de actividades permanentes eligiendo cuáles y tareas PME del año nuevo; con vista previa y repetible sin duplicar. `/personal` queda como alias. Falta la casilla «Abrir la app en la vista docente en este dispositivo»: necesita guardar una preferencia por equipo y la plataforma solo usa `sessionStorage` |
| Revisión de datos | ✅ | `/revision-datos` («Modo secreto»): errores, cosas por revisar y datos por completar calculados en `lib/revisionDatos.ts` (funcionarios activos, horario, cursos, espacios, matriz fija, ausencias, calendario y semanas). «Ignorar» dura la sesión (`sessionStorage`). Las pestañas por tipo de dato muestran siempre el total y la lista combina el indicador elegido con la pestaña; la tarjeta elegida se compacta en una fila y la lista crece de a 60 («Mostrar 60 más (quedan N)») |
| Pie del menú de Actividades | ✅ | «Sincronizado / Sincronizando…» según las solicitudes en curso y, para gestión, «Acciones pendientes» con número (reemplazos sin cubrir de los próximos 10 días hábiles, solicitudes por responder y revisión de datos) |
| Espacios y reservas | ✅ | «Espacios» como en la publicada: edificios con su cantidad, tarjetas con % de ocupación (bloques/sem.), ficha con reservas de la semana y ocupación fija, reservar sin cruces y ordenar (`core.admin`) |
| Actividades permanentes | ✅ | «Actividades permanentes» (`/permanentes`, `weekly_matrix`): vistas Lista y Semanal, categorías con cantidad, «Solo vigentes», «Hasta», «Terminó» y «No se hace»; crear, editar y eliminar (borrado lógico) con `expectedRev` |
| Personal: ficha, cargo, horas de contrato, lectivas y no lectivas, jornada, cumpleaños | ✅ | Datos y nóminas → Funcionarios: directorio, ficha con horario semanal y horas por tipo de bloque; horas de contrato (solo `core.users`) y cumpleaños editables en Usuarios y permisos; cumpleaños en Hoy y Semana |
| Vista docente (portal docente) | ✅ | Con el perfil Docente el menú cambia a Inicio y pendientes, Mi día, Mi semana, Pedir espacio y Permisos administrativos (material por bloque para los reemplazos) y la cabecera del menú dice «Portal docente». UTP puede «Ver como» a un docente. Falta subir archivos al material del permiso: `files.upload` de API_MATERIAL los deja como material `pendiente` del banco, invisible para quien reemplaza; requiere en el servidor una carpeta o tipo propio legible por el reemplazo |

## 4. Planificación y dotación (horarios)

| Función actual | Estado | Nota |
|---|---|---|
| Horarios por curso y docente, jornadas y franjas | ✅ | «Horarios» (`/horarios`): Por curso, Por docente / PIE y Sábana, con bloques sin docente achurados o con su reemplazo y «Sin clases». Con `core.gestion_edit` se arrastra un bloque a otra celda (se mueve o se intercambia, conservando su duración), se toca un bloque para editarlo o eliminarlo y una celda vacía para crear uno (`schedule_blocks`, `expectedRev`); el resto ve la ficha de solo lectura. En móvil se mueve desde el editor |
| Repartir electivos, asignaturas y sedes | ✅ | «Asignación (SR)»: hoja por ciclo, franjas y electivos (reorganizar 7 + 7 + 7, repartir sin repetir docente, mover entre franjas). «Cursos, sedes y bloques»: cursos (jornada, sala, jefatura, plan, capacidad), sedes, espacios físicos, asignaturas y bloques de horas con recreos deducidos. Requiere API_CORE 0.8.0 |
| Docentes y carga (planilla con SR / SEP / PIE, tabla 65/35, jefatura según Orientación, estados, orden y filtros, ventana de asignaturas, impresión) | ✅ | «Mantenimiento → Docentes y carga» (`/dotacion`, permiso `core.dotacion`). Datos en `staffing_*` de `DB_CORE`, migrados desde `Dotacion_UTP` (`etapa4_dotacion`). Requiere API_CORE 0.7.0. El menú de Mantenimiento sigue el orden de la plataforma anterior (Resumen, Importar planillas, Docentes y carga, Asignación, PIE, Cursos/sedes/bloques, Actividades no lectivas, Parámetros y FET, Horarios por curso, Horario del docente, Ocupación de espacios, Entrega de carga, Año/respaldo; Usuarios y Bitácora en «Plataforma») |
| Horas PIE (decreto 170) y otros cálculos de dotación | ✅ | «PIE (decreto 170)»: horas por curso (NEET/NEEP, JEC, requeridas, docente diferencial, contrato 65/35, otros profesionales, coordinación) y carga de docentes PIE. «Resumen» con pasos sugeridos, diagnóstico y horas por asignatura y ciclo. Requiere API_CORE 0.8.0 |
| Horarios del año planificado, generador y FET | 🟡 | «Parámetros y FET» (reglas generales y por docente, exportar `.fet` e importar su resultado), «Horarios por curso» (ubicar, mover, fijar y quitar bloques con el motivo cuando no caben, bloques sin clases, generación automática, importación CSV/JSON y Excel UTP y oficial) y «Ocupación de espacios» (uso semanal por sala y resumen). «Importar planillas»: DOTACIÓN en JSON/CSV (sin leer colores ni negritas de Excel) y cargas masivas. «Simular y publicar…» en «Horarios por curso» lleva lo planificado al horario del libro del mismo año (nuevos, cambian, se quitan, iguales; avisa docentes sin cuenta, vacantes, choques, horas sin ubicar y cursos sin par; conserva lo creado o cambiado a mano salvo que se pida lo contrario). Antes del cierre solo simula. Requiere API_CORE 0.9.0 |
| Documentos de dotación y respaldo o restauración | ✅ | «Actividades no lectivas», «Horario del docente» (hoja con distribución 65/35, bloques no lectivos, colación, entrada y salida; impresión y Excel), «Entrega de carga» (documento por docente y planilla consolidada; impresión y Excel) y «Año, respaldo y plataforma» (año de trabajo, copiar año, respaldo y restauración en archivo, empezar de cero, tabla 65/35 y datos del establecimiento). Requiere API_CORE 0.9.0 |

## 5. Banco de Material y Planificación

| Función actual | Estado | Nota |
|---|---|---|
| Menú igual al publicado | ✅ | 15 secciones en el mismo orden y con los mismos nombres: Mi planificación, Calendario Evaluaciones, Enviar material a copiar, Todos los ciclos, 1° Ciclo, 2° Ciclo, Enseñanza Media, Profesores, Buscador global, Estándares SIMCE, Trayectorias SIMCE, Resultados DIA (Pronto), Cobertura OA y privacidad, Revisión docente y Reubicaciones. Conteos por ciclo, por revisar y de Mi planificación en el menú, y «N recursos · 0 PII» al pie. Faltan los accesos externos del pie (carpeta de Drive, planilla y atlas) porque llevan identificadores de Drive |
| Banco por ciclo (curso, asignatura y unidad) | ✅ | «Todos los ciclos» y una entrada por ciclo: selectores de ciclo, curso y asignatura con conteo y % de OA con material, «Selector visual» por pasos, pestañas de unidad con conteo, búsqueda, panel «Filtros» (tipo, origen, año o versiones, agrupar versiones) con chips activos, y panel de OA MINEDUC con vínculo SIMCE, estándares y «Ver recursos». En 1° y 2° Medio, Ciencias Naturales se muestra separada en Biología, Física y Química con Unidad 1 a 4, como antes. Incluye los 5.478 materiales del banco anterior (`etapa3_banco`) |
| Tarjeta de material | ✅ | Tipo de archivo, tipo, origen, año, versiones agrupadas con la más nueva marcada (★), extracto del encabezado, OA y unidad; acciones Vista previa, Drive/Docs/Slides/Sheets, Reubicar (solo `material.relocate`) y Planificar |
| Vista previa del archivo | ✅ | Visor de Drive con la cuenta institucional; en Word, pestañas «Google Docs (todas las páginas)», «Modo editor» y «Visor Drive». Encabezado validado, OA vinculados para copiar, cambiar versión, descargar, solicitar copias y copiar enlace para Classroom |
| Buscador global | ✅ | «Buscador Rápido»: tarjetas o tabla paginadas, curso, asignatura y tipo, «Más filtros» (ciclo, unidad, origen, año o versiones, agrupar versiones, solo mis aportes) y «Aportar material» |
| Mi planificación | ✅ | Reemplaza la cesta: cabecera de la clase, OA consolidados, recursos por momento (inicio, desarrollo, cierre) con nota, copiar para Classroom, ficha `.md`, imprimir y «Llevar al Planificador». Se guarda en la pestaña (`sessionStorage`), no en `localStorage` como antes |
| Reubicaciones | ✅ | La reubicación se aplica de inmediato en el servidor (`expectedRev`) y queda en el historial del material (`relocation_log`, últimas 20), con «Reportado por» opcional: pestañas Correcciones (con «Deshacer»), Por revisar (aportes de docentes) y Archivo y cuarentena. Antes era una cola en cada navegador |
| Resultados DIA | 🟡 | Pantalla con su estructura y estado vacío; faltan los datos del DIA |
| Tablero de planificación (tipo hoja de cálculo, colores SR/SEP/PIE) | ✅ | Es «Docentes y carga» de Mantenimiento: ver §4 |
| Calendario de evaluaciones | ✅ | «Calendario Evaluaciones» igual al publicado: formulario «Agendar» en la página (fecha, curso, asignatura, tipo, título u OA, observaciones y OA del catálogo opcionales), aviso de carga diaria y pestañas Lista y Calendario con filtros por curso y mes. Compartido en el servidor (tabla `evaluations`, API_LIBRO 0.6.0); antes era un historial en cada navegador |
| Catálogo de OA por unidad y ejes (Bases Curriculares, incl. electivos HC) | ✅ | «Currículo y SIMCE» y selección de OA en el Planificador (catálogo 2026.1) |
| Cobertura de OA y preparación | ✅ | «Cobertura Curricular OA y Preparación de Material»: tarjetas por ciclo con avance, filtros por ciclo y curso, «Solo unidades con OA faltantes», OA con y sin material para copiar y «Explorar» en el banco. «Verificador de Privacidad (PII/NEE)» antes de subir a Drive: revisa texto pegado o un archivo `.txt`/`.csv` en el navegador y muestra solo conteos (RUN, correos, teléfonos, diagnósticos NEE y fichas). Falta leer Word o PDF en el verificador |
| Estándares SIMCE: descriptores y vínculo con los OA | ✅ | «Estándares SIMCE» con pestañas Plan Anual, Por Curso y Unidad y Por Documento: ciclo, curso y asignatura con su vínculo (directo o progresión), estándares por eje con los tres niveles, OA para copiar y recursos del banco, pauta por unidad y estándares de cada documento oficial con sus OA. El Planificador guarda los estándares de los OA elegidos. Faltan los enlaces al PDF oficial y a las planillas porque llevan identificadores de Drive, y los textos de orientación por OA, que no están en el catálogo |
| Trayectorias SIMCE (malla, mapa, escalera, subir de nivel) | ✅ | «Trayectorias SIMCE» con las cuatro pestañas: Malla Interactiva (1° básico a 2° medio por asignatura, iluminar estándar, relaciones de progresión y brechas sin material), Mapa de Trayectorias (diagrama OA → estándar, cobertura completa o tramo inmediato, ruta con material del banco), Escalera 2°B → 2°M con lente por nivel y puntajes de corte, y Subir de Nivel con los tres saltos (los OA clave son los de la cobertura completa del estándar, como antes). Solo con el catálogo. Diferencias: la malla resalta las relaciones en vez de dibujar flechas y las líneas de la escalera salen de las familias de códigos del catálogo, no de una lista curada |
| Revisión de material por docente (auditoría UTP) | ✅ | «Revisión Exhaustiva de Material Docente» (`/revision-material`, tabla `material_reviews`, API_MATERIAL 0.5.0, solo UTP/admin): resumen, ciclos, tarjetas por docente con vista consolidada, patrones por categoría, filtros (severidad, ciclo, año, curso, asignatura), documentos con vista previa de la copia destacada, original, hallazgos y sugerencia, pauta de retroalimentación por docente, CSV y seguimiento. Falta «Abrir carpeta errores» porque lleva un identificador de Drive |
| Impresión y copias | ✅ | «Enviar material a copiar» (`/copias`, tabla `copy_requests`, API_MATERIAL 0.4.0): solicitud desde el banco o un archivo propio (curso, copias, fecha, caras, impresión, terminación), copiar la solicitud y borrador de correo, historial de solicitudes; antes vivía solo en cada navegador. «Cola de impresión» por fecha con estados (tomar, lista, entregada, rechazar con motivo) para `material.copies` e impresión de la cola |
| Reubicación en Drive | ✅ | «No corresponde» archiva y «Privacidad PII» envía a cuarentena (mueve el archivo en Drive) |

## 6. Orden de trabajo

1. **Marca y navegación** (§1). Sin cambios de servidor.
2. ✅ **Catálogos oficiales:** OA por unidad, ejes, electivos y la matriz de estándares SIMCE (datos públicos del MINEDUC), en `apps/web/public/catalogo/oa-catalog.json`. Se generan con `scripts/catalogo/importar-catalogo.ts`. Habilita cobertura, estándares, trayectorias y el tablero de planificación. Falta Educación Parvularia (Pre-Kínder y Kínder): no venía en las planillas de origen.
3. ✅ **Libro de Clases de uso diario:** registro rápido por lista, toma de asistencia, panel de enfermería con seguro escolar, agenda de entrevistas y alertas de acuerdos. Requiere API_LIBRO 0.5.0 (validación de asistencia en el servidor).
4. ✅ **Gestión diaria:** PDF de actividades, cursos sin clases y datos de personal. Requiere API_CORE 0.6.0 (validación de cursos sin clases, cumpleaños y horas).
5. ✅ **Material:**
   - 5a ✅ banco visual, vista previa, cesta, cobertura de OA y «Aportar material» con el catálogo. Requiere API_MATERIAL 0.3.0 (acepta los id largos del catálogo de OA).
   - 5b ✅ tablero de planificación («Docentes y carga», API_CORE 0.7.0) y calendario de evaluaciones (API_LIBRO 0.6.0).
   - 5c ✅ trayectorias SIMCE (sin cambios de servidor), impresión y copias (API_MATERIAL 0.4.0) y revisión de material por docente (API_MATERIAL 0.5.0).
   - 5d ✅ paridad de Clases y Material, primera parte: menú, banco por ciclo, tarjeta, vista previa, Mi planificación, Buscador global, Profesores, Resultados DIA y Reubicaciones (sin cambios de servidor). Segunda parte: Calendario Evaluaciones, Enviar material a copiar, Estándares SIMCE, Trayectorias SIMCE, Cobertura OA y privacidad y Revisión docente.
6. **Cierre de año y reportes:** traspaso, cierre de ciclo, actas y consejo, reportes y presentaciones.
7. **Planificación y dotación:** edición de horarios, electivos, horas PIE y FET.

Cada bloque va en su propia rama con pruebas, y se publica para que el grupo piloto lo valide antes de seguir.
