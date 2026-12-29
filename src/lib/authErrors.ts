/**
 * Traduce errores de Supabase Auth a mensajes en español, sin exponer
 * detalles internos del servidor al usuario.
 */
export function mapAuthError(error: unknown): string {
  const raw =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : typeof error === 'string'
        ? error
        : '';
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const haystack = `${code} ${raw}`.toLowerCase();

  if (!raw && !code) return 'No se pudo completar la operación. Inténtalo de nuevo.';

  if (haystack.includes('invalid login credentials') || haystack.includes('invalid_credentials')) {
    return 'Correo o contraseña incorrectos. Verifica tus datos e inténtalo de nuevo.';
  }
  if (haystack.includes('email not confirmed') || haystack.includes('email_not_confirmed')) {
    return 'Tu correo aún no está confirmado. Revisa tu bandeja de entrada y pulsa el enlace de verificación.';
  }
  if (
    haystack.includes('user already registered') ||
    haystack.includes('already been registered') ||
    haystack.includes('user_already_exists') ||
    haystack.includes('email_exists')
  ) {
    return 'Ya existe una cuenta con este correo. Prueba a iniciar sesión.';
  }
  if (haystack.includes('weak password') || haystack.includes('weak_password')) {
    return 'La contraseña es demasiado débil. Usa al menos 8 caracteres con letras y números.';
  }
  if (haystack.includes('password should be at least') || haystack.includes('password is too short')) {
    return 'La contraseña es demasiado corta. Usa al menos 8 caracteres.';
  }
  if (
    haystack.includes('rate limit') ||
    haystack.includes('too many requests') ||
    haystack.includes('over_email_send_rate_limit') ||
    haystack.includes('for security purposes')
  ) {
    return 'Demasiados intentos. Espera unos minutos antes de volver a intentarlo.';
  }
  if (
    haystack.includes('failed to fetch') ||
    haystack.includes('networkerror') ||
    haystack.includes('network request failed') ||
    haystack.includes('load failed') ||
    haystack.includes('fetch failed')
  ) {
    return 'No se pudo conectar con Supabase. Revisa tu conexión a internet e inténtalo de nuevo.';
  }
  if (
    haystack.includes('error sending recovery email') ||
    haystack.includes('error sending confirmation email') ||
    haystack.includes('error sending magic link') ||
    haystack.includes('smtp')
  ) {
    return 'No se pudo enviar el correo en este momento. Inténtalo de nuevo en unos minutos.';
  }
  if (haystack.includes('signups not allowed') || haystack.includes('signup_disabled')) {
    return 'El registro de nuevas cuentas está deshabilitado en este momento.';
  }
  if (
    haystack.includes('provider is not enabled') ||
    haystack.includes('unsupported provider') ||
    haystack.includes('oauth_provider')
  ) {
    return 'Este proveedor de inicio de sesión no está habilitado en Supabase todavía.';
  }
  if (haystack.includes('no se pudo abrir el navegador')) {
    return 'No se pudo abrir tu navegador para completar el inicio de sesión. Inténtalo de nuevo.';
  }
  if (haystack.includes('email address is invalid') || haystack.includes('validation_failed')) {
    return 'Introduce un correo electrónico válido.';
  }
  if (haystack.includes('same password') || haystack.includes('same_password')) {
    return 'La nueva contraseña debe ser distinta de la anterior.';
  }
  if (haystack.includes('session') && haystack.includes('expired')) {
    return 'Tu sesión ha caducado. Vuelve a iniciar sesión.';
  }

  return 'No se pudo completar la operación. Inténtalo de nuevo en unos instantes.';
}
