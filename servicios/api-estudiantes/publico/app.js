// Todo texto que viene del servidor se inserta como texto, nunca como HTML.
const $ = (id) => document.getElementById(id);
const el = (tag, attrs = {}, ...hijos) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k.startsWith('on') ? n.addEventListener(k.slice(2), v) : v === true ? n.setAttribute(k, '') : v !== false && v != null && n.setAttribute(k, v);
  n.append(...hijos.flat().filter((h) => h != null && h !== false));
  return n;
};
const CLAVE = 'mch_sesion', INACTIVIDAD = 20 * 60 * 1000;
let sesion = JSON.parse(sessionStorage.getItem(CLAVE) || 'null'), config, temporizador;

const PERFILES = { admin: 'Administración', directivo_utp: 'UTP', convivencia: 'Convivencia', pie: 'PIE', docente: 'Docente', asistente_enfermeria: 'Enfermería' };
const CAMPOS = { summary: 'Descripción', polaridad: 'Positiva o negativa', tipo_protocolo: 'Tipo de protocolo', acciones_inmediatas: 'Acciones inmediatas', tipo_medida: 'Tipo de medida', fecha_inicio: 'Fecha de inicio', fecha_termino: 'Fecha de término', institucion: 'Institución', tipo_carta: 'Tipo de carta', intervencion: 'Intervención', diagnostico: 'Diagnóstico', apoyosEnAula: 'Apoyos en la sala' };
const RESERVA = { normal: 'Equipo del curso', area: 'Solo mi área', restricted: 'Reservado' };
const ACCIONES = { ingresar: 'Ingresó', ver_ficha: 'Abrió ficha', crear: 'Creó registro', corregir: 'Corrigió registro', anular: 'Anuló registro', exportar_titular: 'Exportó datos', ver_bitacora: 'Vio la bitácora' };
const nombreCampo = (c) => CAMPOS[c] ?? (c[0].toUpperCase() + c.slice(1)).replaceAll('_', ' ');

function avisar(t = '') { $('aviso').textContent = t; $('aviso').hidden = !t; }

async function api(metodo, ruta, body) {
  const r = await fetch('/api/' + ruta, { method: metodo, headers: sesion ? { Authorization: 'Bearer ' + sesion.token } : {}, body: body && JSON.stringify(body) });
  const j = await r.json();
  if (j.ok) return j.data;
  if (r.status === 401 && sesion) salir();
  throw new Error(j.error.message);
}
const intentar = (fn) => async (ev) => {
  ev?.preventDefault?.();
  const b = ev?.submitter ?? ev?.currentTarget;
  avisar(); if (b) b.disabled = true;
  try { await fn(ev); } catch (e) { avisar(e.message === 'Failed to fetch' ? 'No hay conexión con el servidor.' : e.message); } finally { if (b) b.disabled = false; }
};

function salir(motivo) { sesion = null; sessionStorage.removeItem(CLAVE); clearTimeout(temporizador); ingreso(); if (motivo) avisar(motivo); }
function actividad() { clearTimeout(temporizador); if (sesion) temporizador = setTimeout(() => salir('La sesión se cerró por inactividad.'), INACTIVIDAD); }
['pointerdown', 'keydown'].forEach((t) => addEventListener(t, actividad));

function mostrar(...n) {
  $('vista').replaceChildren(...n);
  $('nav').replaceChildren(...(sesion ? [
    el('span', {}, `${sesion.usuario.nombre}`),
    el('button', { onclick: intentar(cursos) }, 'Cursos'),
    sesion.usuario.perfil === 'admin' && el('button', { onclick: intentar(bitacora) }, 'Bitácora'),
    el('button', { onclick: () => salir() }, 'Salir'),
  ].filter(Boolean) : []));
  scrollTo(0, 0);
}

async function entrar(datos) {
  sesion = await api('POST', 'ingresar', datos);
  sessionStorage.setItem(CLAVE, JSON.stringify(sesion));
  actividad(); await cursos();
}

function ingreso() {
  if (config.demo) {
    return mostrar(el('h1', {}, 'Elija un perfil de prueba'), el('div', { class: 'lista' }, config.perfiles.map((p) =>
      el('button', { onclick: intentar(() => entrar({ usuarioDemo: p.id })) }, p.nombre, el('small', {}, `${PERFILES[p.perfil]}${p.cursos.length ? ' · ' + p.cursos.join(', ') : ' · todo el colegio'}`)))));
  }
  const boton = el('div');
  mostrar(el('h1', {}, 'Ingrese con su cuenta del colegio'), boton);
  const s = el('script', { src: 'https://accounts.google.com/gsi/client' });
  s.onload = () => { google.accounts.id.initialize({ client_id: config.clienteGoogle, callback: (r) => intentar(() => entrar({ idToken: r.credential }))() }); google.accounts.id.renderButton(boton, { locale: 'es' }); };
  s.onerror = () => avisar('No se pudo cargar el ingreso con Google.');
  document.head.append(s);
}

async function cursos() {
  const lista = await api('GET', 'cursos');
  mostrar(el('h1', {}, 'Cursos'), ...(lista.length ? lista.map((c) => el('section', { class: 'panel' }, el('h2', {}, c.nombre),
    el('div', { class: 'lista' }, c.estudiantes.map((e) => el('button', { onclick: intentar(() => ficha(e.id)) }, e.nombre))))) : [el('p', {}, 'No tiene cursos asignados.')]));
}

const datos = (o) => el('dl', {}, Object.entries(o).flatMap(([k, v]) => [el('dt', {}, nombreCampo(k)), el('dd', {}, String(v))]));

async function ficha(id) {
  const f = await api('GET', 'estudiantes/' + id);
  const seccion = (t, o) => o && el('section', { class: 'panel' }, el('h2', {}, t), datos(o));
  mostrar(...[
    el('h1', {}, f.nombre), f.rut && el('p', { class: 'suave' }, f.rut),
    seccion('Contacto', f.contacto), seccion('Apoyos PIE', f.pie), seccion('Salud', f.salud),
    el('section', { class: 'panel' }, el('h2', {}, 'Registros'), ...(f.eventos.length ? f.eventos.map((e) => evento(f, e)) : [el('p', { class: 'suave' }, 'No hay registros que usted pueda ver.')])),
    f.puedeCrear.length && formulario(f),
    sesion.usuario.perfil === 'admin' && el('section', { class: 'panel' }, el('h2', {}, 'Solicitud de acceso a datos'), el('p', { class: 'suave' }, 'Reúne lo que el colegio guarda de este estudiante. Los registros reservados se cuentan aparte para su revisión.'), el('button', { onclick: intentar(() => exportar(id)) }, 'Descargar datos')),
  ].filter(Boolean));
}

function entrada(c, v = '') {
  if (c === 'polaridad') return el('select', { name: c }, ['Positiva', 'Negativa'].map((o) => el('option', { selected: o === v }, o)));
  return c.startsWith('fecha_') ? el('input', { name: c, type: 'date', required: true, value: v }) : el('textarea', { name: c, required: true }, v);
}

function evento(f, e) {
  const zona = el('div');
  const ver = () => zona.replaceChildren(datos(e.details), ...(e.puedeModificar ? [el('div', { class: 'fila' },
    el('button', { onclick: () => corregir() }, 'Corregir'), el('button', { onclick: () => anular() }, 'Anular'))] : []));
  const guardar = (accion, cuerpo) => intentar(async (ev) => { await api('POST', `estudiantes/${f.id}/eventos/${e.id}/${accion}`, { expectedRev: e.rev, ...cuerpo(new FormData(ev.target)) }); await ficha(f.id); });
  const corregir = () => zona.replaceChildren(el('form', { onsubmit: guardar('corregir', (d) => ({ details: Object.fromEntries(d) })) },
    Object.entries(e.details).map(([k, v]) => el('label', {}, nombreCampo(k), entrada(k, v))),
    el('div', { class: 'fila' }, el('button', { class: 'principal' }, 'Guardar'), el('button', { type: 'button', onclick: ver }, 'Cancelar'))));
  const anular = () => zona.replaceChildren(el('form', { onsubmit: guardar('anular', (d) => ({ motivo: d.get('motivo') })) },
    el('label', {}, 'Motivo de la anulación', el('input', { name: 'motivo', required: true, minlength: 5 })),
    el('div', { class: 'fila' }, el('button', { class: 'principal' }, 'Anular registro'), el('button', { type: 'button', onclick: ver }, 'Cancelar'))));
  ver();
  return el('article', { class: 'evento' }, el('div', { class: 'fila' }, el('h3', {}, e.tipoNombre), el('span', { class: 'etiqueta' + (e.confidentiality === 'normal' ? '' : ' reservado') }, RESERVA[e.confidentiality])),
    el('small', { class: 'suave' }, `${e.date.split('-').reverse().join('-')} · ${e.author_name}`), zona);
}

function formulario(f) {
  const campos = el('div', { class: 'panel' }), hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago' }).format(new Date());
  const orden = ['normal', 'area', 'restricted'];
  const pintar = (id) => {
    const t = f.puedeCrear.find((x) => x.id === id);
    campos.replaceChildren(...t.campos.map((c) => el('label', {}, nombreCampo(c), entrada(c))),
      el('label', {}, 'Quién puede verlo', el('select', { name: '_reserva', disabled: t.bloqueado }, orden.slice(orden.indexOf(t.porDefecto)).map((r) => el('option', { value: r }, RESERVA[r])))));
  };
  const tipo = el('select', { name: '_tipo', onchange: (ev) => pintar(ev.target.value) }, f.puedeCrear.map((t) => el('option', { value: t.id }, t.nombre)));
  pintar(f.puedeCrear[0].id);
  return el('section', { class: 'panel' }, el('h2', {}, 'Nuevo registro'), el('form', { onsubmit: intentar(async (ev) => {
    const { _tipo, _fecha, _reserva, ...details } = Object.fromEntries(new FormData(ev.target));
    await api('POST', `estudiantes/${f.id}/eventos`, { kind: _tipo, date: _fecha, confidentiality: _reserva, details });
    await ficha(f.id); avisar('Registro guardado.');
  }) }, el('label', {}, 'Tipo', tipo), el('label', {}, 'Fecha', el('input', { name: '_fecha', type: 'date', value: hoy, required: true })), campos, el('div', {}, el('button', { class: 'principal' }, 'Guardar registro'))));
}

async function exportar(id) {
  const d = await api('POST', `estudiantes/${id}/exportar`);
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' })), download: `datos-${id}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  avisar(d.pendientesDeRevision ? `Descarga lista. ${d.pendientesDeRevision} registros reservados requieren revisión antes de responder.` : 'Descarga lista.');
}

async function bitacora() {
  const filas = await api('GET', 'bitacora');
  mostrar(el('h1', {}, 'Bitácora'), el('div', { class: 'panel tabla' }, el('table', {},
    el('thead', {}, el('tr', {}, ['Fecha', 'Funcionario', 'Acción', 'Estudiante', 'Resultado'].map((t) => el('th', {}, t)))),
    el('tbody', {}, filas.map((b) => el('tr', {}, el('td', {}, new Date(b.fecha).toLocaleString('es-CL', { timeZone: 'America/Santiago' })), el('td', {}, b.usuario), el('td', {}, ACCIONES[b.accion] ?? b.accion), el('td', {}, b.estudiante_id || '—'), el('td', { class: b.permitido ? '' : 'reservado' }, b.permitido ? 'Permitido' : 'Rechazado')))))));
}

try {
  config = await api('GET', 'config');
  $('demo').hidden = !config.demo;
  if (sesion) { actividad(); await cursos(); } else ingreso();
} catch (e) { avisar(e.message); if (config) ingreso(); }
