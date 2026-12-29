import { describe, expect, it } from 'vitest';
import { mapAuthError } from './authErrors';

describe('mapAuthError con OAuth', () => {
  it('prioriza el aviso de proveedor no habilitado frente a validation_failed', () => {
    const message = mapAuthError({
      code: 'validation_failed',
      message: 'Unsupported provider: provider is not enabled',
    });
    expect(message).toContain('no está habilitado');
  });

  it('traduce el fallo al abrir el navegador', () => {
    expect(mapAuthError('No se pudo abrir el navegador: xdg-open falló')).toContain(
      'abrir tu navegador',
    );
  });
});
