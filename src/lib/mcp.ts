import type { ToolKind } from '../types';
import { makeOpenCodeRequestId, runOpenCode } from './opencode';
import { invokeTauri, isTauri } from './tauri';

/**
 * MCP local integrado en el código de Cognisphere.
 *
 * Todas las herramientas se ejecutan contra la carpeta vinculada por el
 * usuario mediante comandos Rust que confinan las rutas al proyecto. Las
 * acciones de escritura/comando requieren aprobación explícita en la UI.
 */

export interface ProjectFolder {
  path: string;
  name: string;
}

export type McpToolName =
  | 'list_files'
  | 'read_file'
  | 'write_file'
  | 'search_text'
  | 'run_command'
  | 'git_status'
  | 'opencode_task';

export interface McpToolSpec {
  name: McpToolName;
  label: string;
  kind: ToolKind;
  description: string;
  requiresApproval: boolean;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
}

export const MCP_TOOLS: readonly McpToolSpec[] = [
  {
    name: 'list_files',
    label: 'Listar archivos',
    kind: 'search',
    description:
      'Lista archivos y carpetas del proyecto local vinculado (sin node_modules, .git, target, dist…).',
    requiresApproval: false,
    parameters: {
      type: 'object',
      properties: {
        depth: {
          type: 'integer',
          description: 'Profundidad máxima de recorrido (1-6, por defecto 3).',
        },
      },
      required: [],
    },
  },
  {
    name: 'read_file',
    label: 'Leer archivo',
    kind: 'read_file',
    description: 'Lee el contenido de un archivo de texto dentro del proyecto vinculado.',
    requiresApproval: false,
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Ruta relativa al proyecto, por ejemplo src/App.tsx.',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'search_text',
    label: 'Buscar texto',
    kind: 'search',
    description: 'Busca texto (sin distinguir mayúsculas) en los archivos de texto del proyecto.',
    requiresApproval: false,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Texto a buscar (1-200 caracteres).' },
        max: { type: 'integer', description: 'Número máximo de coincidencias (1-50).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'write_file',
    label: 'Escribir archivo',
    kind: 'write_file',
    description:
      'Crea o sobrescribe un archivo dentro del proyecto vinculado. Requiere aprobación del usuario.',
    requiresApproval: true,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Ruta relativa del archivo a escribir.' },
        content: { type: 'string', description: 'Contenido completo del archivo (máx. 512 KB).' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'run_command',
    label: 'Ejecutar comando',
    kind: 'run_command',
    description:
      'Ejecuta un comando de shell en la carpeta del proyecto (30 s máximo). Requiere aprobación del usuario.',
    requiresApproval: true,
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'Comando a ejecutar en la raíz del proyecto, por ejemplo npm test.',
        },
      },
      required: ['command'],
    },
  },
  {
    name: 'git_status',
    label: 'Estado de Git',
    kind: 'git',
    description: 'Devuelve git status --short --branch del proyecto vinculado.',
    requiresApproval: false,
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'opencode_task',
    label: 'OpenCode · programar',
    kind: 'opencode',
    description:
      'Delega una tarea de programación en OpenCode (CLI local) sobre la carpeta vinculada. OpenCode puede leer/escribir archivos, ejecutar comandos y usar sus propios servidores MCP y los compartidos desde Cognisphere. Requiere aprobación del usuario.',
    requiresApproval: true,
    parameters: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description:
            'Tarea completa y autónoma para que OpenCode la resuelva en el proyecto (objetivo, archivos relevantes, criterios de verificación).',
        },
      },
      required: ['prompt'],
    },
  },
];

export function getMcpTool(name: string): McpToolSpec | undefined {
  return MCP_TOOLS.find((tool) => tool.name === name);
}

export function isMcpToolName(name: string): name is McpToolName {
  return MCP_TOOLS.some((tool) => tool.name === name);
}

export function openAiToolDefinitions(projectName?: string): Array<{
  type: 'function';
  function: { name: McpToolName; description: string; parameters: McpToolSpec['parameters'] };
}> {
  const suffix = projectName ? ` Proyecto vinculado: ${projectName}.` : '';
  return MCP_TOOLS.map((tool) => ({
    type: 'function' as const,
    function: {
      name: tool.name,
      description: `${tool.description}${suffix}`,
      parameters: tool.parameters,
    },
  }));
}

export async function pickProjectFolder(): Promise<ProjectFolder | null> {
  if (!isTauri()) return null;
  const result = await invokeTauri<ProjectFolder | null>('pick_project_folder');
  return result ?? null;
}

export async function validateProjectFolder(path: string): Promise<ProjectFolder> {
  const clean = path.trim();
  if (!clean) throw new Error('Introduce o elige una carpeta.');
  if (!isTauri()) {
    return {
      path: clean,
      name: clean.split(/[\\/]/).filter(Boolean).pop() || 'Proyecto',
    };
  }
  return invokeTauri<ProjectFolder>('validate_project_folder', { path: clean });
}

interface CommandResult {
  command: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
}

interface ProjectFile {
  path: string;
  content: string;
  truncated: boolean;
  size: number;
}

interface SearchHit {
  path: string;
  line: number;
  text: string;
}

/** Lee el contenido actual de un archivo del proyecto sin lanzar error si no existe. */
export async function readProjectFileText(
  projectRoot: string,
  path: string,
): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    const file = await invokeTauri<ProjectFile>('project_read_file', {
      root: projectRoot,
      path,
    });
    return file.content;
  } catch {
    return null;
  }
}

function requireString(args: Record<string, unknown>, key: string, maxLength = 4096): string {
  const value = args[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Falta el parámetro obligatorio «${key}».`);
  }
  if (value.length > maxLength) {
    throw new Error(`El parámetro «${key}» excede el tamaño permitido.`);
  }
  return value;
}

function optionalNumber(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Math.trunc(Number(value));
  }
  return undefined;
}

/** Ejecuta una herramienta MCP local y devuelve el resultado textual para el modelo. */
export interface OpenCodeTaskToolEvent {
  id: string;
  tool: string;
  title?: string | null;
  status: string;
  input?: unknown;
  output?: string | null;
}

export async function executeMcpTool(
  name: McpToolName,
  rawArgs: Record<string, unknown>,
  projectRoot: string,
  options: {
    opencodeModel?: string | null;
    userId?: string | null;
    shareMcp?: boolean;
    onOpenCodeTool?: (tool: OpenCodeTaskToolEvent) => void;
  } = {},
): Promise<string> {
  if (!isTauri()) {
    throw new Error('Las herramientas MCP locales solo están disponibles en la app de escritorio.');
  }
  switch (name) {
    case 'list_files': {
      const depth = optionalNumber(rawArgs, 'depth');
      const files = await invokeTauri<string[]>('project_list_files', {
        root: projectRoot,
        depth: depth ?? null,
      });
      return files.length > 0 ? files.join('\n') : '(el proyecto no tiene archivos visibles)';
    }
    case 'read_file': {
      const path = requireString(rawArgs, 'path', 512);
      const file = await invokeTauri<ProjectFile>('project_read_file', {
        root: projectRoot,
        path,
      });
      return `Archivo ${file.path} (${file.size} bytes${file.truncated ? ' · lectura truncada' : ''}):\n\n${file.content}`;
    }
    case 'search_text': {
      const query = requireString(rawArgs, 'query', 200);
      const max = optionalNumber(rawArgs, 'max');
      const hits = await invokeTauri<SearchHit[]>('project_search_text', {
        root: projectRoot,
        query,
        max: max ?? null,
      });
      if (hits.length === 0) return `Sin coincidencias para «${query}».`;
      return hits.map((hit) => `${hit.path}:${hit.line}: ${hit.text}`).join('\n');
    }
    case 'write_file': {
      const path = requireString(rawArgs, 'path', 512);
      const content = rawArgs.content;
      if (typeof content !== 'string') {
        throw new Error('Falta el parámetro obligatorio «content».');
      }
      const result = await invokeTauri<{ path: string; bytes: number }>('project_write_file', {
        root: projectRoot,
        path,
        content,
      });
      return `Archivo escrito: ${result.path} (${result.bytes} bytes).`;
    }
    case 'run_command': {
      const command = requireString(rawArgs, 'command', 2000);
      const result = await invokeTauri<CommandResult>('project_run_command', {
        root: projectRoot,
        command,
      });
      const parts = [
        `Comando: ${result.command}`,
        `Código de salida: ${result.exitCode}`,
      ];
      if (result.stdout.trim()) parts.push(`STDOUT:\n${result.stdout.trimEnd()}`);
      if (result.stderr.trim()) parts.push(`STDERR:\n${result.stderr.trimEnd()}`);
      if (result.truncated) parts.push('(salida truncada)');
      return parts.join('\n\n');
    }
    case 'git_status': {
      const output = await invokeTauri<string>('project_git_status', { root: projectRoot });
      return output || '(árbol de trabajo limpio)';
    }
    case 'opencode_task': {
      const prompt = requireString(rawArgs, 'prompt', 24000);
      const outcome = await runOpenCode(
        {
          projectRoot,
          prompt,
          requestId: makeOpenCodeRequestId(),
          model: options.opencodeModel ?? null,
          userId: options.userId ?? null,
          shareMcp: options.shareMcp === true,
        },
        { onTool: options.onOpenCodeTool },
      );
      if (!outcome.ok) {
        throw new Error(outcome.error || 'OpenCode no pudo completar la tarea.');
      }
      const toolSummary = outcome.tools.length
        ? `\n\nAcciones de OpenCode:\n${outcome.tools
            .map((tool) => `- ${tool.title || tool.tool} (${tool.status})`)
            .join('\n')}`
        : '';
      return `${outcome.text.trim() || 'OpenCode completó la tarea.'}${toolSummary}`;
    }
    default:
      throw new Error(`Herramienta MCP no soportada: ${String(name)}`);
  }
}
