import { useMemo, useState } from 'react';
import { ChevronDown, FileDiff as FileDiffIcon } from 'lucide-react';
import { cn, copyToClipboard } from '../../lib/utils';

interface DiffViewerProps {
  diff: string;
  path?: string;
}

export function DiffViewer({ diff, path }: DiffViewerProps) {
  const [expanded, setExpanded] = useState(true);
  const [copied, setCopied] = useState(false);
  const lines = useMemo(() => diff.split('\n'), [diff]);
  const fileLabel = useMemo(() => {
    const target = lines.find((line) => line.startsWith('+++ b/'));
    return path || (target ? target.slice(6) : 'archivo');
  }, [lines, path]);
  const additions = lines.filter((line) => line.startsWith('+') && !line.startsWith('+++')).length;
  const deletions = lines.filter((line) => line.startsWith('-') && !line.startsWith('---')).length;

  const handleCopy = async () => {
    if (await copyToClipboard(diff)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-line bg-[#171717]" data-diff-viewer>
      <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <FileDiffIcon className="h-3.5 w-3.5 shrink-0 text-accent" />
          <span className="truncate font-mono text-[10px] text-ink-2">{fileLabel}</span>
          <span className="font-mono text-[9px] text-positive">+{additions}</span>
          <span className="font-mono text-[9px] text-danger">-{deletions}</span>
          <ChevronDown
            className={cn(
              'ml-auto h-3.5 w-3.5 shrink-0 text-ink-4 transition-transform',
              expanded && 'rotate-180',
            )}
          />
        </button>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-ink-4 transition-colors hover:bg-hover hover:text-ink-2"
        >
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      {expanded ? (
        <div className="max-h-[260px] overflow-auto py-1 font-mono text-[11px] leading-[1.65]">
          {lines.map((line, index) => {
            if (line.startsWith('+++') || line.startsWith('---')) return null;
            const isAdd = line.startsWith('+');
            const isRemove = line.startsWith('-');
            const isHunk = line.startsWith('@@');
            return (
              <div
                key={`${index}-${line.slice(0, 16)}`}
                className={cn(
                  'whitespace-pre px-3',
                  isAdd && 'bg-[#173022] text-[#9fe0b6]',
                  isRemove && 'bg-[#311c1c] text-[#f2b0a8]',
                  isHunk && 'bg-[#1f1f1f] text-ink-4',
                  !isAdd && !isRemove && !isHunk && 'text-ink-3',
                )}
              >
                {line || ' '}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
