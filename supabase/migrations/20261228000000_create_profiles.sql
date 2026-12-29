-- ============================================================================
-- Cognisphere Bot · 20261228000000_create_profiles.sql
-- ----------------------------------------------------------------------------
-- ÚNICA tabla remota de la aplicación: `public.profiles`.
--
-- Supabase se usa exclusivamente para autenticación y para este perfil mínimo
-- (correo, nombre y aceptación de los Términos y Condiciones). Los agentes,
-- prompts, conversaciones y mensajes viven solo en el dispositivo del usuario
-- y NUNCA se almacenan en Supabase.
--
-- Seguridad:
--   * RLS activada: cada usuario autenticado solo puede leer y actualizar su
--     propia fila (auth.uid() = id).
--   * Sin INSERT ni DELETE para `authenticated`/`anon`: las filas las crea y
--     elimina el trigger sobre `auth.users` (security definer) y la FK.
--   * Los privilegios de UPDATE son por columna: un usuario no puede alterar
--     `id`, `email` ni `created_at` desde la API REST.
--   * Todas las funciones usan `security definer set search_path = ''`.
--
-- Aplicar con:  npx supabase db push   (o pegando este archivo en SQL Editor)
-- ============================================================================

-- ── 1. Tabla ─────────────────────────────────────────────────────────────────

create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  email             text not null default '',
  full_name         text not null default '',
  terms_accepted_at timestamptz,
  terms_version     text,
  created_at        timestamptz not null default now(),

  constraint profiles_email_length
    check (char_length(email) <= 254),
  constraint profiles_full_name_length
    check (char_length(full_name) <= 80),
  constraint profiles_terms_version_format
    check (terms_version is null or terms_version ~ '^[0-9A-Za-z][0-9A-Za-z._-]{0,19}$'),
  -- La versión y la fecha de aceptación siempre van juntas (ambas o ninguna).
  constraint profiles_terms_consistency
    check ((terms_version is null) = (terms_accepted_at is null))
);

comment on table public.profiles is
  'Perfil mínimo de Cognisphere Bot. Único dato remoto de la app: nunca contiene agentes, prompts ni conversaciones.';
comment on column public.profiles.terms_version is
  'Versión de los Términos y Condiciones aceptada (p. ej. 1.0).';
comment on column public.profiles.terms_accepted_at is
  'Marca temporal UTC de la última aceptación registrada de los Términos y Condiciones.';

-- ── 2. Trigger: alta de perfil al registrarse ────────────────────────────────
-- El cliente envía en `options.data` (raw_user_meta_data):
--   full_name, terms_version, terms_accepted_at (ISO-8601).
-- Los metadatos se validan y acotan antes de guardarse.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full_name       text;
  v_terms_version   text;
  v_raw_accepted_at text;
  v_accepted_at     timestamptz;
begin
  v_full_name := left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 80);

  v_terms_version := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'terms_version', '')), '');
  if v_terms_version is not null
     and v_terms_version !~ '^[0-9A-Za-z][0-9A-Za-z._-]{0,19}$' then
    v_terms_version := null;
  end if;

  v_raw_accepted_at := btrim(coalesce(new.raw_user_meta_data ->> 'terms_accepted_at', ''));
  if v_terms_version is not null
     and v_raw_accepted_at ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)$' then
    begin
      v_accepted_at := v_raw_accepted_at::timestamptz;
    exception when others then
      v_accepted_at := null;
    end;
  end if;

  -- Si no hay una fecha válida, no se registra aceptación: el usuario pasará
  -- por la pantalla obligatoria de Términos al entrar por primera vez.
  if v_accepted_at is null then
    v_terms_version := null;
  end if;

  insert into public.profiles (id, email, full_name, terms_accepted_at, terms_version, created_at)
  values (
    new.id,
    left(coalesce(new.email, ''), 254),
    v_full_name,
    v_accepted_at,
    v_terms_version,
    coalesce(new.created_at, now())
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ── 3. Trigger: sincronizar el correo si cambia en Auth ──────────────────────

create or replace function public.handle_user_email_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
       set email = left(coalesce(new.email, ''), 254)
     where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row
  execute function public.handle_user_email_updated();

-- ── 4. Backfill de usuarios existentes ───────────────────────────────────────
-- Los usuarios previos quedan sin aceptación de términos (NULL) para que la app
-- les muestre el gate obligatorio en su próximo inicio de sesión.
-- No sobrescribe perfiles ya existentes (idempotente).

insert into public.profiles (id, email, full_name, terms_accepted_at, terms_version, created_at)
select
  u.id,
  left(coalesce(u.email, ''), 254),
  left(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), 80),
  null,
  null,
  coalesce(u.created_at, now())
from auth.users u
on conflict (id) do nothing;

-- ── 5. RLS ───────────────────────────────────────────────────────────────────
-- No se usa FORCE ROW LEVEL SECURITY: el propietario (postgres) debe seguir
-- pudiendo insertar/actualizar desde los triggers security definer, donde
-- auth.uid() es NULL.

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Sin políticas de INSERT/DELETE: solo los triggers y el ON DELETE CASCADE
-- pueden crear o eliminar filas.

-- ── 6. Privilegios mínimos ───────────────────────────────────────────────────

revoke all on table public.profiles from public, anon, authenticated;

-- Leer el propio perfil (filtrado por RLS).
grant select on table public.profiles to authenticated;

-- Solo estas tres columnas son editables por el usuario autenticado.
grant update (full_name, terms_accepted_at, terms_version) on table public.profiles to authenticated;

-- Las funciones de trigger no son invocables desde la API.
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.handle_user_email_updated() from public, anon, authenticated;

grant usage on schema public to authenticated;
