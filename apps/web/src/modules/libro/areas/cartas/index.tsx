/** Cartas y actas: listado con estados y pendientes de firma, generación desde plantillas y actas firmadas. */
import { Ban, Eye, FileCheck2, FileUp, Pencil, Printer, Search, UserRoundCog } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { actasPorCarta, estadoCarta, ESTADOS_CARTA, formatoCarta, opCarta, tituloCarta, type EstadoCarta, type FirmaCarta } from '../../../../lib/libroCartas';
import { cartasDeActa, esActa, estudiantesDe, puedeEditarDoc, vigentes } from '../../../../lib/libroDocumentos';
import { areasDe, coincideEstudiante, fechaCorta, nombreLista, opAnular, puedeEditarEvento, TIPO } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import type { Rec } from '../../../../lib/sync';
import { personName, str, useApp, useTables } from '../../../../ui/context';
import { Badge, Modal, Page, Status, TextArea, TextInput } from '../../../../ui/kit';
import { navigate } from '../../../../ui/router';
import { VistaDocumento } from '../pie/VistaDocumento';
import { Pestanas, SelectCurso, useBase, useImprimir, type Base } from './comun';
import { Firmas, Generar } from './Generar';
import { HojaCarta } from './HojaCarta';
import { CambiarAsignacion, SubirActas } from './SubirActas';

const SIN: Rec[] = [];
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const cuerpoDe = (e: Rec) => str(obj(e.carta).cuerpo) || str(e.summary);
const firmasDe = (e: Rec) => (Array.isArray(obj(e.carta).firmas) ? (obj(e.carta).firmas as FirmaCarta[]) : []);
const hoja = (e: Rec) => <HojaCarta key={e.id} titulo={tituloCarta(e)} cuerpo={cuerpoDe(e)} firmas={firmasDe(e)} />;

export default function Cartas({ path }: { path: string }) {
  const { user } = useApp();
  const base = useBase();
  const libro = useTables(['student_events', 'evidences', 'grades', 'attendance'], { enabled: can(user, 'libro.view_fichas') });
  const [nodo, imprimir] = useImprimir();
  const { student_events: eventos = SIN, evidences = SIN, grades = SIN, attendance = SIN } = libro.data;
  const cartas = eventos.filter((e) => e.kind === 'carta').sort((a, b) => str(b.date).localeCompare(str(a.date)) || b.rev - a.rev);
  const actas = vigentes(evidences).filter(esActa);
  const emite = areasDe(user, TIPO.carta).length > 0;
  const pedida = path.split('/')[3] ?? '';
  const tab = pedida === 'actas' || (pedida === 'generar' && emite) ? pedida : 'cartas';
  const tabs = [{ id: 'cartas', label: 'Cartas' }, ...(emite ? [{ id: 'generar', label: 'Generar cartas' }] : []), { id: 'actas', label: 'Actas firmadas' }];
  return (
    <Page title="Cartas y actas" subtitle="Compromisos con las familias y sus respaldos firmados">
      <Status loading={libro.loading || base.loading} error={libro.error ?? base.error} onRetry={() => (void libro.refresh(), base.refresh())} />
      <Pestanas label="Secciones de cartas y actas" tabs={tabs} value={tab} onChange={(t) => navigate(t === 'cartas' ? '/libro/cartas' : `/libro/cartas/${t}`)} />
      {tab === 'cartas' ? <ListaCartas base={base} cartas={cartas} actas={actas} imprimir={imprimir} /> : null}
      {tab === 'generar' ? <Generar base={base} cartas={cartas} grades={grades} attendance={attendance} imprimir={imprimir} /> : null}
      {tab === 'actas' ? <ListaActas base={base} cartas={cartas} actas={actas} /> : null}
      {nodo}
    </Page>
  );
}

function ListaCartas({ base, cartas, actas, imprimir }: { base: Base; cartas: Rec[]; actas: Rec[]; imprimir: (h: ReactNode[]) => void }) {
  const { user, sync, run } = useApp();
  const [estado, setEstado] = useState<EstadoCarta | ''>('');
  const [curso, setCurso] = useState('');
  const [formato, setFormato] = useState('');
  const [q, setQ] = useState('');
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [abierta, setAbierta] = useState('');
  const [anular, setAnular] = useState<Rec | null>(null);
  const [subir, setSubir] = useState<Rec[] | null>(null);
  const [ver, setVer] = useState<Rec | null>(null);
  const porCarta = actasPorCarta(actas);
  const estadoDe = (e: Rec) => estadoCarta(e, porCarta.get(e.id));
  const previas = cartas.filter((e) => {
    const s = base.studentById.get(str(e.student_id));
    return (!curso || e.course_id === curso) && (!formato || (e.restricted !== true && formatoCarta(e) === formato)) && (!q.trim() || (!!s && coincideEstudiante(s, q)));
  });
  const lista = previas.filter((e) => (estado ? estadoDe(e) === estado : estadoDe(e) !== 'anulada'));
  const n = (x: EstadoCarta) => previas.filter((e) => estadoDe(e) === x).length;
  const formatos = [...new Set(cartas.filter((e) => e.restricted !== true).map(formatoCarta))].sort((a, b) => a.localeCompare(b));
  const sel = lista.filter((e) => marcadas.includes(e.id) && e.restricted !== true);
  const sube = can(user, 'libro.create_events');

  const imprimirCartas = async (list: Rec[]) => {
    const ops = list.filter((e) => e.status === 'borrador' && puedeEditarEvento(user, e)).map((e) => opCarta(e, { status: 'impresa' }));
    if (ops.length && !(await run(() => sync.mutate(ops)))) return;
    imprimir(list.map(hoja));
    setMarcadas([]);
  };
  const enPapel = (e: Rec) => void run(() => sync.mutate([opCarta(e, { status: 'firmada' }, { firma_papel: { at: Date.now(), by: user.id } })]), 'Marcada como firmada en papel.');
  const deshacer = (e: Rec) => void run(() => sync.mutate([opCarta(e, { status: 'impresa' }, { firma_papel: null })]), 'Vuelve a estar por firmar.');
  const cartaAbierta = cartas.find((e) => e.id === abierta);

  return (
    <>
      <div className="ca-kpis" role="group" aria-label="Filtrar por estado">
        {(Object.keys(ESTADOS_CARTA) as EstadoCarta[]).map((k) => (
          <button key={k} type="button" aria-pressed={estado === k} onClick={() => (setEstado(estado === k ? '' : k), setMarcadas([]))}>
            <strong>{n(k)}</strong>
            {k === 'borrador' ? 'Borradores' : k === 'impresa' ? 'Pendientes de firma' : k === 'firmada' ? 'Firmadas' : 'Anuladas'}
          </button>
        ))}
      </div>
      <section className="lib-card">
        <div className="lib-filtros">
          <div className="lib-buscar">
            <Search size={16} aria-hidden="true" />
            <input type="search" placeholder="Nombre o RUN" aria-label="Buscar estudiante" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <SelectCurso courses={base.courses} value={curso} onChange={setCurso} />
          <select aria-label="Tipo de carta" value={formato} onChange={(e) => setFormato(e.target.value)}>
            <option value="">Todas las cartas</option>
            {formatos.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <span className="muted small">
            {lista.length} {lista.length === 1 ? 'carta' : 'cartas'}
          </span>
        </div>
        {sel.length ? (
          <div className="ca-barra" style={{ margin: '10px 0' }}>
            <strong className="small">{sel.length === 1 ? '1 marcada' : `${sel.length} marcadas`}</strong>
            <button type="button" className="lib-btn sm" onClick={() => void imprimirCartas(sel)}>
              <Printer size={14} aria-hidden="true" /> Imprimir
            </button>
            {sube ? (
              <button type="button" className="lib-btn sm" onClick={() => setSubir(sel)}>
                <FileUp size={14} aria-hidden="true" /> Subir acta para todas
              </button>
            ) : null}
            <button type="button" className="ghost small" onClick={() => setMarcadas([])}>
              Quitar marcas
            </button>
          </div>
        ) : null}
        <ul className="ca-lista">
          {lista.slice(0, 200).map((e) => {
            const s = base.studentById.get(str(e.student_id));
            const est = estadoDe(e);
            const nombre = nombreLista(s) || 'Estudiante fuera de la matrícula';
            const curso = str(base.courseById.get(str(e.course_id))?.name);
            const reservada = e.restricted === true;
            const edita = puedeEditarEvento(user, e);
            const acta = porCarta.get(e.id)?.[0];
            return (
              <li key={e.id}>
                <input type="checkbox" aria-label={`Marcar carta de ${nombre}`} disabled={reservada} checked={marcadas.includes(e.id)} onChange={(x) => setMarcadas((v) => (x.target.checked ? [...v, e.id] : v.filter((y) => y !== e.id)))} />
                <div className="dato">
                  <a href={`#/estudiantes/${encodeURIComponent(str(e.student_id))}`}>{nombre}</a>
                  <span className="linea1">
                    <Badge tone={ESTADOS_CARTA[est].tono}>{ESTADOS_CARTA[est].label}</Badge>
                    {reservada ? 'Carta reservada' : tituloCarta(e)} · {curso} · {fechaCorta(e.date)}
                  </span>
                </div>
                {reservada ? null : (
                  <div className="ca-acc">
                    <button type="button" className="ghost small" onClick={() => setAbierta(e.id)}>
                      {edita && est !== 'firmada' ? <Pencil size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} {edita && est !== 'firmada' ? 'Ver o editar' : 'Ver'}
                    </button>
                    {est !== 'anulada' ? (
                      <button type="button" className="ghost small" onClick={() => void imprimirCartas([e])}>
                        <Printer size={14} aria-hidden="true" /> Imprimir
                      </button>
                    ) : null}
                    {acta && acta.restricted !== true ? (
                      <button type="button" className="ghost small" onClick={() => setVer(acta)}>
                        <FileCheck2 size={14} aria-hidden="true" /> Ver acta
                      </button>
                    ) : null}
                    {sube && est === 'impresa' ? (
                      <button type="button" className="ghost small" onClick={() => setSubir([e])}>
                        <FileUp size={14} aria-hidden="true" /> Subir acta
                      </button>
                    ) : null}
                    {edita && est === 'impresa' ? (
                      <button type="button" className="ghost small" onClick={() => enPapel(e)}>
                        Firmada en papel
                      </button>
                    ) : null}
                    {edita && est === 'firmada' && !acta ? (
                      <button type="button" className="ghost small" onClick={() => deshacer(e)}>
                        No está firmada
                      </button>
                    ) : null}
                    {edita && est !== 'anulada' ? (
                      <button type="button" className="ghost danger small" onClick={() => setAnular(e)}>
                        <Ban size={14} aria-hidden="true" /> Anular
                      </button>
                    ) : null}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {lista.length === 0 ? <p className="lib-vacio">No hay cartas con estos filtros.</p> : null}
        {lista.length > 200 ? <p className="muted small">Se muestran las 200 más recientes: use los filtros para ver otras.</p> : null}
      </section>
      {cartaAbierta ? <CartaModal key={cartaAbierta.id} e={cartaAbierta} titulo={nombreLista(base.studentById.get(str(cartaAbierta.student_id)))} editable={puedeEditarEvento(user, cartaAbierta) && !['firmada', 'anulada'].includes(estadoDe(cartaAbierta))} onClose={() => setAbierta('')} /> : null}
      {anular ? <AnularModal e={anular} onClose={() => setAnular(null)} /> : null}
      {subir ? <SubirActas base={base} cartas={cartas} inicial={{ studentIds: [...new Set(subir.map((e) => str(e.student_id)))], cartaIds: subir.map((e) => e.id) }} onClose={() => (setSubir(null), setMarcadas([]))} /> : null}
      {ver ? <VistaDocumento doc={ver} onClose={() => setVer(null)} /> : null}
    </>
  );
}

function CartaModal({ e: actual, titulo, editable, onClose }: { e: Rec; titulo: string; editable: boolean; onClose: () => void }) {
  const { sync, run } = useApp();
  // Se edita sobre la revisión que se abrió: si otra persona la cambia mientras tanto, el servidor avisa.
  const [e] = useState(actual);
  const [f, setF] = useState({ titulo: tituloCarta(e), cuerpo: cuerpoDe(e), firmas: firmasDe(e) });
  const anulacion = obj(e.anulacion);
  const guardar = async () => {
    if (await run(() => sync.mutate([opCarta(e, obj(e.carta).cuerpo ? {} : { summary: f.cuerpo.trim() }, { titulo: f.titulo.trim(), cuerpo: f.cuerpo.trim(), firmas: f.firmas })]), 'Carta actualizada.')) onClose();
  };
  return (
    <Modal title={`Carta · ${titulo}`} onClose={onClose} wide>
      <div className="ca-amplio">
        {str(anulacion.motivo) ? <p className="ca-aviso err">Anulada: {str(anulacion.motivo)}</p> : null}
        <div className={editable ? 'ca-dos' : ''}>
          {editable ? (
            <div>
              <TextInput label="Título" value={f.titulo} onChange={(v) => setF({ ...f, titulo: v })} />
              <TextArea label="Texto de la carta" rows={16} value={f.cuerpo} onChange={(v) => setF({ ...f, cuerpo: v })} />
              <Firmas firmas={f.firmas} onChange={(firmas) => setF({ ...f, firmas })} />
            </div>
          ) : null}
          <div className="ca-previa" aria-label="Vista previa">
            <HojaCarta titulo={f.titulo} cuerpo={f.cuerpo} firmas={f.firmas} />
          </div>
        </div>
        {editable ? (
          <div className="ca-barra fin">
            <button type="button" className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button type="button" disabled={!f.titulo.trim() || !f.cuerpo.trim()} onClick={() => void guardar()}>
              Guardar cambios
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function AnularModal({ e, onClose }: { e: Rec; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const [motivo, setMotivo] = useState('');
  const guardar = async () => {
    if (await run(() => sync.mutate([opAnular(e, motivo, user.id, Date.now())]), 'Carta anulada.')) onClose();
  };
  return (
    <Modal title="Anular carta" onClose={onClose}>
      <p className="muted small">La carta queda en el historial como anulada, con el motivo.</p>
      <TextArea label="Motivo" rows={3} value={motivo} onChange={setMotivo} />
      <div className="ca-barra fin">
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="danger" disabled={motivo.trim().length < 5} onClick={() => void guardar()}>
          Anular carta
        </button>
      </div>
    </Modal>
  );
}

function ListaActas({ base, cartas, actas }: { base: Base; cartas: Rec[]; actas: Rec[] }) {
  const { user } = useApp();
  const [curso, setCurso] = useState('');
  const [q, setQ] = useState('');
  const [sinCarta, setSinCarta] = useState(false);
  const [subir, setSubir] = useState(false);
  const [ver, setVer] = useState<Rec | null>(null);
  const [cambiar, setCambiar] = useState<Rec | null>(null);
  const visibles = actas.filter((a) => a.restricted !== true);
  const reservadas = actas.length - visibles.length;
  const fecha = (a: Rec) => str(a.date) || (typeof a.updated_at === 'number' ? new Date(a.updated_at).toISOString().slice(0, 10) : '');
  const lista = visibles
    .filter((a) => {
      const st = estudiantesDe(a).map((id) => base.studentById.get(id));
      return (!curso || a.course_id === curso) && (!sinCarta || cartasDeActa(a).length === 0) && (!q.trim() || st.some((s) => s && coincideEstudiante(s, q)) || str(a.title).toLowerCase().includes(q.trim().toLowerCase()));
    })
    .sort((a, b) => fecha(b).localeCompare(fecha(a)) || b.rev - a.rev);
  return (
    <section className="lib-card">
      <div className="lib-filtros">
        <div className="lib-buscar">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="Estudiante o título" aria-label="Buscar acta" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <SelectCurso courses={base.courses} value={curso} onChange={setCurso} />
        <label className="lib-check">
          <input type="checkbox" checked={sinCarta} onChange={(e) => setSinCarta(e.target.checked)} /> Sin carta asociada
        </label>
        <span className="muted small">
          {lista.length} {lista.length === 1 ? 'acta' : 'actas'}
        </span>
        {can(user, 'libro.create_events') ? (
          <button type="button" className="lib-primary" onClick={() => setSubir(true)}>
            <FileUp size={16} aria-hidden="true" /> Subir actas
          </button>
        ) : null}
      </div>
      {reservadas ? <p className="muted small">{reservadas === 1 ? 'Hay 1 acta reservada' : `Hay ${reservadas} actas reservadas`} que no puede ver.</p> : null}
      <ul className="ca-lista">
        {lista.slice(0, 200).map((a) => {
          const ids = estudiantesDe(a);
          const de = cartasDeActa(a).flatMap((id) => cartas.filter((c) => c.id === id && c.restricted !== true).map(tituloCarta));
          const historial = (Array.isArray(a.historial_asignacion) ? a.historial_asignacion : []).map(obj);
          const nombres = (l: unknown) => (Array.isArray(l) ? l : []).map((id) => nombreLista(base.studentById.get(str(id))) || 'otro estudiante').join('; ');
          return (
            <li key={a.id} className="sin-marca">
              <div className="dato">
                <strong>{str(a.title) || str(a.file_name)}</strong>
                <span className="linea1">
                  {nombres(ids) || 'Sin estudiante'} · {str(base.courseById.get(str(a.course_id))?.name)} · {fechaCorta(fecha(a))}
                </span>
                <span className="muted small">{de.length ? `Respalda: ${de.join(', ')}` : 'Sin carta asociada'}</span>
                {historial.length ? (
                  <details className="small">
                    <summary>Asignaciones anteriores ({historial.length})</summary>
                    {historial.map((h, i) => (
                      <div key={i} className="muted">
                        {nombres(h.student_ids)} · cambiada el {fechaCorta(new Date(Number(h.at)).toISOString().slice(0, 10))} por {personName(base.users.get(str(h.by))) || 'otra persona'}
                      </div>
                    ))}
                  </details>
                ) : null}
              </div>
              <div className="ca-acc">
                {a.drive_id ? (
                  <button type="button" className="ghost small" onClick={() => setVer(a)}>
                    <Eye size={14} aria-hidden="true" /> Ver
                  </button>
                ) : null}
                {puedeEditarDoc(user, a) ? (
                  <button type="button" className="ghost small" onClick={() => setCambiar(a)}>
                    <UserRoundCog size={14} aria-hidden="true" /> Cambiar estudiante
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {lista.length === 0 ? <p className="lib-vacio">No hay actas con estos filtros.</p> : null}
      {subir ? <SubirActas base={base} cartas={cartas} onClose={() => setSubir(false)} /> : null}
      {ver ? <VistaDocumento doc={ver} onClose={() => setVer(null)} /> : null}
      {cambiar ? <CambiarAsignacion base={base} cartas={cartas} acta={cambiar} onClose={() => setCambiar(null)} /> : null}
    </section>
  );
}
