/**
 * Declaración de accidente escolar para imprimir (completada o en blanco), con texto propio y sin logotipos.
 * Los datos de identificación que falten (RUN, domicilio, documentos de testigos) se escriben solo para la hoja:
 * no se guardan, porque el registro lo ven otras personas del curso.
 */
import { ArrowLeft, Printer, Upload } from 'lucide-react';
import { useState } from 'react';
import { dayName, formatDate } from '../../../../lib/dates';
import { can } from '../../../../lib/nav';
import { edadEn, esAccidente, intervencionDe, seguroDe } from '../../../../lib/libroEnfermeria';
import { nombreLista } from '../../../../lib/libroRegistro';
import type { Rec } from '../../../../lib/sync';
import { personName, str, useApp } from '../../../../ui/context';
import { Card, Empty, TextInput } from '../../ui';
import { SubirFirmadas } from './Accidentes';
import { EstadoSeguroBadge } from './Atenciones';
import { cursoDe, type DatosEnf } from './comun';

const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function Seguro({ d, id }: { d: DatosEnf; id: string }) {
  const { user } = useApp();
  const blanco = id === 'blanco';
  const e = blanco ? undefined : d.eventos.find((x) => x.id === id && esAccidente(x) && x.restricted !== true);
  const x = e ? d.student.get(str(e.student_id)) : undefined;
  const titular = obj(obj(x?.contacto).titular);
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [subir, setSubir] = useState(false);
  if (!blanco && !e) return d.loading ? <p className="muted">Cargando…</p> : <Empty>No se encontró el accidente.</Empty>;
  const de = (k: string, base: unknown) => extra[k] ?? str(base);
  const set = (k: string) => (v: string) => setExtra((y) => ({ ...y, [k]: v }));
  const g = e ? seguroDe(e) : null;
  const run = de('run', x?.rut);
  // Declaraciones ya escritas en el sistema anterior.
  const ant = obj(obj(obj(e?.details).seguro).declaracion);
  const dir = de('direccion', x?.direccion || [ant.calle, ant.numero, ant.poblacion].map(str).filter(Boolean).join(' '));
  const comuna = de('comuna', x?.comuna || ant.comuna_residencia);
  const fono = de('fono', titular.telefono);
  const testigos = g?.testigos ?? [];
  return (
    <>
      <div className="row wrap between asis-np enf-acciones">
        <a className="lib-btn" href="#/libro/enfermeria/accidentes">
          <ArrowLeft size={16} aria-hidden="true" /> Accidentes
        </a>
        <span className="row wrap">
          {e ? <EstadoSeguroBadge e={e} d={d} /> : null}
          {e && can(user, 'libro.create_events') ? (
            <button type="button" className="lib-btn" onClick={() => setSubir(true)}>
              <Upload size={16} aria-hidden="true" /> Subir firmada
            </button>
          ) : null}
          <button type="button" className="lib-primary" onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" /> Imprimir
          </button>
        </span>
      </div>
      {e ? (
        <Card title="Datos solo para la hoja" className="asis-np">
          <p className="muted small">Complete lo que falte antes de imprimir. Estos datos no se guardan en el registro.</p>
          <div className="row wrap">
            <TextInput label="RUN del estudiante" value={run} onChange={set('run')} />
            <TextInput label="Domicilio" value={dir} onChange={set('direccion')} />
            <TextInput label="Comuna" value={comuna} onChange={set('comuna')} />
            <TextInput label="Teléfono de contacto" value={fono} onChange={set('fono')} />
            {testigos.map((t, i) => (
              <TextInput key={i} label={`Documento de ${t}`} value={extra[`t${i}`] ?? ''} onChange={set(`t${i}`)} />
            ))}
          </div>
        </Card>
      ) : null}
      <article className="enf-hoja" aria-label="Declaración de accidente escolar">
        <header>
          <p>
            Instituto de Seguridad Laboral
            <small>Seguro escolar · Ley 16.744, D.S. 313</small>
          </p>
          <h2>Declaración de accidente escolar</h2>
          <p className="enf-num">
            Fecha de la declaración
            <b>{e ? formatDate(d.today) : ' '}</b>
          </p>
        </header>
        <Seccion titulo="1. Establecimiento">
          <Dato k="Nombre" v="Colegio Marina de Chile" w={3} />
          <Dato k="Comuna" v={str(ant.comuna)} />
          <Dato k="Curso" v={e ? cursoDe(d, e) : ''} />
          <Dato k="Teléfono" v="" />
        </Seccion>
        <Seccion titulo="2. Estudiante">
          <Dato k="Nombre completo" v={nombreLista(x)} w={3} />
          <Dato k="RUN" v={run} />
          <Dato k="Fecha de nacimiento" v={formatDate(x?.fecha_nacimiento)} />
          <Dato k="Edad" v={x && e ? edadEn(str(x.fecha_nacimiento), str(e.date)) : ''} />
          <Dato k="Sexo" v={str(x?.sexo) || str(ant.sexo)} />
          <Dato k="Domicilio" v={dir} w={2} />
          <Dato k="Comuna" v={comuna} />
          <Dato k="Teléfono de contacto" v={fono} w={2} />
        </Seccion>
        <Seccion titulo="3. Accidente">
          <Dato k="Fecha" v={e ? formatDate(e.date) : ''} />
          <Dato k="Día" v={e ? dayName(str(e.date)) : ''} />
          <Dato k="Hora" v={g?.hora ?? ''} />
          <Dato k="Tipo" v={g?.tipo ? (g.tipo === 'trayecto' ? 'De trayecto' : 'En el establecimiento') : '☐ En el establecimiento   ☐ De trayecto'} w={2} />
          <Dato k="Lugar" v={g?.lugar ?? ''} />
          <Dato k="Circunstancias (qué hacía y cómo ocurrió)" v={g?.circunstancias ?? ''} w={3} alto />
          <Dato k="Primera atención en el establecimiento" v={e ? intervencionDe(e) : ''} w={3} alto={!e} />
        </Seccion>
        <Seccion titulo="4. Testigos">
          {[0, 1].map((i) => (
            <Fila2 key={i} nombre={testigos[i] ?? ''} doc={extra[`t${i}`] ?? ''} />
          ))}
          {testigos.slice(2).map((t, i) => (
            <Fila2 key={t} nombre={t} doc={extra[`t${i + 2}`] ?? ''} />
          ))}
        </Seccion>
        <div className="enf-firmas">
          <span>
            Declarante
            <small>{e ? personName(d.users.get(str(e.author_id))) : ' '}</small>
          </span>
          <span>
            Dirección del establecimiento
            <small>Firma y timbre</small>
          </span>
          <span>
            Apoderado(a)
            <small>Nombre y firma</small>
          </span>
        </div>
        <Seccion titulo="5. Uso del centro de salud">
          <Dato k="Establecimiento de salud" v="" w={2} />
          <Dato k="Fecha y hora de atención" v="" />
          <Dato k="Diagnóstico y parte del cuerpo" v="" w={3} alto />
          <Dato k="Hospitalización" v="☐ Sí   ☐ No" />
          <Dato k="Incapacidad" v="☐ Leve   ☐ Temporal   ☐ Permanente" w={2} />
          <Dato k="Nombre, firma y timbre del profesional" v="" w={3} alto />
        </Seccion>
      </article>
      {subir && e ? <SubirFirmadas d={d} accidentes={[e]} fijo={e as Rec} onClose={() => setSubir(false)} /> : null}
    </>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <h3>{titulo}</h3>
      <dl>{children}</dl>
    </section>
  );
}
function Dato({ k, v, w = 1, alto }: { k: string; v: string; w?: number; alto?: boolean }) {
  return (
    <div style={{ gridColumn: `span ${w}` }} className={alto ? 'alto' : ''}>
      <dt>{k}</dt>
      <dd>{v || ' '}</dd>
    </div>
  );
}
function Fila2({ nombre, doc }: { nombre: string; doc: string }) {
  return (
    <>
      <Dato k="Nombre" v={nombre} w={2} />
      <Dato k="Documento de identidad" v={doc} />
    </>
  );
}
