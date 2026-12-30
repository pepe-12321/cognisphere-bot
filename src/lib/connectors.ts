import type { ConnectorConfig, ConnectorDraft, ConnectorKind } from '../types';
import { invokeTauri, isTauri } from './tauri';

export const CONNECTOR_KINDS: ConnectorKind[] = ['slack', 'discord', 'telegram'];

export const CONNECTOR_KIND_META: Record<
  ConnectorKind,
  { label: string; hint: string; needsWebhook: boolean }
> = {
  slack: {
    label: 'Slack',
    hint: 'Webhook entrante de Slack (https://hooks.slack.com/services/…).',
    needsWebhook: true,
  },
  discord: {
    label: 'Discord',
    hint: 'Webhook de canal de Discord (https://discord.com/api/webhooks/…).',
    needsWebhook: true,
  },
  telegram: {
    label: 'Telegram',
    hint: 'Token de BotFather y chat id (por ejemplo @mi_canal o -1001234567890).',
    needsWebhook: false,
  },
};

export const MAX_CONNECTORS = 6;

const VALID_KINDS = new Set<ConnectorKind>(CONNECTOR_KINDS);
const URL_PATTERN = /^https:\/\/[^\s]+$/i;

export function normalizeConnector(raw: unknown): ConnectorConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<ConnectorConfig>;
  if (!candidate.kind || !VALID_KINDS.has(candidate.kind)) return null;
  const kind = candidate.kind;
  const webhookUrl = typeof candidate.webhookUrl === 'string' ? candidate.webhookUrl.trim().slice(0, 2048) : '';
  const botToken = typeof candidate.botToken === 'string' ? candidate.botToken.trim().slice(0, 200) : '';
  const chatId = typeof candidate.chatId === 'string' ? candidate.chatId.trim().slice(0, 64) : '';
  if (kind === 'telegram') {
    if (!botToken || !chatId) return null;
  } else if (!URL_PATTERN.test(webhookUrl)) {
    return null;
  }
  const label =
    typeof candidate.label === 'string' && candidate.label.trim().length > 0
      ? candidate.label.trim().slice(0, 60)
      : CONNECTOR_KIND_META[kind].label;
  return {
    id:
      typeof candidate.id === 'string' && candidate.id.trim()
        ? candidate.id.trim().slice(0, 120)
        : `conn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    kind,
    label,
    ...(kind === 'telegram' ? { botToken, chatId } : { webhookUrl }),
    enabled: candidate.enabled !== false,
    notifyApprovals: candidate.notifyApprovals !== false,
    notifyRoutines: candidate.notifyRoutines !== false,
    notifyDone: candidate.notifyDone === true,
  };
}

export function validateConnectorDraft(draft: ConnectorDraft): string | null {
  if (!VALID_KINDS.has(draft.kind)) return 'Tipo de conector no válido.';
  const label = (draft.label ?? '').trim();
  if (label.length < 2) return 'Pon un nombre al conector (mínimo 2 caracteres).';
  if (draft.kind === 'telegram') {
    const token = (draft.botToken ?? '').trim();
    const chatId = (draft.chatId ?? '').trim();
    if (!/^[0-9A-Za-z:_-]{10,200}$/.test(token)) return 'El token del bot de Telegram no parece válido.';
    if (!/^[0-9A-Za-z@_-]{2,64}$/.test(chatId)) return 'El chat id de Telegram no parece válido.';
  } else {
    const url = (draft.webhookUrl ?? '').trim();
    if (!URL_PATTERN.test(url)) return 'El webhook debe ser una URL https:// válida.';
  }
  return null;
}

export type ConnectorEvent = 'approval' | 'routine' | 'done';

const EVENT_FLAGS: Record<ConnectorEvent, keyof Pick<ConnectorConfig, 'notifyApprovals' | 'notifyRoutines' | 'notifyDone'>> = {
  approval: 'notifyApprovals',
  routine: 'notifyRoutines',
  done: 'notifyDone',
};

export function connectorsForEvent(
  connectors: ConnectorConfig[] | undefined,
  event: ConnectorEvent,
): ConnectorConfig[] {
  const flag = EVENT_FLAGS[event];
  return (connectors ?? []).filter((connector) => connector.enabled && connector[flag]);
}

export async function sendConnectorMessage(
  connector: ConnectorConfig,
  message: string,
): Promise<void> {
  if (!isTauri()) {
    throw new Error('Los conectores solo envían notificaciones desde la app de escritorio.');
  }
  await invokeTauri<void>('connector_send', {
    kind: connector.kind,
    webhookUrl: connector.webhookUrl ?? null,
    botToken: connector.botToken ?? null,
    chatId: connector.chatId ?? null,
    message: message.slice(0, 3500),
  });
}

/** Envía una notificación a todos los conectores suscritos al evento; nunca lanza error. */
export async function notifyConnectors(
  connectors: ConnectorConfig[] | undefined,
  event: ConnectorEvent,
  message: string,
): Promise<void> {
  const targets = connectorsForEvent(connectors, event);
  await Promise.all(
    targets.map((connector) => sendConnectorMessage(connector, message).catch(() => undefined)),
  );
}
