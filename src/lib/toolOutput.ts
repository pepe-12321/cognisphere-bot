export const TOOL_OUTPUT_MAX_LINES = 18;
export const TOOL_OUTPUT_MAX_CHARS = 1500;

export interface OutputPreview {
  text: string;
  truncated: boolean;
  totalLines: number;
  hiddenLines: number;
}

/**
 * Resumen compacto para outputs extensos de herramientas: conserva el inicio y
 * el final de la salida y evita que la conversación haga scroll infinito.
 */
export function previewToolOutput(
  output: string,
  maxLines = TOOL_OUTPUT_MAX_LINES,
  maxChars = TOOL_OUTPUT_MAX_CHARS,
): OutputPreview {
  const lines = output.split(/\r?\n/);
  const totalLines = lines.length;
  const tooManyLines = totalLines > maxLines;
  const tooLong = output.length > maxChars;
  if (!tooManyLines && !tooLong) {
    return { text: output, truncated: false, totalLines, hiddenLines: 0 };
  }

  let text: string;
  let hiddenLines = 0;
  if (tooManyLines) {
    const headCount = Math.max(1, Math.ceil(maxLines * 0.65));
    const tailCount = Math.max(1, maxLines - headCount - 1);
    const head = lines.slice(0, headCount);
    const tail = lines.slice(-tailCount);
    hiddenLines = Math.max(0, totalLines - headCount - tailCount);
    text = [...head, `… (${hiddenLines} ${hiddenLines === 1 ? 'línea omitida' : 'líneas omitidas'}) …`, ...tail].join('\n');
  } else {
    const head = output.slice(0, maxChars);
    text = `${head}\n… (salida truncada · ${output.length - maxChars} caracteres más)`;
  }

  if (text.length > maxChars * 1.35) {
    text = `${text.slice(0, maxChars)}…`;
  }

  return { text, truncated: true, totalLines, hiddenLines };
}
