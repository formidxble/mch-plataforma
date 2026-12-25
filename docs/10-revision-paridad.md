# Revisión de paridad y rendimiento · 25 de diciembre de 2026

**Base revisada** `4618763`. Falta evidencia para recomendar el cambio de plataforma por paridad y rapidez. El sitio [publicado](https://plataforma.colegiomarinadechile.cl/) mostró el acceso institucional. No había una sesión autorizada para comparar las pantallas privadas. Tampoco se ha identificado el commit del sitio publicado. Para esas funciones se usó el [inventario previo](08-paridad-plataforma-actual.md), las decisiones de [migración](06-migracion-y-poda.md), el [Libro completo](09-libro-completo.md), la navegación, los servicios y las pruebas locales. No se copiaron fuentes del sitio ni se operó sobre datos del colegio.

## Evidencia funcional

El inventario agrupa 58 filas funcionales, algunas con varias operaciones. Contarlas como un porcentaje de paridad escondería diferencias dentro de una misma fila.

| Área | Filas | Evidencia local y comprobaciones pendientes |
|---|---:|---|
| Gestión | 16 | Las pruebas cubren Hoy, Semana, calendario, ausencias, permisos, reservas, PME, datos y cambio de año. Comparar el parte diario impreso, las coberturas y las vistas docente y UTP con la misma semana. |
| Libro | 19 | Hay pruebas de asistencia, entrevistas, enfermería, acuerdos, PIE, reuniones, consejo, resultados, informes, traspaso y cargas. La propia pantalla de exportación advierte que falta confirmar el formato de carga de SIGE (`Exportar.tsx:33`). Validar con una plantilla oficial antes de considerar cerrado el intercambio. |
| Planificación y dotación | 6 | Se prueban reglas, asignación, horarios, publicación y FET. En `mantenimiento.spec.ts:430` se simula el resultado externo. Falta ejecutar el archivo en FET y contrastar horas, restricciones, choques y bloques sin asignar tras la importación. |
| Material | 17 | Banco, búsqueda, planificación, OA, SIMCE, revisión, copias y reubicaciones tienen implementación. DIA comparte la pantalla del Libro según permisos (`ResultadosDia.tsx`), con pruebas en `libro-resultados.spec.ts` y `material.spec.ts`. El verificador acepta texto, TXT, CSV y MD, sin lectura directa de Word o PDF (`Cobertura.tsx:220`). Quedan por cotejar enlaces de SIMCE, orientaciones por OA y acceso a la carpeta de errores que señala el inventario. |

La portada tiene iconos y color de tema, pero falta el manifiesto de instalación. OCR, edición interna de Word, lectura de estilos de Excel y extracción directa de PDF figuran como diferencias deliberadas. Confirmar que los flujos alternativos cubren el trabajo diario. No reintroducir detección de formatos en planillas headless.

También hay una diferencia con las reglas del proyecto. En `apps/web/src/lib/nav.ts:98` el menú de cargas del Libro acepta `libro.edit_fichas` o `core.imports`. Administración mantiene otra entrada en la línea 119. Unificar el acceso a las importaciones masivas en Administración y distinguirlo de la edición individual. La visibilidad del menú por sí sola no demuestra qué operaciones admite el servidor.

## Portada y tiempo de respuesta

| Recursos propios en bytes sin comprimir | Publicada | Compilación local |
|---|---:|---:|
| Documento | 1.675 | 1.359 |
| Scripts y enlaces de recursos | 650.310 | 765.605 |
| Imagen | 82.826 | 79.591 |
| Total | 734.811 | 846.555 |

Se sumaron los tamaños decodificados de navegación y recursos del mismo origen en el navegador. Para la versión local se sumaron el HTML, JS y CSS de entrada de Vite y el escudo que usa Login. Se excluyeron Google y el resto de servicios externos. La compilación local pesa un 15,2 % más. Una navegación publicada registró 934 ms hasta el evento de carga, con indicios de caché. No hay un tiempo local equivalente ni una medición de cuándo se puede trabajar. El tamaño por sí solo no permite concluir qué versión es más rápida.

**Ensayo de compilación en memoria.** En `ui/App.tsx` se sustituyó la importación estática de Shell por React.lazy con Suspense al montar la sesión. El JS inicial pasó de 642.140 a 253.613 bytes y el CSS de 123.465 a 62.565. La reducción conjunta fue del 58,7 %. Conviene medir también la espera al entrar en Hoy con sesión restaurada, ya que parte de la descarga se desplaza a ese momento. No se modificó el producto.

## Motor de datos y navegador

Medianas en milisegundos de nueve repeticiones tras un calentamiento, Node 26.15.0, con el simulador local y las pruebas de navegador en paralelo. Los valores varían con la carga del equipo. Cada registro sintético incluye un resumen de 256 caracteres. La prueba del cliente mide solo cómo se incorporan 100 cambios a la memoria, sin red, React ni IndexedDB.

| Filas | Lectura completa | Un cambio | Aplicar 100 cambios | Ensayo con una copia |
|---:|---:|---:|---:|---:|
| 1.000 | 2,61 | 1,31 | 0,14 | 0,01 |
| 5.000 | 17,57 | 10,99 | 230,60 | 1,33 |
| 10.000 | 25,47 | 20,12 | 432,96 | 3,02 |

1. **Copiar cada tabla una vez por lote.** En `apps/web/src/lib/sync.ts:99`, cada resultado vuelve a copiar la tabla. El ensayo comprueba igualdad del estado final para 100 actualizaciones de una tabla. Antes de integrar, probar lotes mixtos con varias tablas, eliminaciones, operaciones sin efecto e inmutabilidad del estado anterior.
2. **Reducir lecturas de Sheets.** Sin cambios, el motor sale por revisión y la mediana fue de hasta 0,01 ms en memoria. Con un solo cambio devolvió una fila, pero pidió toda la pestaña `student_events` en los tres tamaños. En `sheets_engine.ts:171–179` se reconstruyen incluso los registros que luego se descartan. Resolver primero la última fila por id y filtrar por rev antes de interpretar el JSON. Eso ahorra CPU. Para reducir bytes, ensayar un índice de filas por revisión en caché con cobertura continua comprobable y lectura completa si faltan revisiones. Comparar rangos agrupados frente a la lectura completa en Google. Conservar eliminaciones, permisos, cambios de visibilidad, restauración y duplicados.
3. **Evitar escrituras locales repetidas.** En `sync.ts:333`, incluso una respuesta sin novedades pasa por `commit`, que escribe el libro en IndexedDB y notifica a todos los suscriptores. Omitir esa copia cuando tampoco cambie ninguna revisión y preservar el aviso de primera carga y el indicador de conexión. Si avanza solo la revisión, persistirla sin volver a serializar todas las tablas.
4. **Medir también al guardar.** En `backends/shared/router.ts:272`, la primera consulta de estado actual por tabla carga todos sus registros. Separar validaciones por id de aquellas que requieren el conjunto completo. Conservar la comprobación de expectedRev bajo bloqueo y la auditoría. No hay evidencia suficiente para justificar cambiar de base de datos.

## Reproducción y criterio de aceptación

`npm run check` pasó el control de tipos, 858 pruebas y las compilaciones de las tres API y la web. Vite avisó de paquetes sobre 500 kB. `npm run test:e2e -- --workers=4` pasó 323 casos y omitió tres en móvil (dos arrastres y Ctrl+K, ejecutados en escritorio). Playwright usa el simulador, Vite en desarrollo y omite la política CSP. No verifica la integración real con Google ni los tiempos de Apps Script.

Desde la raíz, con las dependencias instaladas, ejecutar el ensayo sin acceder a Google.

```sh
directorio=$(mktemp -d)
npx --no-install esbuild scripts/medir-sincronizacion.ts --bundle --platform=node --outfile="$directorio/medir.cjs" && node "$directorio/medir.cjs"
```

Para cerrar la comparación, usar en ambas versiones un entorno de prueba autorizado con el mismo curso sintético, perfiles y volumen. Alternar versiones en el mismo equipo y red, separar caché fría y caliente y medir por separado escritorio y móvil a 390 px. Repetir al menos 30 veces por escenario y registrar mediana, percentil 95, errores, solicitudes y bytes. Medir desde la acción hasta que se pueda usar el resultado o se confirme el guardado.

- Entrar a Hoy, abrir ficha, tomar asistencia, guardar y confirmar desde otra sesión.
- Resolver una cobertura, reservar una sala y generar el parte diario.
- Buscar material, abrir vista previa, pedir copias y revisar planificación.
- Importar, simular publicación de horarios y comprobar acceso al año cerrado.

Comparar salidas, permisos y persistencia antes de comparar tiempos. Como criterio propuesto, exigir que las tareas frecuentes mejoren su mediana sin empeorar el percentil 95 ni aumentar errores. Registrar por separado las diferencias aceptadas por el colegio.

## Implementación posterior a la revisión

Las cifras anteriores corresponden a la base `4618763`. El ensayo reproduce el comportamiento del código que esté en uso al ejecutarlo. Para repetir la línea base se debe ejecutar el mismo script sobre aquella revisión.

| Etapa | Cambio implementado | Verificación |
|---|---|---|
| Ingreso | La interfaz de sesión y Gestión se cargan después de autenticar. | La compilación local inicial de JS y CSS bajó de 765.605 a 316.333 bytes. Playwright comprueba las solicitudes antes y después del ingreso. |
| Guardado | El navegador copia cada tabla afectada una vez y aplica los resultados en orden. | La prueba de lotes mixtos comprueba que no cambie el estado previo. En una ejecución local, incorporar 100 cambios sobre 10.000 filas tardó 5,42 ms de mediana. |
| Sincronización | La caché de metadatos conserva las posiciones e identificadores de hasta 128 cambios en un máximo de 16 revisiones completas consecutivas. No se guardan los contenidos de las filas en este historial. | Con 10.000 filas y un cambio se pidieron el encabezado y una fila en una llamada. Se verifican tabla, id, revisión y permisos antes de entregar datos. |

En una primera carga, con historial incompleto, ante más de 32 rangos o al detectar una discrepancia, el motor vuelve a la lectura normal de las tablas necesarias. En una lectura incremental omite la interpretación del JSON de las revisiones antiguas. Ningún cliente necesita actualizar el formato de sus peticiones y no hay que migrar las planillas.

Las versiones que incluyen esta mejora son CORE 0.10.1, LIBRO 0.7.1 y MATERIAL 0.6.1. Comprobar la versión activa con la acción `health` en cada servicio después de actualizar las implementaciones existentes desde la cuenta institucional, siguiendo la [guía de publicación](../backends/README.md). La web es compatible con las API anteriores.
