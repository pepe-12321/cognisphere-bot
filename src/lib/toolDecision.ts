import type { ToolDecisionResponse } from '../types';

/** Normaliza la respuesta de una aprobación (texto simple u objeto con edición). */
export function parseToolDecision(response: ToolDecisionResponse | void | undefined): {
  approved: boolean;
  editedInput?: string;
} {
  if (response === 'approved') return { approved: true };
  if (response && typeof response === 'object') {
    return {
      approved: response.decision === 'approved',
      editedInput:
        typeof response.editedInput === 'string' && response.editedInput.trim().length > 0
          ? response.editedInput.trim()
          : undefined,
    };
  }
  return { approved: false };
}
