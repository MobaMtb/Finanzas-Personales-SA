-- =====================================================================
-- FINANZAS PERSONALES — Migración v4: cuadre de plata real y decisión por venta
-- Se puede correr más de una vez sin romper nada.
-- =====================================================================

-- Cuadre: "hoy tengo $X en total". Desde ese momento la app suma y resta lo que registres.
create table if not exists public.negocio_cuadres (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  monto       bigint not null,
  created_at  timestamptz not null default now()
);

-- Qué hiciste con cada venta de Revive Lab:
--   aplicada = su reparto se sumó a los fondos
--   omitida  = no se repartió
--   cuadre   = ya estaba incluida en la plata que declaraste en un cuadre
create table if not exists public.negocio_ventas (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  venta_id    text not null,
  estado      text not null check (estado in ('aplicada', 'omitida', 'cuadre')),
  cuadre_id   bigint references public.negocio_cuadres(id) on delete cascade,  -- si borras el cuadre, vuelven a "por decidir"
  updated_at  timestamptz not null default now(),
  primary key (user_id, venta_id)
);

-- La hora de cada decisión la pone el servidor (no el reloj del celular)
create or replace function public.marcar_hora_decision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists negocio_ventas_hora on public.negocio_ventas;
create trigger negocio_ventas_hora
  before insert or update on public.negocio_ventas
  for each row execute function public.marcar_hora_decision();

create index if not exists negocio_cuadres_user_idx on public.negocio_cuadres (user_id, created_at desc);
create index if not exists negocio_ventas_cuadre_idx on public.negocio_ventas (cuadre_id);

alter table public.negocio_cuadres enable row level security;
alter table public.negocio_ventas  enable row level security;

drop policy if exists "filas propias" on public.negocio_cuadres;
create policy "filas propias" on public.negocio_cuadres
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "filas propias" on public.negocio_ventas;
create policy "filas propias" on public.negocio_ventas
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (cuadre_id is null or exists (
      select 1 from public.negocio_cuadres k where k.id = cuadre_id and k.user_id = (select auth.uid())))
  );

do $$
declare t text;
begin
  foreach t in array array['negocio_cuadres', 'negocio_ventas'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
