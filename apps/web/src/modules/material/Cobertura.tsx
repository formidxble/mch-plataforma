/** Cobertura de OA: cuántos Objetivos de Aprendizaje de cada curso y asignatura tienen material en el banco. */
import { useMemo, useState } from 'react';
import { coverage, courseCoverage } from '../../lib/banco';
import { useTables } from '../../ui/context';
import { Badge, Card, Empty, Page, Select, Status } from '../../ui/kit';
import { openBancoWith } from './BancoCiclo';
import { useCatalog } from './useCatalog';

function Meter({ pct, label }: { pct: number; label: string }) {
  const tone = pct >= 75 ? '' : pct >= 40 ? 'level-warn' : 'level-blocked';
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
      <span className={tone} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Cobertura() {
  const t = useTables(['materials']);
  const { index, error } = useCatalog();
  const [curso, setCurso] = useState('');
  const [asig, setAsig] = useState('');
  const materials = t.data.materials ?? [];
  const cat = index?.cat ?? null;
  const cursoId = curso || cat?.cursos[0]?.id || '';
  const summary = useMemo(() => (cat && cursoId ? courseCoverage(cat, materials, cursoId) : []), [cat, materials, cursoId]);
  const asigId = asig && summary.some((s) => s.asignatura === asig) ? asig : (summary[0]?.asignatura ?? '');
  const detail = useMemo(() => (cat && cursoId && asigId ? coverage(cat, materials, cursoId, asigId) : null), [cat, materials, cursoId, asigId]);

  return (
    <Page title="Cobertura de OA" subtitle="Objetivos de Aprendizaje con material publicado en el banco">
      <Status loading={t.loading} error={t.error ?? error} onRetry={() => void t.refresh()} />
      {!index ? (
        <p className="muted">Cargando catálogo curricular…</p>
      ) : (
        <>
          <div className="row wrap filters">
            <Select label="Curso" value={cursoId} onChange={(v) => (setCurso(v), setAsig(''))} options={index.cat.cursos.map((c) => ({ value: c.id, label: c.nombre }))} />
          </div>
          {summary.length === 0 ? (
            <Empty>Este curso no tiene Objetivos de Aprendizaje en el catálogo.</Empty>
          ) : (
            <div className="cov-grid" role="group" aria-label="Asignaturas">
              {summary.map((s) => (
                <button key={s.asignatura} className={`cov-subject ${s.asignatura === asigId ? 'on' : ''}`} onClick={() => setAsig(s.asignatura)} aria-pressed={s.asignatura === asigId}>
                  <span className="cov-name">{s.nombre}</span>
                  <Meter pct={s.pct} label={`Cobertura de ${s.nombre}`} />
                  <span className="muted small">
                    {s.covered} de {s.total} OA · {s.pct}%
                  </span>
                </button>
              ))}
            </div>
          )}
          {detail ? (
            <>
              <h2 className="cov-title">
                {index.asigName(asigId)} · {index.cursoName(cursoId)}: {detail.covered} de {detail.total} OA con material ({detail.pct}%)
              </h2>
              {detail.units.length === 0 ? <Empty>Sin unidades en el catálogo para esta asignatura.</Empty> : null}
              {detail.units.map((u) => (
                <Card
                  key={u.unidad}
                  className="cov-unit"
                  title={
                    <span>
                      {u.etiqueta}
                      {u.nombre ? <span className="muted"> · {u.nombre}</span> : null}
                    </span>
                  }
                  actions={
                    u.materials ? (
                      <button className="ghost small" onClick={() => openBancoWith({ curso: cursoId, asignatura: asigId, unidad: u.unidad })}>
                        Ver {u.materials} material{u.materials === 1 ? '' : 'es'}
                      </button>
                    ) : null
                  }
                >
                  <div className="cov-unit-head">
                    <Meter pct={u.pct} label={`Cobertura de ${u.etiqueta}`} />
                    <span className="small muted">
                      {u.covered} de {u.total} OA · {u.pct}%
                    </span>
                  </div>
                  <ul className="oa-list compact">
                    {u.oas.map((o) => (
                      <li key={o.id} className={`oa-item ${o.count ? '' : 'cov-missing'}`}>
                        <span className="oa-code">{o.codigo}</span>
                        <span className="cov-oa">
                          <span className="small">{o.descripcion}</span>
                          {o.count ? (
                            <button className="link small" onClick={() => openBancoWith({ curso: cursoId, asignatura: asigId, oa: o.id })}>
                              {o.count} material{o.count === 1 ? '' : 'es'}
                            </button>
                          ) : (
                            <Badge tone="warn">Sin material</Badge>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
            </>
          ) : null}
        </>
      )}
    </Page>
  );
}
