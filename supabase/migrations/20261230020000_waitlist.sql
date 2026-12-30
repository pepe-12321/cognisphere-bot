-- Lista de espera para visitantes móviles (F3): captura opt-in del correo para
-- enviar el enlace de descarga de escritorio. Sin lectura pública.
create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 5 and 254 and position('@' in email) > 1),
  source text not null default 'mobile' check (source in ('mobile', 'web')),
  product_updates boolean not null default false,
  agreed_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists waitlist_email_key on public.waitlist (lower(email));

alter table public.waitlist enable row level security;

revoke all on table public.waitlist from anon, authenticated;
grant insert (email, source, product_updates) on table public.waitlist to anon, authenticated;

drop policy if exists "waitlist_insert_public" on public.waitlist;
create policy "waitlist_insert_public"
  on public.waitlist
  for insert
  to anon, authenticated
  with check (
    char_length(email) between 5 and 254
    and source in ('mobile', 'web')
  );

-- Nadie salvo service_role puede leer la lista (no hay política SELECT).
