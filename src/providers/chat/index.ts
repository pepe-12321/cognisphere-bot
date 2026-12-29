import type { ChatProvider } from '../../types';
import { MockChatProvider } from './mockProvider';
import { ByokRouterProvider } from './byokRouterProvider';

export type ChatProviderId = 'mock' | 'byok';

const mockProvider = new MockChatProvider();
const byokRouterProvider = new ByokRouterProvider();

/**
 * Fábrica única de proveedores de chat.
 * `byok` usa los proveedores/claves del usuario con router automático; si no
 * hay claves BYOK configuradas conserva el modo simulado offline.
 */
export function getChatProvider(id: ChatProviderId = 'byok'): ChatProvider {
  switch (id) {
    case 'mock':
      return mockProvider;
    case 'byok':
    default:
      return byokRouterProvider;
  }
}

export { MockChatProvider, ByokRouterProvider };
