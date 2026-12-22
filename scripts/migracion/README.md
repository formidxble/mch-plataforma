# Migración de datos (local, fuera de Git)

Herramienta: `scripts/migracion/importar.ts` (Node ≥ 22.18, sin dependencias extra). Sigue `docs/06 §3`.

## Reglas

- Los archivos reales van **solo** en `datos/` (ignorada por Git; la herramienta rechaza otras rutas).
- Nunca pegar datos reales en issues, PR, chats ni en el repositorio.
- El token de administrador dura 10 minutos: se obtiene con `emitirTokenPrueba` en el editor de API_CORE
  (cuenta institucional) y se usa como variable de entorno; no se guarda en archivos.

## Preparación

```bash
export MCH_API_CORE_URL=https://script.google.com/macros/s/<id>/exec
export MCH_API_LIBRO_URL=https://script.google.com/macros/s/<id>/exec
export MCH_API_MATERIAL_URL=https://script.google.com/macros/s/<id>/exec
export MCH_TOKEN=<token de emitirTokenPrueba>
```

Cada archivo (CSV con coma, punto y coma o tabulador, o JSON) tiene en la primera fila los campos del esquema de
`docs/02` (índices y payload juntos). Listas y objetos se escriben como JSON dentro de la celda
(`["crs_1a","crs_1b"]`).

## Orden recomendado

| Paso | Tabla | Comando |
| --- | --- | --- |
| 1 | `courses` (ids `crs_<slug>` propios, p. ej. `crs_1ba`) | `node scripts/migracion/importar.ts --tabla courses --archivo datos/cursos.csv` |
| 2 | `users` (id estable por correo) | `... --tabla users --archivo datos/funcionarios.csv --ids email` |
| 3 | `students` (id estable por RUN, sin exponerlo) | `... --tabla students --archivo datos/estudiantes.csv --ids rut` |
| 4 | `spaces`, `school_weeks`, `weekly_matrix`, `schedule_blocks`, `calendar_events` | `... --tabla schedule_blocks --archivo datos/horarios.csv --anio 2026` |
| 5 | Libro vigente: `grades`, `attendance` (y eventos vigentes transformados) | `... --tabla grades --archivo datos/notas.csv --anio 2026` |
| 6 | `materials` (conservando los `drive_id` existentes) | `... --tabla materials --archivo datos/materiales.csv` |

- `--simular` muestra el primer registro sin enviar nada.
- Reimportar el mismo archivo es seguro: lo que no cambió queda «sin cambios».
- `--ids rut|email` guarda el mapa en `datos/mapa-ids.json`: **respaldar ese archivo** junto a los datos (sin él,
  una reimportación crearía ids nuevos).
- Las referencias entre tablas (`course_id`, `user_id`, `student_id`) deben usar los ids finales: importar primero
  cursos, funcionarios y estudiantes y luego completar las demás tablas con el mapa de ids.

## Verificación antes del corte

```bash
node scripts/migracion/importar.ts --tabla students --conteo
node scripts/migracion/importar.ts --tabla student_events --anio 2026 --conteo
```

Comparar los conteos por curso con la fuente original y revisar en la plataforma, con una cuenta de cada perfil,
que cada persona ve lo que corresponde (docente, PIE, convivencia, enfermería, UTP, admin).

## Documentos de otras cuentas (evidencias)

Los archivos del sistema anterior que pertenecen a otras cuentas del colegio no se pueden mover a la carpeta
restringida. `copiar-archivos.ts` los **copia** a `LIBRO_EVIDENCIAS_FOLDER_ID` con `admin.copyLegacyFiles` (solo
admin, lotes de 20) y guarda `datos/mapa-drive.json` (id original → copia), que se usa para armar `evidences`:

```bash
node scripts/migracion/copiar-archivos.ts --archivo datos/drive-ids.json
```

Si el token vence a mitad de camino, se emite otro y se vuelve a ejecutar: retoma donde quedó. Los originales no
se modifican; revisar después con sus dueños si se archivan o se dejan de compartir.
