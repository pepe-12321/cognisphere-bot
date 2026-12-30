import { useState } from 'react';
import { Inbox, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import type { ConnectorConfig, ConnectorDraft, ConnectorKind } from '../../types';
import {
  CONNECTOR_KINDS,
  CONNECTOR_KIND_META,
  sendConnectorMessage,
  validateConnectorDraft,
} from '../../lib/connectors';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { useI18n } from '../../lib/useI18n';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input } from '../ui/Field';
import { cn } from '../../lib/utils';

interface FormState {
  id?: string;
  kind: ConnectorKind;
  label: string;
  webhookUrl: string;
  botToken: string;
  chatId: string;
  enabled: boolean;
  notifyApprovals: boolean;
  notifyRoutines: boolean;
  notifyDone: boolean;
}

function emptyForm(): FormState {
  return {
    kind: 'slack',
    label: 'Slack del equipo',
    webhookUrl: '',
    botToken: '',
    chatId: '',
    enabled: true,
    notifyApprovals: true,
    notifyRoutines: true,
    notifyDone: false,
  };
}

export function ConnectorsSettings() {
  const toast = useToast();
  const { t } = useI18n();
  const { connectors, actions } = useWorkspace();
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() => emptyForm());
  const [error, setError] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ConnectorConfig | null>(null);

  const openNew = () => {
    setForm(emptyForm());
    setError(null);
    setFormOpen(true);
  };

  const openEdit = (connector: ConnectorConfig) => {
    setForm({
      id: connector.id,
      kind: connector.kind,
      label: connector.label,
      webhookUrl: connector.webhookUrl ?? '',
      botToken: connector.botToken ?? '',
      chatId: connector.chatId ?? '',
      enabled: connector.enabled,
      notifyApprovals: connector.notifyApprovals,
      notifyRoutines: connector.notifyRoutines,
      notifyDone: connector.notifyDone,
    });
    setError(null);
    setFormOpen(true);
  };

  const handleSave = () => {
    const draft: ConnectorDraft = {
      id: form.id,
      kind: form.kind,
      label: form.label.trim(),
      webhookUrl: form.webhookUrl.trim(),
      botToken: form.botToken.trim(),
      chatId: form.chatId.trim(),
      enabled: form.enabled,
      notifyApprovals: form.notifyApprovals,
      notifyRoutines: form.notifyRoutines,
      notifyDone: form.notifyDone,
    };
    const validation = validateConnectorDraft(draft);
    if (validation) {
      setError(validation);
      return;
    }
    const id = actions.saveConnector(draft);
    if (!id) {
      setError('No se pudo guardar el conector (revisa los datos o el límite de conectores).');
      return;
    }
    setFormOpen(false);
    setError(null);
    toast.success(form.id ? 'Conector actualizado.' : 'Conector añadido.');
  };

  const handleToggle = (connector: ConnectorConfig) => {
    const id = actions.saveConnector({
      id: connector.id,
      kind: connector.kind,
      label: connector.label,
      webhookUrl: connector.webhookUrl,
      botToken: connector.botToken,
      chatId: connector.chatId,
      enabled: !connector.enabled,
      notifyApprovals: connector.notifyApprovals,
      notifyRoutines: connector.notifyRoutines,
      notifyDone: connector.notifyDone,
    });
    if (!id) toast.error('No se pudo actualizar el conector.');
  };

  const handleTest = async (connector: ConnectorConfig) => {
    setTestingId(connector.id);
    try {
      await sendConnectorMessage(
        connector,
        `Cognisphere Bot · prueba de conector «${connector.label}». Si ves este mensaje, las notificaciones funcionan.`,
      );
      toast.success(`Prueba enviada a «${connector.label}».`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'No se pudo enviar la prueba.');
    } finally {
      setTestingId(null);
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel" data-connectors>
      <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[13.5px] font-semibold tracking-[-0.012em] text-ink">
            <span className="text-ink-4">
              <Inbox className="h-4 w-4" strokeWidth={1.8} />
            </span>
            {t('connectors.title')}
          </h2>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-3">
            {t('connectors.description')}
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={openNew}>
          <Plus className="h-3.5 w-3.5" />
          {t('connectors.add')}
        </Button>
      </div>
      <div className="space-y-3 px-5 py-5 sm:px-6">
        {formOpen ? (
          <div className="space-y-3 rounded-xl border border-line bg-panel/50 p-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="connector-kind" className="mb-1.5 block text-[12px] font-medium text-ink-2">
                  Servicio
                </label>
                <select
                  id="connector-kind"
                  value={form.kind}
                  onChange={(event) => {
                    const kind = event.target.value as ConnectorKind;
                    setForm((current) => ({
                      ...current,
                      kind,
                      label:
                        current.label === emptyForm().label || !current.label.trim()
                          ? CONNECTOR_KIND_META[kind].label
                          : current.label,
                    }));
                  }}
                  className="h-10 w-full appearance-none rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3 text-[12.5px] text-ink outline-none focus:border-accent/55"
                >
                  {CONNECTOR_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {CONNECTOR_KIND_META[kind].label}
                    </option>
                  ))}
                </select>
                <p className="mt-1.5 text-[11px] leading-relaxed text-ink-4">
                  {CONNECTOR_KIND_META[form.kind].hint}
                </p>
              </div>
              <Input
                label="Nombre"
                value={form.label}
                onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))}
                placeholder="Ej. Alertas de producción"
                maxLength={60}
              />
            </div>
            {form.kind === 'telegram' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Token del bot"
                  type="password"
                  value={form.botToken}
                  onChange={(event) => setForm((current) => ({ ...current, botToken: event.target.value }))}
                  placeholder="123456:ABC-DEF…"
                  autoComplete="off"
                />
                <Input
                  label="Chat ID"
                  value={form.chatId}
                  onChange={(event) => setForm((current) => ({ ...current, chatId: event.target.value }))}
                  placeholder="@mi_canal o -1001234567890"
                  autoComplete="off"
                />
              </div>
            ) : (
              <Input
                label="Webhook URL"
                type="password"
                value={form.webhookUrl}
                onChange={(event) => setForm((current) => ({ ...current, webhookUrl: event.target.value }))}
                placeholder={
                  form.kind === 'slack'
                    ? 'https://hooks.slack.com/services/…'
                    : 'https://discord.com/api/webhooks/…'
                }
                autoComplete="off"
              />
            )}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['notifyApprovals', t('connectors.approvals')],
                  ['notifyRoutines', t('connectors.routines')],
                  ['notifyDone', t('connectors.done')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() =>
                    setForm((current) => ({ ...current, [key]: !current[key] }))
                  }
                  aria-pressed={form[key]}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                    form[key]
                      ? 'border-[#2f4034] bg-positive-soft/60 text-positive'
                      : 'border-line bg-canvas text-ink-4 hover:text-ink-3',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {error ? (
              <p role="alert" className="rounded-lg border border-[#4d2b25] bg-danger-soft/60 px-3 py-2 text-[11.5px] text-danger-strong">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setFormOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" onClick={handleSave}>
                {t('common.save')}
              </Button>
            </div>
          </div>
        ) : null}

        {connectors.length === 0 && !formOpen ? (
          <p className="rounded-xl border border-dashed border-line-strong bg-panel/30 px-3.5 py-3 text-[11.5px] leading-relaxed text-ink-4">
            Sin conectores todavía. Añade un webhook de Slack o Discord, o un bot de Telegram, para
            recibir avisos de aprobaciones pendientes y rutinas completadas. Los secretos se guardan
            dentro de tu workspace cifrado y nunca se exportan en plantillas ni backups compartidos.
          </p>
        ) : null}

        {connectors.length > 0 ? (
          <ul className="space-y-2">
            {connectors.map((connector) => (
              <li
                key={connector.id}
                className={cn(
                  'rounded-xl border px-3.5 py-3',
                  connector.enabled ? 'border-line bg-panel/50' : 'border-line/70 bg-panel/20 opacity-70',
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink">
                      {connector.label}
                      <span className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
                        {CONNECTOR_KIND_META[connector.kind].label}
                      </span>
                      {!connector.enabled ? (
                        <span className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
                          desactivado
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-1 text-[10.5px] text-ink-4">
                      {[
                        connector.notifyApprovals ? t('connectors.approvals') : null,
                        connector.notifyRoutines ? t('connectors.routines') : null,
                        connector.notifyDone ? t('connectors.done') : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Sin eventos seleccionados'}
                    </p>
                    <p className="mt-1 break-all font-mono text-[10px] text-ink-4">
                      {connector.kind === 'telegram'
                        ? `chat ${connector.chatId} · token ${connector.botToken?.slice(0, 4)}…`
                        : `${connector.webhookUrl?.slice(0, 48)}…`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={testingId === connector.id}
                      disabled={testingId !== null}
                      onClick={() => void handleTest(connector)}
                      className="h-7 rounded-lg px-2.5 text-[11px]"
                    >
                      <Send className="h-3 w-3" />
                      {t('connectors.test')}
                    </Button>
                    <button
                      type="button"
                      onClick={() => handleToggle(connector)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-line-strong px-2 text-[11px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink"
                    >
                      {connector.enabled ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      {connector.enabled ? 'Desactivar' : 'Activar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(connector)}
                      aria-label={`Editar ${connector.label}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 hover:bg-hover hover:text-ink"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(connector)}
                      aria-label={`Eliminar ${connector.label}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 hover:bg-danger-soft hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) {
            actions.deleteConnector(pendingDelete.id);
            toast.success(`Conector «${pendingDelete.label}» eliminado.`);
          }
          setPendingDelete(null);
        }}
        tone="danger"
        title={pendingDelete ? `¿Eliminar «${pendingDelete.label}»?` : '¿Eliminar conector?'}
        confirmLabel="Eliminar conector"
        description="Se borrará su webhook/token del workspace local y dejará de recibir notificaciones."
      />
    </section>
  );
}
