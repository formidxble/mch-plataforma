/** Acta imprimible de una reunión o consejo, con firmas de los asistentes. */
import { ArrowLeft, Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatDate, longDate } from '../../../../lib/dates';
import { nombreLista } from '../../../../lib/libroRegistro';
import { acuerdosDe, asistentes, ASISTENCIA_LABEL, BLOQUES, cerrada, KIND_LABEL, rutaReunion, type KindReunion } from '../../../../lib/libroReuniones';
import type { Rec } from '../../../../lib/sync';
import { personName, str } from '../../../../ui/context';
import { Page } from '../../../../ui/kit';
import { PrintDoc } from '../../../gestion/PrintDoc';
import type { Base } from './datos';
import { estadoAcuerdo } from './piezas';

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function Acta({ e, base, agreements, anteriores, casos, medio }: { e: Rec; base: Base; agreements: Rec[]; anteriores: Rec[]; casos?: ReactNode; medio?: ReactNode }) {
  const kind = str(e.kind) as KindReunion;
  const bloques = obj(obj(e.details).bloques);
  const filas = asistentes(e, base.users);
  const firman = filas.filter((x) => x.estado === 'presente').length ? filas.filter((x) => x.estado === 'presente') : filas;
  const acuerdos = acuerdosDe(agreements, e.id);
  const proxima = obj(obj(e.details).proxima);
  const resp = (a: Rec) => personName(base.users.get(str(a.responsible_id))) || str(a.responsible_name);
  const texto = (ids: (id: string) => boolean) =>
    BLOQUES[kind]
      .filter((b) => ids(b.id) && str(bloques[b.id]).trim())
      .map((b) => (
        <section key={b.id}>
          <h3>{b.label}</h3>
          <p className="pre">{str(bloques[b.id])}</p>
        </section>
      ));
  return (
    <Page
      title="Acta"
      subtitle={str(e.title)}
      actions={
        <>
          <a className="lib-btn" href={`#${rutaReunion(e)}`}>
            <ArrowLeft size={16} aria-hidden="true" /> Volver
          </a>
          <button className="lib-primary" onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" /> Imprimir o guardar PDF
          </button>
        </>
      }
    >
      <PrintDoc title={`Acta · ${KIND_LABEL[kind]}`} subtitle={[str(base.cursos.get(str(e.course_id))?.name), longDate(str(e.date)), str(e.time), str(e.place)].filter(Boolean).join(' · ')} right={cerrada(e) ? 'Cerrada' : 'Borrador'}>
        <div className="reu-acta">
          <h3 className="reu-acta-t">{str(e.title)}</h3>
          <section>
            <h3>Participantes</h3>
            <table>
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Cargo</th>
                  <th>Asistencia</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((x) => (
                  <tr key={x.clave}>
                    <td>{x.nombre}</td>
                    <td>{x.cargo}</td>
                    <td>{ASISTENCIA_LABEL[x.estado]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          {medio}
          {texto((id) => id !== 'cierre')}
          {casos}
          {anteriores.length ? (
            <section>
              <h3>Acuerdos anteriores que siguen abiertos</h3>
              <ul>
                {anteriores.map((a) => (
                  <li key={a.id}>
                    {str(a.text)} ({[resp(a), formatDate(a.due_date), estadoAcuerdo(a.status)].filter(Boolean).join(', ')})
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {acuerdos.length ? (
            <section>
              <h3>Acuerdos</h3>
              <table>
                <thead>
                  <tr>
                    <th>Acuerdo</th>
                    <th>Responsable</th>
                    <th>Plazo</th>
                  </tr>
                </thead>
                <tbody>
                  {acuerdos.map((a) => (
                    <tr key={a.id}>
                      <td>{str(a.text)}</td>
                      <td>{resp(a)}</td>
                      <td>{formatDate(a.due_date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
          {texto((id) => id === 'cierre')}
          {str(proxima.fecha) || str(proxima.temas) ? (
            <section>
              <h3>Próxima reunión</h3>
              <p className="pre">{[longDate(str(proxima.fecha)), str(proxima.temas)].filter(Boolean).join('\n')}</p>
            </section>
          ) : null}
          <section className="reu-firmas" aria-label="Firmas">
            {firman.map((x) => (
              <div key={x.clave}>
                <span />
                <strong>{x.nombre}</strong>
                <small>{x.cargo}</small>
              </div>
            ))}
          </section>
        </div>
      </PrintDoc>
    </Page>
  );
}

/** Estudiantes tratados en una reunión de nivel. */
export function CasosActa({ e, base }: { e: Rec; base: Base }) {
  const casos = Array.isArray(obj(e.details).casos) ? (obj(e.details).casos as unknown[]).map(obj) : [];
  if (!casos.length) return null;
  return (
    <section>
      <h3>Estudiantes tratados</h3>
      <ul>
        {casos.map((c) => (
          <li key={str(c.student_id)}>
            <strong>{nombreLista(base.estudiantes.get(str(c.student_id)))}</strong>
            {str(c.texto) ? `: ${str(c.texto)}` : ''}
            {str(c.medidas_texto) ? ` Derivación o apoyo: ${str(c.medidas_texto)}` : ''}
          </li>
        ))}
      </ul>
    </section>
  );
}
