import { invokeTauri, isTauri } from './tauri';

export type McpTransport = 'stdio' | 'http';
export type McpApprovalPolicy = 'always' | 'writes' | 'never';
export type McpPresetStatus = 'available' | 'requires_key' | 'coming_soon';
export type McpPresetCategory =
  | 'Razonamiento y memoria'
  | 'Búsqueda y datos'
  | 'Productividad y código'
  | 'Mensajería'
  | 'Escritorio'
  | 'Personalizado';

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

export interface McpCallImage {
  mimeType: string;
  dataUrl: string;
  alt?: string;
}

export interface McpCallResult {
  isError: boolean;
  text: string;
  images?: McpCallImage[];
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
  category: McpPresetCategory;
  status?: McpPresetStatus;
  transport: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  approvalPolicy: McpApprovalPolicy;
  secret?: McpSecretSpec;
  secretLabel?: string;
  secretOptional?: boolean;
  /** Etiquetas para búsqueda y filtrado en el marketplace. */
  tags?: string[];
  /** Enlace a la documentación o repositorio oficial del servidor. */
  sourceUrl?: string;
  /** Destacado en el marketplace. */
  featured?: boolean;
  /** Variables/credenciales que necesitará el preset cuando esté disponible. */
  plannedFields?: string[];
}

export const MCP_PRESETS: readonly McpServerPreset[] = [
  {
    id: 'playwright',
    name: 'Playwright MCP',
    description:
      'Navegador controlado por el agente: abrir páginas, clics, formularios, capturas y verificación visual/E2E. Se ejecuta en headless con npx.',
    category: 'Productividad y código',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@playwright/mcp@latest', '--headless'],
    approvalPolicy: 'writes',
    tags: ['navegador', 'web', 'capturas', 'e2e'],
    sourceUrl: 'https://github.com/microsoft/playwright-mcp',
    featured: true,
  },
  {
    id: 'github',
    name: 'GitHub MCP',
    description:
      'Servidor remoto oficial de GitHub: repositorios, issues, pull requests, búsqueda de código y Actions. Requiere un PAT con permisos acordes.',
    category: 'Productividad y código',
    transport: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    approvalPolicy: 'writes',
    tags: ['repos', 'pull requests', 'issues', 'git'],
    sourceUrl: 'https://github.com/github/github-mcp-server',
    featured: true,
    secret: { kind: 'header', name: 'Authorization', prefix: 'Bearer ' },
    secretLabel: 'GitHub Personal Access Token',
  },
  {
    id: 'github-issues',
    name: 'GitHub Issues MCP',
    description:
      'Enfoque en issues: listar, crear, etiquetar y comentar incidencias en tus repositorios mediante el servidor remoto de GitHub. Requiere un PAT con permisos de issues.',
    category: 'Productividad y código',
    transport: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    approvalPolicy: 'writes',
    tags: ['issues', 'incidencias', 'git'],
    sourceUrl: 'https://github.com/github/github-mcp-server',
    secret: { kind: 'header', name: 'Authorization', prefix: 'Bearer ' },
    secretLabel: 'GitHub Personal Access Token (issues)',
  },
  {
    id: 'context7',
    name: 'Context7 MCP',
    description:
      'Documentación actualizada y ejemplos de librerías/frameworks directamente desde Context7. La API key es opcional pero recomendada.',
    category: 'Búsqueda y datos',
    transport: 'http',
    url: 'https://mcp.context7.com/mcp',
    approvalPolicy: 'writes',
    tags: ['documentación', 'docs', 'librerías'],
    sourceUrl: 'https://github.com/upstash/context7',
    featured: true,
    secret: { kind: 'header', name: 'Authorization', prefix: 'Bearer ' },
    secretLabel: 'Context7 API key',
    secretOptional: true,
  },
  {
    id: 'fetch',
    name: 'Fetch MCP',
    description:
      'Descarga URLs y convierte páginas HTML a texto legible para investigar documentación o errores. Usa uvx mcp-server-fetch.',
    category: 'Búsqueda y datos',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-fetch'],
    approvalPolicy: 'writes',
    tags: ['web', 'scraping', 'url', 'lectura'],
    sourceUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/fetch',
    featured: true,
  },
  {
    id: 'brave-search',
    name: 'Brave Search MCP',
    description:
      'Búsqueda web y noticias mediante la API de Brave Search. Requiere una API key gratuita o de pago de Brave Search.',
    category: 'Búsqueda y datos',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-brave-search'],
    approvalPolicy: 'writes',
    tags: ['búsqueda', 'web', 'noticias'],
    sourceUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/brave-search',
    featured: true,
    secret: { kind: 'env', name: 'BRAVE_API_KEY' },
    secretLabel: 'Brave Search API Key',
  },
  {
    id: 'memory',
    name: 'Memory MCP',
    description:
      'Memoria persistente en grafo de conocimiento (entidades, relaciones y observaciones) para que los agentes recuerden contexto entre sesiones. Servidor oficial de MCP vía npx.',
    category: 'Razonamiento y memoria',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-memory'],
    approvalPolicy: 'writes',
    tags: ['memoria', 'grafo', 'conocimiento'],
    sourceUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/memory',
    featured: true,
  },
  {
    id: 'sequential-thinking',
    name: 'Sequential Thinking MCP',
    description:
      'Razonamiento estructurado paso a paso con revisión y ramificación de hipótesis. Servidor oficial de MCP vía npx; no modifica archivos ni sistemas.',
    category: 'Razonamiento y memoria',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-sequential-thinking'],
    approvalPolicy: 'never',
    tags: ['razonamiento', 'planificación', 'pasos'],
    sourceUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking',
    featured: true,
  },
  {
    id: 'postgres',
    name: 'Postgres MCP',
    description:
      'Consulta bases de datos PostgreSQL en solo lectura con un servidor MCP local. Próximamente con configuración guiada de cadena de conexión.',
    category: 'Búsqueda y datos',
    status: 'coming_soon',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-postgres'],
    approvalPolicy: 'writes',
    plannedFields: ['DATABASE_URL'],
  },
  {
    id: 'sqlite',
    name: 'SQLite MCP',
    description:
      'Explora y consulta archivos SQLite locales desde el agente. Próximamente con selector de archivo y consultas de solo lectura.',
    category: 'Búsqueda y datos',
    status: 'coming_soon',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-sqlite'],
    approvalPolicy: 'writes',
    plannedFields: ['SQLITE_DB_PATH'],
  },
  {
    id: 'linear',
    name: 'Linear MCP',
    description:
      'Issues, proyectos y ciclos de Linear desde el chat. Próximamente con conexión OAuth nativa.',
    category: 'Productividad y código',
    status: 'coming_soon',
    transport: 'http',
    url: 'https://mcp.linear.app/mcp',
    approvalPolicy: 'writes',
    plannedFields: ['OAuth de Linear'],
  },
  {
    id: 'notion',
    name: 'Notion MCP',
    description:
      'Lee y actualiza páginas y bases de datos de Notion. Próximamente con autorización OAuth integrada.',
    category: 'Productividad y código',
    status: 'coming_soon',
    transport: 'http',
    url: 'https://mcp.notion.com/mcp',
    approvalPolicy: 'writes',
    plannedFields: ['OAuth de Notion'],
  },
  {
    id: 'slack',
    name: 'Slack MCP',
    description:
      'Lee canales y publica mensajes en Slack. Próximamente con configuración guiada de token y equipo.',
    category: 'Mensajería',
    status: 'coming_soon',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-slack'],
    approvalPolicy: 'writes',
    plannedFields: ['SLACK_BOT_TOKEN', 'SLACK_TEAM_ID'],
  },
  {
    id: 'discord',
    name: 'Discord MCP',
    description:
      'Conecta canales de Discord para leer y enviar mensajes. Próximamente con flujo de bot token seguro.',
    category: 'Mensajería',
    status: 'coming_soon',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-discord'],
    approvalPolicy: 'writes',
    plannedFields: ['DISCORD_BOT_TOKEN'],
  },
  {
    id: 'telegram',
    name: 'Telegram MCP',
    description:
      'Puente con bots de Telegram para notificaciones y mensajes. Próximamente con validación de token de BotFather.',
    category: 'Mensajería',
    status: 'coming_soon',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-telegram'],
    approvalPolicy: 'writes',
    plannedFields: ['TELEGRAM_BOT_TOKEN'],
  },
  {
    id: 'computer-use',
    name: 'Computer Use MCP',
    description:
      'Capturas de pantalla y control visual del escritorio vía MCP. Próximamente; la app ya soporta previsualizar imágenes devueltas por servidores MCP.',
    category: 'Escritorio',
    status: 'coming_soon',
    transport: 'http',
    url: '',
    approvalPolicy: 'always',
    plannedFields: ['COMPUTER_USE_MCP_URL', 'Token opcional'],
  },
  {
    id: 'everything',
    name: 'Everything MCP (demo)',
    description:
      'Servidor oficial de demostración de MCP: echo, sumas, tiempo, muestreo y recursos de ejemplo. Ideal para probar el marketplace y las herramientas externas en segundos.',
    category: 'Razonamiento y memoria',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-everything'],
    approvalPolicy: 'never',
    tags: ['demo', 'pruebas', 'oficial'],
    sourceUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/everything',
  },
  {
    id: 'time',
    name: 'Time MCP',
    description:
      'Conversión de zonas horarias y hora actual para que los agentes planifiquen rutinas y recordatorios con contexto temporal.',
    category: 'Razonamiento y memoria',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-time'],
    approvalPolicy: 'never',
    tags: ['hora', 'zonas horarias', 'utilidad'],
    sourceUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/time',
  },
  {
    id: 'stripe',
    name: 'Stripe MCP',
    description:
      'Servidor remoto oficial de Stripe: consulta clientes, pagos, suscripciones y facturas. Requiere una clave restringida (restricted key) con permisos mínimos.',
    category: 'Búsqueda y datos',
    transport: 'http',
    url: 'https://mcp.stripe.com',
    approvalPolicy: 'always',
    secret: { kind: 'header', name: 'Authorization', prefix: 'Bearer ' },
    secretLabel: 'Stripe restricted API key',
    tags: ['pagos', 'facturación', 'finance'],
    sourceUrl: 'https://docs.stripe.com/mcp',
  },
  {
    id: 'huggingface',
    name: 'Hugging Face MCP',
    description:
      'Busca modelos, datasets y Spaces de Hugging Face desde el chat. Requiere un token de lectura de Hugging Face.',
    category: 'Búsqueda y datos',
    transport: 'http',
    url: 'https://huggingface.co/mcp',
    approvalPolicy: 'writes',
    secret: { kind: 'header', name: 'Authorization', prefix: 'Bearer ' },
    secretLabel: 'Hugging Face access token',
    tags: ['modelos', 'datasets', 'ia'],
    sourceUrl: 'https://huggingface.co/docs/hub/en/hf-mcp-server',
  },
  {
    id: 'supabase',
    name: 'Supabase MCP',
    description:
      'Gestiona proyectos, tablas y SQL de Supabase mediante su servidor MCP remoto. Próximamente con conexión OAuth guiada dentro de la app.',
    category: 'Búsqueda y datos',
    status: 'coming_soon',
    transport: 'http',
    url: 'https://mcp.supabase.com/mcp',
    approvalPolicy: 'always',
    tags: ['base de datos', 'sql', 'backend'],
    sourceUrl: 'https://supabase.com/docs/guides/getting-started/mcp',
    plannedFields: ['OAuth de Supabase'],
  },
  {
    id: 'sentry',
    name: 'Sentry MCP',
    description:
      'Investiga errores, issues y trazas de Sentry directamente desde el agente. Próximamente con OAuth nativo.',
    category: 'Productividad y código',
    status: 'coming_soon',
    transport: 'http',
    url: 'https://mcp.sentry.dev/mcp',
    approvalPolicy: 'writes',
    tags: ['errores', 'observabilidad', 'monitorización'],
    sourceUrl: 'https://docs.sentry.io/product/sentry-mcp/',
    plannedFields: ['OAuth de Sentry'],
  },
  {
    id: 'mongodb',
    name: 'MongoDB MCP',
    description:
      'Consulta colecciones y esquemas de MongoDB. Próximamente con cadena de conexión guiada y modo solo lectura.',
    category: 'Búsqueda y datos',
    status: 'coming_soon',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'mongodb-mcp-server'],
    approvalPolicy: 'writes',
    tags: ['base de datos', 'nosql'],
    plannedFields: ['MONGODB_URI'],
  },
  {
    id: 'custom',
    name: 'Servidor MCP personalizado',
    description:
      'Cualquier servidor MCP por stdio (comando + argumentos + entorno) o Streamable HTTP (URL + cabeceras).',
    category: 'Personalizado',
    transport: 'stdio',
    approvalPolicy: 'writes',
  },
];

export const MCP_CATEGORY_ORDER: McpPresetCategory[] = [
  'Razonamiento y memoria',
  'Búsqueda y datos',
  'Productividad y código',
  'Mensajería',
  'Escritorio',
  'Personalizado',
];

export const MCP_PRESET_STATUS_LABELS: Record<McpPresetStatus, string> = {
  available: 'Disponible',
  requires_key: 'Requiere API Key',
  coming_soon: 'Próximamente',
};

export function getMcpPresetStatus(preset: McpServerPreset): McpPresetStatus {
  if (preset.status) return preset.status;
  if (preset.secret && !preset.secretOptional) return 'requires_key';
  return 'available';
}

export const APPROVAL_POLICY_LABELS: Record<McpApprovalPolicy, string> = {
  writes: 'Lectura auto · escritura pide aprobación',
  always: 'Pedir aprobación siempre',
  never: 'Autoaprobar todo',
};


export interface McpMarketplaceQuery {
  query?: string;
  category?: McpPresetCategory | 'Todas';
  installedPresetIds?: string[];
}

export function presetPermissions(preset: McpServerPreset): string[] {
  if (preset.status === 'coming_soon') return ['Disponible próximamente'];
  const permissions: string[] = [];
  if (preset.approvalPolicy === 'always') permissions.push('Pide aprobación siempre');
  else if (preset.approvalPolicy === 'writes') {
    permissions.push('Lectura automática');
    permissions.push('Escritura con aprobación');
  } else permissions.push('Autoaprobado');
  if (preset.secret && !preset.secretOptional) permissions.push('Requiere secreto en keychain');
  else if (preset.secretOptional) permissions.push('Secreto opcional');
  if (preset.transport === 'http') permissions.push('Conexión HTTPS');
  else permissions.push('Proceso local (stdio)');
  return permissions;
}

/** Indica si el preset se puede añadir con un solo clic sin pedir secretos. */
export function presetSupportsOneClick(preset: McpServerPreset): boolean {
  const status = getMcpPresetStatus(preset);
  if (status === 'coming_soon') return false;
  if (status === 'requires_key') return false;
  return preset.transport === 'stdio' ? Boolean(preset.command) : Boolean(preset.url);
}

/** Construye el payload de instalación directa para un preset sin secretos. */
export function buildPresetInstallInput(preset: McpServerPreset): McpServerInput | null {
  if (!presetSupportsOneClick(preset) || preset.id === 'custom') return null;
  return {
    presetId: preset.id,
    name: preset.name,
    transport: preset.transport,
    command: preset.transport === 'stdio' ? preset.command : undefined,
    args: preset.transport === 'stdio' ? [...(preset.args ?? [])] : [],
    url: preset.transport === 'http' ? preset.url : undefined,
    approvalPolicy: preset.approvalPolicy,
    enabled: true,
  };
}

/** Busca y filtra presets del marketplace (excluye «custom»). */
export function searchMcpPresets(input: McpMarketplaceQuery = {}): McpServerPreset[] {
  const query = (input.query ?? '').trim().toLocaleLowerCase('es');
  const category = input.category ?? 'Todas';
  return MCP_PRESETS.filter((preset) => preset.id !== 'custom')
    .filter((preset) => category === 'Todas' || preset.category === category)
    .filter((preset) => {
      if (!query) return true;
      const haystack = [
        preset.name,
        preset.description,
        preset.category,
        ...(preset.tags ?? []),
        ...(preset.plannedFields ?? []),
      ]
        .join(' ')
        .toLocaleLowerCase('es');
      return query.split(/\s+/).every((token) => haystack.includes(token));
    })
    .sort((a, b) => {
      const featured = Number(Boolean(b.featured)) - Number(Boolean(a.featured));
      if (featured !== 0) return featured;
      const aInstalled = input.installedPresetIds?.includes(a.id) ? 1 : 0;
      const bInstalled = input.installedPresetIds?.includes(b.id) ? 1 : 0;
      return aInstalled - bInstalled;
    });
}

export function mcpPresetTags(presets: readonly McpServerPreset[]): string[] {
  const tags = new Set<string>();
  for (const preset of presets) for (const tag of preset.tags ?? []) tags.add(tag);
  return Array.from(tags).slice(0, 12);
}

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
