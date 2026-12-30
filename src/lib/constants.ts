import type { AgentColor } from '../types';

export const APP_NAME = 'Cognisphere Bot';
export const APP_VERSION = '0.1.0';

/** Versión vigente de los Términos y Condiciones que se registra en Supabase. */
export const TERMS_VERSION = '1.1';
export const TERMS_EFFECTIVE_DATE = '29 de diciembre de 2026';

export const PRIVACY_VERSION = '1.0';
export const PRIVACY_EFFECTIVE_DATE = '29 de diciembre de 2026';

export const LEGAL_CONTACT_EMAIL =
  (import.meta.env.VITE_LEGAL_CONTACT_EMAIL ?? '').trim() || 'dariopro.1212@gmail.com';

export const STORAGE_KEY = 'cognisphere.local.v1';
export const SESSION_STORAGE_KEY = 'cognisphere.auth.session';

export const AGENT_COLOR_ORDER: AgentColor[] = [
  'amber',
  'sage',
  'clay',
  'slate',
  'plum',
  'sand',
];

export const AGENT_COLORS: Record<
  AgentColor,
  { label: string; tile: string; text: string; border: string; dot: string; swatch: string }
> = {
  amber: {
    label: 'Ámbar',
    tile: 'bg-[#2e241b]',
    text: 'text-[#e8b17d]',
    border: 'border-[#4a3524]',
    dot: 'bg-[#e3a36a]',
    swatch: 'bg-[#c98b55]',
  },
  sage: {
    label: 'Salvia',
    tile: 'bg-[#1a231c]',
    text: 'text-[#a9c4ad]',
    border: 'border-[#2f4034]',
    dot: 'bg-[#9ab8a1]',
    swatch: 'bg-[#7f9f87]',
  },
  clay: {
    label: 'Terracota',
    tile: 'bg-[#281b18]',
    text: 'text-[#dfa190]',
    border: 'border-[#47302a]',
    dot: 'bg-[#d68f7d]',
    swatch: 'bg-[#b97968]',
  },
  slate: {
    label: 'Pizarra',
    tile: 'bg-[#1a2025]',
    text: 'text-[#a9bccb]',
    border: 'border-[#2f3b45]',
    dot: 'bg-[#94aabd]',
    swatch: 'bg-[#7e94a7]',
  },
  plum: {
    label: 'Ciruela',
    tile: 'bg-[#231b24]',
    text: 'text-[#c9b0cf]',
    border: 'border-[#3d3040]',
    dot: 'bg-[#bca1c4]',
    swatch: 'bg-[#a58cae]',
  },
  sand: {
    label: 'Arena',
    tile: 'bg-[#24221b]',
    text: 'text-[#d6c9a8]',
    border: 'border-[#3f3a2c]',
    dot: 'bg-[#c9ba94]',
    swatch: 'bg-[#b3a47f]',
  },
};

export const LIMITS = {
  agentName: 48,
  agentDescription: 160,
  agentSystemPrompt: 4000,
  fullName: 80,
  message: 8000,
} as const;

export const PASSWORD_MIN_LENGTH = 8;

/** Herramientas que una habilidad puede declarar como necesarias (skill-to-tools). */
export const SKILL_TOOL_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'list_files', label: 'Listar archivos' },
  { id: 'read_file', label: 'Leer archivo' },
  { id: 'search_text', label: 'Buscar texto' },
  { id: 'write_file', label: 'Escribir archivo' },
  { id: 'run_command', label: 'Ejecutar comando' },
  { id: 'git_status', label: 'Estado de Git' },
  { id: 'opencode_task', label: 'OpenCode · programar' },
  { id: 'message_agent', label: 'Mensaje a otro bot' },
  { id: 'message_group', label: 'Mensaje a un grupo' },
  { id: 'remember', label: 'Proponer recuerdo' },
  { id: 'forget_memory', label: 'Proponer olvidar recuerdo' },
  { id: 'ask_person', label: 'Preguntar al usuario' },
  { id: 'external_mcp', label: 'Herramientas MCP externas (mcp__*)' },
];
