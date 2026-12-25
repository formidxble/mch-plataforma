/**
 * Resultados DIA (Diagnóstico Integral de Aprendizajes): por desarrollar, igual que en la plataforma anterior.
 * La plataforma aún no guarda resultados DIA; la pantalla deja su estructura y lo explica.
 */
import { BookOpen, Calculator, ChartNoAxesColumn, HeartHandshake, Info } from 'lucide-react';
import { MtHead } from './bancoComun';

const AREAS = [
  { icon: BookOpen, title: 'Lectura', text: 'Ejes de localizar, interpretar y relacionar, y reflexionar por nivel y etapa de evaluación.' },
  { icon: Calculator, title: 'Matemática', text: 'Desempeño por ejes temáticos y OA priorizados vinculados directamente al Banco Docente.' },
  { icon: HeartHandshake, title: 'Socioemocional', text: 'Resultados agregados de aprendizaje socioemocional y bienestar escolar (0 PII).' },
  { icon: ChartNoAxesColumn, title: 'Diagnóstico → Cierre', text: 'Comparación longitudinal entre las tres aplicaciones anuales para apoyar decisiones UTP.' },
];

export function ResultadosDia() {
  return (
    <section className="mt-page" aria-label="Resultados DIA">
      <MtHead title="Resultados DIA" badge={<span className="mt-badge warn big">Por desarrollar</span>} subtitle="Diagnóstico Integral de Aprendizajes — Agencia de Calidad de la Educación." />
      <div className="mt-infobox">
        <Info size={16} aria-hidden="true" />
        <span>Esta sección está reservada para consolidar los resultados DIA (Diagnóstico, Monitoreo Intermedio y Cierre). Según la Agencia de Calidad, estos datos orientan la planificación pedagógica y no deben usarse para calificar estudiantes ni comparar cursos.</span>
      </div>
      <div className="mt-dia-grid">
        {AREAS.map(({ icon: Icon, title, text }) => (
          <div key={title} className="mt-panel mt-dia-card">
            <h2>
              <Icon size={16} aria-hidden="true" /> {title}
            </h2>
            <p>{text}</p>
          </div>
        ))}
      </div>
      <p className="mt-muted small">Aún no hay resultados DIA cargados en la plataforma.</p>
    </section>
  );
}
