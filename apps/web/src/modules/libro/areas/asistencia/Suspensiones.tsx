/** Suspensiones: registro con fechas, días hábiles y su efecto en la planilla (inasistencia aparte, nunca injustificada). */
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDate } from '../../../../lib/dates';
import { fechasTexto, MEDIDAS, medidaAusenta, opsAnularSuspension, opsSuspension, rangoDeClases, suspensionSinMarcar } from '../../../../lib/libroAsistencia';
import { anulado, areasDe, nombreLista, opAnular, puedeEditarEvento, TIPO } from '../../../../lib/libroRegistro';
import { newId, type Rec } from '../../../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../../../ui/context';
import { Badge, Card, Check, Modal, Select, Table, TextArea, TextInput } from '../../ui';
import { BuscarEstudiante, CursoSelect, type Datos } from './comun';

const det = (e: Rec) => (e.details ?? {}) as Record<string, unknown>;

export function Suspensiones({ d }: { d: Datos }) {
  const { user } = useApp();
  const libro = useTables(['student_events']);
  const users = byId(useTables(['users']).data.users ?? []);
  const [curso, setCurso] = useState('');
  const [nueva, setNueva] = useState(false);
  const [abierta, setAbierta] = useState<Rec | null>(null);
  const areas = areasDe(user, TIPO.suspension);
  const lista = useMemo(
    () =>
      (libro.data.student_events ?? [])
        .filter((e) => e.kind === 'suspension' && !anulado(e) && (!curso || e.course_id === curso))
        .map((e) => {
          const ini = str(det(e).fecha_inicio) || str(e.date);
          const fin = str(det(e).fecha_termino) || ini;
          const habiles = e.restricted === true ? [] : rangoDeClases(d.anio, d.suspensiones, str(e.course_id), ini, fin).habiles;
          return { e, ini, fin, habiles, faltan: e.restricted === true ? [] : suspensionSinMarcar(d.asistencia, e, habiles) };
        })
        .sort((a, b) => b.ini.localeCompare(a.ini)),
    [libro.data.student_events, curso, d],
  );
  return (
    <>
      <div className="row wrap filters">
        <CursoSelect cursos={d.cursos} value={curso} onChange={setCurso} todos />
        {areas.length ? (
          <button type="button" className="lib-primary" onClick={() => setNueva(true)}>
            <Plus size={16} aria-hidden="true" /> Registrar suspensión
          </button>
        ) : null}
      </div>
      <p className="muted small">Los días de suspensión cuentan como inasistencia para el porcentaje, pero se muestran aparte y no como injustificados.</p>
      <Card title={`Suspensiones (${lista.length})`}>
        <Table
          empty="Sin suspensiones registradas."
          head={['Estudiante', 'Medida', 'Periodo', 'Días hábiles', 'En la planilla', '']}
          rows={lista.map((x) => [
            <span>
              {nombreLista(d.student.get(str(x.e.student_id))) || 'Estudiante'}
              <span className="muted small block">{str(d.course.get(str(x.e.course_id))?.name)}</span>
            </span>,
            x.e.restricted === true ? <span className="muted">Registro reservado</span> : str(det(x.e).tipo_medida) || 'Suspensión',
            x.e.restricted === true ? formatDate(x.e.date) : `${formatDate(x.ini)}${x.fin !== x.ini ? ` al ${formatDate(x.fin)}` : ''}`,
            x.e.restricted === true ? '' : x.habiles.length,
            x.e.restricted === true ? '' : !medidaAusenta(str(det(x.e).tipo_medida)) ? <span className="muted">Asiste parcialmente</span> : x.faltan.length ? <Badge tone="warn">{x.faltan.length === 1 ? 'Falta 1 día' : `Faltan ${x.faltan.length} días`}</Badge> : <Badge tone="ok">Al día</Badge>,
            x.e.restricted === true ? null : (
              <button type="button" className="lib-btn sm" onClick={() => setAbierta(x.e)}>
                Abrir
              </button>
            ),
          ])}
        />
      </Card>
      {nueva ? <Nueva d={d} areas={areas} onClose={() => setNueva(false)} /> : null}
      {abierta ? <Detalle d={d} x={lista.find((y) => y.e.id === abierta.id)} autor={personName(users.get(str(abierta.author_id)))} onClose={() => setAbierta(null)} /> : null}
    </>
  );
}

function Nueva({ d, areas, onClose }: { d: Datos; areas: string[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const [student, setStudent] = useState('');
  const [f, setF] = useState({ tipo: MEDIDAS[0]!.value, desde: d.today, hasta: d.today, motivo: '' });
  const [marcar, setMarcar] = useState(true);
  const [busy, setBusy] = useState(false);
  const x = d.student.get(student);
  const curso = str(x?.course_id);
  const valido = !!f.desde && !!f.hasta && f.hasta >= f.desde;
  const r = x && valido ? rangoDeClases(d.anio, d.suspensiones, curso, f.desde, f.hasta) : null;
  const ausenta = medidaAusenta(f.tipo);
  const marcas = r && ausenta && marcar && d.editable ? opsSuspension(d.asistencia, { id: student, courseId: curso }, r.habiles) : null;
  const guardar = async () => {
    setBusy(true);
    const ok = await run(
      async () => (
        await sync.mutate([
          {
            table: 'student_events',
            op: 'upsert',
            id: newId('sev_'),
            expectedRev: 0,
            data: {
              student_id: student,
              course_id: curso,
              date: f.desde,
              area: areas[0],
              kind: 'suspension',
              summary: f.motivo.trim(),
              status: 'registrado',
              confidentiality: 'normal',
              flags: {},
              details: { tipo_medida: f.tipo, fecha_inicio: f.desde, fecha_termino: f.hasta, dias_habiles: r!.habiles.length },
            },
          },
          ...(marcas?.ops ?? []),
        ]),
        true
      ),
      'Suspensión registrada.',
    );
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal title="Registrar suspensión" onClose={onClose} wide>
      <div className="form">
        <BuscarEstudiante d={d} value={student} onChange={setStudent} />
        <div className="row wrap">
          <Select label="Medida" value={f.tipo} onChange={(tipo) => setF((y) => ({ ...y, tipo }))} options={MEDIDAS.map((m) => ({ value: m.value, label: m.value }))} />
          <TextInput label="Desde" type="date" value={f.desde} onChange={(desde) => setF((y) => ({ ...y, desde, hasta: y.hasta < desde ? desde : y.hasta }))} />
          <TextInput label="Hasta" type="date" value={f.hasta} onChange={(hasta) => setF((y) => ({ ...y, hasta }))} />
        </div>
        <TextArea label="Motivo" value={f.motivo} onChange={(motivo) => setF((y) => ({ ...y, motivo }))} rows={3} />
        {r ? (
          <p className="small" role="status">
            <strong>{r.habiles.length === 1 ? '1 día hábil' : `${r.habiles.length} días hábiles`}</strong>
            {r.habiles.length ? `: ${fechasTexto(r.habiles)}` : ''}.{r.omitidos.length ? ` Sin clases: ${fechasTexto(r.omitidos.map((o) => o.date))}.` : ''}
            {marcas?.presentes.length ? <span className="error-text"> Figura presente el {fechasTexto(marcas.presentes)}: esos días no se cambian.</span> : null}
          </p>
        ) : null}
        {ausenta && d.editable ? <Check label="Marcar los días en la planilla como suspensión" checked={marcar} onChange={setMarcar} /> : null}
        {!ausenta ? <p className="muted small">Con jornada reducida el estudiante asiste: no se marca inasistencia.</p> : null}
        <div className="row end">
          <button type="button" className="lib-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="lib-primary" disabled={busy || !x || !r?.habiles.length || !f.motivo.trim()} onClick={() => void guardar()}>
            {busy ? 'Guardando…' : 'Registrar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Detalle({ d, x, autor, onClose }: { d: Datos; x: { e: Rec; ini: string; fin: string; habiles: string[]; faltan: string[] } | undefined; autor: string; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  if (!x) return null;
  const { e } = x;
  const curso = str(e.course_id);
  const accion = async (ops: Parameters<typeof sync.mutate>[0], ok: string, cerrar: boolean) => {
    setBusy(true);
    const r = await run(async () => (await sync.mutate(ops), true), ok);
    setBusy(false);
    if (r && cerrar) onClose();
  };
  return (
    <Modal title={str(det(e).tipo_medida) || 'Suspensión'} onClose={onClose}>
      <div className="form">
        <p>
          <strong>{nombreLista(d.student.get(str(e.student_id)))}</strong> <span className="muted">{str(d.course.get(curso)?.name)}</span>
        </p>
        <p>
          {formatDate(x.ini)} al {formatDate(x.fin)} · {x.habiles.length} {x.habiles.length === 1 ? 'día hábil' : 'días hábiles'}
          {x.habiles.length ? <span className="muted small block">{fechasTexto(x.habiles)}</span> : null}
        </p>
        <p>{str(e.summary) || str(det(e).motivo)}</p>
        {autor ? <p className="muted small">Registra: {autor}</p> : null}
        {anulando ? <TextInput label="Motivo de la anulación" value={motivo} onChange={setMotivo} /> : null}
        <div className="row wrap end">
          {puedeEditarEvento(user, e) ? (
            anulando ? (
              <>
                <button type="button" className="lib-btn" onClick={() => setAnulando(false)}>
                  Volver
                </button>
                <button type="button" className="danger" disabled={busy || motivo.trim().length < 5} onClick={() => void accion([opAnular(e, motivo, user.id, Date.now()), ...(d.editable ? opsAnularSuspension(d.asistencia, e, d.today) : [])], 'Suspensión anulada. Los días pasados quedan como inasistencia.', true)}>
                  Anular suspensión
                </button>
              </>
            ) : (
              <button type="button" className="lib-btn" onClick={() => setAnulando(true)}>
                Anular
              </button>
            )
          ) : null}
          {d.editable && x.faltan.length && !anulando ? (
            <button type="button" className="lib-primary" disabled={busy} onClick={() => void accion(opsSuspension(d.asistencia, { id: str(e.student_id), courseId: curso }, x.faltan).ops, 'Días marcados en la planilla.', false)}>
              Marcar {x.faltan.length} {x.faltan.length === 1 ? 'día' : 'días'} en la planilla
            </button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
