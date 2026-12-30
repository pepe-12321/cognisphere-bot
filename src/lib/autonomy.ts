import type { AutonomyLevel, ToolKind } from '../types';

export const AUTONOMY_LEVELS: readonly AutonomyLevel[] = ['supervised', 'assisted', 'autonomous'];

export const AUTONOMY_META: Record<
  AutonomyLevel,
  { label: string; short: string; description: string; maxRounds: number }
> = {
  supervised: {
    label: 'Supervisado',
    short: 'Pide permiso',
    description:
      'Cada escritura, comando, memoria y plan de OpenCode espera tu aprobación explícita.',
    maxRounds: 4,
  },
  assisted: {
    label: 'Asistido',
    short: 'Lecturas automáticas',
    description:
      'El bot lee archivos, busca, consulta Git y guarda memoria por su cuenta. Escrituras, comandos y OpenCode siguen pidiendo aprobación.',
    maxRounds: 8,
  },
  autonomous: {
    label: 'Autónomo',
    short: 'Ejecuta de principio a fin',
    description:
      'El bot planifica y ejecuta herramientas de tu proyecto (leer, escribir, comandos, memoria y OpenCode) sin pausas. Los servidores MCP externos mantienen su propia política.',
    maxRounds: 12,
  },
};

export function normalizeAutonomy(value: unknown): AutonomyLevel {
  return value === 'assisted' || value === 'autonomous' ? value : 'supervised';
}

const READ_ONLY_TOOLS = new Set(['list_files', 'read_file', 'search_text', 'git_status']);
const LOCAL_EXECUTION_TOOLS = new Set(['write_file', 'run_command', 'opencode_task']);

export type AutoApprovalSource = 'local' | 'external' | 'memory' | 'opencode' | 'question';

/**
 * Decide si una acción que normalmente pide aprobación puede ejecutarse sola
 * según el nivel de autonomía del bot. Las preguntas (ask_person) nunca se
 * autoaprueban: son comunicación con la persona, no una herramienta.
 */
export function shouldAutoApprove(params: {
  autonomy: AutonomyLevel | undefined;
  source: AutoApprovalSource;
  toolName?: string;
  kind?: ToolKind;
}): boolean {
  const level = normalizeAutonomy(params.autonomy);
  if (level === 'supervised') return false;
  const { source, toolName, kind } = params;
  if (source === 'question') return false;
  if (source === 'external') return false;
  if (source === 'memory') return level === 'autonomous';
  if (source === 'opencode') return level === 'autonomous';
  if (source === 'local') {
    if (!toolName) return false;
    if (READ_ONLY_TOOLS.has(toolName)) return true;
    if (level === 'assisted') {
      // En asistido también se permiten lecturas identificadas por su kind.
      return kind === 'read_file' || kind === 'search' || kind === 'git';
    }
    return LOCAL_EXECUTION_TOOLS.has(toolName) || kind === 'write_file' || kind === 'run_command';
  }
  return false;
}

export function maxToolRoundsFor(autonomy: AutonomyLevel | undefined): number {
  return AUTONOMY_META[normalizeAutonomy(autonomy)].maxRounds;
}

export function autonomyPrompt(autonomy: AutonomyLevel | undefined): string {
  const level = normalizeAutonomy(autonomy);
  if (level === 'supervised') return '';
  return [
    `Nivel de autonomía de este bot: ${AUTONOMY_META[level].label}.`,
    'Actúa de forma resolutiva: planifica brevemente, usa las herramientas disponibles para completar la tarea de principio a fin, verifica el resultado y corrige errores antes de responder.',
    level === 'assisted'
      ? 'Puedes leer, buscar, consultar Git y guardar memoria sin pedir permiso. Para escribir archivos, ejecutar comandos o delegar en OpenCode explica primero el objetivo y espera la aprobación.'
      : 'Puedes leer, escribir archivos del proyecto, ejecutar comandos, guardar memoria y delegar en OpenCode sin pausas. Aun así, detente y pregunta solo si falta un dato imposible de inferir o si una acción puede causar daño fuera del proyecto.',
    'No termines con instrucciones para que el usuario haga el trabajo que puedes hacer tú con tus herramientas.',
  ].join('\n');
}
