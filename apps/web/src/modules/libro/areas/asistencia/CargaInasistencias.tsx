/** Carga de inasistencias por mes desde Excel. Autónomo y sin props: también lo muestra el área Cargas masivas. */
import { Carga } from './Carga';

export default function CargaInasistencias() {
  return <Carga tipo="inasistencias" />;
}
