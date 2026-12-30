import type { ToolCall, ToolKind } from '../types';

export interface ToolGroup {
  id: string;
  kind: ToolKind;
  singular: string;
  plural: string;
  count: number;
  calls: ToolCall[];
}

export interface ToolActivitySummary {
  total: number;
  running: number;
  failed: number;
  pending: number;
  headline: string;
  detail: string;
  groups: ToolGroup[];
}

interface GroupDescriptor {
  key: string;
  order: number;
  singular: string;
  plural: string;
}

const REPO_KINDS = new Set<ToolKind>(['read_file', 'search', 'git']);

function descriptorFor(call: ToolCall): GroupDescriptor {
  switch (call.kind) {
    case 'read_file':
      return { key: 'read_file', order: 1, singular: 'archivo leído', plural: 'archivos leídos' };
    case 'search':
      if (/listar/i.test(call.title)) {
        return {
          key: 'list_files',
          order: 2,
          singular: 'listado de archivos',
          plural: 'listados de archivos',
        };
      }
      return { key: 'search', order: 3, singular: 'búsqueda', plural: 'búsquedas' };
    case 'git':
      return { key: 'git', order: 4, singular: 'consulta de Git', plural: 'consultas de Git' };
    case 'write_file':
      return {
        key: 'write_file',
        order: 5,
        singular: 'archivo modificado',
        plural: 'archivos modificados',
      };
    case 'run_command':
      return {
        key: 'run_command',
        order: 6,
        singular: 'comando ejecutado',
        plural: 'comandos ejecutados',
      };
    case 'opencode':
      return {
        key: 'opencode',
        order: 7,
        singular: 'tarea de OpenCode',
        plural: 'tareas de OpenCode',
      };
    case 'agent':
      return {
        key: 'agent',
        order: 8,
        singular: 'delegación a bot',
        plural: 'delegaciones a bots',
      };
    case 'group':
      return { key: 'group', order: 9, singular: 'mensaje al grupo', plural: 'mensajes al grupo' };
    case 'memory':
      return {
        key: 'memory',
        order: 10,
        singular: 'acción de memoria',
        plural: 'acciones de memoria',
      };
    case 'question':
      return { key: 'question', order: 11, singular: 'pregunta', plural: 'preguntas' };
    default:
      return { key: 'generic', order: 12, singular: 'acción', plural: 'acciones' };
  }
}

/** Agrupa llamadas similares conservando el orden original dentro de cada grupo. */
export function groupToolCalls(calls: ToolCall[]): ToolGroup[] {
  const groups = new Map<string, ToolGroup & { order: number }>();
  for (const call of calls) {
    const descriptor = descriptorFor(call);
    const current = groups.get(descriptor.key);
    if (current) {
      current.count += 1;
      current.calls.push(call);
      continue;
    }
    groups.set(descriptor.key, {
      id: descriptor.key,
      kind: call.kind,
      singular: descriptor.singular,
      plural: descriptor.plural,
      count: 1,
      calls: [call],
      order: descriptor.order,
    });
  }
  return Array.from(groups.values())
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...group }) => group);
}

/** Genera una línea de resumen legible para el panel de herramientas. */
export function summarizeToolCalls(calls: ToolCall[]): ToolActivitySummary {
  const groups = groupToolCalls(calls);
  const total = calls.length;
  const running = calls.filter((call) => call.status === 'running').length;
  const failed = calls.filter((call) => call.status === 'failed').length;
  const pending = calls.filter((call) => call.status === 'pending').length;

  let headline: string;
  if (running > 0) {
    headline = `Ejecutando ${running === 1 ? '1 herramienta' : `${running} herramientas`}…`;
  } else if (total > 0 && calls.every((call) => REPO_KINDS.has(call.kind))) {
    headline = 'Consulté el repositorio';
  } else {
    headline = `Usé ${total} ${total === 1 ? 'herramienta' : 'herramientas'}`;
  }

  const detail = groups
    .map((group) => `${group.count} ${group.count === 1 ? group.singular : group.plural}`)
    .join(' · ');

  return { total, running, failed, pending, headline, detail, groups };
}
