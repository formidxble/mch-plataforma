/** Pestaña «Años anteriores» de la ficha: lo registrado en un año cerrado, solo para consulta, con el curso de ese año. */
import { useState } from 'react';
import { formatDate } from '../../lib/dates';
import { cursoDelAnio } from '../../lib/pasoCurso';
import type { Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Badge, downloadBase64, ExternalLink, Table } from '../../ui/kit';
import { AGR_LABEL, agreementTone, Notas, Timeline } from './parts';

const TABLAS = ['student_events', 'agreements', 'attendance', 'grades', 'plans', 'evidences'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function Historial({ s, users, courses }: { s: Rec; users: Map<string, Rec>; courses: Map<string, Rec> }) {
  const { user, info, call, run } = useApp();
  const [archive, setArchive] = useState<{ year: number; data: Record<string, Rec[]> } | null>(null);
  const [busy, setBusy] = useState(0);
  const load = async (year: number) => {
    setBusy(year);
    const res = await run(() => call<{ year: number; tables: Record<string, Rec[]> }>('API_LIBRO', 'archive.read', { year, tables: TABLAS, scope: { studentId: s.id } }));
    setBusy(0);
    if (res) setArchive({ year: res.year, data: res.tables });
  };
  const descargar = async (id: string, year: number) => {
    const res = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_LIBRO', 'files.get', { id, year }));
    if (res) downloadBase64(res.name, res.mimeType, res.dataBase64);
  };
  const data = archive?.data ?? {};
  const rows = (t: string) => data[t] ?? [];
  const asistencia = rows('attendance')
    .map((r) => {
      const st = Object.values((r.days ?? {}) as Record<string, { st?: string }>).map((d) => d?.st);
      const n = (k: string) => st.filter((x) => x === k).length;
      return { id: r.id, month: str(r.month), A: n('A'), J: n('J'), T: n('T') };
    })
    .sort((a, b) => a.month.localeCompare(b.month));
  return (
    <div>
      <div className="row wrap">
        {(info.archivedYears ?? []).map((y) => (
          <button key={y} className={archive?.year === y ? '' : 'ghost'} aria-pressed={archive?.year === y} disabled={busy !== 0} onClick={() => void load(y)}>
            {y}
          </button>
        ))}
      </div>
      {busy ? <p className="muted">Consultando {busy}…</p> : null}
      {!archive ? (
        <p className="muted">Elija un año cerrado para consultarlo (queda registrado en la bitácora).</p>
      ) : (
        <>
          <p>
            <strong>{cursoDelAnio(s, archive.year, info.activeYear, courses, Object.values(data).flat()) || 'Curso no informado'}</strong> · año {archive.year}, solo para consulta
          </p>
          {!user.courses.includes('*') ? <p className="muted small">Se muestra lo registrado en los cursos que usted tenía asignados en {archive.year}.</p> : null}
          <h3>Registros {archive.year}</h3>
          <Timeline scope="student" events={rows('student_events')} users={users} />
          <h3>Acuerdos {archive.year}</h3>
          <Table
            head={['Fecha', 'Acuerdo', 'Responsable', 'Estado']}
            empty="Sin acuerdos."
            rows={rows('agreements')
              .slice()
              .sort((a, b) => str(a.due_date).localeCompare(str(b.due_date)))
              .map((a) => [formatDate(a.due_date), str(a.text), str(a.responsible_name) || str(a.external_party), <Badge tone={agreementTone(a.status)}>{AGR_LABEL[str(a.status)] ?? str(a.status)}</Badge>])}
          />
          <h3>Asistencia {archive.year}</h3>
          <Table
            head={['Mes', 'Ausencias', 'Justificadas', 'Atrasos']}
            empty="Sin asistencia registrada."
            rows={asistencia.map((m) => [MESES[Number(m.month.slice(-2)) - 1] ?? m.month, String(m.A), String(m.J), String(m.T)])}
          />
          <h3>Notas {archive.year}</h3>
          <Notas grades={rows('grades')} />
          {rows('plans').length ? (
            <>
              <h3>Planes de apoyo {archive.year}</h3>
              <ul>
                {rows('plans').map((p) => (
                  <li key={p.id}>{str(p.objective)}</li>
                ))}
              </ul>
            </>
          ) : null}
          <h3>Documentos {archive.year}</h3>
          <Table
            head={['Documento', '']}
            empty="Sin documentos."
            rows={rows('evidences').map((e) => [
              e.restricted === true ? 'Documento reservado' : str(e.title) || str(e.file_name),
              e.restricted === true ? null : e.external_url ? (
                <ExternalLink href={e.external_url}>Abrir</ExternalLink>
              ) : e.drive_id ? (
                <button className="ghost small" onClick={() => void descargar(e.id, archive.year)}>
                  Descargar
                </button>
              ) : null,
            ])}
          />
        </>
      )}
    </div>
  );
}
