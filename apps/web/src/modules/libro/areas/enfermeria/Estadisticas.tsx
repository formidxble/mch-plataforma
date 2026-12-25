/** Estadísticas de enfermería por colegio, ciclo, nivel y curso, con informe imprimible y Excel. */
import { Download, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDate } from '../../../../lib/dates';
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import { cifra, enAlcance, esAccidente, estadisticas, ESTADO_SEGURO, estadoSeguro, filasEstadisticas, grupoMotivo, horaDe, intervencionDe, MINIMO_PERSONAS, nivelDe, periodos, protegidas, type AlcanceTipo, type Fila } from '../../../../lib/libroEnfermeria';
import { MESES_NOMBRE } from '../../../../lib/libroAsistencia';
import { nombreLista } from '../../../../lib/libroRegistro';
import { buildXlsx } from '../../../../lib/xlsx';
import { str, useApp } from '../../../../ui/context';
import { Card, Empty, Select, Table } from '../../ui';
import { Barras, Columnas } from '../asistencia/Grafico';
import { cursoDe, type DatosEnf } from './comun';

const SERIE = [{ id: 'n', label: 'Atenciones', color: '#3b6ea5' }];

export function Estadisticas({ d }: { d: DatosEnf }) {
  const { user } = useApp();
  const [tipo, setTipo] = useState<AlcanceTipo>('colegio');
  const [valor, setValor] = useState('');
  const [per, setPer] = useState('anio');
  const pers = periodos(d.year);
  // Sin acceso a los registros de salud solo se ve el año y el total del colegio: combinar filtros permitiría deducir casos.
  const p = d.salud ? pers.find((x) => x.value === per)! : pers[0]!;
  const completo = user.courses.includes('*') || user.role === 'admin';
  const nombreTodo = completo ? 'Todo el colegio' : 'Mis cursos';
  const opciones = tipo === 'ciclo' ? [...new Set(d.cursos.map((c) => str(c.ciclo)).filter(Boolean))].map((v) => ({ value: v, label: v })) : tipo === 'nivel' ? [...new Set(d.cursos.map(nivelDe))].map((v) => ({ value: v, label: v })) : d.cursos.map((c) => ({ value: c.id, label: str(c.name) }));
  const elegido = tipo === 'colegio' ? '' : opciones.some((o) => o.value === valor) ? valor : (opciones[0]?.value ?? '');
  const eventos = useMemo(() => d.eventos.filter((e) => str(e.date) >= p.from && str(e.date) <= p.to && enAlcance(e, d.salud ? tipo : 'colegio', elegido, d.course)), [d.eventos, d.course, d.salud, p.from, p.to, tipo, elegido]);
  const x = useMemo(() => {
    const y = estadisticas(eventos, d.cursos);
    return d.salud ? y : protegidas(y);
  }, [eventos, d.cursos, d.salud]);
  const alcance = tipo === 'colegio' || !d.salud ? nombreTodo : (opciones.find((o) => o.value === elegido)?.label ?? '');
  const titulo = `Enfermería · ${alcance} · ${p.label}`;
  const reiterados = useMemo(() => {
    if (!d.salud) return [];
    const m = new Map<string, number>();
    for (const e of eventos) m.set(str(e.student_id), (m.get(str(e.student_id)) ?? 0) + 1);
    return [...m].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]);
  }, [eventos, d.salud]);
  const excel = () => {
    if (!x) return;
    const hojas = filasEstadisticas(titulo, x);
    if (d.salud)
      hojas.push({
        name: 'Atenciones',
        rows: [
          ['Fecha', 'Hora', 'Estudiante', 'Curso', 'Motivo', 'Grupo', 'Atención realizada', 'Seguro escolar'],
          ...eventos.filter((e) => e.restricted !== true).map((e) => [formatDate(e.date), horaDe(e), nombreLista(d.student.get(str(e.student_id))), cursoDe(d, e), str((e.details as Record<string, unknown> | undefined)?.motivo), grupoMotivo(e), intervencionDe(e), esAccidente(e) ? ESTADO_SEGURO[estadoSeguro(e, d.evidencias)].label : '']),
        ],
      });
    downloadBytes(`enfermeria-${p.value}-${d.year}.xlsx`, buildXlsx(hojas), XLSX_MIME);
  };
  const barras = (l: Fila[]) => l.map((f) => ({ label: f.label, n: f.n, oculto: !!f.oculta }));
  return (
    <div className="enf-informe">
      <div className="row wrap filters">
        {d.salud ? (
          <>
            <Select label="Ver" value={tipo} onChange={(v) => (setTipo(v as AlcanceTipo), setValor(''))} options={[{ value: 'colegio', label: nombreTodo }, { value: 'ciclo', label: 'Un ciclo' }, { value: 'nivel', label: 'Un nivel' }, { value: 'curso', label: 'Un curso' }]} />
            {tipo !== 'colegio' ? <Select label={tipo === 'ciclo' ? 'Ciclo' : tipo === 'nivel' ? 'Nivel' : 'Curso'} value={elegido} onChange={setValor} options={opciones} /> : null}
            <Select label="Periodo" value={per} onChange={setPer} options={pers.map(({ value, label }) => ({ value, label }))} />
          </>
        ) : null}
        <button type="button" className="lib-btn" onClick={excel} disabled={!x?.total}>
          <Download size={16} aria-hidden="true" /> Excel
        </button>
        <button type="button" className="lib-btn" onClick={() => window.print()} disabled={!x?.total}>
          <Printer size={16} aria-hidden="true" /> Imprimir informe
        </button>
      </div>
      <h2 className="asis-titulo">{titulo}</h2>
      {!d.salud ? <p className="muted small">Para resguardar la salud de cada estudiante, los grupos con menos de {MINIMO_PERSONAS} personas aparecen como «pocos casos».</p> : null}
      {!x ? <Empty>Hay menos de {MINIMO_PERSONAS} estudiantes atendidos: no se muestra el detalle.</Empty> : null}
      {x && !x.total ? <Empty>Sin atenciones en este periodo.</Empty> : null}
      {x?.total ? (
        <>
          <div className="stats asis-stats">
            {(
              [
                [x.total, 'Atenciones'],
                [x.personas, 'Estudiantes atendidos'],
                [x.accidentes, 'Accidentes escolares'],
                [x.seguros, 'Seguro escolar activado'],
              ] as const
            ).map(([n, l]) => (
              <div className="stat" key={l}>
                <strong className={n < 0 ? 'enf-pocos' : ''}>{cifra(n)}</strong>
                <span>{l}</span>
              </div>
            ))}
          </div>
          <Card>
            <Columnas
              titulo="Atenciones por mes"
              series={SERIE}
              unidad="atenciones"
              puntos={(p.value.length === 2 && p.value !== 's1' && p.value !== 's2' ? [p.value] : MESES_NOMBRE.slice(2).map((_, i) => String(i + 3).padStart(2, '0'))).map((m) => {
                const f = x.meses.find((y) => y.id === `${d.year}-${m}`);
                const nombre = MESES_NOMBRE[Number(m) - 1]!;
                return { label: nombre.slice(0, 3), titulo: nombre, valores: { n: f?.n ?? 0 }, oculto: !!f?.oculta };
              })}
            />
          </Card>
          <div className="lib-grid2 enf-dos">
            <Card>
              <Barras titulo="Motivos de consulta" filas={barras(x.motivos)} unidad="atenciones" />
            </Card>
            <Card>
              <Barras titulo="Hora de la atención" filas={barras(x.horas)} unidad="atenciones" />
              {x.sinHora ? <p className="muted small">{x.sinHora} atenciones no tienen hora registrada.</p> : null}
            </Card>
          </div>
          {tipo === 'colegio' ? <Grupos titulo="Por ciclo" col="Ciclo" l={x.ciclos} /> : null}
          {tipo !== 'curso' && tipo !== 'nivel' ? <Grupos titulo="Por nivel" col="Nivel" l={x.niveles} /> : null}
          {tipo !== 'curso' ? <Grupos titulo="Por curso" col="Curso" l={x.cursos} /> : null}
          {reiterados.length ? (
            <Card title="Estudiantes con 3 o más atenciones">
              <Table head={['Estudiante', 'Curso', 'Atenciones']} rows={reiterados.slice(0, 40).map(([id, n]) => [nombreLista(d.student.get(id)) || 'Estudiante', str(d.course.get(str(d.student.get(id)?.course_id))?.name), n])} />
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Grupos({ titulo, col, l }: { titulo: string; col: string; l: Fila[] }) {
  return (
    <Card title={titulo}>
      <Table head={[col, 'Atenciones', 'Estudiantes', 'Seguro activado']} rows={l.map((f) => (f.oculta ? [f.label, <span className="muted">Pocos casos</span>, '', ''] : [f.label, f.n, f.personas, f.seguro ? cifra(f.seguro) : '']))} />
    </Card>
  );
}
