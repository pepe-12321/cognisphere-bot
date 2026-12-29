-- ============================================================================
-- Cognisphere Bot · 20261229000000_handle_new_user_oauth_names.sql
-- ----------------------------------------------------------------------------
-- Soporte de nombres para altas mediante OAuth (Google, GitHub).
--
-- Los proveedores OAuth no envían `options.data` desde el cliente, pero sí
-- metadatos del perfil en `raw_user_meta_data` (`full_name`, `name`,
-- `user_name`, `preferred_username`). El trigger los usa como alternativa para
-- rellenar `profiles.full_name`; los términos siguen quedando en NULL y la app
-- muestra el gate obligatorio de aceptación en el primer acceso.
--
-- La función conserva `security definer set search_path = ''` y se le vuelven
-- a revocar los permisos de ejecución para anon/authenticated.
-- ============================================================================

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
  v_full_name := left(
    btrim(
      coalesce(
        nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
        nullif(btrim(coalesce(new.raw_user_meta_data ->> 'name', '')), ''),
        nullif(btrim(coalesce(new.raw_user_meta_data ->> 'user_name', '')), ''),
        nullif(btrim(coalesce(new.raw_user_meta_data ->> 'preferred_username', '')), ''),
        ''
      )
    ),
    80
  );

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

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- Aplica el mismo fallback de nombre a perfiles existentes que aún no tienen
-- nombre y cuyos metadatos sí lo traen (idempotente; no toca la aceptación de
-- términos).
update public.profiles p
   set full_name = left(
     btrim(
       coalesce(
         nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
         nullif(btrim(coalesce(u.raw_user_meta_data ->> 'name', '')), ''),
         nullif(btrim(coalesce(u.raw_user_meta_data ->> 'user_name', '')), ''),
         nullif(btrim(coalesce(u.raw_user_meta_data ->> 'preferred_username', '')), ''),
         ''
       )
     ),
     80
   )
  from auth.users u
 where u.id = p.id
   and btrim(p.full_name) = '';
