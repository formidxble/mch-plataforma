/** Registro de una entrevista en página completa, con el resumen del estudiante al lado. */
import { Plus, Printer, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { todayIso } from '../../../../lib/dates';
import { areaLabel } from '../../../../lib/eventForm';
import { isOpen } from '../../../../lib/libroDiario';
import { apoderadoDe, citaCompleta, citadores, opsEntrevista, type AcuerdoEntrevista } from '../../../../lib/libroEntrevistas';
import { areasDe, coincideEstudiante, confidencialidad, TIPO, type Nivel } from '../../../../lib/libroRegistro';
import { displayName } from '../../../../lib/session';
import { newId, type Rec } from '../../../../lib/sync';
import { personName, str, useApp } from '../../../../ui/context';
import { Check, Empty, Page, Select, Status, TextArea, TextInput } from '../../../../ui/kit';
import { navigate } from '../../../../ui/router';
import { ApoyoPanel } from './Apoyo';
import { ElegirPersonas, href, ruta, useDatos, type Datos } from './datos';

const CON = TIPO.entrevista.campos.find((c) => c.key === 'participantes')!.options!;
const NIVELES: { value: Nivel; label: string }[] = [
  { value: 'normal', label: 'Quienes trabajan con el curso' },
  { value: 'area', label: 'Solo mi área' },
  { value: 'restricted', label: 'Solo yo y las personas que indique' },
];

export function Registrar({ citaId, studentId }: { citaId?: string; studentId?: string }) {
  const d = useDatos();
  const cita = citaId ? d.agreements.find((a) => a.id === citaId) : undefined;
  const student = d.studentsById.get(str(cita?.scope_id) || studentId || '');
  const listo = !citaId || !!cita;
  const titulo = 'Registrar entrevista';
  if (!listo || ((citaId || studentId) && !student))
    return (
      <Page title={titulo}>
        <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
        {d.loading ? null : <Empty>No se encontró la cita o el estudiante, o no está en sus cursos.</Empty>}
      </Page>
    );
  if (cita && !isOpen(cita))
    return (
      <Page title={titulo}>
        <Empty>Esta cita ya está cerrada.</Empty>
        <a href={cita.event_id ? href('ficha', str(cita.event_id)) : href()}>{cita.event_id ? 'Ver la entrevista registrada' : 'Volver a la agenda'}</a>
      </Page>
    );
  if (!student) return <ElegirEstudiante d={d} />;
  return <Formulario key={cita?.id ?? student.id} d={d} student={student} cita={cita} />;
}

function ElegirEstudiante({ d }: { d: Datos }) {
  const [q, setQ] = useState('');
  const [curso, setCurso] = useState('');
  const list = d.students.filter((x) => (!curso || x.course_id === curso) && (curso || q.trim().length > 1) && coincideEstudiante(x, q));
  return (
    <Page title="Registrar entrevista" subtitle="Elija al estudiante">
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <section className="lib-card">
        <div className="row wrap">
          <TextInput label="Buscar por nombre o RUN" value={q} onChange={setQ} />
          <Select label="Curso" value={curso} onChange={setCurso} placeholder="Todos" options={d.courses.map((c) => ({ value: c.id, label: str(c.name) }))} />
        </div>
        <ul className="ent-elegir">
          {list.slice(0, 60).map((x) => (
            <li key={x.id}>
              <a href={href('registrar', x.id)}>
                {d.estudiante(x.id)} <span className="muted small">{d.curso(x.course_id)}</span>
              </a>
            </li>
          ))}
        </ul>
        {!list.length ? <p className="muted">{q || curso ? 'Sin resultados.' : 'Escriba un nombre o elija un curso.'}</p> : null}
      </section>
    </Page>
  );
}

function Formulario({ d, student, cita }: { d: Datos; student: Rec; cita: Rec | undefined }) {
  const { user, sync, run, call, toast } = useApp();
  const areas = areasDe(user, TIPO.entrevista);
  const [area, setArea] = useState(areas[0] ?? '');
  const ap = apoderadoDe(student);
  const previsto = str(cita?.with).toLowerCase();
  const [f, setF] = useState({
    date: todayIso(),
    hora: str(cita?.time),
    lugar: '',
    con: /apoderad/.test(previsto) && /estudiante/.test(previsto) ? 'Apoderado y estudiante' : /^estudiante/.test(previsto) ? 'Estudiante' : 'Apoderado',
    presentes: ap.nombre,
    motivo: str(cita?.motivo),
    desarrollo: '',
  });
  const [apoyo, setApoyo] = useState<string[]>(cita ? citadores(cita).filter((x) => x !== user.id) : []);
  const [nivel, setNivel] = useState<Nivel>(confidencialidad('entrevista', null, 'area').value);
  const [shared, setShared] = useState<string[]>([]);
  const [seguimiento, setSeguimiento] = useState(false);
  const [acuerdos, setAcuerdos] = useState<AcuerdoEntrevista[]>([]);
  const [conProxima, setConProxima] = useState(false);
  const [proxima, setProxima] = useState({ date: '', time: '', motivo: 'Seguimiento de acuerdos' });
  const [avisar, setAvisar] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const setA = (i: number, v: Partial<AcuerdoEntrevista>) => setAcuerdos((l) => l.map((x, j) => (j === i ? { ...x, ...v } : x)));
  const otrosResponsables = [...new Set(acuerdos.filter((a) => a.texto.trim() && a.quien === 'funcionario' && a.responsableId !== user.id).map((a) => a.responsableId))];

  if (!areas.length)
    return (
      <Page title="Registrar entrevista">
        <Empty>Su perfil no registra entrevistas.</Empty>
      </Page>
    );

  const avisarResponsables = async () => {
    const to = otrosResponsables.map((id) => str(d.users.get(id)?.email)).filter(Boolean).slice(0, 10);
    if (!to.length) return;
    const quien = nivel === 'normal' ? ` de ${d.estudiante(student.id)}, ${d.curso(student.course_id)}` : '';
    try {
      await call('API_LIBRO', 'mail.send', { to, subject: 'Acuerdo de entrevista a su cargo', body: `${displayName(user)} registró una entrevista${quien} con acuerdos a su cargo.\n\nPuede verlos en la plataforma: Libro de Clases, Acuerdos.` });
    } catch {
      toast('La entrevista se guardó, pero no se pudo enviar el aviso por correo.', 'error');
    }
  };

  const guardar = async () => {
    const falta = !f.date || f.date > todayIso() ? 'La fecha no puede ser futura.' : !f.motivo.trim() ? 'Escriba el motivo.' : !f.desarrollo.trim() ? 'Escriba lo conversado.' : conProxima && !citaCompleta(proxima) ? 'Complete la fecha, la hora y el tema de la próxima entrevista.' : '';
    setError(falta);
    if (falta) return;
    setBusy(true);
    try {
      const ops = opsEntrevista(
        { ...f, student: { id: student.id, courseId: str(cita?.course_id) || str(student.course_id) }, area, apoyo, nivel, sharedWith: nivel === 'restricted' ? shared : [], seguimiento, acuerdos, proxima: conProxima ? proxima : null },
        { cita, responsables: new Map(d.staff.map((u) => [u.id, personName(u)])), userId: user.id, userName: displayName(user), now: Date.now() },
        newId,
      );
      if (!(await run(() => sync.mutate(ops), 'Entrevista registrada.'))) return;
      if (avisar && otrosResponsables.length) await avisarResponsables();
      navigate(ruta('ficha', ops[0]!.id));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      title="Registrar entrevista"
      subtitle={`${d.estudiante(student.id)} · ${d.curso(student.course_id)}`}
      actions={
        <>
          <button className="ghost ent-ir" onClick={() => document.querySelector('.ent-apoyo')?.scrollIntoView({ behavior: 'smooth' })}>
            Ver resumen del estudiante
          </button>
          <a className="button-like ghost" href={href('ficha-en-blanco', student.id)} target="_blank" rel="noopener noreferrer">
            <Printer size={16} aria-hidden="true" /> Ficha en blanco
          </a>
        </>
      }
    >
      <div className="ent-registrar">
        <section className="lib-card form" aria-label="Datos de la entrevista">
          <div className="row wrap">
            <TextInput label="Fecha" type="date" value={f.date} onChange={set('date')} />
            <TextInput label="Hora" type="time" value={f.hora} onChange={set('hora')} />
            <TextInput label="Lugar" value={f.lugar} onChange={set('lugar')} />
          </div>
          <div className="row wrap">
            <Select label="Con quién" value={f.con} onChange={set('con')} options={CON} />
            <TextInput label="Nombre de quienes asistieron" value={f.presentes} onChange={set('presentes')} />
          </div>
          {areas.length > 1 ? <Select label="Área" value={area} onChange={setArea} options={areas.map((a) => ({ value: a, label: areaLabel(a) }))} /> : null}
          <ElegirPersonas label="Funcionarios que acompañaron" d={d} value={apoyo} onChange={setApoyo} excluir={[user.id]} />
          <TextInput label="Motivo" value={f.motivo} onChange={set('motivo')} />
          <TextArea label="Desarrollo" rows={9} value={f.desarrollo} onChange={set('desarrollo')} />

          <fieldset className="ent-fs">
            <legend>Acuerdos</legend>
            {acuerdos.map((a, i) => (
              <div key={i} className="ent-acuerdo">
                <input placeholder="Acuerdo" aria-label={`Acuerdo ${i + 1}`} value={a.texto} onChange={(e) => setA(i, { texto: e.target.value })} />
                <select aria-label={`Responsable ${i + 1}`} value={a.quien === 'funcionario' ? a.responsableId : a.quien} onChange={(e) => setA(i, e.target.value === 'apoderado' || e.target.value === 'estudiante' ? { quien: e.target.value } : { quien: 'funcionario', responsableId: e.target.value })}>
                  <option value={user.id}>Yo</option>
                  <option value="apoderado">Apoderado(a)</option>
                  <option value="estudiante">Estudiante</option>
                  {d.staff
                    .filter((u) => u.id !== user.id)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {personName(u)}
                      </option>
                    ))}
                </select>
                <input type="date" aria-label={`Plazo ${i + 1}`} value={a.plazo} onChange={(e) => setA(i, { plazo: e.target.value })} />
                <button type="button" className="icon" aria-label={`Quitar acuerdo ${i + 1}`} onClick={() => setAcuerdos((l) => l.filter((_, j) => j !== i))}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
            <button type="button" className="ghost small" onClick={() => setAcuerdos((l) => [...l, { texto: '', quien: 'funcionario', responsableId: user.id, plazo: '' }])}>
              <Plus size={14} aria-hidden="true" /> Agregar acuerdo
            </button>
            {otrosResponsables.length ? <Check label="Avisar por correo a los funcionarios responsables" checked={avisar} onChange={setAvisar} /> : null}
          </fieldset>

          <Check label="Agendar la próxima entrevista" checked={conProxima} onChange={setConProxima} />
          {conProxima ? (
            <div className="row wrap">
              <TextInput label="Próxima fecha" type="date" value={proxima.date} onChange={(v) => setProxima((x) => ({ ...x, date: v }))} />
              <TextInput label="Próxima hora" type="time" value={proxima.time} onChange={(v) => setProxima((x) => ({ ...x, time: v }))} />
              <TextInput label="Tema" value={proxima.motivo} onChange={(v) => setProxima((x) => ({ ...x, motivo: v }))} />
            </div>
          ) : null}
          <Check label="Marcar para seguimiento" checked={seguimiento} onChange={setSeguimiento} />
          <Select label="Quién puede leerla" value={nivel} onChange={(v) => setNivel(v as Nivel)} options={NIVELES} />
          {nivel === 'restricted' ? <ElegirPersonas label="Compartir con" d={d} value={shared} onChange={setShared} excluir={[user.id, ...apoyo]} /> : null}
          {nivel !== 'normal' ? <p className="muted small">El resto verá que existe una entrevista reservada, sin su contenido. Convivencia con acceso a protocolos también la ve.{apoyo.length ? ' Quienes acompañaron pueden leerla.' : ''}</p> : null}
          {error ? (
            <p className="alert error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="row end">
            <a className="button-like ghost" href={href()}>
              Cancelar
            </a>
            <button onClick={() => void guardar()} disabled={busy}>
              Guardar entrevista
            </button>
          </div>
        </section>
        <ApoyoPanel student={student} d={d} />
      </div>
    </Page>
  );
}
