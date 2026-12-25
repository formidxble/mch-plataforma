/** Escritura compartida de una reunión: borrador por campo, guardado automático y unión con lo que otros guardaron. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, friendlyError } from '../../../../lib/api';
import { aplanar, armar, cerrada, unir, type Campos, type Choque } from '../../../../lib/libroReuniones';
import type { Rec } from '../../../../lib/sync';
import { useApp } from '../../../../ui/context';

const AUTOGUARDADO_MS = 6000;
const INTENTOS = 4;

export interface Contenido {
  valor: (campo: string) => unknown;
  texto: (campo: string) => string;
  poner: (campo: string, v: unknown) => void;
  varios: (campos: Campos) => void;
  /** Todos los campos, con lo que falta guardar. */
  campos: Campos;
  pendientes: number;
  guardando: boolean;
  guardar: () => Promise<boolean>;
  choques: Choque[];
  resolver: (campo: string, eleccion: 'suyo' | 'mio' | 'ambos') => void;
  /** Lo que no alcanzó a guardarse porque la reunión se cerró o se eliminó. */
  perdidos: Campos | null;
  editable: boolean;
}

export function useContenido(e: Rec, editable: boolean): Contenido {
  const { sync, toast } = useApp();
  const vigente = useMemo(() => aplanar(e.details), [e]);
  const [mios, setMios] = useState<Campos>({});
  const [choques, setChoques] = useState<Choque[]>([]);
  const [perdidos, setPerdidos] = useState<Campos | null>(null);
  const [guardando, setGuardando] = useState(false);
  /** Valor de cada campo cuando la persona empezó a escribirlo. */
  const base = useRef<Campos>({});
  const ref = useRef({ mios, vigente });
  ref.current = { mios, vigente };
  const enCurso = useRef<Promise<boolean> | null>(null);

  const varios = useCallback((campos: Campos) => {
    for (const k of Object.keys(campos)) if (!(k in ref.current.mios)) base.current[k] = ref.current.vigente[k];
    ref.current.mios = { ...ref.current.mios, ...campos };
    setMios(ref.current.mios);
  }, []);
  const poner = useCallback((campo: string, v: unknown) => varios({ [campo]: v }), [varios]);
  const olvidar = useCallback((enviados: Campos) => {
    // Lo que se siguió escribiendo durante el envío queda pendiente, ahora sobre lo recién guardado.
    const quedan: Campos = {};
    for (const [k, v] of Object.entries(ref.current.mios)) {
      if (k in enviados && Object.is(enviados[k], v)) delete base.current[k];
      else {
        if (k in enviados) base.current[k] = enviados[k];
        quedan[k] = v;
      }
    }
    ref.current.mios = quedan;
    setMios(quedan);
  }, []);

  const enviar = useCallback(async (): Promise<boolean> => {
    for (let i = 0; i < INTENTOS; i++) {
      const enviados = { ...ref.current.mios };
      if (!Object.keys(enviados).length) return true;
      const cur = sync.get('course_events', e.id);
      if (!cur || cerrada(cur)) {
        setPerdidos(enviados);
        olvidar(enviados);
        return false;
      }
      const u = unir(base.current, enviados, aplanar(cur.details));
      if (u.choques.length) {
        const campos = new Set(u.choques.map((c) => c.campo));
        setChoques((l) => [...l.filter((c) => !campos.has(c.campo)), ...u.choques]);
        olvidar(Object.fromEntries(u.choques.map((c) => [c.campo, c.mio])));
        for (const k of campos) delete enviados[k];
      }
      if (!Object.keys(enviados).length) return false;
      try {
        await sync.mutate([{ table: 'course_events', op: 'upsert', id: e.id, expectedRev: cur.rev, data: { ...cur, details: armar(u.campos) } }]);
        olvidar(enviados);
        return u.choques.length === 0;
      } catch (err) {
        // `mutate` ya trajo la versión vigente: se vuelve a unir y se reintenta.
        if (err instanceof ApiError && err.code === 'CONFLICT') continue;
        if (err instanceof ApiError && err.code === 'FORBIDDEN') await sync.sync(['course_events']).catch(() => {});
        const ahora = sync.get('course_events', e.id);
        if (!ahora || cerrada(ahora)) continue;
        toast(`${friendlyError(err)} Su texto sigue aquí, sin guardar.`, 'error');
        return false;
      }
    }
    toast('Hay varias personas guardando a la vez. Su texto sigue aquí: vuelva a guardar en unos segundos.', 'error');
    return false;
  }, [sync, e.id, olvidar, toast]);

  const guardar = useCallback((): Promise<boolean> => {
    // Un guardado a la vez: el siguiente espera al anterior y manda lo que quedó.
    const previo = enCurso.current;
    if (!previo) setGuardando(true);
    const p: Promise<boolean> = (previo ? previo.then(() => enviar()) : enviar()).finally(() => {
      if (enCurso.current === p) {
        enCurso.current = null;
        setGuardando(false);
      }
    });
    enCurso.current = p;
    return p;
  }, [enviar]);

  const pendientes = Object.keys(mios).length;
  useEffect(() => {
    if (!pendientes || !editable) return;
    const t = setTimeout(() => void guardar(), AUTOGUARDADO_MS);
    return () => clearTimeout(t);
  }, [mios, pendientes, editable, guardar]);

  // Al salir de la página de la reunión se guarda lo pendiente; al cerrar la pestaña, el navegador avisa.
  const salir = useRef(guardar);
  salir.current = guardar;
  useEffect(() => () => void (Object.keys(ref.current.mios).length ? salir.current() : undefined), []);
  useEffect(() => {
    if (!pendientes) return;
    const aviso = (ev: BeforeUnloadEvent) => ev.preventDefault();
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, [pendientes]);

  const campos = useMemo(() => ({ ...vigente, ...mios }), [vigente, mios]);
  const valor = useCallback((k: string) => campos[k], [campos]);
  const resolver = useCallback(
    (campo: string, eleccion: 'suyo' | 'mio' | 'ambos') => {
      const c = choques.find((x) => x.campo === campo);
      setChoques((l) => l.filter((x) => x.campo !== campo));
      if (!c || eleccion === 'suyo') return;
      const actual = ref.current.vigente[campo];
      const nuevo: Campos = { [campo]: eleccion === 'mio' ? c.mio : `${String(actual ?? '')}\n${String(c.mio ?? '')}` };
      const caso = /^casos\/([^/]+)\//.exec(campo)?.[1];
      if (caso) nuevo[`casos/${caso}/student_id`] = caso;
      varios(nuevo);
    },
    [choques, varios],
  );

  return { valor, texto: (k) => (typeof campos[k] === 'string' ? (campos[k] as string) : ''), poner, varios, campos, pendientes, guardando, guardar, choques, resolver, perdidos, editable };
}

/**
 * Cambia datos de la reunión fuera del contenido (fecha, participantes, asistencia a mano). `cambio` recibe siempre la
 * versión vigente, así un guardado de otra persona en el intertanto no se pierde.
 */
export function useDatos(e: Rec) {
  const { sync, run } = useApp();
  return useCallback(
    (cambio: (cur: Rec) => Record<string, unknown>, ok?: string) =>
      run(async () => {
        for (let i = 0; ; i++) {
          const cur = sync.get('course_events', e.id);
          if (!cur) throw new ApiError('VALIDATION_ERROR', 'La reunión ya no existe.');
          if (cerrada(cur)) throw new ApiError('VALIDATION_ERROR', 'La reunión se cerró: ya no admite cambios.');
          try {
            await sync.mutate([{ table: 'course_events', op: 'upsert', id: e.id, expectedRev: cur.rev, data: { ...cur, ...cambio(cur) } }]);
            return true;
          } catch (err) {
            if (!(err instanceof ApiError && err.code === 'CONFLICT') || i >= INTENTOS) throw err;
          }
        }
      }, ok),
    [sync, run, e.id],
  );
}
