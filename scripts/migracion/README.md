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

- `--simular` muestra los nombres de los campos, sin enviar nada.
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

## Completar lo ya cargado (`completar.ts`)

`importar.ts` **reemplaza** cada registro completo: sirve para la primera carga, no para volver sobre registros que
las personas ya usan. `completar.ts` compara tres versiones y agrega solo lo que falta:

| Versión | De dónde sale |
| --- | --- |
| Base | lo que se importó (`--base`; por defecto `datos/convertido/<tabla>.json`) |
| Objetivo | lo que se quiere tener (`--archivo`) |
| Vigente | lo que hay ahora en la plataforma (`sync`) |

```bash
# 1. Simular (es lo que hace si no se pide otra cosa): solo conteos
node scripts/migracion/completar.ts --tabla student_events --anio 2026 --archivo datos/convertido/etapa6/student_events.json
# 2. Enviar
node scripts/migracion/completar.ts --tabla student_events --anio 2026 --archivo datos/convertido/etapa6/student_events.json --enviar
```

- Un campo con valor en la plataforma no se toca. Uno que alguien vació a propósito tampoco se rellena.
- Un registro editado después de la carga (`updated_by` distinto de `--cargador`) se omite y se cuenta. Con
  `--incluir-editados` se agregan sus campos vacíos, sin corregir los que tienen valor.
- Los valores que cambiaron entre base y objetivo solo se escriben con `--corregir`, y solo si el vigente sigue siendo
  el de la base.
- Un registro eliminado en la plataforma no vuelve.
- Repetir el comando es seguro: vuelve a calcular qué falta. Si el token vence, se emite otro y se repite.
- `--local` compara base y archivo sin conectarse. Los ids omitidos quedan en `datos/_estado/completar-<tabla>.json`.

### Registros reservados

Con el token de administrador, los registros reservados de otras áreas llegan sin contenido (`restricted: true`).
Reimportarlos con `importar.ts` o rellenar lo recibido borraría datos. `completar.ts` nunca los lee: envía solo los
campos por agregar y `admin.completeBatch` los mezcla en el servidor con lo vigente, sin devolver el contenido. Si
alguien los editó después de la carga, se omiten. Los **acuerdos** de un registro reservado ni siquiera se entregan: se
cuentan como reservados y el servidor los completa solo si siguen como los dejó la carga. Con un servidor que no tenga esa acción, el comando se detiene antes
de escribir.

### Orden

Requiere API_CORE 0.10.0 y API_LIBRO 0.7.0 publicadas y `bootstrap` ejecutado (crea `course_sections`, `results` y
`libro_config`). **Hacerlo antes del cierre de año:** `admin.closeYear` deja el libro del año en solo lectura, y
`admin.promoteStudents` modifica a los estudiantes, que pasarían a contarse como editados.

1. API_CORE: `libro_config`, `students`.
2. API_LIBRO, con `--anio`: `student_events`; luego `agreements`, `evidences`, `plans`, `course_events`, `grades`,
   `attendance`, `course_sections` y `results`.
3. `student_events`, `agreements` y `plans` llevan `--corregir`: hay un nivel de reserva, textos cortados y estados.

## Lo registrado en el sistema anterior después de la carga

Se convierte un corte nuevo en su propia carpeta y se compara con lo que ya se cargó. Nunca se reemplaza
`datos/convertido/`.

1. **Exportar** como Excel (`.xlsx`), el mismo día y con el sistema anterior ya sin uso: `Registros_2026`,
   `Planes_2026`, `Base_Maestra` y `Gestion_2026`.
2. **Convertir** desde la carpeta del corte (los conversores usan rutas relativas a `datos/`):

   ```bash
   CORTE=datos/corte_AAAA-MM-DD
   mkdir -p $CORTE/datos/convertido $CORTE/datos/_conversion     # y dejar los 4 .xlsx en $CORTE/datos/
   cp datos/mapa-ids.json datos/mapa-drive.json datos/revision_perfiles.csv $CORTE/datos/
   cp datos/convertido/_existentes.json $CORTE/datos/convertido/
   cp datos/_conversion/*.py $CORTE/datos/_conversion/
   (cd $CORTE && for e in etapa1 etapa2 etapa6_libro comprobar_etapa6; do python3 -I datos/_conversion/$e.py || break; done)
   ```

   `mapa-ids.json` es imprescindible: sin él, los mismos estudiantes recibirían ids nuevos.
3. **Comparar y enviar** cada tabla, en el orden de arriba, primero sin `--enviar`:

   ```bash
   node scripts/migracion/completar.ts --tabla student_events --anio 2026 --corregir \
     --base datos/convertido/etapa6/student_events.json \
     --archivo $CORTE/datos/convertido/etapa6/student_events.json
   ```

   La base es la etapa 6 si ya se envió; si no, `datos/convertido/<tabla>.json`.

| Situación | Qué hace |
| --- | --- |
| Registro nuevo en el sistema anterior | se crea |
| Cambió solo en el sistema anterior | se actualiza |
| Cambió en la plataforma (o en ambos) | se omite y se cuenta; se revisa a mano con la lista de ids |
| Desapareció del sistema anterior | solo se informa; nada se elimina |
| Alguien lo ingresó a mano en ambos sistemas | quedan dos registros: revisar los nuevos por estudiante y fecha |

4. Estudiantes o funcionarios nuevos: comparar `students` y `users` antes que el libro, para que existan los enlaces.
5. Documentos nuevos: agregar sus ids a `datos/drive-ids.json`, ejecutar `copiar-archivos.ts`, copiar el
   `mapa-drive.json` actualizado al corte y repetir la conversión.
6. Al terminar, conservar la carpeta del corte: es la base de una eventual comparación siguiente.
