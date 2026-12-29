import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn, copyToClipboard } from '../../lib/utils';

const LANGUAGE_LABELS: Record<string, string> = {
  ts: 'TypeScript',
  typescript: 'TypeScript',
  tsx: 'TSX',
  js: 'JavaScript',
  javascript: 'JavaScript',
  jsx: 'JSX',
  json: 'JSON',
  bash: 'Bash',
  sh: 'Shell',
  shell: 'Shell',
  zsh: 'Shell',
  sql: 'SQL',
  css: 'CSS',
  html: 'HTML',
  md: 'Markdown',
  markdown: 'Markdown',
  yaml: 'YAML',
  yml: 'YAML',
  rust: 'Rust',
  rs: 'Rust',
  python: 'Python',
  py: 'Python',
  diff: 'Diff',
  text: 'Texto',
  txt: 'Texto',
};

interface CodeBlockProps {
  language?: string;
  rawCode: string;
  children: ReactNode;
  className?: string;
}

export function CodeBlock({ language, rawCode, children, className }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    const ok = await copyToClipboard(rawCode.replace(/\n$/, ''));
    if (!ok) return;
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1800);
  };

  const label = language ? (LANGUAGE_LABELS[language.toLowerCase()] ?? language) : 'Código';

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-line bg-[#1b1b1b]">
      <div className="flex items-center justify-between gap-3 border-b border-line bg-[#131210] py-1.5 pl-3.5 pr-1.5">
        <span className="flex items-center gap-2 font-mono text-[10px] font-medium uppercase tracking-[0.13em] text-ink-4">
          <span className="h-1.5 w-1.5 rounded-full bg-accent/70" aria-hidden="true" />
          {label}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={copied ? 'Código copiado' : 'Copiar código'}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-ink-4 transition-colors hover:bg-hover hover:text-ink-2"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-positive" />
              Copiado
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Copiar
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-[1.7] [tab-size:2]">
        <code className={cn('hljs bg-transparent p-0 font-mono', className)}>{children}</code>
      </pre>
    </div>
  );
}
