/**
 * Ventana «Parte diario» de Hoy (botón «Generar 08:00»), como en la plataforma anterior: la tabla del día lista para
 * copiar a Gmail (tabla o imagen), descargar como imagen o enviar por WhatsApp.
 */
import { Mail, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { longDate } from '../../lib/dates';
import { type ParteGroup, parteDiario, parteHtml, type ParteInput, parteText } from '../../lib/parteDiario';
import { schoolWeek } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { useApp } from '../../ui/context';
import { Modal } from '../../ui/kit';
import './hoy.css';

const TITLE = 'Parte diario · Colegio Marina de Chile';
const PENDING = 'POR DEFINIR';

/** Dibuja la tabla en un lienzo (para «Copiar imagen» y «Descargar imagen»), sin bibliotecas externas. */
function drawParte(subtitle: string, groups: ParteGroup[]): HTMLCanvasElement {
  const scale = 2;
  const W = 900;
  const pad = 16;
  const cols = [190, 230, W - pad * 2 - 420];
  const font = '13px -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  const bold = `bold ${font}`;
  const lh = 19;
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  if (!ctx) return cv;
  const wrap = (text: string, width: number, f: string): string[] => {
    ctx.font = f;
    const out: string[] = [];
    let line = '';
    for (const w of text.split(/\s+/)) {
      const t = line ? `${line} ${w}` : w;
      if (ctx.measureText(t).width > width && line) {
        out.push(line);
        line = w;
      } else line = t;
    }
    out.push(line);
    return out;
  };
  type Cell = { lines: { text: string; pending?: boolean }[]; muted?: boolean };
  const rows: { group: string; first: boolean; span: number; who: string[]; body: Cell; h: number }[] = [];
  for (const g of groups) {
    g.rows.forEach((r, i) => {
      const who = wrap(r.who, cols[1]! - 20, font);
      const body: Cell = { lines: r.lines.flatMap((l) => wrap(l.pending ? `${l.text} ${PENDING}` : l.text, cols[2]! - 20, font).map((text) => ({ text, pending: l.pending }))), muted: r.muted };
      rows.push({ group: g.title.toUpperCase(), first: i === 0, span: g.rows.length, who, body, h: Math.max(who.length, body.lines.length) * lh + 14 });
    });
  }
  const headH = 64;
  const thH = 32;
  const H = headH + thH + rows.reduce((n, r) => n + r.h, 0) + pad;
  cv.width = W * scale;
  cv.height = H * scale;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#0f172a';
  ctx.font = `bold 15px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
  ctx.fillText(TITLE, pad, 28);
  ctx.font = '14px -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText(subtitle, pad, 50);
  const x = [pad, pad + cols[0]!, pad + cols[0]! + cols[1]!, W - pad];
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  let y = headH;
  ctx.strokeRect(x[0]!, y, x[3]! - x[0]!, thH);
  for (const xi of [x[1]!, x[2]!]) {
    ctx.beginPath();
    ctx.moveTo(xi, y);
    ctx.lineTo(xi, H - pad);
    ctx.stroke();
  }
  ctx.font = bold;
  ctx.fillStyle = '#0f172a';
  ctx.fillText('Ausente', x[1]! + 10, y + 21);
  ctx.fillText('Reemplazo', x[2]! + 10, y + 21);
  y += thH;
  const groupTop = new Map<string, number>();
  for (const r of rows) {
    if (r.first) {
      groupTop.set(r.group, y);
      ctx.beginPath();
      ctx.moveTo(x[0]!, y);
      ctx.lineTo(x[3]!, y);
      ctx.stroke();
      ctx.font = bold;
      ctx.fillStyle = '#0f172a';
      wrap(r.group, cols[0]! - 20, bold).forEach((t, i) => ctx.fillText(t, x[0]! + 10, y + 19 + i * lh));
    } else {
      ctx.beginPath();
      ctx.moveTo(x[1]!, y);
      ctx.lineTo(x[3]!, y);
      ctx.stroke();
    }
    ctx.font = font;
    ctx.fillStyle = '#0f172a';
    r.who.forEach((t, i) => ctx.fillText(t, x[1]! + 10, y + 19 + i * lh));
    r.body.lines.forEach((l, i) => {
      const ty = y + 19 + i * lh;
      if (l.pending && l.text.endsWith(PENDING)) {
        const head = l.text.slice(0, -PENDING.length);
        ctx.font = font;
        ctx.fillStyle = r.body.muted ? '#64748b' : '#0f172a';
        ctx.fillText(head, x[2]! + 10, ty);
        const w = ctx.measureText(head).width;
        ctx.font = bold;
        ctx.fillStyle = '#b91c1c';
        ctx.fillText(PENDING, x[2]! + 10 + w, ty);
      } else {
        ctx.font = font;
        ctx.fillStyle = r.body.muted ? '#64748b' : '#0f172a';
        ctx.fillText(l.text, x[2]! + 10, ty);
      }
    });
    y += r.h;
  }
  ctx.strokeRect(x[0]!, headH, x[3]! - x[0]!, y - headH);
  return cv;
}

const toBlob = (cv: HTMLCanvasElement) => new Promise<Blob>((ok, fail) => cv.toBlob((b) => (b ? ok(b) : fail(new Error('Sin imagen'))), 'image/png'));

export function ParteDiarioModal({ date, data, weeks, onClose, onAbsence }: { date: string; data: ParteInput; weeks: Rec[]; onClose: () => void; onAbsence?: (() => void) | undefined }) {
  const { toast } = useApp();
  const groups = useMemo(() => parteDiario(data, date), [data, date]);
  const week = schoolWeek(weeks, date);
  const subtitle = [longDate(date), week?.lectiva ? `Semana ${week.n} de clases` : week?.etiqueta ?? ''].filter(Boolean).join(' · ');
  const text = () => parteText(TITLE, subtitle, groups);

  const copyTable = async () => {
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([parteHtml(TITLE, subtitle, groups)], { type: 'text/html' }), 'text/plain': new Blob([text()], { type: 'text/plain' }) })]);
      } else await navigator.clipboard.writeText(text());
      toast('Tabla copiada: pégala en el correo con Ctrl+V.', 'ok');
    } catch {
      toast('No se pudo copiar la tabla.', 'error');
    }
  };
  const copyImage = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(drawParte(subtitle, groups)) })]);
      toast('Imagen copiada: pégala en el correo con Ctrl+V.', 'ok');
    } catch {
      toast('No se pudo copiar la imagen. Use «Descargar imagen».', 'error');
    }
  };
  const download = async () => {
    try {
      const url = URL.createObjectURL(await toBlob(drawParte(subtitle, groups)));
      const a = document.createElement('a');
      a.href = url;
      a.download = `parte-diario-${date}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch {
      toast('No se pudo generar la imagen.', 'error');
    }
  };
  const open = (url: string) => window.open(url, '_blank', 'noopener');

  return (
    <Modal title="Parte diario" onClose={onClose} wide>
      <div className="parte-modal">
        {onAbsence ? (
          <button type="button" className="parte-ultimo" onClick={onAbsence}>
            <Plus size={15} aria-hidden="true" /> Registrar ausencia de último momento
          </button>
        ) : null}
        <p className="parte-ayuda">
          Para el correo: <b>Copiar tabla</b> (o <b>Copiar imagen</b>), luego <b>Abrir Gmail</b> y pega con Ctrl+V en el mensaje.
        </p>
        <div className="parte-hoja">
          <b className="parte-t">{TITLE}</b>
          <p className="parte-s">{subtitle}</p>
          {groups.length ? (
            <table className="parte-tbl">
              <thead>
                <tr>
                  <th aria-label="Grupo" />
                  <th>Ausente</th>
                  <th>Reemplazo</th>
                </tr>
              </thead>
              <tbody>
                {groups.flatMap((g) =>
                  g.rows.map((r, i) => (
                    <tr key={`${g.title}-${i}`}>
                      {i === 0 ? (
                        <th scope="rowgroup" rowSpan={g.rows.length}>
                          {g.title}
                        </th>
                      ) : null}
                      <td>{r.who}</td>
                      <td className={r.muted ? 'mut' : ''}>
                        {r.lines.map((l, j) => (
                          <div key={j}>
                            {l.text}
                            {l.pending ? <b className="por-def"> {PENDING}</b> : null}
                          </div>
                        ))}
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          ) : (
            <p className="muted sm">Sin novedades registradas para este día.</p>
          )}
        </div>
        <div className="parte-foot">
          <button type="button" className="btn" onClick={() => void copyTable()}>
            Copiar tabla
          </button>
          <button type="button" className="btn" onClick={() => void copyImage()}>
            Copiar imagen
          </button>
          <button type="button" className="btn" onClick={() => void download()}>
            Descargar imagen
          </button>
          <button type="button" className="btn" onClick={() => open(`https://wa.me/?text=${encodeURIComponent(text())}`)}>
            WhatsApp
          </button>
          <button type="button" className="btn dark" onClick={() => open(`https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(`Parte diario · ${subtitle}`)}`)}>
            <Mail size={15} aria-hidden="true" /> Abrir Gmail
          </button>
        </div>
      </div>
    </Modal>
  );
}
