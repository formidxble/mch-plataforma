/** Piezas de «Resultados»: datos del año, porcentajes con barra, conclusiones, informe adjunto y borrado. */
import { FileText, Link2, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { formatDate } from '../../../../lib/dates';
import { ordenCurso } from '../../../../lib/libroPlanillas';
import { documentoData } from '../../../../lib/libroRegistro';
import { catalogosDe, CONCLUSIONES, conclusionesDe, evolucion, nivelSinLetra, normalizar, opParche, parcheConclusiones, pct, periodoLabel, promptConclusiones, repartirConclusiones, TIPOS, tramo, type Catalogos, type Fila, type Tipo } from '../../../../lib/libroResultados';
import { can } from '../../../../lib/nav';
import { estaActivo } from '../../../../lib/pasoCurso';
import { newId, type MutateOp, type Rec } from '../../../../lib/sync';
import { byId, personName, str, studentName, useApp, useTables } from '../../../../ui/context';
import { downloadBase64, ExternalLink, fileToBase64, MAX_UPLOAD_BYTES, Modal, safeUrl } from '../../../../ui/kit';

export interface Datos {
  year: number;
  /** Años anteriores: solo lectura. */
  soloLectura: boolean;
  courses: Rec[];
  students: Rec[];
  porId: Map<string, Rec>;
  users: Map<string, Rec>;
  config: Rec[];
  catalogos: Catalogos;
  results: Rec[];
  evidences: Rec[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
  /** Puede cargar resultados en sus cursos. */
  puedeCargar: boolean;
  /** Puede corregir o eliminar este resultado: quien lo cargó o UTP. */
  puedeEditar: (r: Rec) => boolean;
  guardar: (ops: MutateOp[], ok: string) => Promise<boolean>;
}

export const delCurso = (d: Datos, courseId: string): Rec[] => d.students.filter((s) => s.course_id === courseId && estaActivo(s)).sort((a, b) => studentSort(a).localeCompare(studentSort(b), 'es'));
const studentSort = (s: Rec) => `${str(s.apellido_paterno)} ${str(s.apellido_materno)} ${str(s.nombres)}`;

export function useDatos(year: number): Datos {
  const { user, info, sync, run } = useApp();
  const core = useTables(['courses', 'users', 'students', 'libro_config']);
  const activo = year === info.activeYear;
  const libro = useTables(['results', 'evidences'], activo ? {} : { year });
  return useMemo(() => {
    const todo = can(user, 'libro.edit_fichas');
    const config = core.data.libro_config ?? [];
    const students = core.data.students ?? [];
    const catalogos = catalogosDe(config);
    return {
      year,
      soloLectura: !activo,
      courses: (core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (user.courses.includes('*') || user.courses.includes(c.id))).sort(ordenCurso),
      students,
      porId: byId(students),
      users: byId(core.data.users ?? []),
      config,
      catalogos,
      results: (libro.data.results ?? []).map((r) => normalizar(r, catalogos)),
      evidences: libro.data.evidences ?? [],
      loading: core.loading || libro.loading,
      error: core.error ?? libro.error,
      refresh: () => void Promise.all([core.refresh(), libro.refresh()]),
      puedeCargar: activo && can(user, 'libro.course_events'),
      puedeEditar: (r) => activo && can(user, 'libro.course_events') && (todo || r.author_id === user.id),
      guardar: async (ops, ok) => (await run(() => sync.mutate(ops), ok)) !== undefined,
    };
    // Las funciones `refresh` son estables; los datos cambian de identidad con cada sincronización.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, activo, year, core.data, core.loading, core.error, libro.data, libro.loading, libro.error, sync, run]);
}

/** Nombre de la fila; quien no tiene ficha aparece con el nombre del archivo. */
export function Quien({ d, fila }: { d: Datos; fila: Fila }) {
  const s = d.porId.get(fila.student_id);
  if (s) return <a href={`#/estudiantes/${encodeURIComponent(s.id)}`}>{studentName(s)}</a>;
  return (
    <>
      {str(fila.nombre) || 'Estudiante sin ficha'} <span className="reg-tag warn">Sin ficha</span>
    </>
  );
}

export function Seg({ tabs, value, onChange, label }: { tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <div className="lib-seg" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === value} className={t.id === value ? 'on' : ''} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Porcentaje con barra; el color acompaña, el número informa. */
export function Logro({ n, tipo }: { n: number | null; tipo: Tipo }) {
  if (n === null) return <span className="muted">—</span>;
  return (
    <span className={`res-logro ${tramo(n, tipo)}`}>
      <b>{pct(n)}</b>
      <i aria-hidden="true">
        <i style={{ width: `${Math.max(2, Math.min(100, n))}%` }} />
      </i>
    </span>
  );
}

/** «+12,5» con su sentido en palabras para lectores de pantalla. */
export function Cambio({ n, unidad = 'puntos' }: { n: number | null; unidad?: string }) {
  if (n === null) return <span className="muted">—</span>;
  const t = `${n > 0 ? '+' : n < 0 ? '−' : ''}${String(Math.abs(Math.round(n * 10) / 10)).replace('.', ',')}`;
  return (
    <span className={`reg-tag ${n > 0 ? 'ok' : n < 0 ? 'err' : ''}`} title={`${t} ${unidad} entre la primera y la última medición`}>
      {t}
    </span>
  );
}

export function Kpis({ items }: { items: [string, ReactNode, string?][] }) {
  return (
    <div className="res-kpis">
      {items.map(([label, valor, nota]) => (
        <div key={label} className="lib-card">
          <span>{label}</span>
          <strong>{valor}</strong>
          {nota ? <small className="muted">{nota}</small> : null}
        </div>
      ))}
    </div>
  );
}

/** Ejes en filas y períodos en columnas. */
export function TablaEjes({ results, tipo, titulo }: { results: Rec[]; tipo: Tipo; titulo: string }) {
  const e = evolucion(results);
  if (!e.filas.length) return null;
  const varios = e.periodos.length > 1;
  return (
    <div className="lib-card nopad res-scroll">
      <table className="lib-t res-ejes">
        <thead>
          <tr>
            <th>{titulo}</th>
            {e.periodos.map((p) => (
              <th key={p}>{periodoLabel(tipo, p)}</th>
            ))}
            {varios ? <th>Cambio</th> : null}
          </tr>
        </thead>
        <tbody>
          {e.filas.map((f) => (
            <tr key={f.nombre}>
              <td className="nom">{f.nombre}</td>
              {f.valores.map((v, i) => (
                <td key={i}>
                  <Logro n={v} tipo={tipo} />
                </td>
              ))}
              {varios ? (
                <td>
                  <Cambio n={f.cambio} />
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Conclusiones del equipo: cuatro campos editables; la IA solo propone, a partir de porcentajes y conteos. */
export function Conclusiones({ d, r, serie, course }: { d: Datos; r: Rec; serie: Rec[]; course: Rec | undefined }) {
  const { call, run } = useApp();
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [ia, setIa] = useState('');
  const [busy, setBusy] = useState(false);
  const actual = conclusionesDe(r);
  const hay = Object.keys(actual).length > 0;
  useEffect(() => setF(null), [r.id]);
  const proponer = async () => {
    setBusy(true);
    const res = await run(() => call<{ text: string }>('API_LIBRO', 'ai.complete', { prompt: promptConclusiones(serie, r, nivelSinLetra(course)), anonymized: true, purpose: 'conclusiones_resultados' }));
    setBusy(false);
    if (!res?.text) return;
    setF({ ...actual, ...repartirConclusiones(res.text) });
    setIa('Propuesta de la IA hecha solo con porcentajes y conteos del curso. Revísela y corríjala antes de guardar.');
  };
  const guardar = async () => {
    setBusy(true);
    if (await d.guardar([opParche(r, parcheConclusiones(f ?? {}))], 'Conclusiones guardadas.')) {
      setF(null);
      setIa('');
    }
    setBusy(false);
  };
  const quien = personName(d.users.get(str(r.conclusiones_por) || str(r.conclusiones_autor))) || str(r.conclusiones_autor);
  const cuando = str(r.conclusiones_at).slice(0, 10) || str(r.conclusiones_fecha);
  return (
    <section className="lib-card" aria-label="Conclusiones">
      <h2 className="lib-h2">Conclusiones</h2>
      {f ? (
        <div className="res-form">
          {ia ? <p className="alert info">{ia}</p> : null}
          {CONCLUSIONES.map((c) => (
            <label key={c.id} className="reg-fld">
              <span>{c.label}</span>
              <textarea rows={3} maxLength={4000} value={f[c.id] ?? ''} onChange={(e) => setF({ ...f, [c.id]: e.target.value })} />
            </label>
          ))}
          <div className="row end">
            <button className="lib-btn" onClick={() => (setF(null), setIa(''))}>
              Cancelar
            </button>
            <button className="lib-primary" disabled={busy} onClick={() => void guardar()}>
              Guardar conclusiones
            </button>
          </div>
        </div>
      ) : (
        <>
          {hay ? (
            <>
              {CONCLUSIONES.filter((c) => actual[c.id]).map((c) => (
                <div key={c.id} className="reg-campo">
                  <span>{c.label}</span>
                  <p>{actual[c.id]}</p>
                </div>
              ))}
              {quien ? (
                <p className="muted small">
                  {quien}
                  {cuando ? ` · ${formatDate(cuando)}` : ''}
                </p>
              ) : null}
            </>
          ) : (
            <p className="muted">Aún no hay conclusiones del equipo para este resultado.</p>
          )}
          {d.puedeCargar ? (
            <div className="lib-rapidos">
              <button className="lib-btn sm" onClick={() => setF(actual)}>
                {hay ? 'Editar' : 'Escribir conclusiones'}
              </button>
              <button className="lib-btn sm" disabled={busy} onClick={() => void proponer()}>
                <Sparkles size={15} aria-hidden="true" /> {busy ? 'Redactando…' : 'Proponer con IA'}
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

/** Informe oficial: enlace o PDF guardado en Drive. */
export function Informe({ d, r }: { d: Datos; r: Rec }) {
  const { user, call, run, sync, toast } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = Array.isArray(r.evidence_ids) ? r.evidence_ids.map(str) : [];
  const archivos = d.evidences.filter((e) => ids.includes(e.id));
  const edita = d.puedeEditar(r);
  const abrir = async (e: Rec) => {
    const res = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_LIBRO', 'files.get', { id: e.id, ...(d.soloLectura ? { year: d.year } : {}) }));
    if (res) downloadBase64(res.name, res.mimeType, res.dataBase64);
  };
  const subir = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) return toast('El archivo supera 10 MB. Guárdelo en Drive y pegue el enlace.', 'error');
    setBusy(true);
    await run(async () => {
      const title = `${TIPOS.find((t) => t.id === r.kind)?.largo ?? 'Resultados'} · ${[str(r.asignatura), periodoLabel(str(r.kind), r.periodo)].filter(Boolean).join(' · ')}`;
      const data = documentoData(user, { scope: 'course', scopeId: str(r.course_id), courseId: str(r.course_id), file, title, confidentiality: 'normal' }, newId);
      const res = await call<{ record: Rec }>('API_LIBRO', 'files.upload', { ...data, dataBase64: await fileToBase64(file) });
      sync.absorb('evidences', [res.record]);
      await sync.mutate([opParche(r, { evidence_ids: [...ids, res.record.id] })]);
    }, 'Informe adjuntado.');
    setBusy(false);
  };
  const enlace = safeUrl(r.external_url);
  return (
    <section className="lib-card" aria-label="Informe">
      <h2 className="lib-h2">Informe</h2>
      {!enlace && !archivos.length ? <p className="muted">Sin informe adjunto.</p> : null}
      <ul className="reg-adj">
        {enlace ? (
          <li>
            <Link2 size={15} aria-hidden="true" /> <ExternalLink href={enlace}>Abrir informe enlazado</ExternalLink>
          </li>
        ) : null}
        {archivos.map((e) => (
          <li key={e.id}>
            <FileText size={15} aria-hidden="true" />
            <button className="link" onClick={() => void abrir(e)}>
              {str(e.file_name) || str(e.title)}
            </button>
          </li>
        ))}
      </ul>
      {edita && url !== null ? (
        <div className="res-enlace">
          <input type="url" aria-label="Enlace del informe" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button className="lib-btn sm" disabled={!!url.trim() && !safeUrl(url)} onClick={async () => (await d.guardar([opParche(r, { external_url: url.trim() })], 'Enlace guardado.')) && setUrl(null)}>
            Guardar enlace
          </button>
        </div>
      ) : null}
      {edita && url === null ? (
        <div className="lib-rapidos">
          <button className="lib-btn sm" onClick={() => setUrl(str(r.external_url))}>
            {enlace ? 'Cambiar enlace' : 'Pegar enlace'}
          </button>
          {can(user, 'libro.create_events') ? (
            <label className="reg-file">
              {busy ? 'Subiendo…' : 'Adjuntar PDF'}
              <input type="file" aria-label="Adjuntar informe" accept=".pdf,image/*,.xlsx,.csv" disabled={busy} onChange={(e) => (void subir(e.target.files?.[0]), (e.target.value = ''))} />
            </label>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function Eliminar({ d, r, onDone }: { d: Datos; r: Rec; onDone?: () => void }) {
  const [abierto, setAbierto] = useState(false);
  if (!d.puedeEditar(r)) return null;
  return (
    <>
      <button className="lib-btn sm" onClick={() => setAbierto(true)}>
        Eliminar
      </button>
      {abierto ? (
        <Modal title="Eliminar resultado" onClose={() => setAbierto(false)}>
          <p>
            Se eliminará {TIPOS.find((t) => t.id === r.kind)?.largo} · {[r.kind === 'dia' ? str(r.asignatura) : '', periodoLabel(str(r.kind), r.periodo)].filter(Boolean).join(' · ')}, con sus conclusiones. Los demás períodos no cambian.
          </p>
          <div className="row end">
            <button className="lib-btn" onClick={() => setAbierto(false)}>
              Cancelar
            </button>
            <button className="danger" onClick={async () => (await d.guardar([{ table: 'results', op: 'delete', id: r.id, expectedRev: r.rev }], 'Resultado eliminado.')) && (setAbierto(false), onDone?.())}>
              Eliminar resultado
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

/** Imprime solo este contenido (invisible en pantalla) y se retira al terminar. */
export function Imprimir({ children, onDone }: { children: ReactNode; onDone: () => void }) {
  useEffect(() => {
    window.addEventListener('afterprint', onDone);
    const t = setTimeout(() => window.print(), 60);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', onDone);
    };
    // Una sola impresión por montaje.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(<div className="res-print">{children}</div>, document.body);
}
