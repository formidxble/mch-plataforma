/** Atención rápida y lista de atenciones con filtros. */
import { useState } from 'react';
import { addDays, formatDate } from '../../../../lib/dates';
import { esAccidente, ESTADO_SEGURO, estadoSeguro, grupoMotivo, horaDe, intervencionDe } from '../../../../lib/libroEnfermeria';
import { areasDe, coincideEstudiante, nombreLista, opAnular, puedeEditarEvento, TIPO } from '../../../../lib/libroRegistro';
import type { Rec } from '../../../../lib/sync';
import { personName, str, useApp } from '../../../../ui/context';
import { Badge, Card, Modal, Select, Table, TextInput } from '../../ui';
import { cursoDe, type DatosEnf } from './comun';
import { FormAtencion } from './FormAtencion';

export const EstadoSeguroBadge = ({ e, d }: { e: Rec; d: DatosEnf }) => {
  const x = ESTADO_SEGURO[estadoSeguro(e, d.evidencias)];
  return <Badge tone={x.tone}>{x.label}</Badge>;
};

export function Atenciones({ d }: { d: DatosEnf }) {
  const { user } = useApp();
  const area = areasDe(user, TIPO.enfermeria)[0] ?? '';
  const [f, setF] = useState({ q: '', curso: '', motivo: '', dias: '30' });
  const [ver, setVer] = useState('');
  const [max, setMax] = useState(50);
  const desde = f.dias === 'hoy' ? d.today : f.dias ? addDays(d.today, -Number(f.dias)) : '';
  const visibles = d.eventos.filter((e) => e.restricted !== true);
  const lista = visibles.filter((e) => str(e.date) >= desde && (!f.curso || e.course_id === f.curso) && (!f.motivo || grupoMotivo(e) === f.motivo) && (!f.q.trim() || coincideEstudiante(d.student.get(str(e.student_id)) ?? ({ id: '', rev: 0 } as Rec), f.q)));
  const hoy = visibles.filter((e) => e.date === d.today).length;
  const mes = visibles.filter((e) => str(e.date).startsWith(d.today.slice(0, 7)));
  const reservados = d.eventos.length - visibles.length;
  const elegido = visibles.find((e) => e.id === ver);
  return (
    <>
      <div className="stats asis-stats">
        <div className="stat">
          <strong>{hoy}</strong>
          <span>Atenciones hoy</span>
        </div>
        <div className="stat">
          <strong>{mes.length}</strong>
          <span>Este mes</span>
        </div>
        <div className="stat">
          <strong>{mes.filter(esAccidente).length}</strong>
          <span>Accidentes este mes</span>
        </div>
        <div className="stat">
          <strong>{visibles.filter((e) => esAccidente(e) && estadoSeguro(e, d.evidencias) === 'firma_pendiente').length}</strong>
          <span>Declaraciones firmadas pendientes</span>
        </div>
      </div>
      {area ? (
        <Card title="Registrar atención">
          <FormAtencion d={d} area={area} />
        </Card>
      ) : null}
      <Card title={`Atenciones (${lista.length})`}>
        <div className="row wrap filters">
          <TextInput label="Estudiante" type="search" value={f.q} onChange={(q) => setF((x) => ({ ...x, q }))} />
          <Select label="Periodo" value={f.dias} onChange={(dias) => setF((x) => ({ ...x, dias }))} options={[{ value: 'hoy', label: 'Hoy' }, { value: '7', label: 'Últimos 7 días' }, { value: '30', label: 'Últimos 30 días' }, { value: '', label: 'Todo el año' }]} />
          <Select label="Curso" value={f.curso} onChange={(curso) => setF((x) => ({ ...x, curso }))} placeholder="Todos" options={d.cursos.map((c) => ({ value: c.id, label: str(c.name) }))} />
          <Select label="Motivo" value={f.motivo} onChange={(motivo) => setF((x) => ({ ...x, motivo }))} placeholder="Todos" options={[...new Set(visibles.map(grupoMotivo))].sort().map((m) => ({ value: m, label: m }))} />
        </div>
        <Table
          empty="Sin atenciones con estos filtros."
          head={['Fecha', 'Estudiante', 'Motivo', 'Seguro escolar', '']}
          rows={lista.slice(0, max).map((e) => [
            <span className="asis-nowrap">
              {formatDate(e.date)} <span className="muted small">{horaDe(e)}</span>
            </span>,
            <span>
              {nombreLista(d.student.get(str(e.student_id))) || 'Estudiante'}
              <span className="muted small block">{cursoDe(d, e)}</span>
            </span>,
            str((e.details as Record<string, unknown> | undefined)?.motivo) || str(e.summary),
            esAccidente(e) ? <EstadoSeguroBadge e={e} d={d} /> : '',
            <button type="button" className="lib-btn sm" onClick={() => setVer(e.id)}>
              Ver
            </button>,
          ])}
        />
        {lista.length > max ? (
          <button type="button" className="lib-btn" onClick={() => setMax((n) => n + 100)}>
            Ver más
          </button>
        ) : null}
        {reservados ? <p className="muted small">Hay {reservados} registros reservados de otras áreas que no se muestran aquí.</p> : null}
      </Card>
      {elegido ? <DetalleAtencion d={d} e={elegido} onClose={() => setVer('')} /> : null}
    </>
  );
}

export function DetalleAtencion({ d, e, onClose }: { d: DatosEnf; e: Rec; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const [modo, setModo] = useState<'ver' | 'editar' | 'anular'>('ver');
  const [motivo, setMotivo] = useState('');
  const det = (e.details ?? {}) as Record<string, unknown>;
  const edita = puedeEditarEvento(user, e);
  const anular = async () => {
    const ok = await run(async () => (await sync.mutate([opAnular(e, motivo, user.id, Date.now())]), true), 'Registro anulado.');
    if (ok) onClose();
  };
  return (
    <Modal title={esAccidente(e) ? 'Accidente escolar' : 'Atención de enfermería'} onClose={onClose} wide>
      {modo === 'editar' ? (
        <FormAtencion d={d} area={str(e.area)} prev={e} onListo={() => setModo('ver')} />
      ) : (
        <div className="form">
          <p>
            <strong>{nombreLista(d.student.get(str(e.student_id)))}</strong> <span className="muted">{cursoDe(d, e)}</span>
          </p>
          <dl className="enf-datos">
            {(
              [
                ['Fecha', `${formatDate(e.date)} ${horaDe(e)}`],
                ['Motivo', str(det.motivo)],
                ['Atención realizada', intervencionDe(e)],
                ['Después de la atención', str(det.destino)],
                ['Aviso al apoderado', str(det.aviso_apoderado)],
                ['Lugar del accidente', str(det.lugar_accidente)],
                ['Circunstancias', str(det.circunstancias)],
                ['Registra', personName(d.users.get(str(e.author_id)))],
              ] as const
            )
              .filter(([, v]) => v.trim())
              .map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
          </dl>
          {esAccidente(e) ? (
            <p className="row wrap">
              <EstadoSeguroBadge e={e} d={d} /> <a href={`#/libro/enfermeria/seguro/${encodeURIComponent(e.id)}`}>Declaración del seguro escolar</a>
            </p>
          ) : null}
          {modo === 'anular' ? <TextInput label="Motivo de la anulación" value={motivo} onChange={setMotivo} /> : null}
          {edita ? (
            <div className="row end">
              {modo === 'anular' ? (
                <>
                  <button type="button" className="lib-btn" onClick={() => setModo('ver')}>
                    Volver
                  </button>
                  <button type="button" className="danger" disabled={motivo.trim().length < 5} onClick={() => void anular()}>
                    Anular registro
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="lib-btn" onClick={() => setModo('anular')}>
                    Anular
                  </button>
                  <button type="button" className="lib-primary" onClick={() => setModo('editar')}>
                    Editar
                  </button>
                </>
              )}
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
