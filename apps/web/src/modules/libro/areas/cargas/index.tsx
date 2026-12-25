/** Cargas masivas (`/libro/cargas[/<carga>]`): el catálogo de todas las cargas y las que se hacen aquí mismo. */
import { Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../../../../ui/context';
import { Empty, Page } from '../../../../ui/kit';
import '../../libro.css';
import '../resultados/resultados.css';
import './cargas.css';
import { CARGAS, TENGO, type Carga } from './catalogo';
import { Exportar } from './Exportar';
import { Funcionarios } from './Funcionarios';
import { Matricula } from './Matricula';
import { Nomina } from './Nomina';
import { Notas } from './Notas';
import { SinCurso } from './SinCurso';

const PANTALLAS: Record<string, () => React.ReactNode> = { nomina: () => <Nomina />, matricula: () => <Matricula />, notas: () => <Notas />, funcionarios: () => <Funcionarios />, 'sin-curso': () => <SinCurso />, exportar: () => <Exportar /> };

export default function Area({ path }: { path: string }) {
  const { user } = useApp();
  const id = path.split('/')[3] ?? '';
  const carga = CARGAS.find((c) => c.id === id);
  const pantalla = PANTALLAS[id];
  if (!carga || !pantalla) return <Catalogo />;
  if (!carga.puede(user))
    return (
      <Page title={carga.titulo}>
        <Empty>Esta carga la hace: {carga.quien}.</Empty>
      </Page>
    );
  return <>{pantalla()}</>;
}

function Catalogo() {
  const { user } = useApp();
  const [tengo, setTengo] = useState('');
  useEffect(() => {
    if (tengo) document.getElementById(`carga-${tengo}`)?.scrollIntoView({ block: 'center' });
  }, [tengo]);
  const grupos = [...new Set(CARGAS.map((c) => c.grupo))];
  return (
    <Page title="Cargas masivas" subtitle="Todas muestran lo que cambiaría antes de guardar.">
      <div className="lib-card car-tengo">
        <label className="reg-fld">
          <span>Tengo este archivo</span>
          <select value={tengo} onChange={(e) => setTengo(e.target.value)}>
            <option value="">Elija el archivo y le mostramos dónde va</option>
            {TENGO.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {grupos.map((g) => (
        <section key={g} className="car-seccion" aria-label={g}>
          <h2 className="lib-ch">{g}</h2>
          <div className="car-grid">
            {CARGAS.filter((c) => c.grupo === g).map((c) => (
              <Tarjeta key={c.id} c={c} puede={c.puede(user)} elegida={c.id === tengo} />
            ))}
          </div>
        </section>
      ))}
    </Page>
  );
}

function Tarjeta({ c, puede, elegida }: { c: Carga; puede: boolean; elegida: boolean }) {
  return (
    <article id={`carga-${c.id}`} className={`lib-card car-tarjeta${elegida ? ' elegida' : ''}`} aria-label={c.titulo}>
      <h3>{c.titulo}</h3>
      <p>{c.sirve}</p>
      <dl>
        <dt>Archivo</dt>
        <dd>{c.archivo}</dd>
        <dt>Queda en</dt>
        <dd>{c.queda}</dd>
        <dt>La hace</dt>
        <dd>{c.quien}</dd>
      </dl>
      {puede ? (
        <a className="lib-btn" href={`#${c.ruta}`}>
          {c.boton}
        </a>
      ) : (
        <span className="muted small">
          <Lock size={14} aria-hidden="true" /> Su perfil no hace esta carga
        </span>
      )}
    </article>
  );
}
