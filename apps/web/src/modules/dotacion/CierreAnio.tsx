/**
 * Cierre del año escolar en los 3 servicios: muestra en qué estado está cada uno, cierra solo lo que falta y dice qué
 * copiar a mano en Apps Script. Se puede cerrar la ventana o recargar la página en cualquier momento y retomarlo.
 */
import { CalendarCheck, RotateCw, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { Service } from '../../lib/api';
import { auditLabel, CLOSE_ORDER, closedIn, closePlan, isDiag, manualSteps, type ClosePlan, type Diag, type Diags, type StepState } from '../../lib/cierre';
import { todayIso } from '../../lib/dates';
import { useApp } from '../../ui/context';
import { Badge, Modal, TextInput } from '../../ui/kit';

const STEP: Record<StepState, { label: string; tone: 'ok' | 'warn' | 'neutral' | 'info' }> = {
  cerrado: { label: 'cerrado', tone: 'ok' },
  pendiente: { label: 'por cerrar', tone: 'neutral' },
  a_medias: { label: 'a medias', tone: 'warn' },
  en_curso: { label: 'cerrándose ahora', tone: 'info' },
};
/** Cada cuánto se pregunta por un cierre que sigue en el servidor aunque la respuesta no llegó. */
const POLL_MS = 10_000;

export function CierreAnio({ diags, checkOne }: { diags: Diags; checkOne: (s: Service) => Promise<Diag | string> }) {
  const { info } = useApp();
  // El año y los servicios quedan fijos mientras la ventana está abierta, aunque el diagnóstico cambie al avanzar.
  const [open, setOpen] = useState<ClosePlan | null>(null);
  const plan = closePlan(diags, todayIso());
  const steps = manualSteps(diags);
  const core = diags.API_CORE;
  const calendar = isDiag(core) && core.calendarYear ? core.calendarYear : Number(todayIso().slice(0, 4));
  const coreYear = isDiag(core) ? core.activeYear : info.activeYear;

  return (
    <>
      <h3 className="m-h3">Cierre de año escolar</h3>
      {!plan ? (
        <p className="m-muted">Consultando el estado del cierre…</p>
      ) : (
        <>
          {plan.started ? (
            <div className="alert warn" role="alert">
              <strong>El cierre de {plan.year} quedó incompleto.</strong> Falta {plan.pending.join(' y ')}. No se perdió nada: presione «Completar cierre de {plan.year}» y se hará solo lo que falta.
            </div>
          ) : (
            <p className="m-p">
              Respalda {plan.year} en Drive, crea los libros de {plan.year + 1}, deja {plan.year} solo para consulta y abre {plan.year + 1}. Si se corta, se retoma donde quedó.
            </p>
          )}
          <div className="m-table-wrap">
            <table className="m-table m-table--dense" aria-label="Estado del cierre por servicio">
              <thead>
                <tr>
                  <th>Servicio</th>
                  <th>Año activo</th>
                  <th>Cierre {plan.year}</th>
                  <th>Bitácora {calendar}</th>
                  <th>Bitácora {calendar + 1}</th>
                </tr>
              </thead>
              <tbody>
                {(['API_CORE', 'API_LIBRO', 'API_MATERIAL'] as Service[]).map((s) => {
                  const d = diags[s];
                  const step = STEP[plan.steps[s]];
                  const [now, next] = [auditLabel(diags, s, calendar), auditLabel(diags, s, calendar + 1)];
                  return (
                    <tr key={s}>
                      <td>
                        <strong>{s}</strong>
                      </td>
                      <td>{isDiag(d) ? d.activeYear : '—'}</td>
                      <td>
                        <Badge tone={step.tone}>{step.label}</Badge>
                      </td>
                      <td>
                        <Badge tone={now.ok ? 'ok' : 'danger'}>{now.text}</Badge>
                      </td>
                      <td>
                        <Badge tone={next.ok ? 'ok' : next.text === 'falta copiarla' ? 'warn' : 'neutral'}>{next.text}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {plan.problems.length ? (
            <div className="alert error">
              <strong>Antes de cerrar el año:</strong>
              <ul>
                {plan.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
      {steps.length ? <ManualSteps steps={steps} /> : null}
      {plan && !plan.problems.length ? (
        <>
          <button className="m-btn m-btn--danger m-btn--sm" disabled={!plan.canClose} onClick={() => setOpen(plan)}>
            {plan.started ? `Completar cierre de ${plan.year}` : `Cerrar año ${plan.year}`}
          </button>
          {!plan.canClose ? <p className="m-muted">Disponible desde diciembre de {plan.year}.</p> : null}
        </>
      ) : null}
      {coreYear !== info.activeYear ? (
        <div className="alert warn">
          Esta ventana todavía trabaja con {info.activeYear}.{' '}
          <button className="link" onClick={() => window.location.reload()}>
            Recargar en {coreYear}
          </button>
        </div>
      ) : null}
      {open ? <CloseYear plan={open} diags={diags} checkOne={checkOne} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function ManualSteps({ steps }: { steps: ReturnType<typeof manualSteps> }) {
  return (
    <div className="alert warn" data-testid="pasos-manuales">
      <strong>
        <TriangleAlert size={15} aria-hidden="true" /> Falta configurar en Apps Script
      </strong>
      <ol>
        {steps.map((s) => (
          <li key={`${s.service}-${s.property}`}>
            En <strong>{s.service}</strong>, agregue la propiedad <code>{s.property}</code> con {s.property === 'ACTIVE_YEAR' ? <>el valor <code>{s.value}</code></> : s.value}.{' '}
            {s.urgent ? 'Hágalo ahora.' : 'Tiene que estar antes del 1 de enero.'}
          </li>
        ))}
      </ol>
      <p className="m-muted">Con la cuenta institucional: abra el proyecto en Apps Script → Configuración del proyecto → Propiedades del script → Editar. Al terminar, vuelva aquí y presione «Revisar de nuevo». No hay que publicar nada.</p>
    </div>
  );
}

type Run = { state: 'espera' | 'corre' | 'listo' | 'falla'; text: string };

function CloseYear({ plan, diags, checkOne, onClose }: { plan: ClosePlan; diags: Diags; checkOne: (s: Service) => Promise<Diag | string>; onClose: () => void }) {
  const { call } = useApp();
  const { year } = plan;
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [runs, setRuns] = useState<Record<string, Run>>(() =>
    Object.fromEntries(CLOSE_ORDER.map((s) => [s, plan.pending.includes(s) ? { state: 'espera', text: 'por cerrar' } : { state: 'listo', text: `ya cerrado (activo ${year + 1})` }])),
  );
  const expected = `CERRAR ${year}`;
  const failed = CLOSE_ORDER.some((s) => runs[s]!.state === 'falla');
  const done = CLOSE_ORDER.every((s) => runs[s]!.state === 'listo');
  const set = (s: Service, r: Run) => setRuns((x) => ({ ...x, [s]: r }));

  /** Tras un error, el servidor puede haber terminado igual o seguir trabajando (el navegador espera 1 minuto; Apps Script, 6). */
  const verify = async (s: Service): Promise<boolean> => {
    for (;;) {
      const d = await checkOne(s);
      if (!isDiag(d)) return false;
      if (closedIn(d, year)) return true;
      if (!d.closing) return false;
      set(s, { state: 'corre', text: 'sigue cerrándose en el servidor; puede tardar unos minutos…' });
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  };

  const go = async () => {
    setBusy(true);
    for (const s of CLOSE_ORDER) {
      if (runs[s]!.state === 'listo') continue;
      set(s, { state: 'corre', text: 'cerrando…' });
      try {
        await call(s, 'admin.closeYear', { year, confirm });
      } catch (err) {
        if (!(await verify(s))) {
          set(s, { state: 'falla', text: (err as Error).message });
          setBusy(false);
          return;
        }
      }
      await checkOne(s);
      set(s, { state: 'listo', text: `cerrado (activo ${year + 1})` });
    }
    setBusy(false);
  };

  return (
    <Modal title={plan.started ? `Completar cierre de ${year}` : `Cerrar año ${year}`} onClose={busy ? () => {} : onClose}>
      <div className="form">
        <p>
          {year} quedará solo para consulta y la plataforma pasará a {year + 1} para todos. No se deshace desde la plataforma. Pida que nadie esté registrando mientras dura (unos minutos).
        </p>
        <ul className="plain" aria-label="Avance del cierre">
          {CLOSE_ORDER.map((s) => {
            const r = runs[s]!;
            return (
              <li key={s}>
                <strong>{s}</strong> <Badge tone={r.state === 'listo' ? 'ok' : r.state === 'falla' ? 'danger' : r.state === 'corre' ? 'info' : 'neutral'}>{r.state === 'falla' ? 'falló' : r.state === 'corre' ? 'en curso' : r.state === 'listo' ? 'listo' : 'en espera'}</Badge> {r.text}
              </li>
            );
          })}
        </ul>
        {failed ? (
          <div className="alert error" role="alert">
            El cierre se detuvo, pero lo ya hecho quedó guardado. Corrija lo que indica el mensaje y presione «Reanudar»: se hará solo lo que falta. También puede cerrar esta ventana y seguir más tarde.
          </div>
        ) : null}
        {done ? (
          <>
            <div className="alert ok" role="status">
              <strong>Cierre completo.</strong> {year} quedó solo para consulta y {year + 1} está abierto.
            </div>
            {manualSteps(diags).length ? <ManualSteps steps={manualSteps(diags)} /> : null}
            <p>Recargue la plataforma para trabajar en {year + 1}. Quienes la tengan abierta también deben recargarla. Después haga el paso de curso.</p>
            <div className="row end">
              <button onClick={() => window.location.reload()}>
                <CalendarCheck size={16} aria-hidden="true" /> Recargar la plataforma
              </button>
            </div>
          </>
        ) : (
          <>
            <TextInput label={`Escriba «${expected}» para confirmar`} value={confirm} onChange={setConfirm} />
            <div className="row end">
              <button className="ghost" onClick={onClose} disabled={busy}>
                {failed ? 'Seguir más tarde' : 'Cancelar'}
              </button>
              <button className="danger" disabled={busy || confirm !== expected} onClick={() => void go()}>
                {failed ? (
                  <>
                    <RotateCw size={16} aria-hidden="true" /> Reanudar
                  </>
                ) : (
                  'Cerrar año'
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
