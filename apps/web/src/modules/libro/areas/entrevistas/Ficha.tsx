/** Fichas para imprimir y firmar: en blanco, de una entrevista y el historial del estudiante. */
import { Printer } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { areaLabel } from '../../../../lib/eventForm';
import { acompananDe, apoderadoDe, entrevistadorDe, ESTADO_ACUERDO, esCita, firmadasPorEntrevista, presentesDe, textoAcuerdos, valoresCorreo } from '../../../../lib/libroEntrevistas';
import { anulado, fechaCorta } from '../../../../lib/libroRegistro';
import type { Rec } from '../../../../lib/sync';
import { displayName } from '../../../../lib/session';
import { str, useApp } from '../../../../ui/context';
import { downloadBase64, Empty, Page, Status } from '../../../../ui/kit';
import { PrintDoc } from '../../../gestion/PrintDoc';
import { PedirAcceso } from './Acceso';
import { CorreoModal } from './Correo';
import { href, useDatos, type Datos } from './datos';

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const Imprimir = () => (
  <button onClick={() => window.print()}>
    <Printer size={16} aria-hidden="true" /> Imprimir
  </button>
);

function Dato({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children || <span className="ent-linea" />}</dd>
    </div>
  );
}
const Lineas = ({ n }: { n: number }) => (
  <div className="ent-lineas" aria-hidden="true">
    {Array.from({ length: n }, (_, i) => (
      <span key={i} />
    ))}
  </div>
);

function Hoja({ d, student, e, acuerdos, copia }: { d: Datos; student: Rec | undefined; e?: Rec; acuerdos?: Rec[]; copia?: boolean }) {
  const det = obj(e?.details);
  const ap = apoderadoDe(student);
  const entrevistador = e ? d.persona(entrevistadorDe(e)) : '';
  return (
    <PrintDoc title="Ficha de entrevista" subtitle={e ? `${areaLabel(str(e.area))} · ${formatDate(e.date, true)}` : 'Registro de entrevista'}>
      <dl className="ent-datos">
        <Dato label="Estudiante">{student ? d.estudiante(student.id) : ''}</Dato>
        <Dato label="Curso">{d.curso(e?.course_id ?? student?.course_id)}</Dato>
        <Dato label="Fecha y hora">{e ? `${formatDate(e.date)} ${str(det.hora)}`.trim() : ''}</Dato>
        <Dato label="Lugar">{str(det.lugar)}</Dato>
        <Dato label="Entrevista a">{e ? [str(det.participantes), presentesDe(e)].filter(Boolean).join(': ') : ''}</Dato>
        <Dato label="Apoderado(a)">{ap.nombre}</Dato>
        <Dato label="Entrevistador(a)">{entrevistador}</Dato>
        <Dato label="Acompaña(n)">{e ? acompananDe(e) || '—' : ''}</Dato>
      </dl>
      <h3>Motivo</h3>
      {e ? <p className="pre">{str(det.motivo)}</p> : <Lineas n={2} />}
      <h3>Desarrollo</h3>
      {e ? <p className="pre">{str(e.summary)}</p> : <Lineas n={11} />}
      <h3>Acuerdos</h3>
      {acuerdos?.length || !e ? (
        <table className="ent-tabla">
          <thead>
            <tr>
              <th>Acuerdo</th>
              <th>Responsable</th>
              <th>Plazo</th>
              {copia ? <th>Estado</th> : null}
            </tr>
          </thead>
          <tbody>
            {e
              ? acuerdos!.map((a) => (
                  <tr key={a.id}>
                    <td>{str(a.text)}</td>
                    <td>{str(a.responsible_name)}</td>
                    <td>{formatDate(a.due_date) || '—'}</td>
                    {copia ? <td>{ESTADO_ACUERDO[str(a.status)] ?? str(a.status)}</td> : null}
                  </tr>
                ))
              : [1, 2, 3, 4].map((i) => (
                  <tr key={i} className="vacia">
                    <td />
                    <td />
                    <td />
                  </tr>
                ))}
          </tbody>
        </table>
      ) : (
        <p>Sin acuerdos.</p>
      )}
      <div className="signatures">
        <span>
          {ap.nombre && str(det.participantes) !== 'Estudiante' ? <>{ap.nombre}<br /></> : null}
          {str(det.participantes) === 'Estudiante' ? 'Estudiante' : 'Apoderado(a)'}
        </span>
        <span>
          {entrevistador ? <>{entrevistador}<br /></> : null}
          Entrevistador(a)
        </span>
      </div>
    </PrintDoc>
  );
}

export function FichaEnBlanco({ studentId }: { studentId: string }) {
  const d = useDatos();
  return (
    <Page title="Ficha en blanco" subtitle="Para completar a mano y firmar" actions={<Imprimir />}>
      <Hoja d={d} student={d.studentsById.get(studentId)} />
    </Page>
  );
}

export function FichaEntrevista({ id }: { id: string }) {
  const { user, call, run } = useApp();
  const d = useDatos();
  const [correo, setCorreo] = useState(false);
  const e = d.events.find((x) => x.id === id);
  if (!e)
    return (
      <Page title="Ficha de entrevista">
        <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
        {d.loading ? null : <Empty>No se encontró la entrevista o no está en sus cursos.</Empty>}
      </Page>
    );
  if (e.restricted === true)
    return (
      <Page title="Ficha de entrevista" subtitle={`${d.estudiante(e.student_id)} · ${formatDate(e.date)}`}>
        <section className="lib-card">
          <p>Esta entrevista es reservada. Puede pedir acceso a quien la registró.</p>
          <PedirAcceso e={e} />
        </section>
      </Page>
    );
  const student = d.studentsById.get(str(e.student_id));
  const acuerdos = d.agreements.filter((a) => a.event_id === e.id && !esCita(a));
  const firmadas = firmadasPorEntrevista(d.evidences).get(e.id) ?? [];
  const abrir = async (a: Rec) => {
    const r = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_LIBRO', 'files.get', { id: a.id }));
    if (r) downloadBase64(r.name, r.mimeType, r.dataBase64);
  };
  return (
    <Page
      title="Ficha de entrevista"
      subtitle={anulado(e) ? 'Entrevista anulada' : `${d.estudiante(e.student_id)} · ${formatDate(e.date)}`}
      actions={
        <>
          {acuerdos.length ? (
            <button className="ghost" onClick={() => setCorreo(true)}>
              Correo con los acuerdos
            </button>
          ) : null}
          {firmadas.map((a) => (
            <button key={a.id} className="ghost" onClick={() => void abrir(a)}>
              Copia firmada
            </button>
          ))}
          {!firmadas.length ? (
            <a className="button-like ghost" href={href('firmadas')}>
              Subir copia firmada
            </a>
          ) : null}
          <Imprimir />
        </>
      }
    >
      <Hoja d={d} student={student} e={e} acuerdos={acuerdos} />
      {correo ? (
        <CorreoModal
          student={student}
          inicial="acuerdos"
          soloEsta
          config={d.config}
          valores={valoresCorreo({ student, curso: d.curso(e.course_id), fecha: str(e.date), hora: str(obj(e.details).hora), motivo: str(obj(e.details).motivo), acuerdos: textoAcuerdos(acuerdos), funcionario: displayName(user) })}
          onClose={() => setCorreo(false)}
        />
      ) : null}
    </Page>
  );
}

/** Todas las entrevistas del año de un estudiante, para imprimir. Lo reservado solo se cuenta. */
export function HistorialEstudiante({ studentId }: { studentId: string }) {
  const d = useDatos();
  const student = d.studentsById.get(studentId);
  return (
    <Page title="Entrevistas del estudiante" subtitle={student ? `${d.estudiante(studentId)} · ${d.curso(student.course_id)}` : ''} actions={<Imprimir />}>
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <PrintDoc title="Entrevistas del año" subtitle={student ? `${d.estudiante(studentId)} · ${d.curso(student.course_id)}` : ''} right={formatDate(todayIso())}>
        <ListaEntrevistas d={d} studentId={studentId} />
      </PrintDoc>
    </Page>
  );
}

export function ListaEntrevistas({ d, studentId, enlaces }: { d: Datos; studentId: string; enlaces?: boolean }) {
  const list = d.events.filter((e) => e.student_id === studentId && e.kind === 'entrevista' && !anulado(e)).sort((a, b) => str(b.date).localeCompare(str(a.date)));
  const visibles = list.filter((e) => e.restricted !== true);
  const reservadas = list.filter((e) => e.restricted === true);
  return (
    <>
      {!list.length ? <p className="muted">Sin entrevistas registradas este año.</p> : null}
      {visibles.map((e) => {
        const det = obj(e.details);
        const acuerdos = d.agreements.filter((a) => a.event_id === e.id && !esCita(a));
        return (
          <section key={e.id} className="ent-item">
            <h3>
              {fechaCorta(e.date)} · {str(det.motivo) || 'Entrevista'}
            </h3>
            <p className="muted small">{[d.persona(entrevistadorDe(e)), str(det.participantes), presentesDe(e)].filter(Boolean).join(' · ')}</p>
            <p className="pre">{str(e.summary)}</p>
            {acuerdos.length ? (
              <ul>
                {acuerdos.map((a) => (
                  <li key={a.id}>
                    {str(a.text)} <span className="muted small">({[str(a.responsible_name), a.due_date ? `plazo ${fechaCorta(a.due_date)}` : '', ESTADO_ACUERDO[str(a.status)] ?? ''].filter(Boolean).join(', ')})</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {enlaces ? (
              <a className="small" href={href('ficha', e.id)}>
                Ficha para firmar
              </a>
            ) : null}
          </section>
        );
      })}
      {reservadas.length ? (
        enlaces ? (
          reservadas.map((e) => (
            <section key={e.id} className="ent-item">
              <h3>{fechaCorta(e.date)} · Entrevista reservada</h3>
              <PedirAcceso e={e} />
            </section>
          ))
        ) : (
          <p className="muted">{reservadas.length === 1 ? 'Hay 1 entrevista reservada más.' : `Hay ${reservadas.length} entrevistas reservadas más.`}</p>
        )
      ) : null}
    </>
  );
}

/** Pestaña «Entrevistas» de la ficha del estudiante. */
export default function PestanaEstudiante({ student }: { student: Rec }) {
  const d = useDatos();
  return (
    <section className="lib-card">
      <div className="lib-filtros">
        <a className="button-like" href={href('registrar', student.id)}>
          Registrar entrevista
        </a>
        <a className="button-like ghost" href={href('historial', student.id)}>
          Imprimir historial
        </a>
        <a className="button-like ghost" href={href('ficha-en-blanco', student.id)}>
          Ficha en blanco
        </a>
      </div>
      <ListaEntrevistas d={d} studentId={student.id} enlaces />
    </section>
  );
}
