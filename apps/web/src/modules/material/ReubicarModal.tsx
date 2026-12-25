/**
 * Marcar o reubicar un material (solo UTP, `material.relocate`): moverlo al ciclo, curso, asignatura y unidad
 * correctos (con sus OA), sacarlo del banco porque no corresponde (archivo) o enviarlo a cuarentena por
 * datos personales. El cambio se aplica en el servidor y queda en el historial de «Reubicaciones».
 */
import { AlertTriangle, ArrowRightLeft, FolderCheck, ShieldAlert, Trash2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { asigKey, CICLOS, cicloOf, courseOptions, cursoKey, unitKey } from '../../lib/bancoCiclos';
import { placeOf, placeText, relocated, samePlace, withLog, type Place, type RelocationAction } from '../../lib/reubicacion';
import type { Rec } from '../../lib/sync';
import { useApp } from '../../ui/context';
import { MtDialog, type BancoData } from './bancoComun';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));

/** Cursos del catálogo por ciclo (además de los que ya tienen material). */
const CICLO_NIVELES: Record<string, string[]> = { '1° Ciclo': ['1b', '2b', '3b', '4b'], '2° Ciclo': ['5b', '6b', '7b', '8b'], 'Enseñanza Media': ['1m', '2m', '3m', '4m', 'hc'] };

export function ReubicarModal({ material: m, data, onClose }: { material: Rec; data: BancoData; onClose: () => void }) {
  const { user, sync, call, run } = useApp();
  const { index, labels } = data;
  const [action, setAction] = useState<RelocationAction>('reubicar');
  const [ciclo, setCiclo] = useState(cicloOf(m) || '1° Ciclo');
  const [curso, setCurso] = useState(cursoKey(m));
  const [asig, setAsig] = useState(asigKey(m));
  const [unidad, setUnidad] = useState(unitKey(m) || '1');
  const [oas, setOas] = useState<string[]>(Array.isArray(m.oas) ? (m.oas as string[]) : []);
  const [reason, setReason] = useState('');
  const [reporter, setReporter] = useState('');
  const [busy, setBusy] = useState(false);

  const inCat = (c: string) => Boolean(index?.cat.cursos.some((x) => x.id === c));
  const cursoOpts = useMemo(() => {
    const keys = new Map(courseOptions(data.all, ciclo, labels).map((o) => [o.key, o.label]));
    for (const c of CICLO_NIVELES[ciclo] ?? []) if (inCat(c) && !keys.has(c)) keys.set(c, labels.curso(c));
    if (ciclo === 'Profesores' && !keys.has('Profesores')) keys.set('Profesores', 'Profesores');
    return [...keys.entries()].map(([value, label]) => ({ value, label }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.all, ciclo, labels, index]);
  const asigOpts = useMemo(() => {
    const keys = new Map<string, string>();
    if (inCat(curso)) for (const a of index!.asignaturasDe(curso)) keys.set(a.id, a.nombre);
    for (const x of data.all) if (cursoKey(x) === curso && asigKey(x) && !keys.has(asigKey(x))) keys.set(asigKey(x), labels.asig(asigKey(x)));
    return [...keys.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'es'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.all, curso, index, labels]);
  const unitOpts = useMemo(() => {
    if (curso === 'Transversal') return [{ value: 'Transversal', label: 'Transversal' }];
    if (curso === 'Profesores') return [{ value: 'Formación Docente', label: 'Formación Docente' }, { value: 'Plan Lector', label: 'Plan Lector' }];
    const cat = (index?.unidadesDe(curso, asig) ?? []).filter((u) => u.value !== 'general' && u.value !== 'transversal');
    return cat.length ? cat : ['1', '2', '3', '4'].map((u) => ({ value: u, label: `Unidad ${u}` }));
  }, [curso, asig, index]);
  const unidadOk = unitOpts.some((u) => u.value === unidad) ? unidad : (unitOpts[0]?.value ?? '');
  const unitOas = useMemo(() => (index ? index.cat.oas.filter((o) => o.curso === curso && o.asignatura === asig && (curso === 'hc' || o.unidades.includes(unidadOk))).sort((a, b) => a.numero - b.numero) : []), [index, curso, asig, unidadOk]);

  const target: Place = useMemo(() => {
    const catCurso = inCat(curso);
    const catAsig = Boolean(index?.cat.asignaturas.some((a) => a.id === asig)) && catCurso;
    const catUnit = catCurso && (index?.unidadesDe(curso, asig) ?? []).some((u) => u.value === unidadOk);
    const keepOas = oas.filter((id) => unitOas.some((o) => o.id === id) || !index?.oa.has(id));
    return {
      ciclo,
      curso: catCurso ? curso : '',
      curso_label: labels.curso(curso),
      asignatura: catAsig ? asig : '',
      asignatura_label: labels.asig(asig),
      unidad: catUnit ? unidadOk : '',
      unidad_label: catUnit ? data.unitName(curso, asig, unidadOk) : /^\d+$/.test(unidadOk) ? `Unidad ${unidadOk}` : unidadOk,
      es_electivo: curso === 'hc',
      oas: keepOas,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ciclo, curso, asig, unidadOk, oas, unitOas, index, labels]);
  const names = { curso: labels.curso, asig: labels.asig, unidad: data.unitName };
  const same = action === 'reubicar' && samePlace(placeOf(m), target);

  const changeCiclo = (c: string) => {
    setCiclo(c);
    const first = courseOptions(data.all, c, labels)[0]?.key ?? (CICLO_NIVELES[c] ?? [])[0] ?? (c === 'Profesores' ? 'Profesores' : '');
    setCurso(first);
    setAsig('');
  };
  const changeCurso = (c: string) => {
    setCurso(c);
    setAsig('');
    setOas([]);
  };

  const submit = async () => {
    setBusy(true);
    const entry = { at: new Date().toISOString(), by: user.id, reason: reason.trim(), ...(reporter.trim() ? { reported_by: reporter.trim() } : {}) };
    try {
      if (action === 'reubicar') {
        const ok = await run(() => sync.mutate([{ table: 'materials', op: 'upsert', id: m.id, expectedRev: Number(m.rev ?? 0), data: relocated(m, target, { ...entry, reason: entry.reason || 'Reubicación curricular solicitada por UTP' }) }]), `Reubicado a ${placeText(target, names)}.`);
        if (ok) onClose();
        return;
      }
      const destino = action === 'pii' ? 'cuarentena' : 'archivo';
      const why = entry.reason || (action === 'pii' ? 'Contiene datos sensibles de estudiante (PII/NEE)' : 'No corresponde al banco (duplicado, obsoleto o ficha docente)');
      const res = await run(() => call<{ record: Rec }>('API_MATERIAL', 'files.relocate', { id: m.id, expectedRev: m.rev, destino, reason: why }), action === 'pii' ? 'Enviado a cuarentena por datos personales.' : 'Marcado como «No corresponde»: salió del banco.');
      if (!res?.record) {
        void sync.sync(['materials']).catch(() => {});
        return;
      }
      sync.absorb('materials', [res.record]);
      // El archivo queda con su motivo en el historial (la cuarentena solo la edita su administrador).
      if (action === 'eliminar') await sync.mutate([{ table: 'materials', op: 'upsert', id: m.id, expectedRev: Number(res.record.rev), data: withLog(res.record, { ...entry, action, reason: why }) }]).catch(() => {});
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const tile = (id: RelocationAction, icon: ReactNode, title: string, meta: string, tone = '') => (
    <button className={`mt-tile ${action === id ? 'active' : ''}`} onClick={() => setAction(id)} aria-pressed={action === id}>
      <span className={`mt-tile-name ${tone}`}>
        {icon} {title}
      </span>
      <span className="mt-tile-meta">{meta}</span>
    </button>
  );

  return (
    <MtDialog
      label="Reubicar o marcar material"
      className="mt-relocate"
      onClose={onClose}
      head={
        <div className="mt-preview-title">
          <div className="mt-step">
            <ArrowRightLeft size={12} aria-hidden="true" /> Marcar o Reubicar Material
          </div>
          <h2>{s(m.name)}</h2>
        </div>
      }
    >
      <div className="mt-relocate-body">
        <div className="mt-current">
          <span>Ubicación actual: </span>
          <strong>{placeText(placeOf(m), names)}</strong>
        </div>
        <div>
          <div className="mt-step">1. ¿Qué corresponde hacer con este archivo?</div>
          <div className="mt-tiles">
            {tile('reubicar', <ArrowRightLeft size={14} aria-hidden="true" />, 'Reubicar', 'Mover al curso, asignatura o unidad correcta')}
            {tile('eliminar', <Trash2 size={14} aria-hidden="true" />, 'No corresponde', 'Duplicado, obsoleto o ficha docente', 'warn')}
            {tile('pii', <ShieldAlert size={14} aria-hidden="true" />, 'Privacidad PII', 'Contiene nombre/RUT alumno o NEE/PIE', 'err')}
          </div>
        </div>
        {action === 'reubicar' ? (
          <div className="mt-relocate-dest">
            <div className="mt-step">2. Selecciona dónde corresponde ubicarlo (Reglas MINEDUC)</div>
            <div className="mt-grid2">
              <label className="mt-field">
                <span className="mt-step">Ciclo destino</span>
                <select value={ciclo} onChange={(e) => changeCiclo(e.target.value)}>
                  {CICLOS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mt-field">
                <span className="mt-step">Curso / Electivos</span>
                <select value={curso} onChange={(e) => changeCurso(e.target.value)}>
                  {cursoOpts.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mt-field">
                <span className="mt-step">Asignatura destino</span>
                <select value={asig} onChange={(e) => (setAsig(e.target.value), setOas([]))}>
                  <option value="">Elegir…</option>
                  {asigOpts.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mt-field">
                <span className="mt-step">Unidad destino</span>
                <select value={unidadOk} onChange={(e) => setUnidad(e.target.value)} disabled={unitOpts.length < 2}>
                  {unitOpts.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-newpath">
              <FolderCheck size={16} aria-hidden="true" />
              <div>
                <div className="mt-newpath-title">Nueva ubicación en el banco:</div>
                <div className="mono">{placeText(target, names)}</div>
              </div>
            </div>
            {unitOas.length ? (
              <div>
                <div className="mt-step">Actualizar OA MINEDUC vinculados (opcional)</div>
                <div className="mt-oa-toggle">
                  {unitOas.map((o) => {
                    const on = oas.includes(o.id);
                    return (
                      <button key={o.id} className={`mt-badge mono ${on ? 'ok' : 'neutral'}`} onClick={() => setOas(on ? oas.filter((x) => x !== o.id) : [...oas, o.id])} aria-pressed={on} title={o.descripcion}>
                        {on ? '✓ ' : '+ '}
                        {o.codigo}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {same ? (
              <div className="mt-warnbox">
                <AlertTriangle size={14} aria-hidden="true" /> El material ya está en esa ubicación. Elija otro destino o cambie sus OA.
              </div>
            ) : null}
          </div>
        ) : null}
        <label className="mt-field">
          <span className="mt-step">Motivo / observación</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={action === 'reubicar' ? 'Ej. El encabezado corresponde a 3° Medio Unidad 2' : action === 'pii' ? 'Sin copiar los datos personales' : 'Ej. Archivo repetido o no corresponde al nivel'} />
        </label>
        <label className="mt-field">
          <span className="mt-step">Reportado por (opcional)</span>
          <input value={reporter} onChange={(e) => setReporter(e.target.value)} maxLength={80} placeholder="Ej. Docente de 3° Medio o UTP" />
        </label>
        <div className="mt-dialog-foot">
          <button className="mt-btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="mt-btn primary" onClick={() => void submit()} disabled={busy || same || (action === 'reubicar' && (!curso || !asig))}>
            {action === 'reubicar' ? 'Reubicar material' : action === 'pii' ? 'Marcar para cuarentena PII' : 'Marcar que no corresponde'}
          </button>
        </div>
      </div>
    </MtDialog>
  );
}
