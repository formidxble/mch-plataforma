/**
 * Resultados del curso (`results`, docs/09): lo que el servidor exige además del alcance por curso y la autoría.
 * - Condiciones para la formación integral: solo agregadas; nunca se guardan filas por estudiante.
 * - Las conclusiones y la lista de estudiantes en atención son del equipo del curso: quien puede registrar en el curso las
 *   edita aunque otra persona haya cargado el resultado, y el servidor sella quién escribió cada una.
 */
import { validation } from '../../shared/errors';
import type { SessionClaims } from '../../shared/jwt_auth';

type Data = Record<string, unknown>;

const NOTAS = new Set(['conclusiones', 'conclusiones_detalle', 'conclusiones_autor', 'conclusiones_fecha', 'atencion']);
const SELLADOS = new Set(['id', 'rev', 'author_id', 'updated_at', 'updated_by', 'deleted_at', 'schema_v', 'conclusiones_por', 'conclusiones_at']);
const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** ¿El cambio toca únicamente las conclusiones o la lista de atención (y cambia alguna)? */
export function soloNotasDeResultado(cur: Data, data: Data): boolean {
  const campos = [...new Set([...Object.keys(cur), ...Object.keys(data)])].filter((k) => !SELLADOS.has(k) && !igual(cur[k], data[k]));
  return campos.length > 0 && campos.every((k) => NOTAS.has(k));
}

export function prepareResult(u: SessionClaims, data: Data, cur: Data | undefined, now: string): Data {
  if (typeof data.kind !== 'string' || !/^[a-z_]{2,40}$/.test(data.kind)) throw validation('kind inválido', { field: 'kind' });
  if (data.kind === 'condiciones' && Array.isArray(data.filas) && data.filas.length) throw validation('Las condiciones para la formación integral se guardan solo por curso, sin filas por estudiante', { field: 'filas' });
  if (data.external_url && !(typeof data.external_url === 'string' && /^https?:\/\/[^\s"'<>]{3,2000}$/i.test(data.external_url))) throw validation('El enlace del informe debe empezar con http:// o https://', { field: 'external_url' });

  const out: Data = { ...data };
  for (const f of ['conclusiones_por', 'conclusiones_at']) {
    if (cur?.[f] === undefined) delete out[f];
    else out[f] = cur[f];
  }
  if (['conclusiones', 'conclusiones_detalle'].some((f) => data[f] !== undefined && !igual(cur?.[f], data[f]))) Object.assign(out, { conclusiones_por: u.sub, conclusiones_at: now });

  if (data.atencion !== undefined) {
    if (!Array.isArray(data.atencion)) throw validation('atencion inválida', { field: 'atencion' });
    const antes = (Array.isArray(cur?.atencion) ? cur.atencion : []) as Data[];
    out.atencion = (data.atencion as Data[]).map((a) => {
      const motivo = typeof a?.motivo === 'string' ? a.motivo.trim() : '';
      if (typeof a?.student_id !== 'string' || !a.student_id || !motivo || motivo.length > 500) throw validation('Indique estudiante y motivo (hasta 500 caracteres)', { field: 'atencion' });
      const previa = antes.find((x) => x.student_id === a.student_id && x.motivo === motivo);
      return previa ?? { student_id: a.student_id, motivo, por: u.sub, fecha: now.slice(0, 10) };
    });
  }
  return out;
}
