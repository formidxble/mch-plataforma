/** Piezas de las cargas: elegir archivo o pegar texto, y guardar por lotes sin perder el avance. */
import { useState, type ReactNode } from 'react';
import { friendlyError } from '../../../../lib/api';
import { chunks } from '../../../../lib/csv';
import { filasDeTexto, leerArchivo, type HojaLeida } from '../../../../lib/libroPlanillas';
import type { MutateOp, MutateResultItem, SyncClient } from '../../../../lib/sync';
import { useApp, useTables, type AppCtx } from '../../../../ui/context';
import { Page, Status } from '../../../../ui/kit';

export function useNucleo() {
  const { user } = useApp();
  const t = useTables(['courses', 'students', 'users']);
  const courses = (t.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (user.courses.includes('*') || user.courses.includes(c.id)));
  return { ...t, courses, todosLosCursos: t.data.courses ?? [], students: t.data.students ?? [], users: t.data.users ?? [] };
}

export function Pagina({ titulo, sub, nucleo, children }: { titulo: string; sub: string; nucleo?: { loading: boolean; error: string | null; refresh: () => Promise<void> }; children: ReactNode }) {
  return (
    <Page
      title={titulo}
      subtitle={sub}
      actions={
        <a className="lib-btn" href="#/libro/cargas">
          Todas las cargas
        </a>
      }
    >
      {nucleo ? <Status loading={nucleo.loading} error={nucleo.error} onRetry={() => void nucleo.refresh()} /> : null}
      <div className="car-pasos">{children}</div>
    </Page>
  );
}

/** Uno o varios archivos, o texto pegado. Entrega las hojas leídas; los errores se muestran aquí. */
export function Entrada({ ayuda, onLeer, listo = true }: { ayuda: string; onLeer: (hojas: HojaLeida[], nombre: string) => string | void; listo?: boolean }) {
  const [texto, setTexto] = useState('');
  const [errores, setErrores] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const archivos = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const malos: string[] = [];
    const hojas: HojaLeida[] = [];
    for (const f of files) {
      try {
        hojas.push(...(await leerArchivo(f)));
      } catch (e) {
        malos.push(e instanceof Error ? e.message : `No se pudo leer ${f.name}.`);
      }
    }
    if (hojas.length) {
      const e = onLeer(hojas, files.length === 1 ? files[0]!.name : `${files.length} archivos`);
      if (e) malos.push(e);
    }
    setErrores(malos);
    setBusy(false);
  };
  return (
    <section className="lib-card res-form">
      <p className="muted">{ayuda}</p>
      <label className="reg-fld">
        <span>Archivos Excel o CSV (uno o varios)</span>
        <input type="file" multiple accept=".xlsx,.xls,.csv,.txt,.htm,.html" disabled={busy || !listo} onChange={(e) => void archivos(e.target.files)} />
      </label>
      <details className="res-det">
        <summary>Pegar texto en vez de un archivo</summary>
        <div className="res-form">
          <label className="reg-fld">
            <span>Pegar texto</span>
            <textarea rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Celdas copiadas de una planilla, o el texto seleccionado y copiado de un PDF" />
          </label>
          <button
            className="lib-btn reg-self"
            disabled={!texto.trim() || !listo}
            onClick={() => {
              const e = onLeer([{ name: 'Texto pegado', rows: filasDeTexto(texto) }], 'texto pegado');
              setErrores(e ? [e] : []);
            }}
          >
            Leer texto
          </button>
        </div>
      </details>
      {errores.map((e) => (
        <p key={e} className="alert warn" role="alert">
          {e}
        </p>
      ))}
    </section>
  );
}

/**
 * Guarda en lotes. Si uno falla se conserva lo ya guardado y el aviso lo dice; al repetir la carga, eso ya no figura como
 * cambio. Devuelve lo guardado, o `undefined` si no se guardó nada.
 */
export async function guardarLotes(sync: SyncClient, ops: MutateOp[], toast: AppCtx['toast']): Promise<{ res: MutateResultItem[]; completo: boolean } | undefined> {
  const res: MutateResultItem[] = [];
  for (const lote of chunks(ops, 100)) {
    try {
      res.push(...(await sync.mutate(lote)));
    } catch (e) {
      toast(res.length ? `Se guardaron ${res.length} de ${ops.length}. ${friendlyError(e)} Vuelva a leer el archivo para completar lo que falta.` : friendlyError(e), 'error');
      return res.length ? { res, completo: false } : undefined;
    }
  }
  return { res, completo: true };
}
