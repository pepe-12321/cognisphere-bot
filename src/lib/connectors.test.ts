import { describe, expect, it } from 'vitest';
import {
  connectorsForEvent,
  normalizeConnector,
  validateConnectorDraft,
} from './connectors';

describe('connectors', () => {
  it('valida borradores de Slack, Discord y Telegram', () => {
    expect(
      validateConnectorDraft({
        kind: 'slack',
        label: 'Equipo',
        webhookUrl: 'https://hooks.slack.com/services/a/b/c',
      }),
    ).toBeNull();
    expect(
      validateConnectorDraft({ kind: 'slack', label: 'Equipo', webhookUrl: 'http://inseguro' }),
    ).toContain('https://');
    expect(
      validateConnectorDraft({
        kind: 'telegram',
        label: 'Bot',
        botToken: '123456:ABC_def-ghi',
        chatId: '-1001234567890',
      }),
    ).toBeNull();
    expect(
      validateConnectorDraft({ kind: 'telegram', label: 'Bot', botToken: 'mal token', chatId: 'x' }),
    ).not.toBeNull();
  });

  it('normaliza y descarta conectores sin destino', () => {
    expect(normalizeConnector({ kind: 'discord', label: 'x', webhookUrl: 'http://nope' })).toBeNull();
    const normalized = normalizeConnector({
      kind: 'telegram',
      label: 'Alertas',
      botToken: '123:abc',
      chatId: '@canal',
      notifyDone: true,
    });
    expect(normalized?.kind).toBe('telegram');
    expect(normalized?.notifyApprovals).toBe(true);
    expect(normalized?.notifyDone).toBe(true);
    expect(normalized?.label).toBe('Alertas');
  });

  it('filtra conectores por evento y estado', () => {
    const base = {
      id: 'c1',
      kind: 'slack' as const,
      label: 'A',
      webhookUrl: 'https://hooks.slack.com/x',
      enabled: true,
      notifyApprovals: true,
      notifyRoutines: false,
      notifyDone: false,
    };
    expect(connectorsForEvent([base], 'approval')).toHaveLength(1);
    expect(connectorsForEvent([base], 'routine')).toHaveLength(0);
    expect(connectorsForEvent([{ ...base, enabled: false }], 'approval')).toHaveLength(0);
  });
});
