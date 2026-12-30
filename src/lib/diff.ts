export interface FileDiff {
  path: string;
  unified: string;
  additions: number;
  deletions: number;
  truncated: boolean;
}

type DiffOp = { type: 'equal' | 'add' | 'remove'; value: string };

const MAX_DIFF_LINES = 600;

function splitLines(value: string): string[] {
  const normalized = value.replace(/\r\n/g, '\n');
  if (!normalized) return [];
  const lines = normalized.split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function computeOps(beforeLines: string[], afterLines: string[]): DiffOp[] {
  // LCS para archivos pequeños/medianos; si crece demasiado mostramos un diff
  // simple de reemplazo completo para no bloquear la UI.
  if (beforeLines.length * afterLines.length > 250_000) {
    return [
      ...beforeLines.map((value) => ({ type: 'remove' as const, value })),
      ...afterLines.map((value) => ({ type: 'add' as const, value })),
    ];
  }
  const rows = beforeLines.length;
  const cols = afterLines.length;
  const table: Uint32Array[] = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1));
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      table[i][j] =
        beforeLines[i] === afterLines[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (beforeLines[i] === afterLines[j]) {
      ops.push({ type: 'equal', value: beforeLines[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      ops.push({ type: 'remove', value: beforeLines[i] });
      i += 1;
    } else {
      ops.push({ type: 'add', value: afterLines[j] });
      j += 1;
    }
  }
  while (i < rows) {
    ops.push({ type: 'remove', value: beforeLines[i] });
    i += 1;
  }
  while (j < cols) {
    ops.push({ type: 'add', value: afterLines[j] });
    j += 1;
  }
  return ops;
}

function buildHunks(ops: DiffOp[], context = 3) {
  const changeIndexes = ops
    .map((op, index) => (op.type === 'equal' ? -1 : index))
    .filter((index) => index >= 0);
  if (changeIndexes.length === 0) return '';

  const ranges: Array<{ start: number; end: number }> = [];
  for (const index of changeIndexes) {
    const start = Math.max(0, index - context);
    const end = Math.min(ops.length, index + context + 1);
    const previous = ranges[ranges.length - 1];
    if (previous && start <= previous.end) previous.end = Math.max(previous.end, end);
    else ranges.push({ start, end });
  }

  let oldLine = 1;
  let newLine = 1;
  const lineNumbers: Array<{ oldLine: number; newLine: number }> = [];
  for (const op of ops) {
    lineNumbers.push({ oldLine, newLine });
    if (op.type === 'equal') {
      oldLine += 1;
      newLine += 1;
    } else if (op.type === 'remove') {
      oldLine += 1;
    } else {
      newLine += 1;
    }
  }

  const parts: string[] = [];
  for (const range of ranges) {
    const slice = ops.slice(range.start, range.end);
    const oldCount = slice.filter((op) => op.type !== 'add').length;
    const newCount = slice.filter((op) => op.type !== 'remove').length;
    const startOld = lineNumbers[range.start]?.oldLine ?? 1;
    const startNew = lineNumbers[range.start]?.newLine ?? 1;
    parts.push(`@@ -${startOld},${oldCount} +${startNew},${newCount} @@`);
    for (const op of slice) {
      parts.push(`${op.type === 'add' ? '+' : op.type === 'remove' ? '-' : ' '}${op.value}`);
    }
  }
  return parts.join('\n');
}

/** Crea un unified diff compacto entre dos versiones de un archivo. */
export function createUnifiedDiff(path: string, before: string | null, after: string): FileDiff {
  const beforeLines = before == null ? [] : splitLines(before);
  const afterLines = splitLines(after);
  const allOps = computeOps(beforeLines, afterLines);
  const additions = allOps.filter((op) => op.type === 'add').length;
  const deletions = allOps.filter((op) => op.type === 'remove').length;
  const truncated = allOps.length > MAX_DIFF_LINES;
  const ops = truncated ? allOps.slice(0, MAX_DIFF_LINES) : allOps;

  if (additions === 0 && deletions === 0) {
    return { path, unified: '', additions: 0, deletions: 0, truncated: false };
  }

  const header = `--- ${before == null ? '/dev/null' : `a/${path}`}\n+++ b/${path}`;
  const body = buildHunks(ops);
  return {
    path,
    unified: `${header}\n${body}${truncated ? '\n… (diff truncado)' : ''}`,
    additions,
    deletions,
    truncated,
  };
}
