# `api-estudiantes` · Prototipo con Firestore

Prueba de concepto: los datos de estudiantes en **Firestore** (Santiago, `southamerica-west1`), siempre detrás de un servidor propio. Gestión y Material seguirían en Sheets. **Solo contiene datos ficticios** y aún no reemplaza lo descrito en `docs/01`.

## Probarlo
Requiere Node 22 y Java 21 o superior (para el emulador de Firestore). No usa ninguna cuenta de Google ni toca datos reales.

```bash
cd servicios/api-estudiantes
npm ci
npm run demo      # abre en http://localhost:8080
npm test          # 16 pruebas contra el emulador
```

La primera vez descarga el emulador. Los datos se borran al cerrar.

## Qué demuestra
| Regla | Dónde |
|---|---|
| Nadie entra directo a la base, solo el servidor | `firestore.rules` |
| Permisos por curso, perfil y sección; lo no permitido ni se lee | `src/politica.ts` |
| Los registros reservados se omiten sin revelar que existen | `src/repositorio.ts` |
| Toda lectura de ficha queda en la bitácora; sin bitácora no hay entrega | `src/repositorio.ts` |
| Dos ediciones a la vez no se pisan (`expectedRev`) | `src/repositorio.ts` |
| Quitar un permiso corta el acceso de inmediato | `src/servidor.ts` |
| Descarga de los datos de un estudiante para responder solicitudes | `exportar` |
| Ingreso con Google sin Firebase Authentication | `src/sesion.ts` |

## Quién ve qué
| Perfil | Cursos | RUT | Contacto | PIE | Salud | Registros |
|---|---|---|---|---|---|---|
| Docente | Asignados | No | Sí | Solo apoyos en la sala | No | Los no reservados y los propios |
| PIE | Asignados | No | Sí | Completo | No | + los internos de PIE |
| Enfermería | Asignados | No | Sí | No | Sí | Solo los de enfermería |
| Convivencia | Todos | Sí | Sí | Solo apoyos en la sala | Sí | + protocolos |
| UTP | Todos | Sí | Sí | Completo | No | Los no reservados y los internos de UTP |
| Administración | Todos | Sí | Sí | Solo apoyos en la sala | No | Los no reservados. Bitácora y exportación |

La exportación para el titular entrega a Administración todas las secciones, incluidas salud y PIE, y queda registrada. Estos permisos son una propuesta: deben validarse con el colegio.

## Antes de usarlo con datos reales
- [ ] Autorización del SLEP, proyecto de Google Cloud institucional y facturación.
- [ ] Evaluación de impacto y plazos de conservación (también para la bitácora).
- [ ] Clave de sesión en Secret Manager; cuenta de servicio con permiso mínimo.
- [ ] Respaldos programados y una restauración probada.
- [ ] Límite de intentos de ingreso y alertas ante accesos inusuales.
- [ ] Reemplazos docentes, adjuntos, asistencia, notas y migración desde Sheets.
- [ ] Prueba del contenedor y del ingreso real con Google (no se han ejecutado).

Variables en producción: `JWT_SECRET` (32 caracteres o más), `GOOGLE_CLIENT_ID`, `DOMINIO`. El modo demostración se niega a arrancar fuera del emulador local.
