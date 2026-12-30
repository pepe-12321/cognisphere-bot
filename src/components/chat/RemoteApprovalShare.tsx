import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Link2, Loader2, ShieldCheck, Smartphone, X } from 'lucide-react';
import type { ToolCall } from '../../types';
import {
  pollRemoteApproval,
  startRemoteApproval,
  stopRemoteApproval,
} from '../../lib/remoteApproval';
import { copyToClipboard } from '../../lib/utils';
import { Button } from '../ui/Button';

interface RemoteApprovalShareProps {
  call: ToolCall;
  onApprove: () => void;
  onReject: () => void;
}

type Phase = 'idle' | 'starting' | 'waiting' | 'done' | 'error';

export function RemoteApprovalShare({ call, onApprove, onReject }: RemoteApprovalShareProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const tokenRef = useRef<string | null>(null);
  const keyRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const handledRef = useRef(false);

  const cleanup = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (tokenRef.current) {
      void stopRemoteApproval(tokenRef.current);
      tokenRef.current = null;
    }
  };

  useEffect(() => cleanup, []);

  const start = async () => {
    if (phase === 'starting' || phase === 'waiting') return;
    setPhase('starting');
    setError(null);
    setCopied(false);
    handledRef.current = false;
    try {
      const started = await startRemoteApproval(
        {
          title: call.title,
          description: call.description,
          inputPreview: (call.input ?? '').slice(0, 1400),
        },
        600,
      );
      tokenRef.current = started.token;
      keyRef.current = started.key;
      setUrl(started.url);
      setPhase('waiting');
      timerRef.current = window.setInterval(async () => {
        if (!tokenRef.current || !keyRef.current || handledRef.current) return;
        try {
          const decision = await pollRemoteApproval(tokenRef.current, keyRef.current);
          if (!decision || handledRef.current) return;
          handledRef.current = true;
          cleanup();
          setPhase('done');
          if (decision === 'approved') onApprove();
          else onReject();
        } catch (caught) {
          handledRef.current = true;
          cleanup();
          setPhase('error');
          setError(
            caught instanceof Error ? caught.message : 'No se pudo verificar la decisión remota.',
          );
        }
      }, 2000);
    } catch (caught) {
      setPhase('error');
      setError(
        caught instanceof Error ? caught.message : 'No se pudo iniciar la aprobación remota.',
      );
    }
  };

  const handleCopy = async () => {
    if (!url) return;
    if (await copyToClipboard(url)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const active = phase === 'waiting' || phase === 'starting';

  return (
    <div className="mt-3 rounded-xl border border-line-strong bg-canvas/70 p-3" data-remote-approval>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-ink-2">
          <ShieldCheck className="h-3.5 w-3.5 text-positive" />
          Aprobación remota E2EE (misma red Wi-Fi)
        </p>
        {phase === 'idle' || phase === 'error' ? (
          <Button size="sm" variant="secondary" onClick={() => void start()} className="h-7 rounded-lg px-2.5 text-[11px]">
            <Smartphone className="h-3 w-3" />
            Generar enlace
          </Button>
        ) : null}
        {active ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              cleanup();
              setPhase('idle');
              setUrl('');
            }}
            className="h-7 rounded-lg px-2.5 text-[11px]"
          >
            <X className="h-3 w-3" />
            Cancelar enlace
          </Button>
        ) : null}
      </div>
      {phase === 'idle' ? (
        <p className="mt-1.5 text-[11px] leading-relaxed text-ink-4">
          Genera un enlace de un solo uso para aprobar o rechazar desde tu móvil. Los detalles y la
          decisión se cifran con AES-GCM en el navegador; la clave viaja en el fragmento (#) y el
          servidor local solo guarda texto cifrado. Caduca en 10 minutos.
        </p>
      ) : null}
      {phase === 'starting' ? (
        <p className="mt-2 flex items-center gap-2 text-[11.5px] text-ink-4">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Abriendo servidor local cifrado…
        </p>
      ) : null}
      {phase === 'waiting' ? (
        <div className="mt-2 space-y-2">
          <p className="flex items-center gap-2 text-[11.5px] text-ink-3">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
            Esperando decisión desde el móvil…
          </p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg border border-line bg-[#171717] px-2.5 py-1.5 font-mono text-[10px] text-ink-3">
              {url}
            </code>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line-strong px-2.5 text-[11px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink"
            >
              {copied ? <Check className="h-3 w-3 text-positive" /> : <Copy className="h-3 w-3" />}
              {copied ? 'Copiado' : 'Copiar'}
            </button>
          </div>
          <p className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-ink-4">
            <Link2 className="mt-0.5 h-3 w-3 shrink-0" />
            Abre el enlace en un dispositivo conectado a la misma red. El enlace incluye la clave de
            descifrado después de #; no lo compartas fuera de tu equipo de confianza.
          </p>
        </div>
      ) : null}
      {phase === 'done' ? (
        <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-positive">
          <Check className="h-3.5 w-3.5" />
          Decisión remota recibida y aplicada.
        </p>
      ) : null}
      {phase === 'error' && error ? (
        <p role="alert" className="mt-2 text-[11.5px] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
