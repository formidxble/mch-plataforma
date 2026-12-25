/** Ocupación de espacios: qué curso usa cada sala o recinto, por día y bloque, según los horarios por curso. */
import { LayoutGrid } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DIAS_CORTOS } from '../../lib/horarioDocente';
import { ocupacion, resumenEspacios } from '../../lib/horariosCurso';
import { roomTypeLabel } from '../../lib/mantenimiento';
import { Status } from '../../ui/kit';
import { WeekGrid } from './cargaParts';
import { Chip, MantPage, PanelTitle } from './parts';
import { useStaffing } from './useStaffing';

export function Ocupacion() {
  const s = useStaffing();
  const { plan, units, sessions, codes } = s;
  const [pick, setPick] = useState('');
  const filas = useMemo(() => resumenEspacios({ plan, units, sessions, codes }), [plan, units, sessions, codes]);
  const fila = filas.find((f) => f.espacio.id === pick) ?? filas[0];
  const items = useMemo(() => (fila ? ocupacion(fila.espacio.id, { plan, units, sessions, codes }) : []), [fila, plan, units, sessions, codes]);
  return (
    <MantPage title="Ocupación de espacios" lede="Qué curso está en cada sala y recinto, bloque por bloque y por sede. Sirve para detectar salas compartidas entre jornadas.">
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      {fila ? (
        <section className="m-panel" aria-label={`Ocupación de ${fila.espacio.nombre}`}>
          <div className="m-toolbar m-toolbar--between">
            <div className="m-oc-sel">
              <select className="m-input m-picker__sel" aria-label="Espacio" value={fila.espacio.id} onChange={(e) => setPick(e.target.value)}>
                {filas.map((f) => (
                  <option key={f.espacio.id} value={f.espacio.id}>
                    {f.espacio.nombre} · {f.sede} ({roomTypeLabel(f.espacio.tipo)})
                  </option>
                ))}
              </select>
            </div>
            <div className="m-hc-chips">
              <Chip>{fila.sede}</Chip>
              <Chip>Capacidad: {fila.espacio.capacidad} curso(s) a la vez</Chip>
              <Chip>Uso: {fila.total} h pedagógicas por semana</Chip>
            </div>
          </div>
          <div className="m-scroll">
            <WeekGrid items={items} />
          </div>
        </section>
      ) : null}
      <section className="m-panel">
        <PanelTitle icon={<LayoutGrid size={18} aria-hidden="true" />}>Resumen de espacios</PanelTitle>
        <div className="m-table-wrap">
          <table className="m-table">
            <thead>
              <tr>
                <th>Espacio</th>
                <th>Sede</th>
                <th>Tipo</th>
                <th>Cursos que la tienen como sala</th>
                {DIAS_CORTOS.map((d) => (
                  <th key={d}>{d}</th>
                ))}
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.espacio.id}>
                  <td>
                    <button
                      className="m-link"
                      onClick={() => {
                        setPick(f.espacio.id);
                        window.scrollTo({ top: 0 });
                      }}
                    >
                      {f.espacio.nombre}
                    </button>
                  </td>
                  <td>{f.sede}</td>
                  <td>{roomTypeLabel(f.espacio.tipo)}</td>
                  <td>{f.cursos.join(', ') || '—'}</td>
                  {f.porDia.map((n, i) => (
                    <td key={i}>{n || ''}</td>
                  ))}
                  <td>
                    <strong>{f.total || ''}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </MantPage>
  );
}
