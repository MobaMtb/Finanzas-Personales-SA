-- =====================================================================
-- FINANZAS PERSONALES — Migración v5: sueldo del negocio, fondo de emergencia,
-- meta principal y fecha objetivo. Se puede correr más de una vez.
-- =====================================================================

-- Sueldo fijo que te pagas desde Revive Lab (0 = sin sueldo definido)
alter table public.profiles
  add column if not exists negocio_sueldo bigint not null default 0 check (negocio_sueldo >= 0);

-- Un movimiento del negocio puede ser un gasto ("uso") o tu sueldo ("sueldo":
-- la plata pasa del negocio a ti, no sale de tu bolsillo)
alter table public.negocio_movimientos
  add column if not exists tipo text not null default 'uso' check (tipo in ('uso', 'sueldo'));

-- Metas: una principal, la de emergencia y fecha objetivo opcional
alter table public.metas
  add column if not exists principal      boolean not null default false,
  add column if not exists emergencia     boolean not null default false,
  add column if not exists fecha_objetivo date;

-- Solo una meta principal por persona
create unique index if not exists metas_una_principal on public.metas (user_id) where principal;
