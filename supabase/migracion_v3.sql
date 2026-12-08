-- =====================================================================
-- FINANZAS PERSONALES — Migración v3
-- Pegar completo en: Supabase > SQL Editor > New query > Run
-- Correr ANTES de subir el App.jsx nuevo. No borra nada: solo agrega
-- tablas y columnas, así que la versión anterior sigue funcionando.
-- Se puede correr más de una vez sin romper nada.
-- =====================================================================

-- ---------- GASTOS FIJOS: mes del primer pago y día de vencimiento ----------
alter table public.gastos_fijos
  add column if not exists mes_inicio char(7) check (mes_inicio ~ '^[0-9]{4}-[0-9]{2}$'),
  add column if not exists dia_pago smallint check (dia_pago between 1 and 31);

-- Los gastos que ya existen parten en el mes en que se crearon
-- (o en el mes de su pago más antiguo, por los datos importados).
update public.gastos_fijos g
set mes_inicio = least(
  to_char(g.created_at at time zone 'America/Santiago', 'YYYY-MM'),
  coalesce((select min(p.mes) from public.pagos p where p.gasto_id = g.id), '9999-99')
)
where g.mes_inicio is null;

alter table public.gastos_fijos
  alter column mes_inicio set default to_char(now() at time zone 'America/Santiago', 'YYYY-MM'),
  alter column mes_inicio set not null;

-- ---------- INGRESOS: marcar los que se repiten cada mes ----------
alter table public.ingresos
  add column if not exists recurrente boolean not null default false;

-- ---------- PRÉSTAMOS: los que hice yo y los que me hicieron ----------
alter table public.prestamos
  add column if not exists tipo text not null default 'preste' check (tipo in ('preste', 'debo'));

-- ---------- CATEGORÍAS (con presupuesto mensual; 0 = sin límite) ----------
create table if not exists public.categorias (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre       text not null check (length(trim(nombre)) > 0),
  presupuesto  bigint not null default 0 check (presupuesto >= 0),
  created_at   timestamptz not null default now(),
  unique (user_id, nombre)
);

-- ---------- GASTOS DEL DÍA A DÍA ----------
create table if not exists public.gastos (
  id            bigint generated always as identity primary key,
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  monto         bigint not null check (monto > 0),
  descripcion   text not null default '',
  categoria_id  bigint references public.categorias(id) on delete set null,
  fecha         date not null default current_date,
  created_at    timestamptz not null default now()
);

-- ---------- APORTES A METAS (positivo = aporte, negativo = retiro) ----------
create table if not exists public.aportes (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  meta_id     bigint not null references public.metas(id) on delete cascade,
  monto       bigint not null check (monto <> 0),
  fecha       date not null default current_date,
  created_at  timestamptz not null default now()
);

-- ---------- ABONOS A PRÉSTAMOS ----------
create table if not exists public.abonos (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  prestamo_id  bigint not null references public.prestamos(id) on delete cascade,
  monto        bigint not null check (monto > 0),
  fecha        date not null default current_date,
  created_at   timestamptz not null default now()
);

-- ---------- ÍNDICES ----------
create index if not exists categorias_user_idx on public.categorias (user_id);
create index if not exists gastos_user_idx     on public.gastos (user_id, fecha desc);
create index if not exists gastos_cat_idx      on public.gastos (categoria_id);
create index if not exists aportes_meta_idx    on public.aportes (meta_id);
create index if not exists aportes_user_idx    on public.aportes (user_id, fecha desc);
create index if not exists abonos_prest_idx    on public.abonos (prestamo_id);
create index if not exists abonos_user_idx     on public.abonos (user_id, fecha desc);

-- ---------- ROW LEVEL SECURITY ----------
alter table public.categorias enable row level security;
alter table public.gastos     enable row level security;
alter table public.aportes    enable row level security;
alter table public.abonos     enable row level security;

drop policy if exists "filas propias" on public.categorias;
create policy "filas propias" on public.categorias
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "filas propias" on public.gastos;
create policy "filas propias" on public.gastos
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (categoria_id is null or exists (
      select 1 from public.categorias k where k.id = categoria_id and k.user_id = (select auth.uid())))
  );

drop policy if exists "filas propias" on public.aportes;
create policy "filas propias" on public.aportes
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.metas m where m.id = meta_id and m.user_id = (select auth.uid()))
  );

drop policy if exists "filas propias" on public.abonos;
create policy "filas propias" on public.abonos
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.prestamos p where p.id = prestamo_id and p.user_id = (select auth.uid()))
  );

-- ---------- Cada aporte suma (o resta) en el "ahorrado" de su meta ----------
create or replace function public.aplicar_aporte()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.metas set monto_actual = greatest(0, monto_actual + new.monto) where id = new.meta_id;
    return new;
  else
    update public.metas set monto_actual = greatest(0, monto_actual - old.monto) where id = old.meta_id;
    return old;
  end if;
end;
$$;

drop trigger if exists aportes_actualizan_meta on public.aportes;
create trigger aportes_actualizan_meta
  after insert or delete on public.aportes
  for each row execute function public.aplicar_aporte();

-- ---------- REALTIME (solo agrega las tablas que falten) ----------
do $$
declare t text;
begin
  foreach t in array array['categorias', 'gastos', 'aportes', 'abonos'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- =====================================================================
-- NEGOCIO (Revive Lab): reparto de cada venta en fondos con porcentaje
-- =====================================================================

-- Sobre qué se calculan los porcentajes y desde qué fecha se cuentan las ventas:
--   total          = % de toda la plata que entra
--   ganancia       = % solo de la ganancia
--   costo_ganancia = lo invertido vuelve entero a un fondo (reinversión) y se reparte la ganancia
alter table public.profiles
  add column if not exists negocio_base  text not null default 'total',
  add column if not exists negocio_desde date;
alter table public.profiles drop constraint if exists profiles_negocio_base_check;
alter table public.profiles add constraint profiles_negocio_base_check
  check (negocio_base in ('total', 'ganancia', 'costo_ganancia'));

-- Fondos: Reinversión, Gastos del negocio, Deudas, Ahorro, Para mí...
-- personal = true: esa parte pasa a tus ingresos personales
create table if not exists public.negocio_fondos (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre      text not null check (length(trim(nombre)) > 0),
  porcentaje  smallint not null default 0 check (porcentaje between 0 and 100),
  personal    boolean not null default false,
  orden       smallint not null default 0,
  recibe_costo boolean not null default false,  -- en modo costo_ganancia, este fondo recupera lo invertido
  created_at  timestamptz not null default now()
);

-- Plata que sacas de un fondo (compra de piezas, pago de deuda, herramientas...)
create table if not exists public.negocio_movimientos (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fondo_id     bigint not null references public.negocio_fondos(id) on delete cascade,
  monto        bigint not null check (monto > 0),
  descripcion  text not null default '',
  fecha        date not null default current_date,
  created_at   timestamptz not null default now()
);

-- Metas del negocio; se llenan con el saldo del fondo que elijas
create table if not exists public.negocio_metas (
  id              bigint generated always as identity primary key,
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre          text not null,
  monto_objetivo  bigint not null check (monto_objetivo > 0),
  fondo_id        bigint references public.negocio_fondos(id) on delete set null,
  created_at      timestamptz not null default now()
);

-- (por si la tabla ya existía sin esta columna)
alter table public.negocio_fondos add column if not exists recibe_costo boolean not null default false;

create index if not exists negocio_fondos_user_idx on public.negocio_fondos (user_id);
create index if not exists negocio_mov_user_idx    on public.negocio_movimientos (user_id, fecha desc);
create index if not exists negocio_mov_fondo_idx   on public.negocio_movimientos (fondo_id);
create index if not exists negocio_metas_user_idx  on public.negocio_metas (user_id);
create index if not exists negocio_metas_fondo_idx on public.negocio_metas (fondo_id);

alter table public.negocio_fondos      enable row level security;
alter table public.negocio_movimientos enable row level security;
alter table public.negocio_metas       enable row level security;

drop policy if exists "filas propias" on public.negocio_fondos;
create policy "filas propias" on public.negocio_fondos
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "filas propias" on public.negocio_movimientos;
create policy "filas propias" on public.negocio_movimientos
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.negocio_fondos f where f.id = fondo_id and f.user_id = (select auth.uid()))
  );

drop policy if exists "filas propias" on public.negocio_metas;
create policy "filas propias" on public.negocio_metas
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (fondo_id is null or exists (
      select 1 from public.negocio_fondos f where f.id = fondo_id and f.user_id = (select auth.uid())))
  );

do $$
declare t text;
begin
  foreach t in array array['negocio_fondos', 'negocio_movimientos', 'negocio_metas'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
