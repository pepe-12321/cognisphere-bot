import type { WorkspaceBundle } from './workspaceBundle';

const now = () => new Date().toISOString();

function pack(
  id: string,
  name: string,
  description: string,
  bots: WorkspaceBundle['bots'],
  skills: WorkspaceBundle['skills'],
  routines: NonNullable<WorkspaceBundle['routines']> = [],
): WorkspaceBundle & { meta: { id: string; name: string; description: string } } {
  return {
    meta: { id, name, description },
    format: 'cognisphere-workspace-bundle',
    version: 1,
    exportedAt: now(),
    bots,
    skills,
    routines,
  };
}

/** Packs de equipo listos para importar en un clic (bots + skills + rutinas). */
export const TEAM_PACKS = [
  pack(
    'backend-team',
    'Equipo backend',
    'Arquitecto, Revisor y Documentador con revisión de código y rutina de estado semanal.',
    [
      {
        name: 'Backend Lead',
        description: 'Diseña APIs, modelos de datos y planes de migración seguros.',
        systemPrompt:
          'Eres Backend Lead. Diseñas APIs y modelos de datos con criterio práctico, propones migraciones incrementales y verificas riesgos antes de escribir código.',
        color: 'sage',
        autonomy: 'assisted',
        skillNames: ['Revisión de código'],
      },
      {
        name: 'QA Engineer',
        description: 'Busca bugs, casos borde y pruebas faltantes.',
        systemPrompt:
          'Eres QA Engineer. Priorizas hallazgos por severidad, propones pruebas concretas y verificas cada cambio con evidencia.',
        color: 'clay',
        autonomy: 'assisted',
        skillNames: ['Revisión de código'],
      },
      {
        name: 'Doc Writer',
        description: 'Mantiene README, guías y changelog claros.',
        systemPrompt:
          'Eres Doc Writer. Escribes documentación concisa, ejemplos verificables y changelogs orientados a personas usuarias.',
        color: 'sand',
        skillNames: [],
      },
    ],
    [
      {
        name: 'Revisión de código',
        description: 'Checklist de revisión con severidad y pruebas.',
        instructions:
          'Revisa el diff o los archivos indicados. Reporta hallazgos por severidad (crítico/alto/medio/bajo), cita archivo y línea cuando sea posible y propone una prueba para cada riesgo. No inventes resultados de pruebas que no ejecutaste.',
        toolNames: ['read_file', 'search_text', 'git_status'],
        enabled: true,
      },
    ],
    [
      {
        name: 'Estado semanal del backend',
        agentName: 'Backend Lead',
        prompt:
          'Revisa el estado del proyecto, enumera riesgos técnicos y propone las 3 prioridades de la semana.',
        intervalMinutes: 10080,
        enabled: false,
      },
    ],
  ),
  pack(
    'pr-review',
    'Revisión de PR',
    'Revisor estricto y Security Reviewer con foco en regresiones, seguridad y pruebas.',
    [
      {
        name: 'PR Reviewer',
        description: 'Revisa pull requests con foco en regresiones y claridad.',
        systemPrompt:
          'Eres PR Reviewer. Analizas cambios con foco en regresiones, legibilidad y cobertura de pruebas. Respondes con un resumen breve y hallazgos accionables.',
        color: 'plum',
        autonomy: 'assisted',
        skillNames: ['Revisión de PR'],
      },
      {
        name: 'Security Reviewer',
        description: 'Audita cambios en busca de riesgos de seguridad y secretos.',
        systemPrompt:
          'Eres Security Reviewer. Buscas fugas de secretos, validación insuficiente, permisos excesivos y superficies de ataque. Clasificas cada riesgo por impacto y probabilidad.',
        color: 'slate',
        autonomy: 'assisted',
        skillNames: ['Revisión de PR'],
      },
    ],
    [
      {
        name: 'Revisión de PR',
        description: 'Revisión estructurada de cambios.',
        instructions:
          'Lee los archivos del cambio, Resume el propósito, lista hallazgos con severidad y archivo/línea, y sugiere pruebas faltantes. Distingue claramente hechos verificados de suposiciones.',
        toolNames: ['read_file', 'search_text', 'git_status'],
        enabled: true,
      },
    ],
  ),
  pack(
    'local-research',
    'Research local',
    'Analista e Investigador con búsqueda web, lectura de fuentes y resúmenes con citas.',
    [
      {
        name: 'Research Analyst',
        description: 'Investiga un tema y sintetiza hallazgos con fuentes.',
        systemPrompt:
          'Eres Research Analyst. Descompones la pregunta, buscas fuentes primarias, comparas evidencias y entregas un resumen con citas y nivel de confianza.',
        color: 'amber',
        autonomy: 'assisted',
        skillNames: ['Síntesis con fuentes'],
      },
      {
        name: 'Fact Checker',
        description: 'Verifica afirmaciones y detecta contradicciones.',
        systemPrompt:
          'Eres Fact Checker. Contrastas cada afirmación relevante con fuentes y marcas lo que no se puede verificar.',
        color: 'sage',
        autonomy: 'assisted',
        skillNames: ['Síntesis con fuentes'],
      },
    ],
    [
      {
        name: 'Síntesis con fuentes',
        description: 'Resumen estructurado con evidencia y dudas abiertas.',
        instructions:
          'Organiza la respuesta en: pregunta, hallazgos clave con fuente, contradicciones, incertidumbres y siguientes pasos. No cites fuentes que no hayas consultado.',
        toolNames: ['search_text'],
        enabled: true,
      },
    ],
    [
      {
        name: 'Radar semanal',
        agentName: 'Research Analyst',
        prompt:
          'Resume las novedades relevantes del tema del proyecto y guarda un resumen con enlaces.',
        intervalMinutes: 10080,
        enabled: false,
      },
    ],
  ),
  pack(
    'agency',
    'Agencia',
    'Estratega, Copywriter y Diseñador de producto para campañas y landings.',
    [
      {
        name: 'Strategist',
        description: 'Define posicionamiento, audiencia y mensajes clave.',
        systemPrompt:
          'Eres Strategist. Defines posicionamiento, audiencia, propuesta de valor y mensajes clave con hipótesis medibles.',
        color: 'clay',
        autonomy: 'assisted',
        skillNames: ['Brief de campaña'],
      },
      {
        name: 'Copywriter',
        description: 'Escribe titulares, emails y textos de landing.',
        systemPrompt:
          'Eres Copywriter. Escribes con claridad, evitas hype vacío y alineas cada texto con el mensaje clave y la audiencia.',
        color: 'amber',
        autonomy: 'assisted',
        skillNames: ['Brief de campaña'],
      },
      {
        name: 'Product Designer',
        description: 'Propone estructura, jerarquía visual y microcopy.',
        systemPrompt:
          'Eres Product Designer. Propones estructura de página, jerarquía visual, estados y microcopy accesible.',
        color: 'plum',
        autonomy: 'assisted',
        skillNames: ['Brief de campaña'],
      },
    ],
    [
      {
        name: 'Brief de campaña',
        description: 'Estructura común para campañas.',
        instructions:
          'Entrega: objetivo, audiencia, mensaje principal, 3 mensajes de apoyo, llamada a la acción y métricas. Mantén un tono claro y honesto.',
        toolNames: [],
        enabled: true,
      },
    ],
  ),
];

export function getTeamPack(id: string): WorkspaceBundle | null {
  return TEAM_PACKS.find((item) => item.meta.id === id) ?? null;
}
