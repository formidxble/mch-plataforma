/** Funcionarios desde una planilla: corrige correo, nombre y cargo, y crea accesos. Nunca cambia el perfil de quien ya existe. */
import { useMemo, useState } from 'react';
import { ROLES } from '../../../../../../../backends/shared/rbac';
import { campoUsuario, leerFuncionarios, opsFuncionarios, type Funcionario } from '../../../../lib/libroCargas';
import { PERFIL } from '../../../../lib/libroRegistro';
import type { HojaLeida } from '../../../../lib/libroPlanillas';
import { newId } from '../../../../lib/sync';
import { personName, str, useApp } from '../../../../ui/context';
import { Entrada, guardarLotes, Pagina, useNucleo } from './comun';

/** Administración no se entrega desde una planilla: se asigna en Usuarios y permisos. */
const PERFILES = ROLES.filter((r) => r !== 'admin');

export function Funcionarios() {
  const { info, sync, toast } = useApp();
  const n = useNucleo();
  const [hojas, setHojas] = useState<HojaLeida[] | null>(null);
  const [edit, setEdit] = useState<Record<string, Partial<Pick<Funcionario, 'role' | 'nombres' | 'apellidos'>>>>({});
  const [fuera, setFuera] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const dominio = info.allowedDomain ?? '';
  const lista = useMemo(() => (hojas ? leerFuncionarios(hojas, n.users, dominio).map((f) => ({ ...f, ...edit[f.key] })) : []), [hojas, n.users, dominio, edit]);
  const cambian = lista.filter((f) => f.u && !f.problema && f.cambios.length);
  const nuevos = lista.filter((f) => !f.u && !f.problema);
  const conProblema = lista.filter((f) => f.problema);
  const va = (f: Funcionario) => !fuera.includes(f.key) && !f.problema && (f.u ? f.cambios.length > 0 : !!f.role && !!f.nombres);
  const elegidos = lista.filter(va);
  const alternar = (k: string) => setFuera(fuera.includes(k) ? fuera.filter((x) => x !== k) : [...fuera, k]);
  const poner = (k: string, patch: (typeof edit)[string]) => setEdit({ ...edit, [k]: { ...edit[k], ...patch } });
  const leer = (h: HojaLeida[]) => {
    if (!leerFuncionarios(h, n.users, dominio).length) return 'No se encontraron funcionarios. La planilla debe tener títulos con el nombre y el correo.';
    setEdit({});
    setFuera([]);
    setHojas(h);
  };
  const aplicar = async () => {
    setBusy(true);
    const g = await guardarLotes(sync, opsFuncionarios(elegidos, newId), toast);
    setBusy(false);
    if (!g?.completo) return;
    toast(`${elegidos.length} ${elegidos.length === 1 ? 'funcionario actualizado' : 'funcionarios actualizados'}.`, 'ok');
    setHojas(null);
  };
  return (
    <Pagina titulo="Funcionarios" sub="Correos, nombres, cargos y accesos nuevos." nucleo={n}>
      {!hojas ? (
        <Entrada ayuda={`Planilla con el nombre y el correo institucional${dominio ? ` (@${dominio})` : ''}. Puede incluir cargo y estamento. Si el nombre viene en una sola columna, se leen primero los apellidos.`} onLeer={leer} listo={!n.loading || n.users.length > 0} />
      ) : (
        <>
          <div className="lib-card car-resumen">
            <span>
              <b>{nuevos.length}</b> nuevos · <b>{cambian.length}</b> con cambios · <b>{lista.length - nuevos.length - cambian.length - conProblema.length}</b> iguales
            </span>
            <button className="lib-btn sm" onClick={() => setHojas(null)}>
              Elegir otro archivo
            </button>
          </div>
          {nuevos.length ? (
            <section className="lib-card" aria-label="Accesos nuevos">
              <h2 className="lib-ch">Accesos nuevos ({nuevos.length})</h2>
              <p className="muted small">Elija el perfil de cada persona: define lo que puede ver. Los cursos de docentes y PIE se asignan después en Usuarios y permisos.</p>
              <ul className="car-lista">
                {nuevos.map((f) => (
                  <li key={f.key}>
                    <div className="car-func">
                      <input type="checkbox" aria-label={`Crear ${f.nombres} ${f.apellidos}`} checked={!fuera.includes(f.key)} onChange={() => alternar(f.key)} />
                      <input aria-label={`Nombres de ${f.email}`} value={f.nombres} onChange={(e) => poner(f.key, { nombres: e.target.value })} />
                      <input aria-label={`Apellidos de ${f.email}`} value={f.apellidos} onChange={(e) => poner(f.key, { apellidos: e.target.value })} />
                      <select aria-label={`Perfil de ${f.email}`} value={f.role} onChange={(e) => poner(f.key, { role: e.target.value })}>
                        <option value="">Elija el perfil</option>
                        {PERFILES.map((r) => (
                          <option key={r} value={r}>
                            {r === 'directivo_utp' ? 'Directivo o UTP' : (PERFIL[r] ?? r)}
                          </option>
                        ))}
                      </select>
                      <small>{[f.email, f.cargo].filter(Boolean).join(' · ')}</small>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {cambian.length ? (
            <section className="lib-card" aria-label="Con cambios">
              <h2 className="lib-ch">Con cambios ({cambian.length})</h2>
              <ul className="car-lista">
                {cambian.map((f) => (
                  <li key={f.key}>
                    <label>
                      <input type="checkbox" checked={!fuera.includes(f.key)} onChange={() => alternar(f.key)} />
                      <span>
                        <b>{personName(f.u)}</b> {f.u!.status !== 'active' ? <span className="reg-tag warn">Inactivo: seguirá sin acceso</span> : null}
                        {f.cambios.map((k) => (
                          <small key={k.ruta}>
                            {campoUsuario(k.ruta)}: <s>{k.antes || 'vacío'}</s> → {k.despues}
                          </small>
                        ))}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {conProblema.length ? (
            <section className="lib-card" aria-label="No se aplican">
              <h2 className="lib-ch">No se aplican ({conProblema.length})</h2>
              <ul className="car-lista">
                {conProblema.map((f) => (
                  <li key={f.key}>
                    <span>
                      <b>{str(`${f.nombres} ${f.apellidos}`).trim() || f.email}</b>
                      <small>{f.problema}</small>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className="res-pie row end">
            <button className="lib-primary" disabled={busy || !elegidos.length} onClick={() => void aplicar()}>
              {busy ? 'Aplicando…' : `Aplicar a ${elegidos.length} ${elegidos.length === 1 ? 'persona' : 'personas'}`}
            </button>
          </div>
        </>
      )}
    </Pagina>
  );
}
