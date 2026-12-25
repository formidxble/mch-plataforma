/** Carga desde Excel o CSV con vista previa: compara con lo guardado y no aplica nada hasta confirmar. */
import { Download, FileSpreadsheet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { chunks, parseCsv } from '../../../../lib/csv';
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import { nombreMes } from '../../../../lib/libroAsistencia';
import { aplicable, comparar, filasPlantilla, leerCarga, type Lectura, type TipoCarga } from '../../../../lib/libroAsistenciaCarga';
import { nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { buildXlsx } from '../../../../lib/xlsx';
import { leerXlsx } from '../../../../lib/xlsxLeer';
import { str, useApp } from '../../../../ui/context';
import { Badge, Card, Check, Empty, MAX_UPLOAD_BYTES, Table } from '../../ui';
import { useDatos } from './comun';

const TEXTO: Record<TipoCarga, { titulo: string; ayuda: string; dato: string }> = {
  inasistencias: { titulo: 'Carga de inasistencias por mes', dato: 'inasistencias', ayuda: 'Una fila por estudiante y una columna por mes, con la cantidad («4») o las fechas («6.7.8»). El curso se toma de una columna «Curso» o del nombre de la hoja.' },
  justificados: { titulo: 'Carga de días justificados', dato: 'días justificados', ayuda: 'Una fila por estudiante con columnas «Desde» y «Hasta», una columna por mes (cantidad o fechas) o el total del año.' },
};

export function Carga({ tipo }: { tipo: TipoCarga }) {
  const { user, sync, run, toast } = useApp();
  const d = useDatos();
  const t = TEXTO[tipo];
  const [archivo, setArchivo] = useState('');
  const [lectura, setLectura] = useState<Lectura | null>(null);
  const [omitidos, setOmitidos] = useState<Set<string>>(new Set());
  const [confirmo, setConfirmo] = useState(false);
  const [avance, setAvance] = useState('');
  const conRun = can(user, 'core.imports') || can(user, 'libro.edit_fichas');
  const v = useMemo(() => (lectura ? comparar(lectura.filas, tipo, { students: d.estudiantes, courses: d.cursos, attendance: d.asistencia, anio: d.anio, suspensiones: d.suspensiones, today: d.today }) : null), [lectura, tipo, d]);
  if (!d.editable) return <Empty>Su perfil no carga asistencia.</Empty>;

  const abrir = async (file: File | undefined) => {
    if (!file) return;
    setLectura(null);
    setOmitidos(new Set());
    setConfirmo(false);
    if (file.size > MAX_UPLOAD_BYTES) return toast('El archivo supera los 10 MB.', 'error');
    try {
      const csv = /\.(csv|txt)$/i.test(file.name);
      const hojas = csv ? [{ name: file.name.replace(/\.[^.]+$/, ''), rows: parseCsv(await file.text()) }] : await leerXlsx(new Uint8Array(await file.arrayBuffer()));
      setArchivo(file.name);
      setLectura(leerCarga(hojas, tipo));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo leer el archivo.', 'error');
    }
  };
  const plantilla = () =>
    downloadBytes(
      `plantilla-${tipo}-${d.anio.year}.xlsx`,
      buildXlsx(d.cursos.map((c) => ({ name: str(c.name), rows: filasPlantilla({ students: d.porCurso(c.id).map((x) => ({ id: x.id, nombre: nombreLista(x), run: str(x.rut) })), attendance: d.asistencia, meses: d.meses, tipo, conRun }) }))),
      XLSX_MIME,
    );
  const elegidos = (v?.cambios ?? []).filter((c) => aplicable(c) && !omitidos.has(c.key));
  const conAviso = elegidos.filter((c) => c.avisos.length).length;
  const bloqueados = (v?.cambios ?? []).filter((c) => !aplicable(c));
  const aplicar = async () => {
    const lotes = chunks(elegidos.map((c) => c.op!), 150);
    let listo = 0;
    const ok = await run(async () => {
      for (const l of lotes) {
        setAvance(`Guardando ${listo} de ${elegidos.length}…`);
        await sync.mutate(l);
        listo += l.length;
      }
      return true;
    }, `${elegidos.length} registros mensuales actualizados.`);
    setAvance('');
    if (ok) setLectura(null);
    // Si se corta a medias, la vista previa se recalcula sola: lo ya guardado deja de aparecer como cambio.
    else if (listo) toast(`Se alcanzaron a guardar ${listo}. Revise lo que falta y vuelva a aplicar.`, 'info');
  };
  const alternar = (k: string) =>
    setOmitidos((s) => {
      const x = new Set(s);
      if (!x.delete(k)) x.add(k);
      return x;
    });

  return (
    <Card title={t.titulo} className="asis-carga">
      <p className="muted small">{t.ayuda} Solo se leen los valores de las celdas: los colores y las negritas no significan nada aquí.</p>
      <div className="row wrap">
        <label className="lib-btn asis-archivo">
          <FileSpreadsheet size={16} aria-hidden="true" /> {lectura ? 'Elegir otro archivo' : 'Elegir archivo'}
          <input type="file" aria-label={`Archivo de ${t.dato}`} accept=".xlsx,.csv,.txt" onChange={(e) => (void abrir(e.target.files?.[0]), (e.target.value = ''))} />
        </label>
        <button type="button" className="lib-btn" onClick={plantilla}>
          <Download size={16} aria-hidden="true" /> Plantilla con la nómina
        </button>
      </div>
      {lectura && v ? (
        <div className="form">
          <p role="status">
            <strong>{archivo}</strong>: {v.estudiantes} {v.estudiantes === 1 ? 'estudiante reconocido' : 'estudiantes reconocidos'}, {elegidos.length} {elegidos.length === 1 ? 'cambio' : 'cambios'} por aplicar{v.iguales ? `, ${v.iguales} sin diferencias` : ''}
            {bloqueados.length ? `, ${bloqueados.length} con contradicciones que no se aplicarán` : ''}.
          </p>
          {lectura.problemas.length ? <Lista titulo={`Datos que no se pudieron leer (${lectura.problemas.length})`} items={lectura.problemas} /> : null}
          {v.sinPareja.length ? <Lista titulo={`Filas que no se cargarán (${v.sinPareja.length})`} items={v.sinPareja.map((x) => `${x.fila.hoja}, fila ${x.fila.fila}: ${x.fila.nombre || 'sin nombre'}. ${x.motivo}.`)} /> : null}
          {v.cambios.length ? (
            <Table
              head={['', 'Estudiante', 'Mes', 'Hay', 'Queda', 'Revisar']}
              rows={v.cambios.slice(0, 400).map((c) => {
                const k = tipo === 'inasistencias' ? 'ausentes' : 'justificados';
                return [
                  <input type="checkbox" aria-label={`Aplicar ${nombreLista(c.student)}, ${nombreMes(c.month)}`} checked={aplicable(c) && !omitidos.has(c.key)} disabled={!aplicable(c)} onChange={() => alternar(c.key)} />,
                  <span>
                    {nombreLista(c.student)}
                    <span className="muted small block">{str(d.course.get(str(c.student.course_id))?.name)}</span>
                  </span>,
                  nombreMes(c.month),
                  c.antes[k],
                  <strong>{aplicable(c) ? c.despues[k] : c.antes[k]}</strong>,
                  <span>
                    {c.avisos.map((a) => (
                      <span key={a.texto} className="block small">
                        <Badge tone={a.nivel === 'alta' ? 'danger' : 'warn'}>{a.nivel === 'alta' ? 'No se aplica' : 'Revisar'}</Badge> {a.texto}
                      </span>
                    ))}
                  </span>,
                ];
              })}
            />
          ) : (
            <Empty>El archivo coincide con lo que ya está guardado.</Empty>
          )}
          {v.cambios.length > 400 ? <p className="muted small">Se muestran los primeros 400 de {v.cambios.length}; se aplican todos los válidos.</p> : null}
          {conAviso ? <Check label={`Revisé los ${conAviso} cambios con aviso y quiero aplicarlos`} checked={confirmo} onChange={setConfirmo} /> : null}
          <div className="row end">
            <button type="button" className="lib-btn" onClick={() => setLectura(null)}>
              Cancelar
            </button>
            <button type="button" className="lib-primary" disabled={!!avance || !elegidos.length || (conAviso > 0 && !confirmo)} onClick={() => void aplicar()}>
              {avance || `Aplicar ${elegidos.length} ${elegidos.length === 1 ? 'cambio' : 'cambios'}`}
            </button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}

function Lista({ titulo, items }: { titulo: string; items: string[] }) {
  return (
    <details className="alert warn" open={items.length <= 5}>
      <summary>{titulo}</summary>
      <ul>
        {items.slice(0, 100).map((x, i) => (
          <li key={i}>{x}</li>
        ))}
        {items.length > 100 ? <li>… y {items.length - 100} más.</li> : null}
      </ul>
    </details>
  );
}
