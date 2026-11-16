-- =====================================================================
-- Aplicación POS Asociación - Asociación de Padres de Familia
-- C.E.B.G. de Finca 4
-- Esquema PostgreSQL para Supabase (Auth + RLS + Realtime)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Extensiones
-- ---------------------------------------------------------------------
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- 1. Usuarios (cajeros y administradores)
--    id = auth.users.id, así cada login de Supabase Auth tiene su perfil.
-- ---------------------------------------------------------------------
create table if not exists public.usuarios (
    id          uuid primary key references auth.users(id) on delete cascade,
    nombre      text not null,
    rol         text not null default 'cajero'
                check (rol in ('cajero', 'admin')),
    activo      boolean not null default true,
    created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. Configuración de precios (5 rubros)
--    tipo = 'Familiar'  -> se cobra una vez por acudiente
--    tipo = 'Estudiante'-> se multiplica por cantidad de estudiantes pagando
-- ---------------------------------------------------------------------
create table if not exists public.configuracion_precios (
    id            uuid primary key default gen_random_uuid(),
    rubro_nombre  text not null unique,
    monto         numeric(10,2) not null check (monto >= 0),
    tipo          text not null check (tipo in ('Familiar', 'Estudiante')),
    activo        boolean not null default true,
    updated_at    timestamptz not null default now()
);

insert into public.configuracion_precios (rubro_nombre, monto, tipo) values
    ('Asociación',    5.00, 'Familiar'),
    ('Banda',         1.00, 'Familiar'),
    ('Folclore',      1.00, 'Familiar'),
    ('Basura',        1.00, 'Familiar'),
    ('Seguro de vida',4.50, 'Estudiante')
on conflict (rubro_nombre) do nothing;

-- ---------------------------------------------------------------------
-- 3. Acudientes (padres/tutores que pagan)
--    id generado en el cliente (uuid) para funcionar offline.
-- ---------------------------------------------------------------------
create table if not exists public.acudientes (
    id          uuid primary key default gen_random_uuid(),
    cedula      text not null unique,
    nombres     text not null,
    apellidos   text not null,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 4. Estudiantes (vinculados a un acudiente)
--    cedula es opcional: muchos estudiantes son menores sin cédula.
-- ---------------------------------------------------------------------
create table if not exists public.estudiantes (
    id               uuid primary key default gen_random_uuid(),
    cedula           text unique,
    nombres          text not null,
    apellidos        text not null,
    fecha_nacimiento date,
    grado            text not null,
    acudiente_id     uuid not null references public.acudientes(id) on delete restrict,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now()
);

create index if not exists idx_estudiantes_acudiente on public.estudiantes(acudiente_id);

-- ---------------------------------------------------------------------
-- 5. Transacciones (un cobro = un recibo)
--    id generado en el dispositivo (idempotencia al sincronizar).
-- ---------------------------------------------------------------------
create table if not exists public.transacciones (
    id                     uuid primary key default gen_random_uuid(),
    cajero_id              uuid not null references public.usuarios(id) on delete restrict,
    acudiente_id           uuid not null references public.acudientes(id) on delete restrict,
    fecha_hora             timestamptz not null,           -- hora del dispositivo al cobrar
    total                  numeric(10,2) not null check (total >= 0),
    estado_sincronizacion  text not null default 'sincronizado'
                           check (estado_sincronizacion in ('pendiente', 'sincronizado', 'error')),
    sincronizado_at        timestamptz not null default now(),
    created_at             timestamptz not null default now()
);

create index if not exists idx_transacciones_cajero_fecha on public.transacciones(cajero_id, fecha_hora);
create index if not exists idx_transacciones_fecha on public.transacciones(fecha_hora);

-- ---------------------------------------------------------------------
-- 6. Detalles de transacción (rubros pagados)
--    estudiante_id obligatorio para rubros 'Estudiante', nulo para 'Familiar'.
-- ---------------------------------------------------------------------
create table if not exists public.detalles_transaccion (
    id              uuid primary key default gen_random_uuid(),
    transaccion_id  uuid not null references public.transacciones(id) on delete cascade,
    rubro_nombre    text not null references public.configuracion_precios(rubro_nombre),
    monto           numeric(10,2) not null check (monto >= 0),
    estudiante_id   uuid references public.estudiantes(id) on delete restrict,
    created_at      timestamptz not null default now()
);

create index if not exists idx_detalles_transaccion on public.detalles_transaccion(transaccion_id);
create index if not exists idx_detalles_estudiante on public.detalles_transaccion(estudiante_id);

-- Regla: rubro Familiar no lleva estudiante; rubro Estudiante sí lo lleva.
create or replace function public.validar_detalle_estudiante()
returns trigger
language plpgsql
as $$
declare
    v_tipo text;
begin
    select tipo into v_tipo
    from public.configuracion_precios
    where rubro_nombre = new.rubro_nombre;

    if v_tipo = 'Estudiante' and new.estudiante_id is null then
        raise exception 'El rubro % requiere estudiante_id', new.rubro_nombre;
    end if;

    if v_tipo = 'Familiar' and new.estudiante_id is not null then
        raise exception 'El rubro % es familiar y no debe tener estudiante_id', new.rubro_nombre;
    end if;

    return new;
end;
$$;

drop trigger if exists trg_validar_detalle_estudiante on public.detalles_transaccion;
create trigger trg_validar_detalle_estudiante
    before insert or update on public.detalles_transaccion
    for each row execute function public.validar_detalle_estudiante();

-- ---------------------------------------------------------------------
-- 7. Funciones auxiliares para RLS (security definer evita recursión)
-- ---------------------------------------------------------------------
create or replace function public.es_cajero_activo()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.usuarios
        where id = auth.uid() and activo = true
    );
$$;

create or replace function public.es_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.usuarios
        where id = auth.uid() and rol = 'admin' and activo = true
    );
$$;

-- ---------------------------------------------------------------------
-- 8. Row Level Security
-- ---------------------------------------------------------------------
alter table public.usuarios              enable row level security;
alter table public.configuracion_precios enable row level security;
alter table public.acudientes            enable row level security;
alter table public.estudiantes           enable row level security;
alter table public.transacciones         enable row level security;
alter table public.detalles_transaccion  enable row level security;

-- usuarios: cada quien ve su perfil; admin ve y administra todos
drop policy if exists usuarios_select on public.usuarios;
create policy usuarios_select on public.usuarios
    for select to authenticated
    using (id = auth.uid() or public.es_admin());

drop policy if exists usuarios_admin_all on public.usuarios;
create policy usuarios_admin_all on public.usuarios
    for all to authenticated
    using (public.es_admin())
    with check (public.es_admin());

-- configuracion_precios: cajeros leen; solo admin modifica
drop policy if exists precios_select on public.configuracion_precios;
create policy precios_select on public.configuracion_precios
    for select to authenticated
    using (public.es_cajero_activo() or public.es_admin());

drop policy if exists precios_admin_write on public.configuracion_precios;
create policy precios_admin_write on public.configuracion_precios
    for all to authenticated
    using (public.es_admin())
    with check (public.es_admin());

-- acudientes: cajeros activos leen, crean y actualizan; no borran
drop policy if exists acudientes_select on public.acudientes;
create policy acudientes_select on public.acudientes
    for select to authenticated
    using (public.es_cajero_activo() or public.es_admin());

drop policy if exists acudientes_insert on public.acudientes;
create policy acudientes_insert on public.acudientes
    for insert to authenticated
    with check (public.es_cajero_activo() or public.es_admin());

drop policy if exists acudientes_update on public.acudientes;
create policy acudientes_update on public.acudientes
    for update to authenticated
    using (public.es_cajero_activo() or public.es_admin())
    with check (public.es_cajero_activo() or public.es_admin());

-- estudiantes: misma lógica que acudientes
drop policy if exists estudiantes_select on public.estudiantes;
create policy estudiantes_select on public.estudiantes
    for select to authenticated
    using (public.es_cajero_activo() or public.es_admin());

drop policy if exists estudiantes_insert on public.estudiantes;
create policy estudiantes_insert on public.estudiantes
    for insert to authenticated
    with check (public.es_cajero_activo() or public.es_admin());

drop policy if exists estudiantes_update on public.estudiantes;
create policy estudiantes_update on public.estudiantes
    for update to authenticated
    using (public.es_cajero_activo() or public.es_admin())
    with check (public.es_cajero_activo() or public.es_admin());

-- transacciones: un cajero solo inserta a su nombre y ve las suyas;
-- admin ve todas. No hay UPDATE ni DELETE para nadie (registro inmutable).
drop policy if exists transacciones_insert on public.transacciones;
create policy transacciones_insert on public.transacciones
    for insert to authenticated
    with check (public.es_cajero_activo() and cajero_id = auth.uid());

drop policy if exists transacciones_select on public.transacciones;
create policy transacciones_select on public.transacciones
    for select to authenticated
    using (
        public.es_admin()
        or (public.es_cajero_activo() and cajero_id = auth.uid())
    );

-- detalles_transaccion: solo dentro de transacciones propias; admin ve todo
drop policy if exists detalles_insert on public.detalles_transaccion;
create policy detalles_insert on public.detalles_transaccion
    for insert to authenticated
    with check (
        exists (
            select 1 from public.transacciones t
            where t.id = transaccion_id
              and t.cajero_id = auth.uid()
              and public.es_cajero_activo()
        )
    );

drop policy if exists detalles_select on public.detalles_transaccion;
create policy detalles_select on public.detalles_transaccion
    for select to authenticated
    using (
        public.es_admin()
        or exists (
            select 1 from public.transacciones t
            where t.id = transaccion_id
              and t.cajero_id = auth.uid()
              and public.es_cajero_activo()
        )
    );

-- ---------------------------------------------------------------------
-- 9. Realtime: el dashboard recibe transacciones en vivo
-- ---------------------------------------------------------------------
do $$
begin
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'transacciones'
    ) then
        alter publication supabase_realtime add table public.transacciones;
    end if;
end $$;

-- ---------------------------------------------------------------------
-- 10. Vistas para reportes del dashboard
-- ---------------------------------------------------------------------

-- Arqueo: total recaudado por cajero y día, desglosado por rubro
create or replace view public.v_arqueo_caja
with (security_invoker = true) as
select
    t.cajero_id,
    u.nombre                       as cajero,
    date(t.fecha_hora)             as fecha,
    d.rubro_nombre,
    sum(d.monto)                   as total_rubro,
    count(*)                       as cantidad
from public.transacciones t
join public.detalles_transaccion d on d.transaccion_id = t.id
join public.usuarios u             on u.id = t.cajero_id
group by t.cajero_id, u.nombre, date(t.fecha_hora), d.rubro_nombre;

-- Reporte de seguro de vida: estudiantes que pagaron el seguro
create or replace view public.v_reporte_seguro
with (security_invoker = true) as
select
    e.nombres,
    e.apellidos,
    e.cedula,
    e.grado,
    extract(year from age(current_date, e.fecha_nacimiento))::int as edad,
    t.fecha_hora,
    d.monto
from public.detalles_transaccion d
join public.transacciones t on t.id = d.transaccion_id
join public.estudiantes   e on e.id = d.estudiante_id
where d.rubro_nombre = 'Seguro de vida';
