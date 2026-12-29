import {
  LEGAL_CONTACT_EMAIL,
  PRIVACY_EFFECTIVE_DATE,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from '../../lib/constants';

/** Política de Privacidad base; debe revisarse con asesoría legal antes de publicar. */
export function PrivacyContent() {
  return (
    <article className="space-y-7 text-[13.5px] leading-[1.75] text-ink-2">
      <header className="rounded-xl border border-line bg-canvas/60 px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-4">
          <span className="text-accent">Versión {PRIVACY_VERSION}</span>
          <span aria-hidden="true">·</span>
          <span>Vigente desde el {PRIVACY_EFFECTIVE_DATE}</span>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-3">
          Esta Política explica qué datos trata Cognisphere Bot, dónde se guardan y cómo puedes
          controlarlos. Forma parte de los Términos y Condiciones (versión {TERMS_VERSION}).
        </p>
      </header>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">1. Responsable</h3>
        <p>
          El responsable del tratamiento es el titular de Cognisphere Bot. Para cualquier consulta o
          solicitud relacionada con privacidad puedes escribir a{' '}
          <span className="font-medium text-ink">{LEGAL_CONTACT_EMAIL}</span>.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          2. Qué datos tratamos
        </h3>
        <ul className="list-disc space-y-1.5 pl-5 marker:text-ink-4">
          <li>
            <strong className="font-medium text-ink">Cuenta y perfil (Supabase).</strong> Correo
            electrónico, nombre completo, identificador de usuario, fecha de registro y versión y
            fecha de aceptación de los Términos. Si usas Google o GitHub, recibimos el identificador
            y los datos básicos de perfil que autorices (nombre, correo, usuario).
          </li>
          <li>
            <strong className="font-medium text-ink">Datos locales (tu dispositivo).</strong>{' '}
            Agentes, prompts, grupos, conversaciones, mensajes, memoria, habilidades, rutinas,
            plantillas, mascotas, preferencias, carpeta de proyecto vinculada y copias de
            seguridad. En la app de escritorio se guardan cifrados en reposo (AES-256-GCM).
          </li>
          <li>
            <strong className="font-medium text-ink">Claves y secretos.</strong> Tus claves de
            proveedores BYOK y secretos de servidores MCP se guardan por usuario en el keychain del
            sistema operativo o, si no está disponible, en un archivo local cifrado con permisos
            restringidos. Nunca se envían a Supabase ni se incluyen en las copias `.cogni`.
          </li>
          <li>
            <strong className="font-medium text-ink">Sesión local.</strong> Los tokens de sesión de
            Supabase Auth se guardan cifrados en tu dispositivo para mantener la sesión.
          </li>
          <li>
            <strong className="font-medium text-ink">Metadatos técnicos.</strong> La app no incluye
            telemetría ni analítica. Las llamadas a proveedores externos, OpenCode o servidores MCP
            los realiza tu equipo conforme a la configuración que tú actives.
          </li>
        </ul>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          3. Finalidades y bases jurídicas
        </h3>
        <p>
          Tratamos los datos de cuenta para prestar el servicio de autenticación, gestionar tu
          perfil y registrar la aceptación de los Términos (ejecución del contrato). Los datos
          locales se tratan en tu propio equipo para que la aplicación funcione. El envío de
          contexto a los proveedores de IA, OpenCode o servidores MCP que configures se realiza
          porque tú lo solicitas al activar esas herramientas. El cumplimiento legal y la seguridad
          se basan en nuestros intereses legítimos y obligaciones aplicables.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          4. Con quién se comparten
        </h3>
        <ul className="list-disc space-y-1.5 pl-5 marker:text-ink-4">
          <li>
            <strong className="font-medium text-ink">Supabase</strong> como proveedor de
            autenticación y base de datos del perfil.
          </li>
          <li>
            <strong className="font-medium text-ink">Google o GitHub</strong> si eliges iniciar
            sesión con ellos.
          </li>
          <li>
            <strong className="font-medium text-ink">Proveedores de IA que tú configures</strong>{' '}
            (por ejemplo OpenRouter, OpenAI, Anthropic, Gemini u otros): reciben el prompt,
            instrucciones, memoria, habilidades e historial necesario cuando generas una respuesta.
          </li>
          <li>
            <strong className="font-medium text-ink">OpenCode y servidores MCP externos</strong>{' '}
            que tú actives: reciben el contexto y pueden acceder a la carpeta vinculada o a los
            sistemas que configures, conforme a sus propias políticas.
          </li>
          <li>
            <strong className="font-medium text-ink">Autoridades</strong> cuando exista una
            obligación legal.
          </li>
        </ul>
        <p>
          No vendemos tus datos personales. Los chats, agentes, memoria, habilidades y rutinas no se
          almacenan en Supabase ni en servidores nuestros.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          5. Transferencias internacionales y terceros
        </h3>
        <p>
          Supabase, Google, GitHub y los proveedores de IA o MCP que elijas pueden tratar datos en
          países distintos al tuyo. Cada proveedor aplica sus propias garantías y políticas de
          privacidad; te recomendamos revisarlas antes de configurar sus claves o servidores.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          6. Conservación y eliminación
        </h3>
        <p>
          Los datos de perfil se conservan mientras mantengas tu cuenta. Los datos locales
          permanecen en tu dispositivo hasta que los borres desde Ajustes o desinstales la app. La
          copia automática local cifrada se conserva para recuperación hasta que limpies los datos
          de la aplicación. Las copias `.cogni` que exportes quedan bajo tu control. Puedes
          solicitar la eliminación de tu cuenta escribiendo a {LEGAL_CONTACT_EMAIL}.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          7. Tus derechos
        </h3>
        <p>
          Puedes solicitar acceso, rectificación, supresión, oposición, limitación o portabilidad de
          tus datos de cuenta, así como retirar tu consentimiento, escribiendo a{' '}
          {LEGAL_CONTACT_EMAIL}. También puedes reclamar ante la autoridad de protección de datos de
          tu lugar de residencia. La mayor parte de tus datos (agentes, chats, memoria, habilidades,
          rutinas, copias) puedes gestionarla directamente desde la app.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          8. Seguridad
        </h3>
        <p>
          Aplicamos cifrado AES-256-GCM al workspace, la sesión, las copias automáticas y los
          fallbacks de claves; Argon2id + AES-256-GCM en copias `.cogni`; y almacenamiento de
          secretos en el keychain del sistema operativo cuando está disponible. Ningún sistema es
          infalible: protege el acceso a tu equipo, usa contraseñas robustas y mantén copias
          seguras.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          9. Menores y cambios
        </h3>
        <p>
          La app se dirige a personas mayores de edad con capacidad legal. Podemos actualizar esta
          Política para reflejar cambios del producto o legales; publicaremos la nueva versión y su
          fecha dentro de la aplicación. Si los cambios son materiales, te pediremos que los
          aceptes de nuevo cuando corresponda.
        </p>
      </section>
    </article>
  );
}
