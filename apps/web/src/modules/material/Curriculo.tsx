/** Currículo y SIMCE: Objetivos de Aprendizaje oficiales por unidad y su vínculo con los Estándares de Aprendizaje. */
import { useMemo, useState } from 'react';
import { VINCULO_LABEL, type CatEstandar, type CatOa } from '../../lib/catalog';
import { Badge, Empty, Modal, Page, Select, Table, Tabs } from '../../ui/kit';
import { useCatalog, type CatalogIndex } from './useCatalog';

function norm(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function Curriculo() {
  const { index, error } = useCatalog();
  const [tab, setTab] = useState('oa');
  return (
    <Page title="Currículo y estándares SIMCE" subtitle="Objetivos de Aprendizaje de las Bases Curriculares por unidad y su vínculo con los Estándares de Aprendizaje SIMCE.">
      {error ? <div className="alert error">{error}</div> : null}
      {!index && !error ? <p className="muted">Cargando catálogo curricular…</p> : null}
      {index ? (
        <>
          <Tabs
            tabs={[
              { id: 'oa', label: 'Objetivos de Aprendizaje' },
              { id: 'simce', label: 'Estándares SIMCE' },
            ]}
            value={tab}
            onChange={setTab}
          />
          {tab === 'oa' ? <Objetivos index={index} /> : <Estandares index={index} />}
          <p className="muted small">
            Catálogo {index.cat.catalog_version} · {index.cat.fuente}.
          </p>
        </>
      ) : null}
    </Page>
  );
}

function Objetivos({ index }: { index: CatalogIndex }) {
  const { cat } = index;
  const [curso, setCurso] = useState(cat.cursos[0]?.id ?? '');
  const asignaturas = index.asignaturasDe(curso);
  const [asig, setAsig] = useState('');
  const asignatura = asignaturas.some((a) => a.id === asig) ? asig : (asignaturas[0]?.id ?? '');
  const unidades = index.unidadesDe(curso, asignatura);
  const [unidad, setUnidad] = useState('');
  const unidadSel = unidades.some((u) => u.value === unidad) ? unidad : '';
  const [q, setQ] = useState('');
  const [std, setStd] = useState<CatEstandar | null>(null);

  const words = norm(q).split(/\s+/).filter(Boolean);
  const list = cat.oas.filter((o) => o.curso === curso && o.asignatura === asignatura && (!unidadSel || o.unidades.includes(unidadSel)) && words.every((w) => norm(`${o.codigo} ${o.eje} ${o.descripcion}`).includes(w)));
  const ejes = [...new Set(list.map((o) => o.eje))];
  const conSimce = list.filter((o) => o.estandares_simce.length > 0).length;
  const unidadLabel = new Map(unidades.map((u) => [u.value, u.label.split(':')[0]!]));

  return (
    <>
      <div className="filters row wrap">
        <Select label="Curso" value={curso} onChange={setCurso} options={cat.cursos.map((c) => ({ value: c.id, label: c.nombre }))} />
        <Select label="Asignatura" value={asignatura} onChange={setAsig} options={asignaturas.map((a) => ({ value: a.id, label: a.nombre }))} />
        <Select label="Unidad" value={unidadSel} onChange={setUnidad} placeholder="Todas las unidades" options={unidades} />
        <input type="search" placeholder="Buscar en los OA…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar en los OA" />
      </div>
      <div className="stats">
        <div className="stat blue">
          <strong>{list.length}</strong>
          <span>Objetivos de Aprendizaje</span>
        </div>
        <div className="stat green">
          <strong>{unidadSel ? 1 : unidades.length}</strong>
          <span>{unidadSel ? 'Unidad seleccionada' : 'Unidades'}</span>
        </div>
        <div className="stat yellow">
          <strong>{conSimce}</strong>
          <span>OA con estándar SIMCE</span>
        </div>
      </div>
      {list.length === 0 ? <Empty>No hay Objetivos de Aprendizaje con estos filtros.</Empty> : null}
      {ejes.map((eje) => (
        <section key={eje} className="card">
          <div className="card-head">
            <h2>{eje}</h2>
          </div>
          <ul className="oa-list">
            {list
              .filter((o) => o.eje === eje)
              .map((o) => (
                <OaRow key={o.id} oa={o} index={index} unidadLabel={unidadLabel} onStd={setStd} />
              ))}
          </ul>
        </section>
      ))}
      {std ? <EstandarModal std={std} index={index} onClose={() => setStd(null)} /> : null}
    </>
  );
}

function OaRow({ oa, index, unidadLabel, onStd }: { oa: CatOa; index: CatalogIndex; unidadLabel: Map<string, string>; onStd: (s: CatEstandar) => void }) {
  return (
    <li className="oa-item">
      <span className="oa-code">{oa.codigo}</span>
      <div>
        <p>{oa.descripcion}</p>
        <div className="oa-tags">
          {oa.unidades.map((u) => (
            <span key={u} className="badge">
              {unidadLabel.get(u) ?? u}
            </span>
          ))}
          {oa.estandares_simce.map((e) => {
            const s = index.std.get(e.id);
            return s ? (
              <button key={e.id} className={`simce-chip ${e.vinculo}`} title={`${s.tema} · vínculo ${VINCULO_LABEL[e.vinculo].toLowerCase()}`} onClick={() => onStd(s)}>
                SIMCE {s.codigo}
              </button>
            ) : null;
          })}
        </div>
      </div>
    </li>
  );
}

function Estandares({ index }: { index: CatalogIndex }) {
  const { cat } = index;
  const pruebas = useMemo(() => {
    const seen = new Map<string, { curso: string; asignatura: string; documento: string }>();
    for (const s of cat.estandares_simce) seen.set(`${s.curso}|${s.asignatura}`, { curso: s.curso, asignatura: s.asignatura, documento: s.documento });
    return [...seen.entries()].map(([value, p]) => ({ value, label: p.documento.replace(/^Estándares de Aprendizaje\s*[—-]\s*/, ''), ...p }));
  }, [cat]);
  const [prueba, setPrueba] = useState(pruebas[0]?.value ?? '');
  const [std, setStd] = useState<CatEstandar | null>(null);
  const sel = pruebas.find((p) => p.value === prueba);
  const list = cat.estandares_simce.filter((s) => `${s.curso}|${s.asignatura}` === prueba);
  const first = list[0];
  return (
    <>
      <div className="filters row wrap">
        <Select label="Prueba SIMCE" value={prueba} onChange={setPrueba} options={pruebas.map((p) => ({ value: p.value, label: p.label }))} />
      </div>
      {first ? (
        <p className="muted">
          {sel?.documento} · {first.tramo} · Nivel Elemental: {first.puntaje_elemental} · Nivel Adecuado: {first.puntaje_adecuado}
        </p>
      ) : null}
      <Table
        head={['Código', 'Eje / habilidad', 'Tema', 'Nivel mínimo', 'OA vinculados']}
        empty="No hay estándares para esta prueba."
        rows={list.map((s) => [
          <button className="link" onClick={() => setStd(s)}>
            {s.codigo}
          </button>,
          s.eje,
          s.tema,
          <Badge tone={s.nivel_minimo === 'Adecuado' ? 'info' : 'neutral'}>{s.nivel_minimo}</Badge>,
          String(index.oasDeEstandar(s.id).length),
        ])}
      />
      {std ? <EstandarModal std={std} index={index} onClose={() => setStd(null)} /> : null}
    </>
  );
}

function EstandarModal({ std, index, onClose }: { std: CatEstandar; index: CatalogIndex; onClose: () => void }) {
  const oas = index.oasDeEstandar(std.id);
  const cursos = [...new Set(oas.map((o) => o.curso))];
  return (
    <Modal title={`Estándar ${std.codigo}`} onClose={onClose} wide>
      <p className="muted">
        {std.documento} · {std.eje} · {std.tema}
      </p>
      <div className="std-levels">
        <div className="std-level">
          <strong>Nivel Elemental</strong>
          <span className="muted small">{std.puntaje_elemental}</span>
          <p>{std.descriptor_elemental || '—'}</p>
        </div>
        <div className="std-level ok">
          <strong>Nivel Adecuado</strong>
          <span className="muted small">{std.puntaje_adecuado}</span>
          <p>{std.descriptor_adecuado || '—'}</p>
        </div>
        {std.descriptor_sobre_adecuado ? (
          <div className="std-level info">
            <strong>Sobre Adecuado</strong>
            <p>{std.descriptor_sobre_adecuado}</p>
          </div>
        ) : null}
      </div>
      <h3>OA vinculados ({oas.length})</h3>
      {oas.length === 0 ? <Empty>Sin OA vinculados en el catálogo.</Empty> : null}
      {cursos.map((c) => (
        <div key={c}>
          <p className="section-title">{index.cursoName(c)}</p>
          <ul className="oa-list compact">
            {oas
              .filter((o) => o.curso === c)
              .map((o) => {
                const v = o.estandares_simce.find((e) => e.id === std.id)?.vinculo;
                return (
                  <li key={o.id} className="oa-item">
                    <span className="oa-code">{o.codigo}</span>
                    <div>
                      <p>
                        <span className="muted small">{index.asigName(o.asignatura)} · </span>
                        {o.descripcion}
                      </p>
                      {v ? <span className={`simce-chip ${v} static`}>Vínculo {VINCULO_LABEL[v].toLowerCase()}</span> : null}
                    </div>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </Modal>
  );
}
