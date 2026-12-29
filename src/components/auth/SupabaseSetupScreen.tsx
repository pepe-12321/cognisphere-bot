import { useState } from 'react';
import { Check, Copy, ExternalLink, TerminalSquare } from 'lucide-react';
import { supabaseConfig } from '../../lib/supabase';
import { Button } from '../ui/Button';
import { AuthLayout } from './AuthLayout';
import { AuthHeading } from './FormBits';

const ENV_SNIPPET = `# .env.local
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>`;

export function SupabaseSetupScreen() {
  const [copied, setCopied] = useState(false);

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(ENV_SNIPPET);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <AuthLayout>
      <div className="animate-fade-in">
        <AuthHeading
          eyebrow="Configuración pendiente"
          title="Conecta tu proyecto de Supabase"
          subtitle="Cognisphere Bot necesita la URL y la publishable key de tu proyecto para gestionar el acceso. Los chats y agentes seguirán viviendo solo en este dispositivo."
        />

        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-line bg-panel">
            <div className="flex items-center justify-between gap-3 border-b border-line px-3.5 py-2">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-4">
                .env.local
              </span>
              <button
                type="button"
                onClick={() => void copySnippet()}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11.5px] text-ink-3 transition-colors hover:bg-hover hover:text-ink"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-positive" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <pre className="overflow-x-auto px-4 py-3.5 font-mono text-[11.5px] leading-[1.7] text-ink-2">
              <code>{ENV_SNIPPET}</code>
            </pre>
          </div>

          <ol className="space-y-2.5 rounded-xl border border-line bg-panel/50 px-4 py-3.5 text-[12.5px] leading-relaxed text-ink-3">
            <li className="flex gap-2.5">
              <span className="font-mono text-[11px] text-accent">01</span>
              <span>
                Crea el archivo <code className="font-mono text-ink-2">.env.local</code> en la raíz
                del proyecto con esas dos variables.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono text-[11px] text-accent">02</span>
              <span>
                Aplica la migración de <code className="font-mono text-ink-2">supabase/migrations</code>{' '}
                y añade las Redirect URLs indicadas en el README.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono text-[11px] text-accent">03</span>
              <span>
                Reinicia el servidor de desarrollo con{' '}
                <code className="font-mono text-ink-2">npm run tauri:dev</code> o{' '}
                <code className="font-mono text-ink-2">npm run dev</code>.
              </span>
            </li>
          </ol>

          {supabaseConfig.error ? (
            <p className="rounded-xl border border-[#4d2b25] bg-danger-soft/70 px-3.5 py-2.5 text-[12px] leading-relaxed text-danger-strong">
              {supabaseConfig.error}
            </p>
          ) : null}
        </div>

        <div className="mt-6 space-y-2.5">
          <Button size="lg" fullWidth onClick={() => window.location.reload()}>
            <TerminalSquare className="h-4 w-4" />
            Ya está configurado, recargar
          </Button>
          <a
            href="https://supabase.com/dashboard"
            target="_blank"
            rel="noreferrer noopener"
            className="flex items-center justify-center gap-1.5 rounded-lg py-2 text-[12.5px] text-ink-3 transition-colors hover:text-ink"
          >
            Abrir Supabase Dashboard
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <p className="mt-5 text-center text-[11.5px] leading-relaxed text-ink-4">
          Usa únicamente la <span className="text-ink-3">publishable key</span> (o anon key). Nunca
          introduzcas una <span className="text-ink-3">service_role key</span> en la app.
        </p>
      </div>
    </AuthLayout>
  );
}
