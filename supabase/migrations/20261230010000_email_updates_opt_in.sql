-- ============================================================================
-- Cognisphere Bot · 20261230010000_email_updates_opt_in.sql
-- ----------------------------------------------------------------------------
-- Corrección QA-M05: el consentimiento para correos de novedades debe ser
-- explícito. El campo pasa a false por defecto y no se activa retroactivamente.
-- ============================================================================

alter table public.profiles
  alter column email_updates set default false;

update public.profiles
  set email_updates = false
  where email_updates = true;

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
  v_email_updates   boolean;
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

  if v_accepted_at is null then
    v_terms_version := null;
  end if;

  v_email_updates := lower(coalesce(new.raw_user_meta_data ->> 'email_updates', 'false')) in ('true', '1', 'yes', 'on');

  insert into public.profiles (id, email, full_name, terms_accepted_at, terms_version, created_at, email_updates)
  values (
    new.id,
    left(coalesce(new.email, ''), 254),
    v_full_name,
    v_accepted_at,
    v_terms_version,
    coalesce(new.created_at, now()),
    v_email_updates
  )
  on conflict (id) do nothing;

  return new;
end;
$$;
