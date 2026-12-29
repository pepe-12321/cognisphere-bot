import {
  LEGAL_CONTACT_EMAIL,
  TERMS_EFFECTIVE_DATE,
  TERMS_VERSION,
} from '../../lib/constants';

/**
 * Texto base de Términos y Condiciones para el MVP.
 * Antes de publicar, revísalo con asesoría legal en tu jurisdicción.
 */
export function TermsContent() {
  return (
    <article className="space-y-7 text-[13.5px] leading-[1.75] text-ink-2">
      <header className="rounded-xl border border-line bg-canvas/60 px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-4">
          <span className="text-accent">Versión {TERMS_VERSION}</span>
          <span aria-hidden="true">·</span>
          <span>Vigente desde el {TERMS_EFFECTIVE_DATE}</span>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-3">
          Estos términos regulan el uso de la aplicación de escritorio Cognisphere Bot. Léelos con
          calma antes de crear tu cuenta.
        </p>
      </header>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          1. Aceptación de los Términos
        </h3>
        <p>
          Al crear una cuenta, marcar la casilla de aceptación o utilizar Cognisphere Bot, aceptas
          quedar vinculado por estos Términos y Condiciones. Si no estás de acuerdo, no utilices la
          aplicación. Para registrarte debes ser mayor de edad y tener capacidad legal para
          celebrar este acuerdo.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          2. Qué es Cognisphere Bot
        </h3>
        <p>
          Cognisphere Bot es una aplicación de escritorio <strong className="font-medium text-ink">local-first</strong>{' '}
          orientada a desarrolladores. Permite crear agentes y grupos de bots locales, conversar
          con ellos, delegar tareas entre agentes y utilizar herramientas locales y externas
          configuradas por ti, como MCP, acceso al proyecto local, Git, terminal, OpenCode u otros
          servidores MCP. Los agentes, grupos, habilidades, rutinas, memorias, conversaciones y
          preferencias se guardan en tu dispositivo, cifrados en reposo cuando usas la aplicación
          de escritorio.
        </p>
        <p>
          Las respuestas se generan mediante proveedores de modelos de IA de terceros que tú
          configuras aportando tus propias claves (BYOK), o mediante OpenCode y otros agentes
          locales que tú actives. Sin proveedores configurados, la aplicación puede usar un modo
          simulado con fines de prueba. Las respuestas y acciones generadas por IA pueden contener
          errores: revísalas antes de usarlas y no las consideres asesoramiento técnico, legal o
          profesional definitivo.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          3. Cuenta y seguridad
        </h3>
        <p>
          La autenticación se gestiona a través de Supabase Auth. Eres responsable de mantener la
          confidencialidad de tus credenciales y de la actividad realizada desde tu cuenta. Debes
          proporcionar un correo electrónico válido y mantener actualizada tu información.
        </p>
        <p>
          La sesión se conserva localmente en tu dispositivo para que no tengas que iniciar sesión
          cada vez que abras la aplicación. Si detectas un acceso no autorizado, cambia tu
          contraseña y cierra la sesión en los dispositivos que ya no utilices.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          4. Datos y privacidad
        </h3>
        <p>
          El diseño de Cognisphere Bot separa deliberadamente lo local de lo remoto:
        </p>
        <ul className="list-disc space-y-1.5 pl-5 marker:text-ink-4">
          <li>
            <strong className="font-medium text-ink">Datos locales.</strong> Tus agentes, system
            prompts, descripciones, grupos, habilidades, rutinas, memorias, conversaciones,
            mensajes, borradores y preferencias de interfaz se guardan únicamente en el
            almacenamiento local de tu dispositivo. No se envían a Supabase ni a nuestros
            servidores; solo el contexto necesario se envía al proveedor de IA que tú configures en
            BYOK al generar una respuesta, o a los servidores MCP externos y a OpenCode que tú
            actives.
          </li>
          <li>
            <strong className="font-medium text-ink">Datos en la nube.</strong> Supabase se utiliza
            exclusivamente para autenticación y para la tabla de perfil, que almacena tu correo
            electrónico, nombre completo, fecha de registro, versión de los Términos aceptada y
            marca temporal de aceptación.
          </li>
          <li>
            <strong className="font-medium text-ink">Modelos de IA y herramientas locales.</strong>{' '}
            La app funciona estrictamente como BYOK: tú aportas tus propias claves de los
            proveedores de IA que elijas. Al pedir una respuesta, el prompt de personalidad, el
            contexto necesario y el contenido de los archivos que las herramientas MCP lean se
            envían al proveedor seleccionado por el router o al agente local OpenCode si lo activas y apruebas su
            ejecución, para generar la respuesta o realizar cambios en el proyecto. Las claves se
            guardan cifradas en tu dispositivo; las escrituras y comandos requieren tu aprobación y
            solo operan dentro de la carpeta que vincules. Tu cuenta de Supabase no se envía a esos
            proveedores ni tu historial local se almacena en ellos.
          </li>
          <li>
            <strong className="font-medium text-ink">Sin sincronización de chats.</strong> Las
            conversaciones no se sincronizan entre dispositivos. Si desinstalas la aplicación o
            borras sus datos locales, el historial se perderá de forma irreversible.
          </li>
          <li>
            <strong className="font-medium text-ink">Proveedor de autenticación.</strong> Supabase
            actúa como encargado del tratamiento de los datos de cuenta necesarios para prestar el
            servicio de autenticación, conforme a sus propias políticas y medidas de seguridad.
          </li>
          <li>
            <strong className="font-medium text-ink">Tus responsabilidades.</strong> No incluyas en
            tus conversaciones secretos, credenciales, claves de API ni datos personales sensibles
            que no estés autorizado a tratar. Eres responsable de las copias de seguridad de tu
            información local.
          </li>
        </ul>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          5. Uso aceptable
        </h3>
        <p>Te comprometes a no utilizar Cognisphere Bot para:</p>
        <ul className="list-disc space-y-1.5 pl-5 marker:text-ink-4">
          <li>Infringir leyes, derechos de terceros o derechos de propiedad intelectual.</li>
          <li>
            Introducir código malicioso, intentar eludir los controles de seguridad o acceder a
            cuentas ajenas.
          </li>
          <li>
            Automatizar el registro masivo de cuentas o abusar de los servicios de autenticación.
          </li>
          <li>
            Revender o presentar la aplicación como un servicio propio sin autorización del titular.
          </li>
        </ul>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          6. Herramientas, permisos y fases futuras
        </h3>
        <p>
          Las herramientas locales de archivos, Git y terminal solo operan dentro de la carpeta
          que vincules y las escrituras o comandos requieren tu aprobación. Los servidores MCP
          externos, OpenCode y los proveedores BYOK se ejecutan o contactan en tu equipo conforme a
          la configuración, credenciales y políticas de permisos que tú establezcas; sus propios
          términos y políticas de privacidad también resultan aplicables. Los bots pueden
          intercambiar mensajes entre ellos y publicar en grupos locales siguiendo tus
          instrucciones. Las rutinas locales se ejecutan únicamente mientras la aplicación está en
          funcionamiento y consumen tu cuota o saldo de los proveedores que configures. Eres
          responsable de revisar y aprobar las acciones antes de ejecutarlas.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          7. Propiedad intelectual y contenido del usuario
        </h3>
        <p>
          La aplicación, su marca, diseño, código y documentación pertenecen a sus respectivos
          titulares. No se te concede más derecho que el de usar la aplicación conforme a estos
          Términos. El contenido que escribas o guardes localmente sigue siendo tuyo; no
          reclamamos ningún derecho sobre tus prompts, agentes o conversaciones.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          8. Disponibilidad, garantías y responsabilidad
        </h3>
        <p>
          En esta fase el software se proporciona «tal cual» y «según disponibilidad», sin
          garantías de funcionamiento ininterrumpido, ausencia de errores o idoneidad para un fin
          concreto. La disponibilidad de Supabase o de servicios de terceros puede verse afectada
          por causas ajenas a nosotros.
        </p>
        <p>
          En la medida permitida por la ley aplicable, no seremos responsables de daños indirectos,
          pérdida de datos locales, lucro cesante o daños derivados del uso de respuestas generadas
          por modelos de IA de terceros, de herramientas activadas por ti o de decisiones tomadas a
          partir de ellas. Nada en estos Términos excluye responsabilidades que no puedan excluirse
          legalmente.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          9. Cambios en los Términos
        </h3>
        <p>
          Podemos actualizar estos Términos para reflejar cambios en el producto o en requisitos
          legales. Publicaremos la nueva versión y su fecha de vigencia dentro de la aplicación. Si
          los cambios son materiales, te pediremos que los aceptes de nuevo antes de continuar; en
          tu perfil se registrará la versión aceptada y la marca temporal correspondiente.
        </p>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
          10. Terminación y contacto
        </h3>
        <p>
          Puedes dejar de usar la aplicación en cualquier momento, cerrar tu sesión y eliminar los
          datos locales desde Ajustes. También puedes solicitar la eliminación de tu cuenta y de tu
          perfil escribiendo a <span className="font-medium text-ink">{LEGAL_CONTACT_EMAIL}</span>.
          Podemos suspender cuentas que incumplan estos Términos o comprometan la seguridad del
          servicio.
        </p>
        <p>
          Para cualquier duda sobre estos Términos puedes escribirnos a{' '}
          <span className="font-medium text-ink">{LEGAL_CONTACT_EMAIL}</span>. Se aplicará la
          legislación que resulte aplicable en tu lugar de residencia habitual, sin perjuicio de
          los derechos que te reconozca la normativa de consumo de tu país.
        </p>
      </section>
    </article>
  );
}
