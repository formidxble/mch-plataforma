/**
 * Pedidos a la IA (`ai.complete`) para la ficha de traspaso y los riesgos, y lectura de sus respuestas. El texto va
 * anonimizado, sin registros reservados, y lo que vuelve es un borrador que una persona elige y corrige.
 */
import { anonymize, studentNameParts } from './anonymize';
import { AMBITOS, itemsDe, SECCIONES, tieneContenido, type Conclusion, type Sugerencia } from './libroTraspaso';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const MAX = 7600;

/** Nombres de estudiantes y funcionarios que no pueden salir de la plataforma. */
export function nombresOcultos(students: Rec[], staff: Rec[]): { value: string; tag: string }[] {
  const gente = staff.map((u) => ({ nombres: u.nombres, apellido_paterno: u.apellidos }));
  return [...studentNameParts(students), ...studentNameParts(gente).map((x) => ({ ...x, tag: '[PERSONA]' }))];
}
/** El servidor limita el largo: se recorta el contenido, nunca la instrucción. */
export function armarPedido(instruccion: string, contenido: string, nombres: { value: string; tag: string }[]): string {
  const limpio = anonymize(contenido, nombres);
  const cabe = MAX - instruccion.length;
  return `${instruccion}\n\n${limpio.length > cabe ? `${limpio.slice(0, cabe - 20)}\n[texto recortado]` : limpio}`;
}

/** Secciones escritas del curso; cada una con su parte del espacio para que ninguna deje fuera a las demás. */
export function seccionesEnTexto(filas: ReadonlyMap<string, Rec>, max = 5200): string {
  const con = SECCIONES.filter((d) => d.grupo !== 5 && tieneContenido(filas.get(d.key)));
  if (!con.length) return '';
  const cada = Math.max(160, Math.floor(max / con.length) - 40);
  return con
    .map((d) => {
      const r = filas.get(d.key);
      // De los estudiantes a focalizar solo va cuántos son y los motivos, sin identificarlos.
      const t = d.tipo === 'foco' ? `${itemsDe(r).length} estudiantes. Motivos: ${itemsDe(r).map((i) => i.texto).join('; ')}` : s(r?.texto);
      return `${d.titulo}: ${t.length > cada ? `${t.slice(0, cada)}…` : t}`;
    })
    .join('\n');
}

const REGLAS = 'Escribe en español de Chile, en tono profesional y formativo. No inventes datos, no nombres personas ni diagnósticos y no uses etiquetas sobre estudiantes.';

export const pedidoConclusion = (contenido: string, cierre: boolean, nombres: { value: string; tag: string }[]) =>
  armarPedido(
    `Eres parte del equipo directivo de un colegio. Con los antecedentes de un curso, prepara la conclusión de su ficha de ${cierre ? 'cierre de ciclo (el curso egresa)' : 'traspaso al próximo año'}. ${REGLAS}\nResponde SOLO con un JSON válido: {"conclusion": "5 a 7 oraciones", "fortalezas": ["hasta 4 frases"], "desafios": ["hasta 4 frases"], "recomendaciones": ["hasta 4 frases"]}`,
    contenido,
    nombres,
  );
export const pedidoSugerencias = (contenido: string, nombres: { value: string; tag: string }[]) =>
  armarPedido(
    `Eres jefe técnico de un colegio. Con los antecedentes de un curso, propone 8 acciones concretas para el equipo que lo recibe el próximo año. ${REGLAS}\nResponde SOLO con un JSON válido: {"sugerencias": [{"titulo": "acción en menos de 12 palabras", "detalle": "cómo y cuándo hacerlo, una oración", "ambito": "uno de: ${AMBITOS.join(', ')}"}]}`,
    contenido,
    nombres,
  );
export const pedidoSeccion = (titulo: string, ayuda: string, contenido: string, nombres: { value: string; tag: string }[]) =>
  armarPedido(`Redacta la sección «${titulo}» de la ficha de traspaso de un curso (${ayuda}) en un párrafo de 4 a 6 oraciones, solo con los antecedentes que siguen. ${REGLAS} Responde solo con el texto.`, contenido, nombres);
export const pedidoFusion = (titulo: string, contenido: string, nombres: { value: string; tag: string }[]) =>
  armarPedido(`Un curso nuevo se arma con estudiantes de varios cursos. Con lo que dejó escrito cada curso de origen en la sección «${titulo}», redacta la proyección para el curso nuevo en un párrafo de 4 a 6 oraciones, considerando cuántos estudiantes vienen de cada uno. ${REGLAS} Responde solo con el texto.`, contenido, nombres);

/** Primer objeto JSON de la respuesta (los modelos a veces lo envuelven en texto o en un bloque de código). */
export function leerJson(text: string): Record<string, unknown> | null {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    return obj(JSON.parse(text.slice(a, b + 1)));
  } catch {
    return null;
  }
}
const frases = (v: unknown): string => (Array.isArray(v) ? v.map((x) => s(x) || s(obj(x).texto) || s(obj(x).titulo)).filter(Boolean).join('\n') : s(v));

/** Si la respuesta no viene en el formato pedido, se usa como texto de la conclusión para corregirla a mano. */
export function leerConclusion(text: string): Conclusion {
  const j = leerJson(text);
  if (!j) return { texto: text.trim(), fortalezas: '', desafios: '', recomendaciones: '' };
  return { texto: s(j.conclusion) || s(j.resumen), fortalezas: frases(j.fortalezas), desafios: frases(j.desafios), recomendaciones: frases(j.recomendaciones) };
}
export function leerSugerencias(text: string): Sugerencia[] {
  const j = leerJson(text);
  const l = Array.isArray(j?.sugerencias)
    ? (j.sugerencias as unknown[]).map(obj).map((x) => ({ texto: s(x.titulo) || s(x.texto), detalle: s(x.detalle), ambito: AMBITOS.includes(s(x.ambito)) ? s(x.ambito) : '' }))
    : text
        .split('\n')
        .map((x) => x.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim())
        .filter((x) => x.length > 8)
        .map((texto) => ({ texto, detalle: '', ambito: '' }));
  return l.filter((x) => x.texto).slice(0, 12).map((x) => ({ ...x, texto: x.texto.slice(0, 200), elegida: false, origen: 'ia' as const }));
}
