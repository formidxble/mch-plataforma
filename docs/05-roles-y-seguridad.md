# 05 · Roles, Permisos (RBAC) y Seguridad (Ley N° 21.719)

## 1. Modelo de identidad única y acceso

- **Ingreso principal:** Google Identity Services restringido al dominio institucional **`@andaliensur.cl`** y contrastado contra `DB_CORE.users` (`status === 'active'`).
- **Bootstrap seguro:** `auth.bootstrap` nunca entrega la lista de funcionarios ni correos antes de autenticar.
- **Sesiones y equipos compartidos:**
  - Token JWT firmado con HMAC-SHA256 (`exp` = 6 horas) guardado solo en memoria / `sessionStorage`.
  - Cierre automático tras **20 minutos de inactividad** (con aviso previo de 60 segundos).
  - En `logout` se limpia por completo el token, `sessionStorage` y la caché local `IndexedDB` del navegador.

---

## 2. Perfiles base y permisos granulares (RBAC unificado)

Cada funcionario tiene **1 perfil base** (que define permisos por defecto) + ajustes granulares opcionales + `assigned_courses[]` (vacío = todo el establecimiento si el perfil lo permite; con lista = alcance acotado a esos cursos):

| Perfil base | Acceso a Gestión (`API_CORE`) | Acceso a Libro (`API_LIBRO`) | Acceso a Material (`API_MATERIAL`) |
| --- | --- | --- | --- |
| **`admin`** | Total (incluye lazy-load de Administración, cargas masivas, cierre de año, RBAC, auditoría, respaldos) | Total (incluye confidenciales si tiene permiso `libro.protocolos`) | Total (incluye reubicación Drive y cuarentena PII) |
| **`directivo_utp`** | Lectura y edición de calendario, coberturas, horarios, espacios, PME | Fichas, eventos de estudiante/curso, notas, planes, reportes | Total + auditoría de cobertura y reubicaciones |
| **`convivencia`** | Vista docente + lectura calendario/horarios | Total convivencia, entrevistas, acuerdos, planes, **asistencia** y **`libro.protocolos`** (confidenciales) | Solo lectura |
| **`pie`** | Vista docente + lectura calendario/horarios | Fichas de sus cursos/estudiantes PIE, eventos área PIE, planes PIE, respaldos | Lectura + planificación |
| **`docente`** | **Vista docente** (Mi día, Mi semana, Pedir espacio, Permisos con material) | Sus cursos asignados (`assigned_courses`): registro de eventos, acuerdos, paneo de curso, asistencia/notas lectura | Banco de material + Planificación de unidades y clases |
| **`asistente_enfermeria`** | Vista docente | Registro rápido (`anotacion`, `enfermeria` + Seguro ISL, asistencia/atrasos) **sin acceso a historial confidencial ni fichas sensibles** | Sin acceso o solo lectura básica |
| **`paradocente`** | Vista docente | Solo **toma y corrección de asistencia** (`libro.attendance_edit`) de todo el colegio, o de sus cursos si tiene `assigned_courses`. Ve la lista de estudiantes sin RUN ni dirección; **no ve fichas, registros, acuerdos ni planes** | Sin acceso |

> **Asistencia (decisión del colegio, diciembre de 2026):** la marcan y corrigen el equipo directivo (`admin`, `directivo_utp`, `convivencia`) y los paradocentes (`paradocente`). Los docentes solo la consultan.

> **Implementación:** los permisos por defecto de cada perfil están en `backends/shared/rbac.ts` (`ROLE_PERMS`) y la política de lectura/escritura de `API_CORE` en `backends/api-core/src/policy.ts`. Son una traducción de esta tabla y **deben validarse con el colegio**. `libro.protocolos` nunca viene por defecto con `admin`: se otorga explícitamente.

### Permisos atómicos verificados SIEMPRE en el servidor
- `core.admin` · `core.users` · `core.imports` · `core.year_close` · `core.audit` · `core.gestion_edit` · `core.pme_view` · `core.pme_edit` · `core.dotacion` (planificación de dotación: contratos y carga del año siguiente; por defecto `admin` y `directivo_utp`)
- `libro.view_fichas` · `libro.edit_fichas` · `libro.create_events` · `libro.quick_only` · `libro.protocolos` · `libro.course_events` · `libro.attendance_edit` · `libro.reports`
- `material.view` · `material.plan_edit` · `material.relocate` · `material.quarantine_admin` · `material.copies` (atiende la cola de fotocopiado; por defecto `admin` y `directivo_utp`, y se otorga a quien opere el multicopiado)

---

## 3. Reglas de confidencialidad y reemplazos temporales

### Niveles de confidencialidad en `student_events`, `evidences` y `plans`

Los planes PIE y de convivencia son siempre, al menos, `area`. Un PAI o PACI de nivel `area` lo leen (sin editar) quienes ven el curso; con `restricted` queda solo para su equipo. Enfermería atiende a todo el colegio (sin cursos asignados = todos) y ve las atenciones `area` de su área. Un acuerdo hereda la reserva del registro del que nace: solo lo recibe quien puede leer ese registro o quien es su responsable (API_LIBRO 0.6.1).

**Quién escribe los planes** (`plan_rules.ts`): los edita su área; `libro.edit_fichas` y admin, los que pueden leer. PAI y PACI son del área PIE y el Decreto 67, de UTP. El equipo del plan (`shared_with[]`: participantes y responsables de acciones) lo lee aunque sea de área; un responsable o participante solo cambia el avance de sus acciones y su propia valoración. Aprueban `libro.edit_fichas` y admin; si después otra persona cambia el contenido, la aprobación se anula.

1. **`normal`:** visible para todo funcionario autorizado a ver ese estudiante/curso (excepto perfiles `libro.quick_only`).
2. **`area`:** contenido visible solo para el autor, quienes tienen `libro.protocolos`, funcionarios de la misma área y personas de `shared_with[]` (ej. notas internas de orientación, PIE o salud). El resto con acceso al curso lo ve como **«reservado»** (mismo redactado que `restricted`, con `confidentiality: 'area'`): sabe que existe y de qué área es, pero no ve el contenido ni descarga el archivo. Los perfiles `libro.quick_only` no lo ven.
3. **`restricted` (Protocolos y casos reservados):**
   - Forzado automáticamente en servidor cuando `kind === 'protocolo'`.
   - Solo el autor, los usuarios explícitamente listados en `shared_with[]` y quienes tengan `libro.protocolos` reciben el contenido.
   - Para el resto de usuarios con acceso al estudiante, el servidor redacta el contenido antes de enviarlo (solo entrega `{ id, date, area, kind, restricted: true }` o lo omite según política).

**Implementación (`backends/api-libro/src/policy.ts`):** el redactado entrega solo `{ id, rev, date, area, kind, student_id, course_id, status, restricted: true }`. Las áreas de cada perfil están en `ROLE_AREAS` (`backends/shared/rbac.ts`). Los perfiles `libro.quick_only` solo ven registros `normal` de su área y los propios, y solo registran `atencion` del área `enfermeria`. Acuerdos, planes y evidencias de un estudiante deben llevar `course_id` para aplicar el alcance.

**Pedir acceso (`backends/api-libro/src/entrevistas_rules.ts`):** quien ve un registro redactado puede pedirlo con un motivo (`event.requestAccess`). Solo su autor o quien tiene `libro.protocolos` lo comparte o deja de compartirlo (`event.setAccess`); ni `admin` ni `libro.edit_fichas` bastan, tampoco por `mutate`. Ambas acciones quedan en la bitácora sin el motivo.

### Reemplazos docentes (`replaces_user_id`)
- Cuando un funcionario reemplaza a un titular con licencia médica:
  - En `API_CORE`: hereda el horario (`schedule_blocks`) del titular para cálculos de disponibilidad y coberturas.
  - En `API_LIBRO`: hereda los `assigned_courses` y permisos operativos del titular **excepto** el acceso a registros confidenciales (`restricted` o privados) creados por el titular.

---

## 4. Cumplimiento Ley N° 21.719 (Protección de Datos Personales)

1. **Planillas headless fuera del alcance humano:** elimina el acceso directo no auditado a datos sensibles de niños, niñas y adolescentes.
2. **Privacidad en el uso de IA externa (Groq):**
   - Nunca se envían nombres completos, RUN, correos, teléfonos ni diagnósticos clínicos a proveedores externos de IA.
   - Se aplica anonimización previa (`[ESTUDIANTE]`, `[RUN]`) y consentimiento explícito del profesional; toda llamada queda registrada en `DB_AUDIT_<AAAA>`.
3. **Auditoría inmutable y separada (`DB_AUDIT_<AAAA>`):**
   - Registra ingresos, intentos fallidos, mutaciones, apertura de archivos confidenciales, exportaciones y consultas de IA.
4. **Cero PII en GitHub (repositorio público):**
   - `.gitignore` bloquea `.xlsx`, `.xls`, `.csv`, `.pdf`, `.docx`, `real/`, `datos/`, `backups/`, `.env` y `.clasp.json`.
   - Las claves de API, IDs de libros reales y `JWT_SECRET` jamás se escriben en el código fuente: residen únicamente en `PropertiesService`.
   - En `API_MATERIAL`, la tabla `pii_quarantine` permanece estrictamente privada en Drive/Sheets y nunca se expone ni exporta al repositorio.
5. **Hardening Web:**
   - Content-Security-Policy (CSP) estricta en el frontend.
   - Escape obligatorio de todo contenido renderizado (prevención XSS).
   - Escritura `RAW` en Google Sheets v4 (prevención de inyección de fórmulas `=`, `+`, `-`, `@`).
