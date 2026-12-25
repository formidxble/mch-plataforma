/** Control de asistencia: días sin tomar por curso, calendario de clases del año y cargas desde Excel. */
import { useMemo, useState } from 'react';
import { formatDate } from '../../../../lib/dates';
import { chunks } from '../../../../lib/csv';
import { controlCurso, fechasTexto, nombreMes, opsTodosPresentes, type ControlCurso } from '../../../../lib/libroAsistencia';
import { can } from '../../../../lib/nav';
import { newId, type MutateOp } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Badge, Card, Check, Modal, Table, TextInput } from '../../ui';
import CargaInasistencias from './CargaInasistencias';
import CargaJustificados from './CargaJustificados';
import type { Datos } from './comun';

export function Control({ d }: { d: Datos }) {
  const { user } = useApp();
  const [abierto, setAbierto] = useState('');
  const filas = useMemo(() => d.cursos.filter((c) => d.porCurso(c.id).length).map((c) => ({ c, x: controlCurso(c, d.asistencia, d.anio, d.suspensiones, d.today) })), [d]);
  const conFalta = filas.filter((f) => f.x.sinTomar.length).length;
  const sel = filas.find((f) => f.c.id === abierto);
  return (
    <>
      <Card title="Días sin tomar asistencia">
        <p className="muted small">
          Días con clases, hasta hoy, en que ningún estudiante del curso tiene una marca. No se exigen en los meses traídos del sistema anterior, que solo anotaba las inasistencias. {conFalta ? `${conFalta} ${conFalta === 1 ? 'curso tiene' : 'cursos tienen'} días pendientes.` : 'Todos los cursos están al día.'}
        </p>
        <Table
          empty="Sin cursos con estudiantes."
          head={['Curso', 'Sin tomar', 'Últimos días pendientes', 'Meses sin detalle diario', '']}
          rows={filas.map(({ c, x }) => [
            str(c.name),
            x.sinTomar.length ? <Badge tone="warn">{x.sinTomar.length === 1 ? '1 día' : `${x.sinTomar.length} días`}</Badge> : <Badge tone="ok">Al día</Badge>,
            <span className="small">{fechasTexto(x.sinTomar.slice(-5))}</span>,
            <span className="muted small">{x.soloTotales.map((m) => nombreMes(m).slice(0, 3)).join(', ')}</span>,
            x.sinTomar.length ? (
              <button type="button" className="lib-btn sm" onClick={() => setAbierto(c.id)}>
                Revisar
              </button>
            ) : null,
          ])}
        />
      </Card>
      <Calendario d={d} />
      {d.editable ? (
        <>
          <CargaInasistencias />
          <CargaJustificados />
        </>
      ) : null}
      {sel ? <DiasPendientes d={d} courseId={sel.c.id} nombre={str(sel.c.name)} x={sel.x} puedeDeclarar={can(user, 'core.gestion_edit')} onClose={() => setAbierto('')} /> : null}
    </>
  );
}

function DiasPendientes({ d, courseId, nombre, x, puedeDeclarar, onClose }: { d: Datos; courseId: string; nombre: string; x: ControlCurso; puedeDeclarar: boolean; onClose: () => void }) {
  const { sync, run } = useApp();
  const [sel, setSel] = useState<string[]>([]);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const dias = [...x.sinTomar].reverse();
  const elegidos = sel.filter((f) => x.sinTomar.includes(f)).sort();
  const aplicar = async (ops: MutateOp[], ok: string) => {
    setBusy(true);
    const r = await run(async () => {
      for (const l of chunks(ops, 200)) await sync.mutate(l);
      return true;
    }, ok);
    setBusy(false);
    if (r) setSel([]);
  };
  return (
    <Modal title={`Días sin tomar · ${nombre}`} onClose={onClose}>
      <div className="form">
        <p className="muted small">Marque los días que corresponda. Si hubo inasistencias, anótelas en la planilla del mes.</p>
        <div className="asis-dias">
          {dias.map((f) => (
            <Check key={f} label={formatDate(f, true)} checked={elegidos.includes(f)} onChange={(v) => setSel((l) => (v ? [...l, f] : l.filter((y) => y !== f)))} />
          ))}
          {!dias.length ? <p className="muted">Sin días pendientes.</p> : null}
        </div>
        {d.editable ? (
          <div className="row end">
            <button type="button" className="lib-primary" disabled={busy || !elegidos.length} onClick={() => void aplicar(opsTodosPresentes(d.asistencia, courseId, d.porCurso(courseId), elegidos), 'Todos presentes en los días elegidos.')}>
              Nadie faltó: todos presentes
            </button>
          </div>
        ) : null}
        {puedeDeclarar ? (
          <div className="row wrap asis-declarar">
            <TextInput label="O el curso no tuvo clases por" value={motivo} onChange={setMotivo} placeholder="Salida pedagógica" />
            <button
              type="button"
              className="lib-btn"
              disabled={busy || !elegidos.length || !motivo.trim()}
              onClick={() => void aplicar(elegidos.map((f) => ({ table: 'class_suspensions', op: 'upsert' as const, id: newId('sus_'), expectedRev: 0, data: { date_from: f, date_to: f, courses: [courseId], jornada: 'ambas', reason: motivo.trim().slice(0, 200) } })), 'Días sin clases guardados.')}
            >
              Guardar como día sin clases
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

const lista = (m: Map<string, string>) => [...m].sort(([a], [b]) => a.localeCompare(b)).map(([fecha, motivo]) => ({ fecha, motivo }));

/** Días de clases del año, inicio, término y feriados (`lcf_calendario`). Los editan dirección y UTP. */
function Calendario({ d }: { d: Datos }) {
  const { user, sync, run } = useApp();
  const admin = can(user, 'libro.edit_fichas');
  const gestion = can(user, 'core.gestion_edit');
  const [edita, setEdita] = useState(false);
  const [f, setF] = useState({ total: '', inicio: '', termino: '' });
  const [fecha, setFecha] = useState('');
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const feriados = [...d.anio.sinClases].filter(([x]) => x.startsWith(`${d.anio.year}-`)).sort(([a], [b]) => a.localeCompare(b));
  const { id: _id, rev: _rev, ...resto } = d.calendario ?? { id: '', rev: 0 };
  // La primera vez se copian los feriados que ya hubiera en las variables del sistema.
  const previo = { clave: 'calendario', dias_sin_clases: lista(d.anio.sinClases), ...resto };
  const guardar = async (valores: Record<string, unknown>, ok: string) => {
    setBusy(true);
    const r = await run(
      async () => (
        await sync.mutate([{ table: 'libro_config', op: 'upsert', id: 'lcf_calendario', expectedRev: d.calendario?.rev ?? 0, data: { ...previo, ...valores } }]),
        true
      ),
      ok,
    );
    setBusy(false);
    return r;
  };
  const conFeriados = (m: Map<string, string>) => guardar({ dias_sin_clases: lista(m) }, 'Días sin clases actualizados.');
  const total = Number(f.total);
  return (
    <Card
      title="Calendario de clases"
      actions={
        admin && !edita ? (
          <button type="button" className="lib-btn sm" onClick={() => (setF({ total: String(d.anio.total), inicio: d.anio.inicio, termino: d.anio.termino }), setEdita(true))}>
            Editar
          </button>
        ) : null
      }
    >
      {edita ? (
        <div className="row wrap">
          <TextInput label="Días de clases del año" type="number" value={f.total} onChange={(v) => setF((x) => ({ ...x, total: v }))} />
          <TextInput label="Primer día" type="date" value={f.inicio} onChange={(v) => setF((x) => ({ ...x, inicio: v }))} />
          <TextInput label="Último día" type="date" value={f.termino} onChange={(v) => setF((x) => ({ ...x, termino: v }))} />
          <button type="button" className="lib-btn" onClick={() => setEdita(false)}>
            Cancelar
          </button>
          <button
            type="button"
            className="lib-primary"
            disabled={busy || !Number.isInteger(total) || total < 1 || total > 260 || !f.inicio.startsWith(`${d.anio.year}-`) || !f.termino.startsWith(`${d.anio.year}-`) || f.termino < f.inicio}
            onClick={() => void guardar({ dias_totales_clases: total, inicio_clases: f.inicio, termino_clases: f.termino }, 'Calendario guardado.').then((r) => r && setEdita(false))}
          >
            Guardar
          </button>
        </div>
      ) : (
        <p>
          <strong>{d.anio.total}</strong> días de clases{d.anio.definido ? '' : ' (valor por defecto: dirección debe confirmarlo)'}, del {formatDate(d.anio.inicio)} al {formatDate(d.anio.termino)}.
        </p>
      )}
      <h3 className="lib-h2">Feriados y días sin clases de todo el colegio</h3>
      <Table
        empty="Sin feriados cargados: esos días aparecerán como «sin tomar»."
        head={['Fecha', 'Motivo', '']}
        rows={feriados.map(([x, m]) => [
          formatDate(x, true),
          m,
          admin ? (
            <button type="button" className="link" disabled={busy} onClick={() => void conFeriados(new Map([...d.anio.sinClases].filter(([k]) => k !== x)))}>
              Quitar
            </button>
          ) : null,
        ])}
      />
      {admin ? (
        <div className="row wrap">
          <TextInput label="Fecha" type="date" value={fecha} onChange={setFecha} />
          <TextInput label="Motivo" value={motivo} onChange={setMotivo} placeholder="Feriado" />
          <button type="button" className="lib-btn" disabled={busy || !fecha.startsWith(`${d.anio.year}-`)} onClick={() => void conFeriados(new Map(d.anio.sinClases).set(fecha, motivo.trim() || 'Feriado')).then((r) => r && (setFecha(''), setMotivo('')))}>
            Agregar
          </button>
        </div>
      ) : (
        <p className="muted small">Los feriados del colegio los editan dirección y UTP.</p>
      )}
      {gestion ? (
        <p className="small">
          Un curso sin clases se declara en <a href="#/sin-clases">Cursos sin clases</a>.
        </p>
      ) : null}
    </Card>
  );
}
