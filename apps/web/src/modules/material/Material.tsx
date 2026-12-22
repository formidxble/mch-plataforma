/** Módulo Material (carga diferida): banco en Drive, revisión UTP, planificador de unidades y currículo oficial. */
import { useMemo, useState } from 'react';
import { anonymize } from '../../lib/anonymize';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, Card, Check, downloadBase64, Empty, fileToBase64, MAX_UPLOAD_BYTES, Modal, Page, Select, Status, Table, Tabs, TextArea, TextInput } from '../../ui/kit';
import { match, navigate } from '../../ui/router';
import { Curriculo } from './Curriculo';
import { useCatalog, type CatalogIndex } from './useCatalog';

export default function Material({ path }: { path: string }) {
  const plan = match('/planificador/:id', path);
  if (plan) return <PlanEditor id={plan.id!} />;
  if (path === '/planificador') return <Planificador />;
  if (path === '/curriculo') return <Curriculo />;
  return <Banco />;
}

const STATUS_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = { activo: 'ok', pendiente: 'warn', archivado: 'neutral', cuarentena: 'danger' };

function norm(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function Banco() {
  const { user, call, run } = useApp();
  const t = useTables(['materials']);
  const core = useTables(['users']);
  const users = byId(core.data.users ?? []);
  const curator = can(user, 'material.relocate');
  const [tab, setTab] = useState('banco');
  const [q, setQ] = useState('');
  const [curso, setCurso] = useState('');
  const [asig, setAsig] = useState('');
  const [uploading, setUploading] = useState(false);
  const [relocating, setRelocating] = useState<Rec | null>(null);
  const all = t.data.materials ?? [];
  const cursos = [...new Set(all.map((m) => str(m.curso)).filter(Boolean))].sort();
  const asigs = [...new Set(all.map((m) => str(m.asignatura)).filter(Boolean))].sort();
  const words = norm(q).split(/\s+/).filter(Boolean);
  const filtered = all
    .filter((m) => (tab === 'banco' ? m.status === 'activo' : tab === 'pendientes' ? m.status === 'pendiente' : tab === 'mios' ? m.author_id === user.id : m.status === 'archivado' || m.status === 'cuarentena'))
    .filter((m) => (!curso || m.curso === curso) && (!asig || m.asignatura === asig))
    .filter((m) => words.every((w) => norm(`${str(m.name)} ${str(m.unidad)} ${str(m.extracto)} ${(Array.isArray(m.oas) ? m.oas : []).join(' ')}`).includes(w)))
    .sort((a, b) => str(a.curso).localeCompare(str(b.curso)) || str(a.name).localeCompare(str(b.name)));
  const pendingCount = all.filter((m) => m.status === 'pendiente').length;

  const download = async (m: Rec) => {
    const res = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_MATERIAL', 'files.get', { id: m.id }));
    if (res) downloadBase64(res.name, res.mimeType, res.dataBase64);
  };

  const tabs = [
    { id: 'banco', label: 'Banco' },
    { id: 'mios', label: 'Mis aportes' },
    ...(curator ? [{ id: 'pendientes', label: `Por revisar (${pendingCount})` }, { id: 'archivo', label: 'Archivo y cuarentena' }] : []),
  ];

  return (
    <Page title="Banco de material" actions={can(user, 'material.plan_edit') || curator ? <button onClick={() => setUploading(true)}>Aportar material</button> : null}>
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      <div className="row wrap filters">
        <input type="search" placeholder="Buscar por nombre, unidad u OA…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar material" />
        <Select label="Curso" value={curso} onChange={setCurso} placeholder="Todos" options={cursos.map((c) => ({ value: c, label: c }))} />
        <Select label="Asignatura" value={asig} onChange={setAsig} placeholder="Todas" options={asigs.map((c) => ({ value: c, label: c }))} />
      </div>
      <Table
        head={['Material', 'Curso', 'Asignatura', 'Unidad', 'Estado', '']}
        empty="No hay material con esos filtros."
        rows={filtered.map((m) => [
          <span>
            <strong>{str(m.name)}</strong>
            {Array.isArray(m.oas) && m.oas.length ? <span className="muted small block">{(m.oas as string[]).join(', ')}</span> : null}
            {tab !== 'banco' ? <span className="muted small block">Aporte de {personName(users.get(str(m.author_id))) || '—'}</span> : null}
          </span>,
          str(m.curso),
          str(m.asignatura),
          str(m.unidad),
          <Badge tone={STATUS_TONE[str(m.status)] ?? 'neutral'}>{str(m.status)}</Badge>,
          <div className="row">
            {m.drive_id && m.status !== 'cuarentena' ? (
              <button className="ghost small" onClick={() => void download(m)}>
                Descargar
              </button>
            ) : null}
            {curator ? (
              <button className="ghost small" onClick={() => setRelocating(m)}>
                Mover
              </button>
            ) : null}
          </div>,
        ])}
      />
      {uploading ? <UploadForm onClose={() => setUploading(false)} /> : null}
      {relocating ? <Relocate material={relocating} onClose={() => setRelocating(null)} /> : null}
    </Page>
  );
}

function UploadForm({ onClose }: { onClose: () => void }) {
  const { call, run, sync } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ curso: '', asignatura: '', unidad: '', kind: 'guia', oas: '', extracto: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const tooBig = (file?.size ?? 0) > MAX_UPLOAD_BYTES;
  const submit = async () => {
    if (!file || tooBig) return;
    setBusy(true);
    try {
      const dataBase64 = await fileToBase64(file);
      const res = await run(
        () =>
          call<{ record: Rec }>('API_MATERIAL', 'files.upload', {
            id: newId('mat_'),
            name: file.name,
            mimeType: file.type,
            dataBase64,
            curso: f.curso.trim(),
            asignatura: f.asignatura.trim(),
            unidad: f.unidad.trim(),
            kind: f.kind,
            oas: f.oas.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean),
            extracto: f.extracto.trim(),
          }),
        'Material enviado a revisión.',
      );
      if (res?.record) {
        sync.absorb('materials', [res.record]);
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Aportar material" onClose={onClose}>
      <div className="form">
        <div className="field">
          <label htmlFor="mat-file">Archivo (PDF, imagen u Office, máx. 10 MB)</label>
          <input id="mat-file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.docx,.xlsx,.pptx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {tooBig ? <small className="error-text">Supera los 10 MB</small> : null}
        </div>
        <div className="row wrap">
          <TextInput label="Curso" value={f.curso} onChange={set('curso')} placeholder="p. ej. 1b" />
          <TextInput label="Asignatura" value={f.asignatura} onChange={set('asignatura')} />
          <TextInput label="Unidad" value={f.unidad} onChange={set('unidad')} />
        </div>
        <Select
          label="Tipo"
          value={f.kind}
          onChange={set('kind')}
          options={[
            { value: 'guia', label: 'Guía' },
            { value: 'evaluacion', label: 'Evaluación' },
            { value: 'presentacion', label: 'Presentación' },
            { value: 'pauta', label: 'Pauta / rúbrica' },
            { value: 'otro', label: 'Otro' },
          ]}
        />
        <TextInput label="OA (códigos separados por coma)" value={f.oas} onChange={set('oas')} />
        <TextArea label="Descripción breve (sin datos de estudiantes)" value={f.extracto} onChange={set('extracto')} rows={2} />
        <p className="muted small">El material queda pendiente hasta que UTP lo revise y lo publique en el banco.</p>
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={submit} disabled={!file || tooBig || busy}>
            {busy ? 'Subiendo…' : 'Enviar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Relocate({ material, onClose }: { material: Rec; onClose: () => void }) {
  const { call, run, sync } = useApp();
  const [destino, setDestino] = useState(material.status === 'activo' ? 'archivo' : 'banco');
  const [reason, setReason] = useState('');
  const submit = async () => {
    const res = await run(() => call<{ record: Rec }>('API_MATERIAL', 'files.relocate', { id: material.id, expectedRev: material.rev, destino, reason }), 'Material actualizado.');
    if (res?.record) {
      sync.absorb('materials', [res.record]);
      onClose();
    } else void sync.sync(['materials']).catch(() => {});
  };
  return (
    <Modal title={`Mover «${str(material.name)}»`} onClose={onClose}>
      <div className="form">
        <Select
          label="Destino"
          value={destino}
          onChange={setDestino}
          options={[
            { value: 'banco', label: 'Publicar en el banco' },
            { value: 'archivo', label: 'Archivar' },
            { value: 'cuarentena', label: 'Cuarentena (contiene datos personales)' },
          ]}
        />
        {destino === 'cuarentena' ? <TextArea label="Motivo (sin copiar los datos personales)" value={reason} onChange={setReason} rows={2} /> : null}
        <div className="row end">
          <button onClick={submit} disabled={destino === 'cuarentena' && !reason.trim()}>
            Confirmar
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Planificador() {
  const { user } = useApp();
  const t = useTables(['unit_plannings']);
  const { index } = useCatalog();
  const [mine, setMine] = useState(true);
  const list = (t.data.unit_plannings ?? []).filter((p) => !mine || p.author_id === user.id).sort((a, b) => str(a.curso).localeCompare(str(b.curso)) || str(a.unidad).localeCompare(str(b.unidad)));
  return (
    <Page title="Planificador de unidades" actions={can(user, 'material.plan_edit') ? <button onClick={() => navigate(`/planificador/${newId('upl_')}`)}>Nueva unidad</button> : null}>
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      <Check label="Solo mis planificaciones" checked={mine} onChange={setMine} />
      <Table
        head={['Unidad', 'Curso', 'Asignatura', 'Clases', 'Estado']}
        empty="Aún no hay planificaciones."
        rows={list.map((p) => [
          <a href={`#/planificador/${encodeURIComponent(p.id)}`}>{str(p.title) || 'Sin título'}</a>,
          index ? index.cursoName(str(p.curso)) : str(p.curso),
          index ? index.asigName(str(p.asignatura)) : str(p.asignatura),
          String(Array.isArray(p.lessons) ? p.lessons.length : 0),
          <Badge tone={p.status === 'revisada' ? 'ok' : 'neutral'}>{str(p.status) || 'borrador'}</Badge>,
        ])}
      />
    </Page>
  );
}

interface Lesson {
  numero: number;
  fecha_estimada: string;
  objetivo: string;
  actividades: string;
  evaluacion: string;
  material_ids: string[];
}

function PlanEditor({ id }: { id: string }) {
  const { user, sync, run, call } = useApp();
  const t = useTables(['unit_plannings', 'materials']);
  const record = (t.data.unit_plannings ?? []).find((p) => p.id === id);
  const editable = !record || record.author_id === user.id || can(user, 'material.relocate');
  const { index, error: catError } = useCatalog();
  const [f, setF] = useState<{ title: string; curso: string; asignatura: string; unidad: string; anio: number; oas: string[]; observations: string; status: string; lessons: Lesson[] } | null>(null);
  const [aiConsent, setAiConsent] = useState(false);
  const form = useMemo(
    () =>
      f ?? {
        title: str(record?.title),
        curso: str(record?.curso),
        asignatura: str(record?.asignatura),
        unidad: str(record?.unidad),
        anio: Number(record?.anio) || new Date().getFullYear(),
        oas: Array.isArray(record?.oas) ? (record!.oas as string[]) : [],
        observations: str(record?.observations),
        status: str(record?.status) || 'borrador',
        lessons: Array.isArray(record?.lessons) ? (record!.lessons as Lesson[]) : [],
      },
    [f, record],
  );
  const set = (patch: Partial<typeof form>) => setF({ ...form, ...patch });
  const setLesson = (i: number, patch: Partial<Lesson>) => set({ lessons: form.lessons.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const cursoLabel = index ? index.cursoName(form.curso) : form.curso;
  const asigLabel = index ? index.asigName(form.asignatura) : form.asignatura;
  const oaLabels = form.oas.map((id) => index?.oa.get(id)?.codigo ?? id);
  /** Estándares SIMCE de los OA elegidos (se recalculan al guardar). */
  const standards = index ? [...new Set(form.oas.flatMap((id) => index.oa.get(id)?.estandares_simce.map((e) => e.id) ?? []))].sort() : ((record?.standards_simce as string[] | undefined) ?? []);

  const save = async () => {
    const data = { ...(record ?? {}), title: form.title.trim(), curso: form.curso.trim(), asignatura: form.asignatura.trim(), unidad: form.unidad.trim(), anio: form.anio, oas: form.oas, observations: form.observations, status: form.status, lessons: form.lessons.map((l, i) => ({ ...l, numero: i + 1 })), school_week_ids: record?.school_week_ids ?? [], standards_simce: standards };
    const ok = await run(() => sync.mutate([{ table: 'unit_plannings', op: 'upsert', id, expectedRev: record?.rev ?? 0, data }]), 'Planificación guardada.');
    if (ok) setF(null);
  };

  const suggest = async () => {
    const prompt = anonymize(
      `Propón una secuencia de ${Math.max(form.lessons.length, 4)} clases para la unidad "${form.title}" de ${asigLabel} en ${cursoLabel}, alineada a los OA ${form.oas.map((id) => { const o = index?.oa.get(id); return o ? `${o.codigo} (${o.descripcion})` : id; }).join('; ') || '(sin indicar)'}. Para cada clase: objetivo, actividades (inicio, desarrollo, cierre) y evaluación formativa. Formato breve en viñetas.`,
      [],
    );
    const res = await run(() => call<{ text: string }>('API_MATERIAL', 'ai.complete', { prompt, anonymized: true, purpose: 'planificacion' }));
    if (res?.text) set({ observations: `${form.observations ? `${form.observations}\n\n` : ''}Sugerencia IA (revisar y adaptar):\n${res.text}` });
  };

  if (!record && t.loading) return <p className="muted">Cargando…</p>;
  return (
    <Page title={record ? 'Editar unidad' : 'Nueva unidad'} actions={<a className="button-like ghost" href="#/planificador">Volver</a>}>
      <Status loading={t.loading} error={t.error} />
      <Card>
        <div className="form">
          <TextInput label="Título de la unidad" value={form.title} onChange={(v) => set({ title: v })} />
          <div className="row wrap">
            <CurriculoFields index={index} curso={form.curso} asignatura={form.asignatura} unidad={form.unidad} onChange={(patch) => set(patch)} />
            {can(user, 'material.relocate') ? (
              <Select label="Estado" value={form.status} onChange={(v) => set({ status: v })} options={[{ value: 'borrador', label: 'Borrador' }, { value: 'revisada', label: 'Revisada por UTP' }]} />
            ) : null}
          </div>
          {catError ? <div className="alert warn">{catError}</div> : null}
        </div>
      </Card>
      <Card title={`Objetivos de Aprendizaje (${form.oas.length})`}>
        <OaPicker index={index} curso={form.curso} asignatura={form.asignatura} unidad={form.unidad} value={form.oas} onChange={(oas) => set({ oas })} disabled={!editable} />
        {form.oas.length ? <p className="small muted">Seleccionados: {oaLabels.join(', ')}</p> : null}
        {standards.length ? (
          <div className="oa-tags">
            <span className="small muted">Estándares SIMCE vinculados:</span>
            {standards.map((sid) => (
              <span key={sid} className="simce-chip static" title={index?.std.get(sid)?.tema}>
                {index?.std.get(sid)?.codigo ?? sid}
              </span>
            ))}
          </div>
        ) : null}
      </Card>
      <Card title={`Clases (${form.lessons.length})`} actions={editable ? <button className="ghost" onClick={() => set({ lessons: [...form.lessons, { numero: form.lessons.length + 1, fecha_estimada: '', objetivo: '', actividades: '', evaluacion: '', material_ids: [] }] })}>+ Clase</button> : null}>
        {form.lessons.length === 0 ? <Empty>Agregue las clases de la unidad.</Empty> : null}
        {form.lessons.map((l, i) => (
          <div key={i} className="lesson">
            <div className="row between">
              <strong>Clase {i + 1}</strong>
              {editable ? (
                <button className="ghost danger small" onClick={() => set({ lessons: form.lessons.filter((_, j) => j !== i) })}>
                  Quitar
                </button>
              ) : null}
            </div>
            <div className="row wrap">
              <TextInput label="Fecha estimada" type="date" value={l.fecha_estimada} onChange={(v) => setLesson(i, { fecha_estimada: v })} />
              <TextInput label="Objetivo" value={l.objetivo} onChange={(v) => setLesson(i, { objetivo: v })} />
            </div>
            <TextArea label="Actividades" value={l.actividades} onChange={(v) => setLesson(i, { actividades: v })} rows={3} />
            <TextInput label="Evaluación" value={l.evaluacion} onChange={(v) => setLesson(i, { evaluacion: v })} />
            <Select
              label="Material del banco (opcional)"
              value=""
              onChange={(v) => v && setLesson(i, { material_ids: [...new Set([...(l.material_ids ?? []), v])] })}
              placeholder="Agregar material…"
              options={(t.data.materials ?? []).filter((m) => m.status === 'activo').map((m) => ({ value: m.id, label: str(m.name) }))}
            />
            {(l.material_ids ?? []).length ? <p className="small muted">Material: {(l.material_ids ?? []).map((mid) => str((t.data.materials ?? []).find((m) => m.id === mid)?.name) || mid).join(', ')}</p> : null}
          </div>
        ))}
      </Card>
      <Card title="Observaciones">
        <TextArea label="Observaciones" value={form.observations} onChange={(v) => set({ observations: v })} rows={5} />
        <div className="ai-box">
          <Check label="Confirmo que no incluyo datos personales en esta planificación" checked={aiConsent} onChange={setAiConsent} />
          <button className="ghost" disabled={!aiConsent || !form.title} onClick={suggest}>
            Sugerir secuencia con IA
          </button>
        </div>
      </Card>
      {editable ? (
        <div className="row end sticky-actions">
          <button onClick={save} disabled={!form.title.trim()}>
            Guardar planificación
          </button>
        </div>
      ) : null}
    </Page>
  );
}

/** Curso, asignatura y unidad desde el catálogo oficial (conserva valores antiguos que no estén en él). */
function CurriculoFields({ index, curso, asignatura, unidad, onChange }: { index: CatalogIndex | null; curso: string; asignatura: string; unidad: string; onChange: (p: { curso?: string; asignatura?: string; unidad?: string }) => void }) {
  if (!index) {
    return (
      <>
        <TextInput label="Curso" value={curso} onChange={(v) => onChange({ curso: v })} />
        <TextInput label="Asignatura" value={asignatura} onChange={(v) => onChange({ asignatura: v })} />
        <TextInput label="Unidad" value={unidad} onChange={(v) => onChange({ unidad: v })} />
      </>
    );
  }
  const withCurrent = (opts: { value: string; label: string }[], v: string) => (v && !opts.some((o) => o.value === v) ? [{ value: v, label: v }, ...opts] : opts);
  return (
    <>
      <Select label="Curso" value={curso} placeholder="Elegir curso…" onChange={(v) => onChange({ curso: v, asignatura: '', unidad: '' })} options={withCurrent(index.cat.cursos.map((c) => ({ value: c.id, label: c.nombre })), curso)} />
      <Select label="Asignatura" value={asignatura} placeholder="Elegir asignatura…" onChange={(v) => onChange({ asignatura: v, unidad: '' })} options={withCurrent(index.asignaturasDe(curso).map((a) => ({ value: a.id, label: a.nombre })), asignatura)} />
      <Select label="Unidad" value={unidad} placeholder="Elegir unidad…" onChange={(v) => onChange({ unidad: v })} options={withCurrent(index.unidadesDe(curso, asignatura), unidad)} />
    </>
  );
}

function OaPicker({ index, curso, asignatura, unidad, value, onChange, disabled }: { index: CatalogIndex | null; curso: string; asignatura: string; unidad: string; value: string[]; onChange: (v: string[]) => void; disabled: boolean }) {
  const [all, setAll] = useState(false);
  if (!index) return <p className="muted">Cargando catálogo curricular…</p>;
  if (!curso || !asignatura) return <Empty>Elija curso y asignatura para ver sus Objetivos de Aprendizaje.</Empty>;
  const list = index.cat.oas.filter((o) => o.curso === curso && o.asignatura === asignatura && (all || !unidad || o.unidades.includes(unidad) || value.includes(o.id)));
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((x) => x !== id));
  return (
    <>
      {unidad ? <Check label="Mostrar todos los OA de la asignatura" checked={all} onChange={setAll} /> : null}
      <div className="oa-pick" role="group" aria-label="Objetivos de Aprendizaje">
        {list.map((o) => (
          <label key={o.id}>
            <input type="checkbox" checked={value.includes(o.id)} disabled={disabled} onChange={(e) => toggle(o.id, e.target.checked)} aria-label={`${o.codigo}: ${o.descripcion}`} />
            <span className="oa-code">{o.codigo}</span>
            <span>
              {o.descripcion}
              {o.estandares_simce.length ? <span className="muted small"> · SIMCE {o.estandares_simce.map((e) => index.std.get(e.id)?.codigo ?? e.id).join(', ')}</span> : null}
            </span>
          </label>
        ))}
        {list.length === 0 ? <p className="muted">Sin OA para esta selección.</p> : null}
      </div>
    </>
  );
}
