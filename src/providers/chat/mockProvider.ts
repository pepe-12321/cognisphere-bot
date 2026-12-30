import type {
  Agent,
  ChatHandlers,
  ChatProvider,
  ChatRequest,
  ToolCall,
} from '../../types';
import { generateId, sleep, truncate } from '../../lib/utils';
import { parseToolDecision } from '../../lib/toolDecision';
import { shouldAutoApprove } from '../../lib/autonomy';

/**
 * Adaptador de chat simulado para la Fase 1.
 *
 * No llama a ningún modelo ni servicio externo: genera respuestas locales con
 * streaming y emite eventos de herramientas simuladas para validar la UX de
 * permisos. La UI solo conoce la interfaz `ChatProvider`, de modo que en Fase 2
 * se puede sustituir por un adaptador MCP sin reescribir componentes.
 */

const FILE_SNIPPETS: Record<string, string> = {
  'src/providers/chat/mockProvider.ts': `  1  export interface ChatProvider {
  2    readonly id: string;
  3    readonly label: string;
  4    sendMessage(
  5      request: ChatRequest,
  6      handlers: ChatHandlers,
  7      signal: AbortSignal,
  8    ): Promise<void>;
  9  }
 10
 11  // La UI consume eventos: texto, herramientas y aprobaciones.
 12  await provider.sendMessage(request, handlers, controller.signal);`,
  'src/store/workspaceStore.ts': `  1  export const useWorkspaceStore = create<WorkspaceState>()(
  2    persist(
  3      (set, get) => ({
  4        workspaces: {},
  5        // acciones de agentes, chats y streaming...
  6      }),
  7      {
  8        name: STORAGE_KEY,
  9        storage: createJSONStorage(() => getWorkspaceStorage()),
 10        partialize: (state) => ({ workspaces: state.workspaces }),
 11      },
 12    ),
 13  );`,
  'src/lib/localStore.ts': `  1  function scheduleWrite(value: string): void {
  2    pendingValue = value;
  3    if (debounceTimer) return;
  4    debounceTimer = setTimeout(() => {
  5      debounceTimer = null;
  6      void flushPending();
  7    }, WRITE_DEBOUNCE_MS);
  8  }
  9
 10  // En Tauri: invoke('save_local_store', { contents }) → archivo 0600.`,
  'src/providers/auth/AuthProvider.tsx': `  1  const { data } = await supabase.auth.getSession();
  2  // La sesión se persiste en el almacenamiento local 0600 de la app.
  3
  4  supabase.auth.onAuthStateChange((event, session) => {
  5    setSession(session);
  6    if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
  7  });`,
  'src/providers/chat/types.ts': `  1  export type ToolCallStatus =
  2    | 'pending'
  3    | 'running'
  4    | 'completed'
  5    | 'rejected'
  6    | 'failed'
  7    | 'expired';
  8
  9  export interface ToolCall {
 10    id: string;
 11    kind: ToolKind;
 12    requiresApproval: boolean;
 13    status: ToolCallStatus;
 14  }`,
};

interface CommandPlan {
  command: string;
  description: string;
  output: string;
}

function resolveFile(prompt: string): keyof typeof FILE_SNIPPETS {
  if (/store|zustand|estado|workspace/i.test(prompt)) return 'src/store/workspaceStore.ts';
  if (/localstore|almacenamiento|persistencia|disco|archivo json/i.test(prompt)) {
    return 'src/lib/localStore.ts';
  }
  if (/auth|login|sesi[oó]n|supabase|registro/i.test(prompt)) {
    return 'src/providers/auth/AuthProvider.tsx';
  }
  if (/mockprovider|mock|proveedor/i.test(prompt)) return 'src/providers/chat/mockProvider.ts';
  return 'src/providers/chat/types.ts';
}

function resolveCommand(prompt: string): CommandPlan {
  if (/\bgit\b/i.test(prompt)) {
    return {
      command: 'git status --short',
      description: 'Inspeccionar el estado del repositorio local',
      output:
        ' M src/providers/chat/mockProvider.ts\n?? src/components/chat/ToolCallCard.tsx\n\n2 archivos con cambios · rama main',
    };
  }
  if (/\bbuild\b|compilar/i.test(prompt)) {
    return {
      command: 'npm run build',
      description: 'Compilar TypeScript y empaquetar con Vite',
      output: '✓ tsc -b\n✓ vite build\n\n✓ built in 1.42s · dist/ lista',
    };
  }
  if (/typecheck|tipos?\b/i.test(prompt)) {
    return {
      command: 'npm run typecheck',
      description: 'Comprobar tipos sin emitir archivos',
      output: '✓ tsc -b --pretty false\n\nSin errores de tipos.',
    };
  }
  return {
    command: 'npm run test -- --run',
    description: 'Ejecutar la suite de pruebas local',
    output:
      '✓ src/lib/utils.test.ts (6)\n✓ src/providers/chat/mockProvider.test.ts (4)\n\nTest Files  2 passed (2)\nTests       10 passed (10)\nDuration    1.82s',
  };
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException('La generación fue cancelada.', 'AbortError');
  }
}

async function streamText(
  text: string,
  handlers: ChatHandlers,
  signal: AbortSignal,
  delayMs = 16,
): Promise<void> {
  const tokens = text.match(/\S+\s*|\s+/g) ?? [text];
  const groupSize = 2;
  for (let index = 0; index < tokens.length; index += groupSize) {
    throwIfAborted(signal);
    handlers.onTextDelta(tokens.slice(index, index + groupSize).join(''));
    await sleep(delayMs, signal);
  }
}

function agentLens(agent: Agent): string {
  const role = `${agent.name} ${agent.description} ${agent.systemPrompt}`.toLowerCase();
  if (/revisor|review|audita|bug|riesgo/.test(role)) return 'review';
  if (/arquitect|architect|diseñ|sistema|plan/.test(role)) return 'architecture';
  return 'general';
}

function generalResponse(agent: Agent, prompt: string): string {
  const topic = truncate(prompt, 72);
  const lens = agentLens(agent);
  const wantsPlan = /plan|migra|roadmap|fases?|diseñ|arquitect|estructura|organiz|implementar/i.test(
    prompt,
  );
  const wantsCode = /c[oó]digo|typescript|react|hook|componente|funci[oó]n|clase|sql|bug|error|prompt|interfaz/i.test(
    prompt,
  );

  if (wantsPlan) {
    return `### Plan sugerido

Para **«${topic}»**, lo dividiría en tres fases pequeñas y verificables. Así cada paso se puede probar y revertir sin arrastrar deuda técnica.

1. **Definir el contrato.** Escribe primero la interfaz y los tipos de eventos. Si el contrato queda claro, la UI no necesitará cambios cuando conectes MCP.
2. **Aislar la persistencia.** Mantén agentes, conversaciones y aprobaciones en almacenamiento local. Nada de historial en Supabase.
3. **Conectar el adaptador real.** Implementa un \`McpChatProvider\` que traduzca llamadas MCP a los mismos eventos que ya consume la interfaz.

| Fase | Entregable | Riesgo |
| --- | --- | --- |
| 1 | Contrato + adaptador mock | Bajo |
| 2 | Persistencia local cifrada en disco | Medio |
| 3 | MCP + permisos por herramienta | Alto |

\`\`\`ts
export interface ChatProvider {
  readonly id: string;
  sendMessage(
    request: ChatRequest,
    handlers: ChatHandlers,
    signal: AbortSignal,
  ): Promise<void>;
}
\`\`\`

> Criterio de éxito: sustituir el mock por MCP debe tocar solo la carpeta \`providers/chat\`.

¿Quieres que aterrice la primera fase en tareas con estimación?`;
  }

  if (wantsCode) {
    const snippet = `type ChatEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool'; call: ToolCall }
  | { type: 'done' };

export async function runChat(
  provider: ChatProvider,
  request: ChatRequest,
  signal: AbortSignal,
) {
  await provider.sendMessage(
    request,
    {
      onTextDelta: (delta) => render(delta),
      onToolCall: (call) => requestApproval(call),
    },
    signal,
  );
}`;
    return `### Diagnóstico

Sobre **«${topic}»**, el punto clave está en separar la **orquestación** de la **presentación**. Si el componente de chat conoce detalles del proveedor, cada herramienta nueva termina contaminando la UI.

\`\`\`ts
${snippet}
\`\`\`

**Qué revisar**

- **Cancelación:** pasa siempre un \`AbortSignal\` y compruébalo antes de emitir cada evento.
- **Aprobaciones:** una herramienta con \`requiresApproval\` debe esperar una decisión explícita del usuario; nunca ejecutarla de forma implícita.
- **Errores:** guarda el mensaje con estado \`error\` y permite reintentar sin duplicar el turno del usuario.

${lens === 'review' ? 'Como revisor, añadiría una prueba que verifique que una aprobación rechazada no deja la tarjeta en estado pendiente.' : 'Con ese límite, el adaptador mock y un futuro adaptador MCP son intercambiables.'}`;
  }

  if (lens === 'review') {
    return `### Lectura rápida

Sobre **«${topic}»**, empezaría validando tres cosas antes de añadir funcionalidad:

- **Contrato explícito.** Que la UI dependa de \`ChatProvider\` y no de una implementación concreta.
- **Estados límite.** Streaming cancelado, herramienta pendiente tras cerrar la app y errores de red deben tener representación visual.
- **Datos locales.** Los chats solo pueden vivir en el dispositivo; Supabase debe limitarse a autenticación y perfil.

\`\`\`ts
if (call.requiresApproval && call.status === 'pending') {
  const decision = await requestApproval(call);
  if (decision === 'rejected') return markRejected(call);
}
\`\`\`

**Siguiente paso:** escribe una prueba para el camino *rechazar → continuar respondiendo* antes de conectar herramientas reales.`;
  }

  return `Como **${agent.name}**, resumiría **«${topic}»** en una idea: mantener el núcleo pequeño y explícito.

- **Ahora:** la app ya separa autenticación (Supabase) de todo lo demás, que vive en tu dispositivo.
- **Después:** el adaptador de chat es la única pieza que cambiará cuando conectemos MCP, terminal o Git.
- **Criterio de éxito:** puedes borrar la carpeta del proveedor mock y reemplazarla por otro adaptador sin tocar la interfaz.

${lens === 'architecture' ? 'Mi recomendación es documentar el contrato antes de sumar herramientas: los permisos serán parte de la UX, no un detalle técnico.' : 'Si quieres, dame un caso concreto y lo convierto en un plan de pasos con ejemplos de código.'}`;
}

function fileReviewResponse(
  agent: Agent,
  file: string,
  wantsCommand: boolean,
): string {
  const lens = agentLens(agent);
  const className = file.split('/').pop()?.replace(/\.(tsx?|jsx?)$/, '') ?? file;

  let finding: string;
  if (file.includes('localStore')) {
    finding =
      'El guardado agrupa escrituras cada 140 ms y delega el archivo a Rust, así que el streaming no golpea el disco en cada token.';
  } else if (file.includes('workspaceStore')) {
    finding =
      'La persistencia usa `partialize` para guardar solo `workspaces`: el estado efímero de streaming y las aprobaciones nunca se escriben en disco.';
  } else if (file.includes('AuthProvider')) {
    finding =
      'El listener de auth solo actualiza estado; la carga del perfil ocurre en un efecto separado para evitar deadlocks con el lock interno de Supabase.';
  } else if (file.includes('mockProvider')) {
    finding =
      'El adaptador emite texto por deltas y espera la decisión de aprobación antes de continuar. La UI no conoce nada del transporte.';
  } else if (file.includes('types')) {
    finding =
      'Los estados de herramienta (`pending`, `running`, `completed`, `rejected`, `expired`) cubren el ciclo completo de permisos.';
  } else {
    finding =
      'El contrato de proveedor mantiene la UI desacoplada: texto, acciones de herramienta y cancelación viajan como eventos.';
  }

  const closing =
    lens === 'review'
      ? '**Riesgo principal:** si una aprobación queda pendiente y la app se cierra, el mensaje debe normalizarse a `expired` al rehidratar para no mostrar botones muertos.'
      : lens === 'architecture'
        ? '**Siguiente decisión:** define qué herramientas requerirán aprobación explícita y cuáles serán de solo lectura.'
        : '**Sugerencia:** añade una prueba de integración que cubra aprobar, rechazar y cancelar durante una herramienta pendiente.';

  return `### Revisión de \`${file}\`

He leído **\`${file}\`** y esto es lo que destacaría en \`${className}\`:

- ${finding}
- La cancelación viaja con \`AbortSignal\` hasta cada espera, por lo que detener la respuesta no deja promesas huérfanas.
- Las herramientas de solo lectura se muestran colapsadas; las que requieren permiso se abren y esperan una acción explícita.

${closing}${wantsCommand ? '' : '\n\nSi quieres, puedo ejecutar la suite de pruebas para validar la revisión.'}`;
}

function toolApprovedResponse(command: string, output: string, hadFile: boolean): string {
  const firstLine = output.split('\n').find((line) => line.trim().length > 0) ?? 'Completado';
  return `### Comando ejecutado

\`${command}\` terminó correctamente. Resultado principal: **${firstLine.replace(/^[✓ ]+/, '')}**.

${hadFile ? 'Con la lectura del archivo y la validación juntos, no veo bloqueos para continuar.' : 'La validación no reportó incidencias.'} Puedes revisar la salida completa en la tarjeta de la herramienta.

**Siguiente paso sugerido:** ${hadFile ? 'convertir los hallazgos en cambios pequeños y volver a ejecutar las pruebas antes del commit.' : 'hacer el cambio más pequeño posible y repetir esta validación.'}`;
}

function toolRejectedResponse(hadFile: boolean): string {
  return `Entendido: **no ejecutaré el comando**. No se ha lanzado ningún proceso en tu equipo.

${hadFile ? 'La revisión del archivo queda como referencia. ' : ''}Si cambias de opinión, puedes pedírmelo de nuevo y lo dejaré pendiente de aprobación. También puedo proponerte los pasos para ejecutar la validación manualmente.`;
}

const DELEGATION_TRIGGER =
  /\b(dile|decirle|pide|pídele|pedir|pregunta|pregúntale|avisa|avísale|delega|delégale|manda|mande|mándale|env[ií]a|envíe|envíale|habla|háblale|mensaje)\b/i;

/** En modo simulado reconoce «dile a Bot X que …» para mostrar la delegación real en la UI. */
function findMockDelegation(
  request: ChatRequest,
  prompt: string,
): { target: Agent; message: string } | null {
  if ((request.delegationDepth ?? 0) >= 2) return null;
  const directory = (request.agents ?? [])
    .filter(
      (candidate) =>
        candidate.kind !== 'group' &&
        candidate.id !== request.agent.id &&
        (!request.group || request.group.memberIds.includes(candidate.id)),
    )
    .filter((candidate) => candidate.name.trim().length > 0);
  if (directory.length === 0 || !DELEGATION_TRIGGER.test(prompt)) return null;

  const lower = prompt.toLocaleLowerCase('es');
  const sorted = [...directory].sort((a, b) => b.name.length - a.name.length);
  for (const target of sorted) {
    const name = target.name.trim();
    const needle = name.toLocaleLowerCase('es');
    const index = lower.indexOf(needle);
    if (index === -1) continue;
    const before = index > 0 ? lower[index - 1] : '';
    const after = lower[index + needle.length] ?? '';
    if (/[\p{L}\p{N}]/u.test(before) || /[\p{L}\p{N}]/u.test(after)) continue;
    let message = prompt.slice(index + name.length).trim();
    message = message.replace(/^(?:,\s*)?(?:que|para\s+que|a\s+que)\s+/i, '').trim();
    message = message.replace(/^[,:;.-]+\s*/, '').trim();
    return { target, message: message || prompt };
  }
  return null;
}

const GROUP_MESSAGE_TRIGGER =
  /\b(manda|mandar|mande|mándale|env[ií]a|envíe|env[ií]ale|enviar|publica|publique|publicar|escribe|escriba|escribir|avisa|avise|avísale|avisar|pon|poner|mensaje|dile|decirle|diga)\b/i;

/** En modo simulado reconoce «manda un mensaje al grupo X» y lo publica de verdad en el chat del grupo. */
function findMockGroupTarget(
  request: ChatRequest,
  prompt: string,
): { group: Agent; message: string } | null {
  if ((request.groupRelayDepth ?? 0) >= 1) return null;
  const groups = (request.agents ?? []).filter(
    (candidate) =>
      candidate.kind === 'group' &&
      (!request.group?.id || candidate.id !== request.group.id),
  );
  if (groups.length === 0) return null;
  if (!/\bgrupo\b/i.test(prompt) || !GROUP_MESSAGE_TRIGGER.test(prompt)) return null;
  const lower = prompt.toLocaleLowerCase('es');
  const sorted = [...groups].sort((a, b) => b.name.length - a.name.length);
  let target = sorted.find((group) => {
    const name = group.name.trim().toLocaleLowerCase('es');
    return name.length > 0 && lower.includes(name);
  });
  if (!target && groups.length === 1 && /\bgrupo\b/i.test(prompt)) target = groups[0];
  if (!target) return null;

  const groupName = target.name.trim().toLocaleLowerCase('es');
  let message = prompt;
  const quotes = [...prompt.matchAll(/[«"“']([^«»"“”']{2,})[»"”']/g)]
    .map((match) => match[1].trim())
    .filter((text) => text.toLocaleLowerCase('es') !== groupName);
  if (quotes.length > 0) {
    message = quotes[quotes.length - 1];
  } else {
    const colon = prompt.match(/[:：]\s*([\s\S]+)$/);
    if (colon && colon[1].trim().length > 1) {
      message = colon[1].trim();
    } else {
      const index = lower.indexOf(groupName);
      if (index >= 0) {
        let rest = prompt.slice(index + groupName.length).replace(/^[»"”'.,:;\s-]+/, '').trim();
        rest = rest
          .replace(/^(?:que\s+diga|diciendo|con\s+el\s+mensaje|el\s+mensaje(?:\s+es)?|que)\s*:?\s*/i, '')
          .trim();
        if (rest.length > 1) message = rest;
      }
    }
  }
  return { group: target, message: message.slice(0, 8000) };
}

function findMockMemoryIntent(
  prompt: string,
): { action: 'remember' | 'forget'; value: string } | null {
  const remember = prompt.match(
    /\b(?:recuerda(?:te)?|memoriza|guarda en (?:tu )?memoria)\b(?:\s+que)?\s*[:\-]?\s*([\s\S]+)/i,
  );
  if (remember && remember[1].trim().length > 2) {
    return {
      action: 'remember',
      value: remember[1].trim().replace(/^[«"']+|[»"']+$/g, '').trim(),
    };
  }
  const forget = prompt.match(
    /\b(?:olvida(?:te)?|borra de (?:tu )?memoria|forget)\b(?:\s+que)?\s*[:\-]?\s*([\s\S]+)/i,
  );
  if (forget && forget[1].trim().length > 1) {
    return {
      action: 'forget',
      value: forget[1].trim().replace(/^[«"']+|[»"']+$/g, '').trim(),
    };
  }
  return null;
}

export class MockChatProvider implements ChatProvider {
  readonly id = 'mock';
  readonly label = 'Mock local';
  readonly description = 'Respuestas simuladas en tu dispositivo, sin red ni modelo real.';

  async sendMessage(
    request: ChatRequest,
    handlers: ChatHandlers,
    signal: AbortSignal,
  ): Promise<void> {
    const { agent, prompt } = request;

    const delegation = findMockDelegation(request, prompt);
    if (delegation) {
      const { target, message } = delegation;
      const nowIso = new Date().toISOString();
      const runningCall: ToolCall = {
        id: generateId('tool'),
        kind: 'agent',
        title: `Mensaje para ${target.name}`,
        target: target.name,
        description: `Delegado por ${agent.name}`,
        input: truncate(message, 800),
        requiresApproval: false,
        status: 'running',
        createdAt: nowIso,
        simulated: true,
      };
      await sleep(240, signal);
      await streamText(`Voy a avisar a **${target.name}**.\n\n`, handlers, signal, 12);
      await Promise.resolve(handlers.onToolCall?.(runningCall));
      throwIfAborted(signal);

      let delegatedText = '';
      await new MockChatProvider().sendMessage(
        {
          ...request,
          agent: target,
          conversationId: `${request.conversationId}:mock-sub`,
          prompt: message,
          messages: [
            {
              id: `mock_sub_${runningCall.id}`,
              role: 'user',
              content: message,
              createdAt: nowIso,
              status: 'done',
            },
          ],
          group: null,
          delegationDepth: (request.delegationDepth ?? 0) + 1,
        },
        {
          onTextDelta: (delta) => {
            if (delta) delegatedText += delta;
          },
          onToolCall: handlers.onToolCall,
          onGroupMessage: handlers.onGroupMessage,
          onOpenCodeSession: handlers.onOpenCodeSession,
        },
        signal,
      );
      throwIfAborted(signal);

      const finished = delegatedText.trim() || `${target.name} no respondió nada.`;
      await Promise.resolve(
        handlers.onToolCall?.({
          ...runningCall,
          status: 'completed',
          output: truncate(finished, 12000),
        }),
      );
      await sleep(140, signal);
      await streamText(
        `\n\n**${target.name}** me ha respondido:\n\n${finished}`,
        handlers,
        signal,
        14,
      );
      return;
    }

    const groupTarget = findMockGroupTarget(request, prompt);
    if (groupTarget) {
      const { group, message } = groupTarget;
      const nowIso = new Date().toISOString();
      const runningCall: ToolCall = {
        id: generateId('tool'),
        kind: 'group',
        title: `Mensaje al grupo ${group.name}`,
        target: group.name,
        description: `Enviado por ${agent.name}`,
        input: truncate(message, 800),
        requiresApproval: false,
        status: 'running',
        createdAt: nowIso,
        simulated: true,
      };
      await sleep(200, signal);
      await streamText(`Voy a publicar el mensaje en el grupo **${group.name}**.\n\n`, handlers, signal, 12);
      await Promise.resolve(handlers.onToolCall?.(runningCall));
      throwIfAborted(signal);

      let delivery: { delivered: boolean; detail: string } | void;
      try {
        delivery = await Promise.resolve(
          handlers.onGroupMessage?.({
            groupId: group.id,
            groupName: group.name,
            senderAgentId: agent.id,
            senderName: agent.name,
            message,
            sourceConversationId: request.conversationId,
          }),
        );
      } catch {
        delivery = { delivered: false, detail: `No se pudo publicar el mensaje en el grupo «${group.name}».` };
      }
      throwIfAborted(signal);
      const delivered = delivery?.delivered === true;
      const detail =
        delivery?.detail ||
        (delivered
          ? `Mensaje publicado en el grupo «${group.name}».`
          : `No se pudo publicar el mensaje en el grupo «${group.name}».`);
      await Promise.resolve(
        handlers.onToolCall?.({
          ...runningCall,
          status: delivered ? 'completed' : 'failed',
          output: truncate(detail, 12000),
        }),
      );
      await sleep(120, signal);
      await streamText(detail, handlers, signal, 14);
      return;
    }

    const memoryIntent = findMockMemoryIntent(prompt);
    if (memoryIntent) {
      const { action, value } = memoryIntent;
      const nowIso = new Date().toISOString();
      const memoryAuto = shouldAutoApprove({
        autonomy: agent.autonomy,
        source: 'memory',
      });
      const pendingCall: ToolCall = {
        id: generateId('tool'),
        kind: 'memory',
        title: memoryAuto
          ? action === 'remember'
            ? 'Recordar (autonomía)'
            : 'Olvidar recuerdo (autonomía)'
          : action === 'remember'
            ? 'Recordar (requiere aprobación)'
            : 'Olvidar recuerdo (requiere aprobación)',
        target: truncate(value, 120),
        description: memoryAuto
          ? 'Ejecutado automáticamente según la autonomía del bot.'
          : action === 'remember'
            ? 'Propuesta de recuerdo para la memoria local del bot. No se guarda hasta que lo apruebes.'
            : 'Propuesta para olvidar recuerdos que coincidan. Requiere tu aprobación.',
        input: truncate(value, 800),
        requiresApproval: !memoryAuto,
        status: memoryAuto ? 'running' : 'pending',
        createdAt: nowIso,
        simulated: true,
      };
      await sleep(180, signal);
      const decision = memoryAuto
        ? { approved: true }
        : parseToolDecision(await Promise.resolve(handlers.onToolCall?.(pendingCall)));
      throwIfAborted(signal);
      if (memoryAuto) {
        await Promise.resolve(handlers.onToolCall?.(pendingCall));
      }
      if (!decision.approved) {
        const detail =
          action === 'remember'
            ? 'Entendido: no guardaré ese recuerdo sin tu aprobación.'
            : 'Entendido: no modificaré tu memoria sin tu aprobación.';
        await Promise.resolve(
          handlers.onToolCall?.({
            ...pendingCall,
            status: 'rejected',
            output: 'El usuario rechazó la propuesta.',
          }),
        );
        await streamText(detail, handlers, signal, 14);
        return;
      }
      await Promise.resolve(
        handlers.onToolCall?.({
          ...pendingCall,
          status: 'running',
          requiresApproval: false,
        }),
      );
      const result =
        action === 'remember'
          ? await Promise.resolve(handlers.onRemember?.(value))
          : await Promise.resolve(handlers.onForgetMemory?.(value));
      throwIfAborted(signal);
      const ok = result?.ok === true;
      const detail =
        result?.detail ||
        (ok
          ? action === 'remember'
            ? 'Recuerdo guardado.'
            : 'Recuerdos olvidados.'
          : 'La memoria local no está disponible en este contexto.');
      await Promise.resolve(
        handlers.onToolCall?.({
          ...pendingCall,
          status: ok ? 'completed' : 'failed',
          requiresApproval: false,
          output: truncate(detail, 12000),
        }),
      );
      await streamText(detail, handlers, signal, 14);
      return;
    }

    if (/\b(preg[uú]ntame|hazme una pregunta|pide mi opini[oó]n)\b/i.test(prompt)) {
      const nowIso = new Date().toISOString();
      const questionText = '¿Qué opción prefieres?';
      const questionOptions = ['Opción A', 'Opción B'];
      const questionReason = 'Modo simulado · pregunta estructurada de prueba';
      const questionCall: ToolCall = {
        id: generateId('tool'),
        kind: 'question',
        title: 'Pregunta al usuario',
        target: questionText,
        description: questionReason,
        input: questionText,
        requiresApproval: false,
        status: 'pending',
        createdAt: nowIso,
        simulated: true,
        question: { text: questionText, options: questionOptions, reason: questionReason },
      };
      await sleep(180, signal);
      await Promise.resolve(handlers.onToolCall?.(questionCall));
      throwIfAborted(signal);
      const answer = await Promise.resolve(
        handlers.onAskPerson?.({
          toolCallId: questionCall.id,
          question: questionText,
          options: questionOptions,
          reason: questionReason,
        }),
      );
      throwIfAborted(signal);
      const cleanAnswer = typeof answer === 'string' ? answer.trim() : '';
      if (!cleanAnswer) {
        await Promise.resolve(
          handlers.onToolCall?.({
            ...questionCall,
            status: 'rejected',
            output: 'El usuario omitió o no respondió la pregunta.',
          }),
        );
        await streamText('Entendido, seguimos sin esa respuesta.', handlers, signal, 14);
        return;
      }
      await Promise.resolve(
        handlers.onToolCall?.({
          ...questionCall,
          status: 'completed',
          output: cleanAnswer,
          question: { text: questionText, options: questionOptions, reason: questionReason, answer: cleanAnswer },
        }),
      );
      await streamText(`Gracias, el usuario respondió: **${cleanAnswer}**.`, handlers, signal, 14);
      return;
    }

    const wantsFile =
      /\b(lee|leer|abre|abrir|revisa|revisar|inspecciona|analiza|mira|read|open|review|inspect|analyze|check)\b/i.test(
        prompt,
      ) &&
      /\b(archivo|file|c[oó]digo|code|provider|proveedor|store|componente|component|repo|m[oó]dulo|module|auth|supabase|snippet|tipos?|types?)\b/i.test(
        prompt,
      );
    const wantsCommand =
      /\b(ejecuta|ejecutar|corre|correr|lanza|lanzar|valida|validar|run|execute|validate|launch)\b/i.test(
        prompt,
      ) &&
      /\b(test|tests|pruebas|comando|command|npm|pnpm|build|typecheck|git)\b/i.test(prompt);

    await sleep(420, signal);

    if (wantsFile) {
      const file = resolveFile(prompt);
      await streamText(
        `Voy a inspeccionar \`${file}\` antes de responder. `,
        handlers,
        signal,
        14,
      );
      await sleep(240, signal);

      const readCall: ToolCall = {
        id: generateId('tool'),
        kind: 'read_file',
        title: 'Leer archivo',
        target: file,
        description: 'Lectura de solo lectura · sin permisos de escritura',
        requiresApproval: false,
        status: 'completed',
        output: FILE_SNIPPETS[file],
        createdAt: new Date().toISOString(),
        simulated: true,
      };
      await Promise.resolve(handlers.onToolCall?.(readCall));
      throwIfAborted(signal);
      await sleep(180, signal);
      await streamText('\n\n', handlers, signal, 1);
    }

    if (wantsCommand) {
      const plan = resolveCommand(prompt);
      const commandAuto = shouldAutoApprove({
        autonomy: agent.autonomy,
        source: 'local',
        toolName: 'run_command',
        kind: 'run_command',
      });
      const intro = commandAuto
        ? `Voy a validar ejecutando \`${plan.command}\` (modo autónomo).`
        : wantsFile
          ? `Para validar la revisión, quiero ejecutar \`${plan.command}\`. Lo dejo pendiente de tu aprobación antes de lanzarlo.`
          : `Puedo validarlo ejecutando \`${plan.command}\`. Necesito tu aprobación antes de lanzar el comando.`;
      await streamText(intro, handlers, signal, 15);
      await sleep(260, signal);

      const pendingCall: ToolCall = {
        id: generateId('tool'),
        kind: 'run_command',
        title: commandAuto ? 'Ejecutar comando (autonomía)' : 'Ejecutar comando',
        target: plan.command,
        description: commandAuto
          ? `${plan.description} · ejecutado automáticamente por el modo autónomo.`
          : plan.description,
        input: `$ ${plan.command}`,
        requiresApproval: !commandAuto,
        status: commandAuto ? 'running' : 'pending',
        createdAt: new Date().toISOString(),
        simulated: true,
      };

      const decision = commandAuto
        ? { approved: true }
        : parseToolDecision(await Promise.resolve(handlers.onToolCall?.(pendingCall)));
      throwIfAborted(signal);

      if (decision.approved) {
        await sleep(620, signal);
        const finishedCall: ToolCall = {
          ...pendingCall,
          status: 'completed',
          output: plan.output,
        };
        await Promise.resolve(handlers.onToolCall?.(finishedCall));
        throwIfAborted(signal);
        await streamText('\n\n', handlers, signal, 1);
        await streamText(
          toolApprovedResponse(plan.command, plan.output, wantsFile),
          handlers,
          signal,
          15,
        );
      } else {
        await streamText('\n\n', handlers, signal, 1);
        await streamText(toolRejectedResponse(wantsFile), handlers, signal, 15);
      }
      return;
    }

    if (wantsFile) {
      const file = resolveFile(prompt);
      await streamText(fileReviewResponse(agent, file, false), handlers, signal, 15);
      return;
    }

    await streamText(generalResponse(agent, prompt), handlers, signal, 15);
  }
}
