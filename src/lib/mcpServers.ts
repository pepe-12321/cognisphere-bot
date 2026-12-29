import { invokeTauri, isTauri } from './tauri';

export type McpTransport = 'stdio' | 'http';
export type McpApprovalPolicy = 'always' | 'writes' | 'never';

export interface McpServerPublic {
  id: string;
  name: string;
  presetId: string;
  transport: McpTransport;
  command?: string | null;
  args: string[];
  url?: string | null;
  envKeys: string[];
  headerKeys: string[];
  hasSecrets: boolean;
  enabled: boolean;
  approvalPolicy: McpApprovalPolicy;
  createdAt: string;
}

export interface McpServerInput {
  id?: string;
  name: string;
  presetId?: string;
  transport: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  enabled?: boolean;
  approvalPolicy?: McpApprovalPolicy;
}

export interface McpToolInfo {
  name: string;
  title?: string | null;
  description?: string | null;
  inputSchema: Record<string, unknown>;
  readOnlyHint: boolean;
  destructiveHint: boolean;
}

export interface McpRemoteTool extends McpToolInfo {
  serverId: string;
  serverName: string;
  approvalPolicy: McpApprovalPolicy;
}

export interface McpToolsBundle {
  tools: McpRemoteTool[];
  errors: Array<{ serverId: string; serverName: string; error: string }>;
}

export interface McpCallResult {
  isError: boolean;
  text: string;
}

export interface McpSecretSpec {
  kind: 'header' | 'env';
  name: string;
  prefix?: string;
}

export interface McpServerPreset {
  id: string;
  name: string;
  description: string;
  transport: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  approvalPolicy: McpApprovalPolicy;
  secret?: McpSecretSpec;
  secretLabel?: string;
  secretOptional?: boolean;
}

export const MCP_PRESETS: readonly McpServerPreset[] = [
  {
    id: 'playwright',
    name: 'Playwright MCP',
    description:
      'Navegador controlado por el agente: abrir páginas, clics, formularios, capturas y verificación visual/E2E. Se ejecuta en headless con npx.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@playwright/mcp@latest', '--headless'],
    approvalPolicy: 'writes',
  },
  {
    id: 'github',
    name: 'GitHub MCP',
    description:
      'Servidor remoto oficial de GitHub: repositorios, issues, pull requests, búsqueda de código y Actions. Requiere un PAT con permisos acordes.',
    transport: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    approvalPolicy: 'writes',
    secret: { kind: 'header', name: 'Authorization', prefix: 'Bearer ' },
    secretLabel: 'GitHub Personal Access Token',
  },
  {
    id: 'context7',
    name: 'Context7 MCP',
    description:
      'Documentación actualizada y ejemplos de librerías/frameworks directamente desde Context7. La API key es opcional pero recomendada.',
    transport: 'http',
    url: 'https://mcp.context7.com/mcp',
    approvalPolicy: 'writes',
    secret: { kind: 'header', name: 'Authorization', prefix: 'Bearer ' },
    secretLabel: 'Context7 API key',
    secretOptional: true,
  },
  {
    id: 'fetch',
    name: 'Fetch MCP',
    description:
      'Descarga URLs y convierte páginas HTML a texto legible para investigar documentación o errores. Usa uvx mcp-server-fetch.',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-fetch'],
    approvalPolicy: 'writes',
  },
  {
    id: 'memory',
    name: 'Memory MCP',
    description:
      'Memoria persistente en grafo de conocimiento (entidades, relaciones y observaciones) para que los agentes recuerden contexto entre sesiones. Servidor oficial de MCP vía npx.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-memory'],
    approvalPolicy: 'writes',
  },
  {
    id: 'sequential-thinking',
    name: 'Sequential Thinking MCP',
    description:
      'Razonamiento estructurado paso a paso con revisión y ramificación de hipótesis. Servidor oficial de MCP vía npx; no modifica archivos ni sistemas.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-sequential-thinking'],
    approvalPolicy: 'never',
  },
  {
    id: 'custom',
    name: 'Servidor MCP personalizado',
    description:
      'Cualquier servidor MCP por stdio (comando + argumentos + entorno) o Streamable HTTP (URL + cabeceras).',
    transport: 'stdio',
    approvalPolicy: 'writes',
  },
];

export const APPROVAL_POLICY_LABELS: Record<McpApprovalPolicy, string> = {
  writes: 'Lectura auto · escritura pide aprobación',
  always: 'Pedir aprobación siempre',
  never: 'Autoaprobar todo',
};

export function getMcpPreset(id: string | undefined): McpServerPreset {
  return MCP_PRESETS.find((preset) => preset.id === id) ?? MCP_PRESETS[MCP_PRESETS.length - 1];
}

function normalizePolicy(value: unknown): McpApprovalPolicy {
  return value === 'always' || value === 'never' ? value : 'writes';
}

// ── Persistencia (Tauri keychain/archivo cifrado; localStorage en navegador dev) ──

const BROWSER_PREFIX = 'cognisphere.mcp.servers.';

function browserRead(userId: string): McpServerPublic[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${BROWSER_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed as McpServerPublic[];
  } catch {
    return [];
  }
}

function browserWrite(userId: string, servers: McpServerPublic[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${BROWSER_PREFIX}${userId}`, JSON.stringify(servers));
  } catch {
    /* almacenamiento no disponible */
  }
}

export async function loadMcpServers(userId: string): Promise<McpServerPublic[]> {
  if (!userId) return [];
  if (!isTauri()) return browserRead(userId);
  return invokeTauri<McpServerPublic[]>('mcp_list_servers', { userId });
}

export async function saveMcpServer(
  userId: string,
  input: McpServerInput,
): Promise<McpServerPublic> {
  if (!isTauri()) {
    const servers = browserRead(userId);
    const existing = input.id ? servers.find((server) => server.id === input.id) : undefined;
    const id = existing?.id ?? `mcp_dev_${Date.now().toString(36)}`;
    const envKeys = Object.keys(input.env ?? {});
    const headerKeys = Object.keys(input.headers ?? {});
    const nextEnvKeys = input.env !== undefined ? envKeys : existing?.envKeys ?? [];
    const nextHeaderKeys = input.headers !== undefined ? headerKeys : existing?.headerKeys ?? [];
    const record: McpServerPublic = {
      id,
      name: input.name.trim(),
      presetId: input.presetId ?? 'custom',
      transport: input.transport,
      command: input.command ?? null,
      args: input.args ?? [],
      url: input.url ?? null,
      envKeys: nextEnvKeys,
      headerKeys: nextHeaderKeys,
      hasSecrets: Boolean(nextEnvKeys.length || nextHeaderKeys.length),
      enabled: input.enabled ?? existing?.enabled ?? true,
      approvalPolicy: normalizePolicy(input.approvalPolicy ?? existing?.approvalPolicy),
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    if (!record.name || record.name.length < 2) {
      throw new Error('El nombre del servidor MCP debe tener al menos 2 caracteres.');
    }
    const next = existing
      ? servers.map((server) => (server.id === id ? record : server))
      : [...servers, record];
    browserWrite(userId, next);
    return record;
  }
  return invokeTauri<McpServerPublic>('mcp_save_server', { userId, server: input });
}

export async function deleteMcpServer(userId: string, serverId: string): Promise<void> {
  if (!isTauri()) {
    browserWrite(
      userId,
      browserRead(userId).filter((server) => server.id !== serverId),
    );
    return;
  }
  await invokeTauri<void>('mcp_delete_server', { userId, serverId });
}

export async function listMcpServerTools(
  userId: string,
  serverId: string,
): Promise<McpToolInfo[]> {
  if (!isTauri()) {
    throw new Error('Los servidores MCP solo se ejecutan en la app de escritorio.');
  }
  return invokeTauri<McpToolInfo[]>('mcp_server_tools', { userId, serverId });
}

export async function listAllMcpTools(userId: string): Promise<McpToolsBundle> {
  if (!isTauri() || !userId) return { tools: [], errors: [] };
  try {
    return await invokeTauri<McpToolsBundle>('mcp_list_all_tools', { userId });
  } catch (error) {
    return {
      tools: [],
      errors: [
        {
          serverId: 'all',
          serverName: 'MCP',
          error: error instanceof Error ? error.message : 'No se pudieron cargar los MCP.',
        },
      ],
    };
  }
}

export async function callMcpTool(
  userId: string,
  serverId: string,
  tool: string,
  args: Record<string, unknown>,
): Promise<McpCallResult> {
  if (!isTauri()) {
    throw new Error('Los servidores MCP solo se ejecutan en la app de escritorio.');
  }
  return invokeTauri<McpCallResult>('mcp_call_tool', {
    userId,
    serverId,
    tool,
    arguments: args,
  });
}

export function parseKeyValueText(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const index = line.indexOf('=');
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim();
    if (!key) continue;
    result[key] = value;
  }
  return result;
}

/** Parsea argumentos separados por espacios respetando comillas simples/dobles y escapes. */
export function parseArgsText(text: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let hasToken = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote) {
      if (char === quote) {
        quote = null;
        continue;
      }
      if (char === '\\' && quote === '"' && index + 1 < text.length) {
        current += text[index + 1];
        index += 1;
        continue;
      }
      current += char;
      hasToken = true;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      hasToken = true;
      continue;
    }
    if (char === '\\' && index + 1 < text.length) {
      current += text[index + 1];
      index += 1;
      hasToken = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (hasToken) {
        args.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += char;
    hasToken = true;
  }
  if (hasToken) args.push(current);
  return args;
}

export function mcpToolRequiresApproval(tool: McpRemoteTool): boolean {
  if (tool.approvalPolicy === 'never') return false;
  if (tool.approvalPolicy === 'always') return true;
  return !tool.readOnlyHint;
}

export function mcpWireToolName(serverId: string, toolName: string): string {
  const shortId = serverId.replace(/^mcp_/, '').slice(-6);
  const safeTool = toolName.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `mcp__${shortId}__${safeTool}`.slice(0, 64);
}

export function mcpToolKind(toolName: string): 'read_file' | 'write_file' | 'run_command' | 'search' | 'git' | 'generic' {
  const name = toolName.toLowerCase();
  if (/(bash|shell|exec|command|terminal|run_)/.test(name)) return 'run_command';
  if (/(write|edit|create|update|delete|remove|patch|push|merge|comment|post|put)/.test(name)) {
    return 'write_file';
  }
  if (/(read|get|list|search|find|query|fetch|documentation|resolve)/.test(name)) return 'search';
  if (name.includes('git')) return 'git';
  return 'generic';
}
