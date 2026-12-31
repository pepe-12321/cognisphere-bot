# Cognisphere Bot

A **local-first** desktop application for developers: a chat with
personality-rich agents, history persisted on your device and a dark, sober,
premium aesthetic. **Supabase is used only for your account and profile**;
agents, prompts, conversations and messages are stored on your machine.

> **Open source (MIT):** [github.com/pepe-12321/cognisphere-bot](https://github.com/pepe-12321/cognisphere-bot) ·
> **Official website:** [cognisphere-bot.vercel.app](https://cognisphere-bot.vercel.app) ·
> **Website (source):** [github.com/pepe-12321/cognisphere-web](https://github.com/pepe-12321/cognisphere-web)

> **Current status · v0.1.1 · Local-first + BYOK + MCP + OpenCode.** The app is
> strictly **Bring Your Own Keys**: each person adds their own keys for any
> provider from Settings → BYOK (OpenRouter, OpenAI, Anthropic, Gemini, Groq,
> Mistral, DeepSeek, xAI, Together, Fireworks, Cerebras, NVIDIA, local
> Ollama/LM Studio or any OpenAI-compatible endpoint). An **automatic
> per-task router** picks provider and model, applies cooling to failing models
> and falls back across all available ones. Context is sent to the chosen
> provider to generate the answer, but **it is not stored in Supabase or
> synced**. Without BYOK keys the app keeps an offline simulated mode
> (`MockChatProvider`).

---

## What's included

- **Supabase Auth authentication** (email + password and OAuth):
  - Sign in, sign up with **mandatory** acceptance of Terms and Conditions
    (version and timestamp stored) and password recovery with PKCE.
  - **Google and GitHub** sign-in via `signInWithOAuth` (PKCE). On desktop the
    system browser opens and the return uses the `cognisphere://auth/callback`
    deep link; in web development it uses `/auth/callback`. New OAuth users
    accept the Terms at the mandatory gate before entering.
  - Persistent session encrypted in a local file with `0600` permissions (on
    Tauri) and automatic renewal.
  - Terms gate for users who have not accepted or have an older version.
- **Agents with mascots and local chats**:
  - Agent CRUD (name, description, system prompt and mascot). The model is not
    fixed per agent: it is chosen by the BYOK router based on the task.
  - **`BotAvatar` mascot system** in pure SVG: 41 preset variants (20 organic
    shapes × vibrant flat colors) with white eyes, blinking, subtle bobbing,
    tilt and a gaze that follows the cursor on hover. Visual customizer (shape,
    free color + palette and eye style) in the agent editor and in Settings →
    “Bot mascots”.
  - Multiple conversations per agent, history, “New chat”, clear chat and delete
    conversations.
  - Token-by-token streaming with a “Typing…” indicator, stop and retry; smooth
    transitions when switching bots and gradual message appearance.
  - Collapsible simulated tool cards (when using offline mode): completed file
    read and a pending command with **Approve / Reject**.
  - Persistence with Zustand `persist` in a local JSON file **encrypted with
    AES-256-GCM** (debounced in Tauri) with an automatic backup of the previous
    version.
  - **Bot groups** with simultaneous parallel responses, `@Name` mentions and
    bot-to-bot messaging (`message_agent`) and to groups (`message_group`), with
    an automatic queue when the group is busy.
  - **Local memory per bot** (`remember` / `forget_memory`) with mandatory
    human approval in a card before saving or forgetting, visible and editable
    from the agent editor.
  - **Reusable skills** with per-bot permissions and skill-declared tools
    (dynamic loading with `search_tools`), and scheduled **local routines**
    (they run while the app is open).
  - **JSON bot templates** (export/import identity, prompt and skills),
    duplicate/pin/hide bots from the sidebar.
  - **Structured `ask_person` question** (options or free text) and **typed
    `message_agent` handoffs** with task, bounds and expected format.
  - **Groups**: simultaneous responses, `@everyone`/`@all`, replying to
    messages, thread view and quick reactions.
  - **Global search (`Ctrl/Cmd+K`)** for bots, groups, conversations, messages,
    skills, routines, settings and actions; search in each chat's history.
  - **Inspired by OpenBot and Grok Bot**: see
    [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md) for the feature analysis and
    roadmap.
- **BYOK · Bring Your Own Keys + automatic per-task router**:
  - There are no preconfigured or sample keys in the app: each user adds their
    providers and keys from **Settings → BYOK**.
  - Editable presets for OpenRouter, OpenAI, Anthropic, Gemini, Groq, Mistral,
    DeepSeek, xAI, Together, Fireworks, Cerebras, NVIDIA NIM, Ollama, LM Studio
    and a custom OpenAI-compatible provider.
  - The router classifies each task (`Code`, `Review`, `Planning`, `General`),
    scores models from all active providers, spreads load across
    accounts/providers and automatically falls back on 401/403, 404/400, 429,
    5xx or network errors.
  - Keys are stored **per user** in the OS keychain (Keychain, Credential
    Manager, Secret Service) and, as a fallback, in an encrypted local file
    (`0600`). HTTP requests go out from Rust: the key never reaches the webview
    and is never in `.env`, backups or the repository.
  - **Fast mode** (enabled by default in Settings → BYOK): 12 s timeout for the
    first token, priority for models with lower measured latency, cooling of
    slow models, 6-attempt limit and compact prompt/history to reduce waits with
    free models.
- **OpenCode as coding agent (local client)**:
  - If the OpenCode CLI is installed and a folder is linked, tasks classified
    as coding are delegated to **OpenCode** (`opencode run --format json
    --standalone --auto`) with your configuration and your OpenCode MCP servers.
  - **MCP bridge with OpenCode:** Cognisphere can share its enabled MCP servers
    with each OpenCode run (temporary 0600 config via `OPENCODE_CONFIG`, deleted
    afterwards) and detect/import the MCP servers configured in OpenCode
    (`opencode.json` / `opencode.jsonc`) into the encrypted local MCP store.
  - Each run asks for explicit approval and shows OpenCode texts and tools in
    the chat as cards (`read`, `write`, `edit`, `bash`, `grep`, `glob`…).
  - The OpenCode session id is kept per conversation to continue work;
    everything can be enabled/disabled in Settings → OpenCode.
  - BYOK models can also call the `opencode_task` tool when a project is
    linked. If OpenCode is unavailable or fails, the router continues
    automatically with the BYOK providers.
- **Local project + local MCP + generic MCP client**:
  - Link a local folder (native picker on desktop) per user.
  - Local MCP tools included in the app: `list_files`, `read_file`,
    `search_text`, `write_file`, `run_command`, `git_status` and
    `opencode_task`, confined to the project root.
  - **External MCP client** for `stdio` servers (persistent JSON-RPC) and
    Streamable HTTP, with `tools/list` discovery, `tools/call` execution and
    secrets in the keychain. Included presets: **Playwright MCP**, **GitHub
    MCP**, **Context7 MCP**, **Fetch MCP** and a custom server.
  - **Per-server permissions**: `Auto read · writes ask approval` (uses MCP
    `readOnlyHint`), `Always ask approval` or `Auto-approve`. External tools are
    exposed to the BYOK router as `mcp__<server>__<tool>` and show their own card
    in the chat.
- **Encryption at rest and backups**:
  - Workspace, session and automatic backup encrypted with AES-256-GCM and a
    master key in the OS keychain (local `0600` fallback).
  - Manual `.cogni` export/import encrypted with a password (Argon2id +
    AES-256-GCM), validated by user account.
  - Restore the latest automatic backup from Settings.
- **Interface**:
  - Premium neutral dark style (`#1d1d1d` / `#191919` / `#222222`), Geist and
    Geist Mono bundled locally in `src/assets/fonts/` (own `@font-face`, no CDN
    or external requests).
  - Sidebar with New chat, “Your bots” with animated mascots, local project with
    MCP status, profile and Settings access.
  - Header with mascot and active agent, `BYOK · auto router` chip, local
    project chip, history and clear chat. Responsive with a drawer.
  - Markdown with GFM and syntax highlighting; code blocks with a copy button.
- **Settings**: profile (name), view Terms, statistics and local data cleanup,
  encrypted backups, mascot preview and customizer, BYOK management (providers,
  keys, models and router preview), local encryption and sign out.
- **Distribution**: installers for Windows, Linux and macOS with a GitHub
  Actions workflow in [`.github/workflows/release.yml`](.github/workflows/release.yml)
  and guide in [`docs/DISTRIBUTION.md`](docs/DISTRIBUTION.md).
- **Desktop security**: strict CSP (IPC + Supabase only), minimal capabilities,
  Tauri `withGlobalTauri: false`, atomic local files with private permissions.

## Stack

- **Frontend**: React 19 + TypeScript + Vite 6 + Tailwind CSS v4.
- **State**: Zustand 5 with `persist` (only the workspace is persisted).
- **Desktop**: Tauri 2 (Rust 2021) with `tauri-plugin-deep-link` and
  `tauri-plugin-single-instance` (`deep-link` feature).
- **Account backend**: Supabase (`@supabase/supabase-js`), only remote table
  `public.profiles` with RLS.
- **Markdown**: `react-markdown`, `remark-gfm`, `rehype-highlight`.
- **Tests**: Vitest.

---

## Requirements

- Node.js 22+ and npm.
- Rust **1.90 or higher** (required by `tauri-plugin-deep-link` 2.6) and Cargo.
- System dependencies for Tauri 2:
  - **Linux (Debian/Ubuntu)**:
    ```bash
    sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
      libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev \
      libdbus-1-dev pkg-config
    ```
    (For other distributions, see the
    [Tauri guide](https://v2.tauri.app/start/prerequisites/).)
  - **macOS**: Xcode Command Line Tools.
  - **Windows**: WebView2 (included in Windows 10/11) and MSVC Build Tools.
- A **Supabase** account and project (free plan is enough).

---

## Getting started

### 1. Configure Supabase

1. Create a project at [supabase.com/dashboard](https://supabase.com/dashboard).
2. Copy the **Project URL** and the **publishable key** (`sb_publishable_...`) or,
   if your project still uses the legacy JWT anon key, the **anon key**.
   ➜ *Project Settings → API Keys*. **Never use the `service_role` key.**
3. Apply the migration from [`supabase/migrations/20261228000000_create_profiles.sql`](supabase/migrations/20261228000000_create_profiles.sql).
   With the Supabase CLI:

   ```bash
   npx supabase login
   npx supabase link --project-ref <YOUR_PROJECT_REF>
   npx supabase db push
   ```

   You can also paste it into **SQL Editor → New query → Run**. The migration is
   idempotent and creates:
   - the `public.profiles` table and its constraints,
   - the `on_auth_user_created` and `on_auth_user_email_updated` triggers,
   - backfill for existing users (left without accepted terms so they pass
     through the gate),
   - RLS with `SELECT`/`UPDATE` policies only for the user themselves,
   - minimal privileges (only `SELECT` and `UPDATE` on `full_name`,
     `terms_accepted_at` and `terms_version`).
4. In **Authentication → URL Configuration**:
   - **Site URL**: `http://localhost:1420` (or your development URL).
   - **Redirect URLs**: add
     - `cognisphere://auth/reset-password` (desktop recovery),
     - `http://localhost:1420/reset-password` (browser recovery),
     - `cognisphere://auth/callback` (desktop OAuth),
     - `http://localhost:1420/auth/callback` (browser OAuth).
   The repository configuration is already in
   [`supabase/config.toml`](supabase/config.toml); you can apply it with
   `npx supabase config push --remote` (it only pushes declared properties).
5. In **Authentication → Providers → Email**:
   - Keep Email enabled.
   - To test sign-up without real email, you can temporarily disable
     *Confirm email*; in production it is recommended to enable it.
   - Check the *Reset Password* template if you want to customize the email.
6. **OAuth with Google and GitHub** (Authentication → Providers):
   - The callback URL to register in **each provider** is:
     `https://<YOUR_PROJECT_REF>.supabase.co/auth/v1/callback`.
   - **GitHub**: create an *OAuth App* at
     `https://github.com/settings/applications/new` (Homepage URL: whichever
     you want, e.g. the project URL; Authorization callback URL: the Supabase
     one). Copy the **Client ID** and generate a **Client Secret**, then enable
     them in Supabase → Providers → GitHub. A GitHub *personal access token*
     (`ghp_...`) does **not** work for this: OAuth login needs OAuth App
     credentials.
   - **Google**: in Google Cloud Console → APIs & Services → Credentials create
     an *OAuth client ID* of type **Web application**, add the Supabase callback
     URL as an *Authorized redirect URI* and paste **Client ID** and
     **Client Secret** in Supabase → Providers → Google.
   - The app checks `/auth/v1/settings` before opening the browser: if a
     provider is not enabled in Supabase yet, it shows a notice instead of
     opening an error page.

### 2. Configure the app

```bash
npm install
cp .env.example .env.local
# Edit .env.local with VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
```

`.env.local` is ignored by git. If the variables are missing or the key looks
like `service_role`, the app shows a setup screen and does not allow entry.

**BYOK (Bring Your Own Keys):** there are no provider keys in `.env.local`, the
repo or the installer. When you open the app, go to **Settings → BYOK → Add
provider**, choose the preset (or “Other OpenAI-compatible provider”), paste your
API key and save. Keys are stored per user in the OS keychain (fallback:
AES-256-GCM encrypted local file, `0600`) and HTTP requests go out from Rust.
Without configured keys, the app uses the offline simulated provider.

### 3. Run

**Desktop app (recommended):**

```bash
npm run tauri:dev
```

The first Rust build takes several minutes; subsequent ones are incremental.

**Frontend only in the browser (UI development):**

```bash
npm run dev
# http://localhost:1420
```

In browser mode, the session and workspace use `localStorage` instead of Tauri
files. This is a **development-only** mode.

### 4. Build

```bash
npm run build          # typecheck + web bundle in dist/
npm run tauri:build    # desktop installers/executable in src-tauri/target/release/bundle
```

On Linux, if packaging dependencies (AppImage/deb/rpm) are missing, you can
build only the binary with:

```bash
npm run tauri:build -- --no-bundle
```

### Tests

```bash
npm run typecheck
npm run test
```

---

## Where data is stored

In the desktop app (Tauri), inside the app data directory
(`com.cognisphere.bot`):

| File | Contents | Permissions |
| --- | --- | --- |
| `cognisphere-store.json` | Agents (with mascot/model), conversations, messages and linked project, AES-256-GCM encrypted (all local users, isolated by `user.id`) | `0600` |
| `cognisphere-store.backup.json` | Automatic encrypted backup of the previous workspace version | `0600` |
| `cognisphere-session.json` | Supabase Auth session + PKCE verifier, AES-256-GCM encrypted | `0600` |
| `cognisphere-master.key` | Local master key fallback if the OS keychain is unavailable | `0600` |
| OS keychain | Local master key and per-user BYOK store (`byok-accounts`) | Managed by the OS |
| `cognisphere-byok.json` | Encrypted BYOK store fallback when no keychain is available | `0600` |
| `*.cogni` (wherever the user chooses) | Manual password-encrypted backups (Argon2id + AES-256-GCM) | User's choice |

Typical directory paths:

- **Linux**: `~/.local/share/com.cognisphere.bot/`
- **macOS**: `~/Library/Application Support/com.cognisphere.bot/`
- **Windows**: `%APPDATA%\com.cognisphere.bot\`

Files are written atomically (temp + `rename`) and the directory is created with
`0700` permissions on Unix. The workspace is saved with a 140 ms debounce during
streaming and flushed when the window is hidden.

### Chats are stored locally only

- Supabase **only** stores: `id`, `email`, `full_name`, `terms_accepted_at`,
  `terms_version`, `created_at` in `public.profiles`.
- There is no remote table for agents, conversations or messages.
- There is no sync between devices. If you uninstall the app or clear local
  data, history is lost.
- With BYOK providers configured, the necessary conversation context is sent to
  the provider chosen by the router to generate the answer; that provider does
  not receive your Supabase account and chats are not stored there. Without
  BYOK keys, the `mock` provider answers offline with no network.
- Local data is separated by Supabase `user.id`, so two accounts on the same
  machine do not share agents or chats.

---

## Project structure

```text
cognisphere-bot/
├─ src/
│  ├─ App.tsx                    # Flow: config → auth → recovery → terms gate → workspace
│  ├─ components/
│  │  ├─ auth/                   # Login, signup, OAuth, recovery, reset, terms gate, setup
│  │  ├─ bots/                   # BotAvatar.tsx, botAvatarVariants.ts, BotAvatarGallery.tsx, BotAvatarCustomizer.tsx
│  │  ├─ chat/                   # Markdown, CodeBlock, ToolCallCard, MessageList, Composer, etc.
│  │  ├─ layout/                 # AppShell, Sidebar, Header
│  │  ├─ agents/                 # AgentEditorModal (name, personality, mascot)
│  │  ├─ settings/               # SettingsView + ByokSettings + OpenCodeSettings + McpSettings
│  │  ├─ projects/               # ProjectModal (link local folder + MCP tools)
│  │  ├─ legal/                  # Terms and Conditions v1.1 + modal
│  │  └─ ui/                     # Button, Input, Modal, ConfirmDialog, Toast, Avatar, Logo
│  ├─ providers/
│  │  ├─ auth/AuthProvider.tsx   # Supabase session, profile, deep links, terms
│  │  ├─ chat/                   # ChatProvider, ByokRouterProvider (tools) and MockChatProvider
│  │  └─ workspace/              # WorkspaceProvider (local state per user)
│  ├─ store/workspaceStore.ts    # Zustand: agents, chats, project, streaming, approvals
│  ├─ lib/                       # supabase, tauri, oauth, byok (presets/router), opencode, mcp, backup, localStore, sessionStore, seed, utils, constants
│  └─ types/index.ts             # Agent, Conversation, Message, ToolCall, ChatProvider contracts…
├─ src-tauri/
│  ├─ src/lib.rs                 # Encrypted storage commands, keychain, backups, MCP and OAuth
│  ├─ src/crypto.rs              # AES-256-GCM, OS keychain, Argon2id for backups
│  ├─ src/byok.rs                # Per-user BYOK store + streaming HTTP proxy
│  ├─ src/opencode.rs            # OpenCode CLI client (JSONL streaming + session + cancellation)
│  ├─ src/secrets.rs             # BYOK store in keychain/encrypted file
│  ├─ src/mcp.rs                 # Local MCP tools with path confinement
│  ├─ src/mcp_client.rs          # External MCP client (stdio JSON-RPC + Streamable HTTP)
│  ├─ capabilities/default.json  # Minimal permissions for the main window
│  └─ tauri.conf.json            # Window, CSP, multi-OS bundle and cognisphere:// scheme
├─ .github/workflows/release.yml # CI: Linux, Windows and macOS installers
├─ supabase/migrations/          # SQL migration: profiles, triggers, RLS, grants
├─ docs/SECURITY.md              # Security model
├─ docs/ARCHITECTURE.md          # Architecture decisions and flows
├─ docs/DISTRIBUTION.md          # Installers, signing, data isolation
├─ .env.example
└─ README.md
```

---

## Security (summary)

- **Strict RLS** on `public.profiles`: each user only reads and updates their
  own row; they cannot insert, delete or change `email`/`created_at`/`id`.
- **CSP** in production: `script-src 'self'`, `connect-src` limited to Tauri IPC
  and `https://*.supabase.co`; BYOK provider calls go out from Rust (not the
  webview), `frame-ancestors 'none'`.
- **Minimal capabilities**: `core:default` and `deep-link:default`. No shell,
  filesystem, http or dialogs exposed to the webview. MCP tools and
  folder/backup pickers run from scoped Rust commands; the chosen folder is
  confined with `canonicalize` + prefix check. Opening the browser for OAuth is
  done from Rust (`open_auth_url`).
- **BYOK with no secrets in the repository**: only the Supabase
  publishable/anon key is used; `service_role` is rejected. Provider keys live
  per user in the OS keychain (encrypted fallback `0600`) and HTTP requests are
  made from Rust, never from the webview. They are never stored in Supabase or
  the repo.
- **Encryption at rest**: workspace, session and automatic backup are encrypted
  with AES-256-GCM and a master key in the OS keychain (fallback `0600`);
  legacy plaintext files are migrated when read.
- **Backups**: `.cogni` export/import encrypted with a password (Argon2id +
  AES-256-GCM), bound to the account that exported it.
- **MCP**: local tools (`read_file`, `list_files`, `search_text`, `write_file`,
  `run_command`, `git_status`, `opencode_task`) are confined to the project and
  require approval for writes/commands. External MCP servers (stdio/HTTP) store
  their secrets in the keychain, apply the chosen permission policy and run
  outside the webview. Chats and data for each local account are isolated by
  `user.id` and are not included in the installers.
- **Markdown** without `rehype-raw`: embedded HTML does not execute.

Full details in [`docs/SECURITY.md`](docs/SECURITY.md) and architecture flows in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## Next phases (optional)

- Code signing/notarization and automatic updates for the installers.
- Automated E2E tests in CI in addition to the Vitest + Rust test suites.

See [`docs/DISTRIBUTION.md`](docs/DISTRIBUTION.md) to build and distribute on
Windows, Linux and macOS.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| “Connect your Supabase project” screen | Missing variables or invalid key | Check `.env.local`, restart the dev server |
| “We couldn't load your profile” | Migration not applied or no session | Run the migration (`supabase db push`) and click Retry |
| Recovery email doesn't open the app | Redirect URL not allowed in Supabase | Add `cognisphere://auth/reset-password` (and the web URL) in Redirect URLs |
| OAuth says “not enabled in Supabase” | Provider or credentials not enabled | Configure Google/GitHub in Authentication → Providers |
| OAuth doesn't return to the app after authorizing | Wrong Supabase callback or Redirect URL | In the provider use `https://<REF>.supabase.co/auth/v1/callback`; in Supabase add `cognisphere://auth/callback` and `http://localhost:1420/auth/callback` |
| Deep link doesn't open the app on Linux (e.g. COSMIC) | Generic `xdg-open` fails with paths containing spaces or quoted `Exec` | Run the app from a path without spaces (e.g. `~/.local/bin/cognisphere-bot`); on Linux the app registers the handler with unquoted `Exec` when the path has no reserved characters |
| OAuth doesn't show the browser on Linux with Firefox/Wayland | Firefox may start without mapping the window on COSMIC/Wayland | The app opens the URL with `MOZ_ENABLE_WAYLAND=0` when XWayland is available, so Firefox uses an X11 window; other browsers keep their default |
| A provider returns 429 | Temporary provider/model rate limit | The router automatically tries the next model/provider; wait a few seconds if all are rate-limited |
| “A BYOK provider rejected its key” | Invalid/revoked key or provider disabled | Check the key in Settings → BYOK (stored in the OS keychain) |
| The app uses simulated responses | No BYOK providers configured | Add your first key in Settings → BYOK; there are no preconfigured keys |
| An MCP tool doesn't run | Provider without function calling, no folder or MCP server down | Use a tool-capable model, link a folder and click “Test” in Settings → Local MCP |
| An external MCP server won't connect | `npx`/`uvx` not installed, wrong URL/token or server down | Check command/URL and click “Test”; Playwright/Fetch need Node/uv, GitHub/Context7 need a token if applicable |
| OpenCode doesn't appear in Settings | CLI not installed or not on PATH | Install OpenCode (`opencode --version`) and click “Check”; Linux/macOS also search `~/.opencode/bin` |
| OpenCode fails or retries without responding | Its configured provider/model unavailable (e.g. local server off) | The app falls back to a free model if OpenCode has OpenRouter; you can set another model in Settings → OpenCode |
| An MCP tool says “desktop app only” | You are in the dev browser | Test local tools from Tauri |
| Can't restore a `.cogni` backup | Wrong password or backup from another account | Use the same password and the backup exported by your account |
| Sign-up doesn't sign in | Email confirmation enabled | Open the link in the email or disable confirmation only for testing |
| `npm run tauri:dev` fails on Linux | Missing system libraries | Install the dependencies from the Requirements section |
| `npm run tauri:build` fails while bundling | Missing bundle tools (AppImage/rpm) | Use `npm run tauri:build -- --no-bundle` or install those tools |

---

## License

Cognisphere Bot is released under the **MIT** license (see [`LICENSE`](LICENSE)).
You may use, copy, modify, merge, publish, distribute, sublicense and sell copies
of the software, provided you keep the copyright notice and license. The
software is provided “as is”, without warranty of any kind.

Third-party dependencies, fonts, components and trademarks included or
referenced (Tauri, React, Supabase, Geist, AI providers, MCP, OpenCode, etc.)
remain subject to their own licenses and terms.

---

## Legal notes

The Terms and Conditions (version `1.1`) and Privacy Policy (version `1.0`),
effective December 29, 2026, are baseline texts that should be reviewed with
legal counsel before publishing. The contact email can be configured with
`VITE_LEGAL_CONTACT_EMAIL`. If you change the Terms, update `TERMS_VERSION` in
`src/lib/constants.ts`: users with an older version will see the acceptance gate
on their next sign-in. See [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md)
for external publishing steps (repository, secrets, signing, CI and legal
review).
