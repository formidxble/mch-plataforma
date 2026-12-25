/**
 * Cobertura Curricular OA y Preparación de Material, como en la plataforma anterior: avance por ciclo, verificador de
 * privacidad antes de subir un archivo y tabla por curso, asignatura y unidad con los OA cubiertos y las brechas.
 */
import { ArrowRight, ChevronDown, Copy, FolderOpen, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cicloSummary, coverageRows, privacyCheck } from '../../lib/coberturaOa';
import { useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { MtHead, useCopy } from './bancoComun';
import { openBancoWith } from './BancoCiclo';
import { useCatalog } from './useCatalog';

const CICLOS_COV = ['1° Ciclo', '2° Ciclo', 'Enseñanza Media'];
const fmtN = (n: number) => n.toLocaleString('es-CL');
const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** Como la plataforma anterior: «41.2%», «75%». */
const fmtPct = (n: number) => `${Math.round(n * 10) / 10}%`;
const PAGE = 120;

export function Cobertura() {
  const t = useTables(['materials']);
  const { index, error } = useCatalog();
  const copy = useCopy();
  const materials = t.data.materials ?? [];
  const cat = index?.cat ?? null;
  const rows = useMemo(() => (cat ? coverageRows(cat, materials) : []), [cat, materials]);
  const summary = useMemo(() => (cat ? cicloSummary(cat, materials, CICLOS_COV) : []), [cat, materials]);
  // Carpeta de Drive más frecuente del material de cada unidad (para el botón de carpeta de la fila).
  const folders = useMemo(() => {
    const count = new Map<string, Map<string, number>>();
    for (const m of materials) {
      const k = `${str(m.curso)}|${str(m.asignatura)}|${str(m.unidad)}`;
      const f = str(m.folder_id);
      if ((str(m.status) || 'activo') !== 'activo' || !/^[A-Za-z0-9_-]{10,120}$/.test(f)) continue;
      const c = count.get(k) ?? new Map<string, number>();
      c.set(f, (c.get(f) ?? 0) + 1);
      count.set(k, c);
    }
    return new Map([...count.entries()].map(([k, c]) => [k, [...c.entries()].sort((a, b) => b[1] - a[1])[0]![0]]));
  }, [materials]);
  const [ciclo, setCiclo] = useState('');
  const [curso, setCurso] = useState('');
  const [onlyGaps, setOnlyGaps] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const cursos = cat ? cat.cursos.filter((c) => rows.some((r) => r.curso === c.id && (!ciclo || r.ciclo === ciclo))) : [];
  const shown = rows.filter((r) => (!ciclo || r.ciclo === ciclo) && (!curso || r.curso === curso) && (!onlyGaps || r.covered < r.oas.length));

  return (
    <section className="mt-page" aria-label="Cobertura OA y privacidad">
      <MtHead title="Cobertura Curricular OA y Preparación de Material" subtitle="Identifica rápidamente qué Objetivos de Aprendizaje aún no tienen guías o pruebas, y verifica tu archivo nuevo con la barrera de privacidad antes de subirlo a Drive." />
      <Status loading={t.loading} error={t.error ?? error} onRetry={() => void t.refresh()} />
      {!index ? (
        !error ? <p className="mt-muted">Cargando catálogo curricular…</p> : null
      ) : (
        <>
          <div className="mt-cov-cards">
            {summary.map((s) => (
              <button key={s.ciclo} className={`mt-panel mt-cov-card ${ciclo === s.ciclo ? 'active' : ''}`} aria-pressed={ciclo === s.ciclo} onClick={() => (setCiclo(ciclo === s.ciclo ? '' : s.ciclo), setCurso(''))}>
                <span className="mt-cov-card-top">
                  <strong>{s.ciclo}</strong>
                  <span className="mono tabular">{fmtPct(s.pct)}</span>
                </span>
                <span className={`mt-progress ${s.pct >= 40 ? 'ok' : ''}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.pct} aria-label={`Cobertura de ${s.ciclo}`}>
                  <span style={{ width: `${s.pct}%` }} />
                </span>
                <span className="mt-cov-card-foot tabular">
                  <span>
                    {fmtN(s.covered)} / {fmtN(s.total)} OA cubiertos
                  </span>
                  <span>{fmtN(s.recursos)} recursos</span>
                </span>
              </button>
            ))}
          </div>
          <Verificador />
          <div className="mt-panel mt-list-panel">
            <div className="mt-panel-head">
              <div className="mt-panel-tools left mt-cov-tools">
                <select aria-label="Ciclo" value={ciclo} onChange={(e) => (setCiclo(e.target.value), setCurso(''), setLimit(PAGE))}>
                  <option value="">Todos los ciclos</option>
                  {CICLOS_COV.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select aria-label="Curso" value={curso} onChange={(e) => (setCurso(e.target.value), setLimit(PAGE))}>
                  <option value="">Todos los cursos</option>
                  {cursos.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
                <label className="mt-check">
                  <input type="checkbox" checked={onlyGaps} onChange={(e) => (setOnlyGaps(e.target.checked), setLimit(PAGE))} /> Solo unidades con OA faltantes
                </label>
              </div>
              <span className="mt-summary" role="status">
                Mostrando {fmtN(shown.length)} unidades
              </span>
            </div>
            {shown.length === 0 ? (
              <p className="mt-muted center">No hay unidades con estos filtros.</p>
            ) : (
              <div className="mt-table-wrap">
                <table className="mt-table mt-cov-table">
                  <thead>
                    <tr>
                      <th>Curso / Asignatura</th>
                      <th>Unidad</th>
                      <th>Avance OA</th>
                      <th>OA cubiertos y brechas (clic para copiar OA)</th>
                      <th className="right">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.slice(0, limit).map((r) => {
                      const label = `${index.cursoName(r.curso)} · ${index.asigName(r.asignatura)}`;
                      return (
                        <tr key={r.key}>
                          <td>
                            <strong className="block">{index.cursoName(r.curso)}</strong>
                            <span className="mt-muted small">{index.asigName(r.asignatura)}</span>
                          </td>
                          <td>
                            <span className="mt-badge neutral">{r.etiqueta}</span>
                          </td>
                          <td className="mt-cov-progress">
                            <span className="mt-cov-pct">
                              <span className={`mt-progress sm ${r.pct >= 70 ? 'ok' : ''}`}>
                                <span style={{ width: `${r.pct}%` }} />
                              </span>
                              <span className="mono tabular">{fmtPct(r.pct)}</span>
                            </span>
                            <span className="mt-muted small tabular">
                              {r.covered}/{r.oas.length} OA · {r.archivos === 1 ? '1 archivo' : `${r.archivos} archivos`}
                            </span>
                          </td>
                          <td>
                            <span className="mt-cov-oas">
                              {r.oas.map((o) => (
                                <button key={o.id} className={`mt-cov-oa ${o.count ? 'ok' : 'gap'}`} title={o.descripcion} onClick={() => copy(`${label} · ${o.codigo}: ${o.descripcion}`, 'OA copiado.')} aria-label={`Copiar ${o.codigo} de ${label} ${r.etiqueta}${o.count ? '' : ' (sin material)'}`}>
                                  {o.codigo}
                                  {o.count ? ` (${o.count})` : ''}
                                  {!o.count ? <Copy size={10} aria-hidden="true" /> : null}
                                </button>
                              ))}
                            </span>
                          </td>
                          <td className="right">
                            <span className="mt-row-actions">
                              <button className="mt-btn sm" onClick={() => openBancoWith({ curso: r.curso, asignatura: r.asignatura, unidad: r.unidad })} aria-label={`Explorar ${label} ${r.etiqueta}`}>
                                Explorar <ArrowRight size={12} aria-hidden="true" />
                              </button>
                              {folders.get(r.key) ? (
                                <a className="mt-btn sm icon" href={`https://drive.google.com/drive/folders/${folders.get(r.key)}`} target="_blank" rel="noopener noreferrer" title="Abrir carpeta en Drive" aria-label={`Abrir carpeta de ${label} ${r.etiqueta} en Drive`}>
                                  <FolderOpen size={13} aria-hidden="true" />
                                </a>
                              ) : null}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {shown.length > limit ? (
              <button className="mt-btn sm mt-center" onClick={() => setLimit((n) => n + PAGE)}>
                Mostrar más unidades ({fmtN(shown.length - limit)} restantes)
              </button>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

/** Revisa en el navegador el texto de un archivo antes de subirlo: nada se envía ni se guarda. */
function Verificador() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [checked, setChecked] = useState(false);
  const found = checked ? privacyCheck(text) : [];
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.(txt|csv|md)$/i.test(file.name) && !file.type.startsWith('text/')) {
      setText('');
      setChecked(false);
      window.alert('Por ahora el verificador lee archivos de texto (.txt, .csv). Para Word o PDF, copie y pegue el texto del documento.');
      return;
    }
    setText(await file.text());
    setChecked(true);
  };
  return (
    <div className="mt-panel mt-privacy">
      <button className="mt-collapsible-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <ShieldCheck size={17} aria-hidden="true" />
        <strong>Verificador de Privacidad (PII/NEE) antes de subir a Drive</strong>
        <span className="mt-badge navy">Regla UTP</span>
        <span className="mt-btn sm push">
          Verificar archivo <ChevronDown size={13} aria-hidden="true" />
        </span>
      </button>
      {open ? (
        <div className="mt-privacy-body">
          <p className="mt-muted">Pegue el texto del documento o elija un archivo de texto. La revisión se hace en este navegador: no se envía ni se guarda nada. Busca RUN, correos, teléfonos, diagnósticos o necesidades educativas especiales y campos de ficha personal.</p>
          <textarea rows={5} value={text} onChange={(e) => (setText(e.target.value), setChecked(false))} placeholder="Pegue aquí el texto del documento…" aria-label="Texto a verificar" />
          <div className="mt-form-actions">
            <button className="mt-btn primary" onClick={() => setChecked(true)} disabled={!text.trim()}>
              <ShieldCheck size={14} aria-hidden="true" /> Verificar texto
            </button>
            <label className="mt-btn">
              Elegir archivo de texto
              <input type="file" accept=".txt,.csv,.md,text/plain" className="sr-only" onChange={(e) => void readFile(e.target.files?.[0])} />
            </label>
          </div>
          {checked ? (
            found.length === 0 ? (
              <div className="mt-okbox" role="status">
                Sin datos personales detectados. Revise igual el documento antes de subirlo.
              </div>
            ) : (
              <div className="mt-warnbox column" role="status">
                <strong>No lo suba todavía: se detectaron posibles datos personales.</strong>
                <ul>
                  {found.map((f) => (
                    <li key={f.kind}>
                      {f.label}: {f.count === 1 ? '1 coincidencia' : `${f.count} coincidencias`}
                    </li>
                  ))}
                </ul>
                <span>Quite o reemplace esos datos (por ejemplo, «Estudiante 1») y vuelva a verificar.</span>
              </div>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
