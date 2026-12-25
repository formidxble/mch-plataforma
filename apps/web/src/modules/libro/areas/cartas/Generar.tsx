/** Generar cartas: plantilla, curso y estudiantes (con sugeridos), revisión carta por carta y guardado como borrador o impresa. */
import { ArrowLeft, Printer, RotateCcw } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { todayIso } from '../../../../lib/dates';
import { completar, datosCarta, estadoCarta, firmasCarta, formatoCarta, motivoSugerido, opsCartas, plantillasDe, situacionDe, type FirmaCarta, type FuentesCarta } from '../../../../lib/libroCartas';
import { variablesDe } from '../../../../lib/libroConfig';
import { areasDe, fechaCorta, nombreLista, TIPO } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { newId, type MutateOp, type Rec } from '../../../../lib/sync';
import { personName, str, useApp } from '../../../../ui/context';
import { Check, Select, TextArea, TextInput } from '../../../../ui/kit';
import { navigate } from '../../../../ui/router';
import { SelectCurso, type Base } from './comun';
import { HojaCarta } from './HojaCarta';

interface Ajuste {
  datos: Record<string, string>;
  /** Texto escrito a mano; `undefined` = el de la plantilla. */
  cuerpo?: string;
  titulo?: string;
  firmas?: FirmaCarta[];
}

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** Datos del apoderado que se pueden completar al revisar (y guardar en la ficha). */
const APODERADO = [
  { campo: 'apoderado', ficha: 'nombre', label: 'Apoderado(a)' },
  { campo: 'run_apoderado', ficha: 'run', label: 'RUN del apoderado(a)' },
  { campo: 'telefono', ficha: 'telefono', label: 'Teléfono' },
] as const;

export function Generar({ base, cartas, grades, attendance, imprimir }: { base: Base; cartas: Rec[]; grades: Rec[]; attendance: Rec[]; imprimir: (h: ReactNode[]) => void }) {
  const { user, sync, run } = useApp();
  const plantillas = plantillasDe(base.config);
  const [plantillaId, setPlantillaId] = useState('');
  const [curso, setCurso] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [fecha, setFecha] = useState(todayIso());
  const [revisar, setRevisar] = useState('');
  const [paso, setPaso] = useState<'elegir' | 'revisar'>('elegir');
  const [n, setN] = useState(0);
  const [ajustes, setAjustes] = useState<Record<string, Ajuste>>({});
  const [aFicha, setAFicha] = useState(false);
  const [busy, setBusy] = useState(false);
  const p = plantillas.find((x) => x.id === plantillaId) ?? plantillas[0];
  const courseId = curso || base.courses[0]?.id || '';
  const emisor = personName(base.users.get(user.id));
  const variables = useMemo(() => variablesDe(base.config), [base.config]);
  const fuentes: FuentesCarta = { course: base.courseById.get(courseId), users: base.users, grades, attendance, config: base.config, variables, emisor, fecha };
  const lista = base.students.filter((s) => s.course_id === courseId);
  const area = areasDe(user, TIPO.carta)[0] ?? '';

  const previas = (sid: string) => (p ? cartas.filter((c) => c.student_id === sid && estadoCarta(c) !== 'anulada' && formatoCarta(c) === p.nombre) : []);
  const motivos = useMemo(() => new Map(p?.criterio ? lista.map((s) => [s.id, motivoSugerido(p.criterio, situacionDe(s.id, { grades, attendance, variables, fecha }), variables)]) : []), [p, lista, grades, attendance, variables, fecha]);
  const sugeridos = lista.filter((s) => motivos.get(s.id) && !previas(s.id).length).map((s) => s.id);

  const armar = (sid: string) => {
    const s = base.studentById.get(sid)!;
    const a = ajustes[sid] ?? { datos: {} };
    const datos = { ...datosCarta(s, fuentes), ...a.datos };
    const auto = completar(p!.cuerpo, datos, base.config);
    const titulo = a.titulo ?? completar(p!.titulo || p!.nombre, datos, base.config).texto;
    return { s, datos, titulo, cuerpo: a.cuerpo ?? auto.texto, faltan: a.cuerpo === undefined ? auto.faltan : [], editada: a.cuerpo !== undefined, firmas: a.firmas ?? firmasCarta(p!.firmas, datos, base.config, courseId) };
  };
  const ajustar = (sid: string, patch: Partial<Ajuste>) => setAjustes((v) => ({ ...v, [sid]: { ...(v[sid] ?? { datos: {} }), ...patch } }));
  const reiniciar = () => (setIds([]), setAjustes({}));

  const guardar = async (estado: 'borrador' | 'impresa') => {
    if (!p || !area) return;
    setBusy(true);
    const listas = ids.map(armar);
    const ops = opsCartas(
      listas.map((c) => ({ studentId: c.s.id, courseId, plantilla: p, titulo: c.titulo, cuerpo: c.cuerpo, resumen: motivos.get(c.s.id) ? `${c.titulo}: ${motivos.get(c.s.id)}` : c.titulo, firmas: c.firmas })),
      { fecha, area, estado, revisar, userId: user.id, userName: emisor },
      newId,
    );
    const ok = await run(() => sync.mutate(ops), `${listas.length === 1 ? 'Carta guardada' : `${listas.length} cartas guardadas`}${estado === 'borrador' ? ' como borrador' : ''}.`);
    if (ok && aFicha) {
      const fichas = ids.flatMap((sid): MutateOp[] => {
        const s = base.studentById.get(sid)!;
        const datos = ajustes[sid]?.datos ?? {};
        const nuevos = Object.fromEntries(APODERADO.filter((c) => datos[c.campo]?.trim()).map((c) => [c.ficha, datos[c.campo]!.trim()]));
        if (!Object.keys(nuevos).length) return [];
        const { id, rev, ...data } = s;
        return [{ table: 'students', op: 'upsert', id, expectedRev: rev, data: { ...data, contacto: { ...obj(s.contacto), titular: { ...obj(obj(s.contacto).titular), ...nuevos } } } }];
      });
      if (fichas.length) await run(() => sync.mutate(fichas), 'Ficha actualizada.');
    }
    setBusy(false);
    if (!ok) return;
    if (estado === 'impresa') imprimir(listas.map((c) => <HojaCarta key={c.s.id} titulo={c.titulo} cuerpo={c.cuerpo} firmas={c.firmas} />));
    navigate('/libro/cartas');
  };

  if (!p) return <p className="lib-vacio">No hay plantillas de cartas. Pida a UTP que agregue una en «Plantillas y configuración».</p>;

  if (paso === 'revisar' && ids.length) {
    const i = Math.min(n, ids.length - 1);
    const c = armar(ids[i]!);
    const titular = obj(obj(c.s.contacto).titular);
    const hayNuevos = ids.some((sid) => APODERADO.some((x) => ajustes[sid]?.datos[x.campo]?.trim()));
    return (
      <>
        <div className="ca-barra" style={{ marginBottom: 12 }}>
          <button type="button" className="lib-btn" onClick={() => setPaso('elegir')}>
            <ArrowLeft size={15} aria-hidden="true" /> Volver
          </button>
          <strong style={{ flex: 1 }}>
            {nombreLista(c.s)} <span className="muted small">{ids.length > 1 ? `carta ${i + 1} de ${ids.length}` : ''}</span>
          </strong>
          {ids.length > 1 ? (
            <>
              <button type="button" className="lib-btn" disabled={i === 0} onClick={() => setN(i - 1)}>
                Anterior
              </button>
              <button type="button" className="lib-btn" disabled={i === ids.length - 1} onClick={() => setN(i + 1)}>
                Siguiente
              </button>
            </>
          ) : null}
        </div>
        {c.faltan.length ? (
          <p className="ca-aviso">
            Faltan datos: {c.faltan.join(', ').toLowerCase()}. Quedan como línea en blanco para completar a mano, o complételos aquí.
          </p>
        ) : null}
        <div className="ca-dos">
          <section className="lib-card">
            <div className="ca-form">
              {APODERADO.filter((x) => !str(titular[x.ficha])).map((x) => (
                <TextInput key={x.campo} label={x.label} value={ajustes[c.s.id]?.datos[x.campo] ?? ''} onChange={(v) => ajustar(c.s.id, { datos: { ...ajustes[c.s.id]?.datos, [x.campo]: v } })} />
              ))}
              <div className="ancho">
                <TextInput label="Título" value={c.titulo} onChange={(titulo) => ajustar(c.s.id, { titulo })} />
              </div>
              <TextArea label="Texto de la carta" rows={18} value={c.cuerpo} onChange={(cuerpo) => ajustar(c.s.id, { cuerpo })} />
            </div>
            <p className="muted small">«## » al inicio de una línea crea un subtítulo y «- », una lista.</p>
            {c.editada ? (
              <button
                type="button"
                className="ghost small"
                onClick={() =>
                  setAjustes((v) => {
                    const { cuerpo: _c, ...resto } = v[c.s.id]!;
                    return { ...v, [c.s.id]: resto };
                  })
                }
              >
                <RotateCcw size={14} aria-hidden="true" /> Volver al texto de la plantilla
              </button>
            ) : null}
            <Firmas firmas={c.firmas} onChange={(firmas) => ajustar(c.s.id, { firmas })} />
          </section>
          <section className="ca-previa" aria-label="Vista previa">
            <HojaCarta titulo={c.titulo} cuerpo={c.cuerpo} firmas={c.firmas} />
          </section>
        </div>
        {hayNuevos && can(user, 'libro.edit_fichas') ? <Check label="Guardar también en la ficha los datos del apoderado que completé" checked={aFicha} onChange={setAFicha} /> : null}
        <div className="ca-barra fin">
          <button type="button" className="lib-btn" disabled={busy} onClick={() => void guardar('borrador')}>
            Guardar borrador
          </button>
          <button type="button" className="lib-primary" disabled={busy} onClick={() => void guardar('impresa')}>
            <Printer size={16} aria-hidden="true" /> Guardar e imprimir{ids.length > 1 ? ` (${ids.length})` : ''}
          </button>
        </div>
      </>
    );
  }

  return (
    <section className="lib-card">
      <div className="ca-form">
        <Select label="Plantilla" value={p.id} onChange={(v) => (setPlantillaId(v), reiniciar())} options={plantillas.map((x) => ({ value: x.id, label: x.nombre }))} />
        <div className="field">
          <label>
            Curso
            <SelectCurso courses={base.courses} value={courseId} todos="Elija un curso" onChange={(v) => (setCurso(v), reiniciar())} />
          </label>
        </div>
        <TextInput label="Fecha de la carta" type="date" value={fecha} onChange={(v) => v && setFecha(v)} />
        <TextInput label="Revisar el compromiso el (opcional)" type="date" value={revisar} onChange={setRevisar} hint="Crea un acuerdo a su nombre para esa fecha." />
      </div>
      {p.descripcion ? <p className="muted small">{p.descripcion}</p> : null}
      <div className="ca-barra" style={{ marginTop: 10 }}>
        <strong style={{ flex: 1 }}>Estudiantes ({ids.length})</strong>
        {sugeridos.length ? (
          <button type="button" className="lib-btn sm" onClick={() => setIds(sugeridos)}>
            Marcar sugeridos ({sugeridos.length})
          </button>
        ) : null}
        <button type="button" className="lib-btn sm" onClick={() => setIds(ids.length === lista.length ? [] : lista.map((s) => s.id))}>
          {ids.length === lista.length && lista.length ? 'Quitar todos' : 'Marcar todo el curso'}
        </button>
      </div>
      <div className="ca-check">
        {lista.map((s) => {
          const ya = previas(s.id);
          return (
            <label key={s.id}>
              <input type="checkbox" checked={ids.includes(s.id)} onChange={(e) => setIds((v) => (e.target.checked ? lista.filter((x) => v.includes(x.id) || x.id === s.id).map((x) => x.id) : v.filter((x) => x !== s.id)))} />
              <span>{nombreLista(s)}</span>
              {motivos.get(s.id) ? <small>{motivos.get(s.id)}</small> : null}
              {ya.length ? <small className="ya">Ya tiene esta carta ({ya.map((x) => fechaCorta(x.date)).join(', ')})</small> : null}
            </label>
          );
        })}
        {lista.length === 0 ? <p className="lib-vacio">Sin estudiantes en este curso.</p> : null}
      </div>
      <div className="ca-barra fin">
        <button type="button" className="lib-primary" disabled={!ids.length} onClick={() => (setN(0), setPaso('revisar'))}>
          Revisar {ids.length === 1 ? 'la carta' : 'las cartas'}
        </button>
      </div>
    </section>
  );
}

export function Firmas({ firmas, onChange }: { firmas: FirmaCarta[]; onChange: (f: FirmaCarta[]) => void }) {
  return (
    <fieldset className="ca-lleno" style={{ marginTop: 12 }}>
      <legend>
        <strong className="small">Firmas</strong>
      </legend>
      {firmas.map((f, i) => (
        <div key={i} className="ca-fila">
          <input aria-label={`Nombre de quien firma como ${f.cargo}`} placeholder="Nombre" value={f.nombre} onChange={(e) => onChange(firmas.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))} />
          <input aria-label={`Cargo ${i + 1}`} value={f.cargo} onChange={(e) => onChange(firmas.map((x, j) => (j === i ? { ...x, cargo: e.target.value } : x)))} />
          <button type="button" className="ghost small" aria-label={`Quitar firma de ${f.cargo}`} onClick={() => onChange(firmas.filter((_, j) => j !== i))}>
            Quitar
          </button>
        </div>
      ))}
      <button type="button" className="ghost small" onClick={() => onChange([...firmas, { funcion: '', cargo: '', nombre: '' }])}>
        Agregar firma
      </button>
    </fieldset>
  );
}
