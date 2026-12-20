# 04 · Registro Único de Eventos (Estudiantes y Cursos), Acuerdos y Visor DIA

Este documento define el diseño funcional que reemplaza decenas de formularios y módulos redundantes por **dos registros simétricos guiados por configuración** (`student_events` y `course_events`), un sistema simple de **acuerdos con fecha** (`agreements`) y un **visor ligero de informes DIA**.

La configuración base está en [`schemas/event-catalog.json`](../schemas/event-catalog.json).

---

## 1. Registro único de estudiantes (`student_events`)

Toda interacción, atención o incidencia de un estudiante se guarda en **una sola tabla** (`DB_LIBRO_<AAAA>.student_events`) y se crea desde **un solo formulario inteligente** (tanto desde la ficha del estudiante como desde el acceso rápido).

### Flujo de captura
1. El usuario elige al estudiante (o ya está en su ficha).
2. El **área** (`area`) se preselecciona automáticamente según el perfil del funcionario (pudiendo cambiarla si tiene permisos en más de una).
3. El menú de **tipo de registro** (`kind`) se filtra según el área elegida.
4. Al elegir `kind` o activar **flags opcionales** (`tiene_acuerdos`, `seguro_escolar`, `requiere_seguimiento`, `confidencial`, `adjuntar_archivo`), el formulario despliega únicamente los bloques relevantes.

### Matriz `area × kind × flags`

| Área (`area`) | Tipos habilitados (`kind`) | Flags / bloques dinámicos |
| --- | --- | --- |
| `docente` | `anotacion`, `entrevista`, `observacion` | Polaridad (`positiva`/`negativa`), acuerdos con fecha, adjunto |
| `inspectoria` | `anotacion`, `entrevista`, `atencion`, `suspension`, `carta` | Días hábiles de suspensión, acuerdos con fecha, adjunto |
| `convivencia` | `entrevista`, `atencion`, `protocolo`, `derivacion`, `carta`, `suspension` | Confidencialidad automática en `protocolo`, `shared_with[]`, red externa, acuerdos |
| `pie` | `entrevista`, `atencion`, `observacion`, `derivacion` | Especialidad PIE, acuerdos con fecha, adjunto a Drive |
| `enfermeria` | `atencion` | **Switch "¿Activó Seguro Escolar ISL?"** → despliega campos de declaración imprimible + adjunto escaneado |
| `utp` | `entrevista`, `atencion`, `observacion`, `carta` | Acuerdos con fecha, vinculación académica |
| `orientacion` | `entrevista`, `atencion`, `derivacion` | Red externa, confidencialidad opcional, acuerdos |
| `direccion` | Todos los anteriores | Control y seguimiento institucional |

### Qué gana la ficha del estudiante
- **Una sola línea de tiempo cronológica** filtrable en un clic por área (`Todas`, `Convivencia`, `PIE`, `Enfermería`, `Inspectoría`, `UTP`, `Docente`), por tipo o por año.
- **Conteos e indicadores nativos:** los resúmenes de entrevistas y alertas preventivas se calculan directamente desde `student_events` a medida que los profesores y equipos registran (sin planillas intermedias en papel).

---

## 2. Registro lineal colectivo de cursos (`course_events`) y Paneo Continuo

Aplicando la misma simetría que en estudiantes, todo lo que ocurre a nivel de **curso completo** vive en `DB_LIBRO_<AAAA>.course_events`.

### Tipos de eventos de curso (`kind`)
| `kind` | Uso | Campos / flags específicos |
| --- | --- | --- |
| `paneo_comentario` | Comentario continuo del curso en cualquier momento del año (clima, avances, foco pedagógico, convivencia, PIE) | `dimension` (`pedagogica`, `convivencia`, `asistencia`, `pie`, `socioemocional`, `ritmo`, `general`) |
| `reunion_lineal` | Reunión lineal de gestión del curso (profesor jefe, UTP, convivencia, PIE, inspectoría) | `participants[]`, asistencia opcional con PIN, bloques temáticos, acuerdos del curso (`agreements`) |
| `reunion_apoderados` | Reunión de apoderados del curso | Tabla/resumen de asistencia de familias, temas tratados, acta adjunta, acuerdos |
| `consejo_evaluacion` | Consejo de evaluación / promoción escolar (Decreto 67) | Snapshot de indicadores de riesgo del curso, resoluciones por estudiante, participantes/PIN, acta |
| `acta_curso` | Acta formal o síntesis puntual de una instancia colectiva | Texto estructurado + adjunto firmado en Drive |
| `cierre_traspaso` | Corte formal de fin de año / cierre de ciclo (4° medio) | Generado desde el **Paneo continuo** + síntesis opcional con IA; exportable a PDF limpio |

### Cómo funciona la **Ficha de Curso (Paneo Continuo)**
En lugar de un módulo gigante de "Ficha de Traspaso" que solo se llena a fin de año, cada curso tiene una vista viva durante los 10 meses:
1. **Panel superior automático (solo lectura, en tiempo real):** matrícula actual, asistencia real y justificada del curso, alertas académicas (desde `grades`), alertas de convivencia/PIE/enfermería (desde `student_events`) y acuerdos abiertos del curso.
2. **Muro / Paneo de comentarios del curso:** espacio abierto durante todo el año donde docentes, UTP, PIE y Convivencia dejan comentarios etiquetados por dimensión (`paneo_comentario`).
3. **Línea de tiempo lineal del curso:** historial ordenado de reuniones lineales, reuniones de apoderados, actas y consejos de evaluación.
4. **Cierre / Traspaso de fin de año:** en diciembre, el equipo revisa el paneo acumulado, redacta (o sintetiza con IA) las recomendaciones finales para el equipo del próximo año y guarda un `cierre_traspaso` imprimible en PDF.

---

## 3. Acuerdos con fecha (`agreements`) en lugar de agenda compleja

En lugar de construir un sistema pesado de calendario/agendamiento de citas, la plataforma usa **una sola entidad `agreements`** (tanto para estudiantes como para cursos):

- Todo acuerdo tiene: `text`, `scope_type` (`student` | `course`), `scope_id`, `event_id` (origen), `responsible_id`, `due_date` (fecha comprometida), `status` (`pendiente` | `en_proceso` | `cumplido` | `no_cumplido` | `reprogramado`).
- Si un funcionario quiere recordar una próxima entrevista o revisión con un apoderado/curso, simplemente crea un acuerdo/compromiso con fecha (`due_date`).
- **Vista de usuario ("Mis acuerdos y fechas"):** lista simple ordenada cronológicamente (vencidos en rojo, esta semana, próximos) con marcado rápido (`Cumplido`, `Reprogramar fecha`, `Ir a la ficha`).

---

## 4. Espacio DIA y reportes externos (visor sin parsers)

Mientras los resultados DIA no estén sistematizados en una estructura de datos fija:
- No se construyen parsers complejos de PDF ni Excel para DIA, Cuestionario de Condiciones, Dominio Lector ni Pre-básica.
- Cada curso (y el nivel establecimiento/ciclo) dispone de una pestaña **Resultados DIA / Informes** alimentada por `evidences` con `kind` = `dia_pdf` (archivo en Drive visto embebido) o `google_site` (enlace/iframe a Google Sites o Looker Studio).
- Cuando en el futuro se decida sistematizar el DIA, se añade su tabla dedicada en `DB_LIBRO_<AAAA>` sin romper nada del núcleo.
