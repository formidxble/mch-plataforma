/**
 * Trayectorias SIMCE: ruta de OA hacia cada estándar, escalera de progresión 2° básico → 2° medio y ruta para
 * subir de nivel. Todo sale del catálogo oficial; los conteos de material, del banco publicado.
 */
import { Copy, Library } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CatEstandar, CatOa } from '../../lib/catalog';
import { descriptor, ladder, ladderSubjects, levelJump, materialsPerOa, NIVEL_LABEL, pruebas, route, SALTOS, subjectShortName, trajectoryText, VINCULO_TEXTO, type Alcance, type Nivel, type Prueba, type Salto } from '../../lib/trayectorias';
import { useApp, useTables } from '../../ui/context';
import { Badge, Empty, Page, Select, Status, Tabs } from '../../ui/kit';
import { openBancoWith } from './BancoCiclo';
import { useCatalog, type CatalogIndex } from './useCatalog';

const NIVELES: Nivel[] = ['elemental', 'adecuado', 'sobre'];

function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <span className="seg-buttons" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} className={`seg-btn ${value === o.value ? 'on' : ''}`} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </span>
  );
}

function OaItem({ oa, index, count }: { oa: CatOa; index: CatalogIndex; count: number }) {
  return (
    <li className="tray-oa">
      <div className="tray-oa-head">
        <strong>{oa.codigo}</strong>
        <span className="muted small">{index.asigName(oa.asignatura)}</span>
        {count ? <Badge tone="ok">{count === 1 ? '1 material' : `${count} materiales`}</Badge> : <Badge tone="warn">Sin material</Badge>}
      </div>
      <p className="small">{oa.descripcion}</p>
      <button className="link small" onClick={() => openBancoWith({ curso: oa.curso, asignatura: oa.asignatura, oa: oa.id })}>
        <Library size={13} aria-hidden="true" /> Ver en el banco
      </button>
    </li>
  );
}

export function Trayectorias() {
  const { index, error } = useCatalog();
  const t = useTables(['materials']);
  const perOa = useMemo(() => materialsPerOa(t.data.materials ?? []), [t.data.materials]);
  const all = useMemo(() => (index ? pruebas(index.cat) : []), [index]);
  const [tab, setTab] = useState('ruta');
  const [pruebaId, setPruebaId] = useState('');
  const [stdId, setStdId] = useState('');
  const prueba = all.find((p) => p.id === pruebaId) ?? all[0];
  const goToStd = (p: Prueba, s: CatEstandar) => {
    setPruebaId(p.id);
    setStdId(s.id);
    setTab('ruta');
  };

  return (
    <Page title="Trayectorias SIMCE" subtitle="Cómo se construye cada estándar de aprendizaje desde los Objetivos de Aprendizaje de los cursos anteriores.">
      <Status loading={t.loading} error={t.error ?? error} onRetry={() => void t.refresh()} />
      {!index || !prueba ? (
        !error ? <p className="muted">Cargando catálogo curricular…</p> : null
      ) : (
        <>
          <Tabs
            tabs={[
              { id: 'ruta', label: 'Ruta al SIMCE' },
              { id: 'escalera', label: 'Escalera' },
              { id: 'nivel', label: 'Subir de nivel' },
            ]}
            value={tab}
            onChange={setTab}
          />
          {tab === 'ruta' ? <Ruta index={index} all={all} prueba={prueba} stdId={stdId} perOa={perOa} onPrueba={(id) => (setPruebaId(id), setStdId(''))} onStd={setStdId} /> : null}
          {tab === 'escalera' ? <Escalera index={index} all={all} onStd={goToStd} /> : null}
          {tab === 'nivel' ? <SubirNivel index={index} all={all} prueba={prueba} perOa={perOa} onPrueba={(id) => (setPruebaId(id), setStdId(''))} onStd={goToStd} /> : null}
          <p className="muted small">Fuente: Estándares de Aprendizaje de la Agencia de Calidad de la Educación y Bases Curriculares (catálogo {index.cat.catalog_version}).</p>
        </>
      )}
    </Page>
  );
}

function PruebaSelect({ all, prueba, onChange }: { all: Prueba[]; prueba: Prueba; onChange: (id: string) => void }) {
  return <Select label="Prueba SIMCE" value={prueba.id} onChange={onChange} options={all.map((p) => ({ value: p.id, label: p.label }))} />;
}

function Ruta({ index, all, prueba, stdId, perOa, onPrueba, onStd }: { index: CatalogIndex; all: Prueba[]; prueba: Prueba; stdId: string; perOa: Map<string, number>; onPrueba: (id: string) => void; onStd: (id: string) => void }) {
  const { toast } = useApp();
  const [alcance, setAlcance] = useState<Alcance>('completo');
  const std = prueba.standards.find((s) => s.id === stdId) ?? prueba.standards[0]!;
  const steps = route(index.cat, index.oasDeEstandar(std.id), std.id, alcance);
  const ejes = [...new Set(prueba.standards.map((s) => s.eje))];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(trajectoryText({ prueba, std, steps, cursoName: index.cursoName, asigName: index.asigName, perOa }));
      toast('Trayectoria copiada.', 'ok');
    } catch {
      toast('No se pudo copiar.', 'error');
    }
  };
  return (
    <>
      <div className="row wrap filters">
        <PruebaSelect all={all} prueba={prueba} onChange={onPrueba} />
        <Seg
          label="Alcance"
          value={alcance}
          onChange={setAlcance}
          options={[
            { value: 'inmediato', label: 'Tramo inmediato' },
            { value: 'completo', label: 'Cobertura completa' },
          ]}
        />
      </div>
      <p className="muted small">
        {prueba.tramo} · Elemental {prueba.puntajeElemental} · Adecuado {prueba.puntajeAdecuado}
      </p>
      <div className="tray-layout">
        <nav className="tray-stds" aria-label="Estándares">
          {ejes.map((eje) => (
            <div key={eje}>
              <h3 className="tray-eje">{eje}</h3>
              {prueba.standards
                .filter((s) => s.eje === eje)
                .map((s) => (
                  <button key={s.id} className={`tray-std ${s.id === std.id ? 'on' : ''}`} aria-pressed={s.id === std.id} onClick={() => onStd(s.id)}>
                    <span className="tray-code">{s.codigo}</span>
                    <span>{s.tema}</span>
                  </button>
                ))}
            </div>
          ))}
        </nav>
        <section className="tray-detail" aria-label={`Estándar ${std.codigo}`}>
          <div className="row between wrap">
            <h2 className="tray-title">
              {std.codigo} · {std.tema}
            </h2>
            <button className="ghost" onClick={() => void copy()}>
              <Copy size={15} aria-hidden="true" /> Copiar trayectoria
            </button>
          </div>
          <div className="tray-levels">
            {NIVELES.map((n) => (
              <div key={n} className={`tray-level lv-${n}`}>
                <strong>{NIVEL_LABEL[n]}</strong>
                <p className="small">{descriptor(std, n) || <span className="muted">No se describe en este nivel.</span>}</p>
              </div>
            ))}
          </div>
          <h3 className="tray-sub">Objetivos de Aprendizaje que conducen al estándar</h3>
          {steps.length === 0 ? (
            <Empty>El catálogo no vincula OA a este estándar.</Empty>
          ) : (
            <ol className="tray-route">
              {steps.map((st) => (
                <li key={st.curso} className={`tray-step v-${st.vinculo}`}>
                  <div className="tray-step-head">
                    <strong>{index.cursoName(st.curso)}</strong>
                    <span className="muted small">
                      {VINCULO_TEXTO[st.vinculo]} · {st.oas.length} OA
                    </span>
                  </div>
                  <ul>
                    {st.oas.map((o) => (
                      <OaItem key={o.id} oa={o} index={index} count={perOa.get(o.id) ?? 0} />
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}

function Escalera({ index, all, onStd }: { index: CatalogIndex; all: Prueba[]; onStd: (p: Prueba, s: CatEstandar) => void }) {
  const subjects = ladderSubjects(all);
  const [asig, setAsig] = useState(subjects[0] ?? '');
  const [nivel, setNivel] = useState<Nivel>('adecuado');
  const { columns, rows } = useMemo(() => ladder(all, asig), [all, asig]);
  return (
    <>
      <p className="muted small">Cómo escala cada línea de progresión desde 2° básico hasta 2° medio. Toque un estándar para ver su ruta de OA.</p>
      <div className="row wrap filters">
        <Select label="Asignatura" value={asig} onChange={setAsig} options={subjects.map((a) => ({ value: a, label: subjectShortName(a) }))} />
        <Seg label="Nivel" value={nivel} onChange={setNivel} options={NIVELES.map((n) => ({ value: n, label: NIVEL_LABEL[n] }))} />
      </div>
      <div className="table-wrap tray-ladder-wrap">
        <table className="tray-ladder">
          <caption className="sr-only">
            Escalera de {subjectShortName(asig)} por línea de progresión, nivel {NIVEL_LABEL[nivel]}
          </caption>
          <thead>
            <tr>
              <th scope="col">Línea de progresión</th>
              {columns.map((p) => (
                <th key={p.id} scope="col">
                  {index.cursoName(p.curso)}
                  <span className="muted small"> · corte Adecuado {p.cutAdecuado ?? '—'}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.line}>
                <th scope="row">{r.label}</th>
                {r.cells.map((cell, i) => (
                  <td key={columns[i]!.id}>
                    {cell.length === 0 ? <span className="muted small">—</span> : null}
                    {cell.map((s) => (
                      <button key={s.id} className="tray-rung" onClick={() => onStd(columns[i]!, s)} title="Ver la ruta de OA">
                        <span className="tray-code">{s.codigo}</span>
                        <strong>{s.tema}</strong>
                        <span className="small">{descriptor(s, nivel) || <em className="muted">No se describe en este nivel.</em>}</span>
                      </button>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="tray-sub">Puntajes de corte</h3>
      <div className="table-wrap">
        <table className="tray-cuts">
          <thead>
            <tr>
              <th scope="col">Prueba</th>
              <th scope="col">Elemental</th>
              <th scope="col">Adecuado</th>
            </tr>
          </thead>
          <tbody>
            {columns.map((p) => (
              <tr key={p.id}>
                <td>{p.label}</td>
                <td>{p.puntajeElemental}</td>
                <td>{p.puntajeAdecuado}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SubirNivel({ index, all, prueba, perOa, onPrueba, onStd }: { index: CatalogIndex; all: Prueba[]; prueba: Prueba; perOa: Map<string, number>; onPrueba: (id: string) => void; onStd: (p: Prueba, s: CatEstandar) => void }) {
  const [salto, setSalto] = useState<Salto>('ele-ade');
  const res = levelJump(index.cat, prueba, index.oasDeEstandar, salto, perOa);
  const from = SALTOS.findIndex((s) => s.value === salto);
  const prev: Nivel | null = from > 0 ? SALTOS[from - 1]!.target : null;
  return (
    <>
      <div className="row wrap filters">
        <PruebaSelect all={all} prueba={prueba} onChange={onPrueba} />
        <Seg label="Salto de nivel" value={salto} onChange={setSalto} options={SALTOS.map((s) => ({ value: s.value, label: s.label }))} />
      </div>
      <p className="tray-summary" role="status">
        <strong>{res.items.length}</strong> estándares describen este salto · <strong>{res.bridgeTotal}</strong> OA puente · <strong className={res.gapTotal ? 'warn-text' : ''}>{res.gapTotal}</strong> sin material en el banco
      </p>
      {res.items.length === 0 ? <Empty>Los estándares de esta prueba no describen ese nivel.</Empty> : null}
      <div className="tray-jumps">
        {res.items.map((it) => (
          <article key={it.std.id} className="tray-jump" aria-label={`${it.std.codigo} ${it.std.tema}`}>
            <header className="row between wrap">
              <span>
                <span className="tray-code">{it.std.codigo}</span> <strong>{it.std.tema}</strong>
              </span>
              <button className="link small" onClick={() => onStd(prueba, it.std)}>
                Ver ruta completa
              </button>
            </header>
            {prev && descriptor(it.std, prev) ? (
              <p className="small muted">
                <strong>Desde ({NIVEL_LABEL[prev]}):</strong> {descriptor(it.std, prev)}
              </p>
            ) : null}
            <p className="small">
              <strong>Se espera:</strong> {it.target}
            </p>
            <div className="chips-row" aria-label="OA puente">
              {it.bridge.map((o) => (
                <button key={o.id} className={`chip tray-chip ${perOa.get(o.id) ? '' : 'gap'}`} title={o.descripcion} onClick={() => openBancoWith({ curso: o.curso, asignatura: o.asignatura, oa: o.id })}>
                  {o.codigo} · {index.cursoName(o.curso)}
                  {perOa.get(o.id) ? '' : ' · sin material'}
                </button>
              ))}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
