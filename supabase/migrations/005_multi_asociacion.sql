-- 005: Varias asociaciones en la misma base.
-- Cada asociación tiene sus cajeros, precios, acudientes, estudiantes, cobros y logo.
-- Roles: superadmin (crea asociaciones), admin (administra su asociación), cajero.
-- Los datos existentes se asignan a "C.E.B.G. de Finca 4".

-- 1. Asociaciones -------------------------------------------------------------
create table if not exists public.asociaciones (
    id          uuid primary key default gen_random_uuid(),
    nombre      text not null,
    slug        text not null unique,
    logo_url    text,
    activa      boolean not null default true,
    created_at  timestamptz not null default now()
);

insert into public.asociaciones (id, nombre, slug)
values ('00000000-0000-4000-8000-000000000001',
        'Asociación de Padres de Familia C.E.B.G. de Finca 4', 'finca-4')
on conflict (id) do nothing;

-- 2. Columna asociacion_id en todas las tablas ---------------------------------
alter table public.usuarios add column if not exists asociacion_id uuid references public.asociaciones(id);
update public.usuarios set asociacion_id = '00000000-0000-4000-8000-000000000001'
 where asociacion_id is null and rol <> 'superadmin';
alter table public.usuarios drop constraint if exists usuarios_rol_check;
alter table public.usuarios add constraint usuarios_rol_check check (rol in ('superadmin', 'admin', 'cajero'));

create or replace function public.mi_asociacion()
returns uuid
language sql stable security definer set search_path = public
as $$
    select asociacion_id from public.usuarios where id = auth.uid() and activo = true;
$$;

create or replace function public.es_superadmin()
returns boolean
language sql stable security definer set search_path = public
as $$
    select exists (select 1 from public.usuarios where id = auth.uid() and rol = 'superadmin' and activo = true);
$$;

create or replace function public.es_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
    select exists (select 1 from public.usuarios where id = auth.uid() and rol = 'admin' and activo = true);
$$;

create or replace function public.es_cajero_activo()
returns boolean
language sql stable security definer set search_path = public
as $$
    select exists (select 1 from public.usuarios where id = auth.uid() and rol in ('cajero', 'admin') and activo = true);
$$;

alter table public.configuracion_precios add column if not exists asociacion_id uuid references public.asociaciones(id);
alter table public.acudientes            add column if not exists asociacion_id uuid references public.asociaciones(id);
alter table public.estudiantes           add column if not exists asociacion_id uuid references public.asociaciones(id);
alter table public.transacciones         add column if not exists asociacion_id uuid references public.asociaciones(id);

update public.configuracion_precios set asociacion_id = '00000000-0000-4000-8000-000000000001' where asociacion_id is null;
update public.acudientes            set asociacion_id = '00000000-0000-4000-8000-000000000001' where asociacion_id is null;
update public.estudiantes           set asociacion_id = '00000000-0000-4000-8000-000000000001' where asociacion_id is null;
update public.transacciones         set asociacion_id = '00000000-0000-4000-8000-000000000001' where asociacion_id is null;

alter table public.configuracion_precios alter column asociacion_id set not null;
alter table public.acudientes            alter column asociacion_id set not null;
alter table public.estudiantes           alter column asociacion_id set not null;
alter table public.transacciones         alter column asociacion_id set not null;

-- Los clientes no envían asociacion_id: se toma de la sesión.
alter table public.configuracion_precios alter column asociacion_id set default public.mi_asociacion();
alter table public.acudientes            alter column asociacion_id set default public.mi_asociacion();
alter table public.estudiantes           alter column asociacion_id set default public.mi_asociacion();
alter table public.transacciones         alter column asociacion_id set default public.mi_asociacion();

-- 3. Cédulas y rubros únicos por asociación -----------------------------------
-- Primero se quita la clave foránea que depende de la restricción única de rubros
-- (cada detalle ya no apunta a una sola fila de precios: hay una por asociación).
alter table public.detalles_transaccion drop constraint if exists detalles_transaccion_rubro_nombre_fkey;
alter table public.acudientes drop constraint if exists acudientes_cedula_key;
create unique index if not exists acudientes_asoc_cedula on public.acudientes (asociacion_id, cedula);
alter table public.estudiantes drop constraint if exists estudiantes_cedula_key;
create unique index if not exists estudiantes_asoc_cedula on public.estudiantes (asociacion_id, cedula);
alter table public.configuracion_precios drop constraint if exists configuracion_precios_rubro_nombre_key;
create unique index if not exists precios_asoc_rubro on public.configuracion_precios (asociacion_id, rubro_nombre);

-- 4. Precios por defecto para cada nueva asociación ---------------------------
create or replace function public.seed_precios_asociacion()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
    insert into public.configuracion_precios (asociacion_id, rubro_nombre, monto, tipo) values
        (new.id, 'Asociación', 5.00, 'Familiar'),
        (new.id, 'Banda', 1.00, 'Familiar'),
        (new.id, 'Folclore', 1.00, 'Familiar'),
        (new.id, 'Basura', 1.00, 'Familiar'),
        (new.id, 'Seguro de vida', 4.50, 'Estudiante');
    return new;
end;
$$;

drop trigger if exists trg_seed_precios on public.asociaciones;
create trigger trg_seed_precios after insert on public.asociaciones
    for each row execute function public.seed_precios_asociacion();

-- 5. Políticas RLS por asociación ---------------------------------------------
alter table public.asociaciones enable row level security;

do $$
declare p record;
begin
    for p in select schemaname, tablename, policyname from pg_policies
             where schemaname = 'public'
               and tablename in ('usuarios','configuracion_precios','acudientes','estudiantes','transacciones','detalles_transaccion')
    loop
        execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    end loop;
end $$;

-- asociaciones
create policy asociaciones_select on public.asociaciones for select to authenticated
    using (public.es_superadmin() or id = public.mi_asociacion());
create policy asociaciones_superadmin on public.asociaciones for all to authenticated
    using (public.es_superadmin()) with check (public.es_superadmin());
create policy asociaciones_admin_update on public.asociaciones for update to authenticated
    using (public.es_admin() and id = public.mi_asociacion())
    with check (public.es_admin() and id = public.mi_asociacion());

-- usuarios
create policy usuarios_select on public.usuarios for select to authenticated
    using (id = auth.uid() or public.es_superadmin() or (public.es_admin() and asociacion_id = public.mi_asociacion()));
create policy usuarios_admin_manage on public.usuarios for all to authenticated
    using (public.es_admin() and asociacion_id = public.mi_asociacion() and rol <> 'superadmin')
    with check (public.es_admin() and asociacion_id = public.mi_asociacion() and rol in ('admin', 'cajero'));
create policy usuarios_superadmin on public.usuarios for all to authenticated
    using (public.es_superadmin()) with check (public.es_superadmin());

-- configuracion_precios
create policy precios_select on public.configuracion_precios for select to authenticated
    using (public.es_superadmin() or (public.es_cajero_activo() and asociacion_id = public.mi_asociacion()));
create policy precios_admin_write on public.configuracion_precios for all to authenticated
    using (public.es_admin() and asociacion_id = public.mi_asociacion())
    with check (public.es_admin() and asociacion_id = public.mi_asociacion());

-- acudientes y estudiantes
create policy acudientes_select on public.acudientes for select to authenticated
    using (public.es_superadmin() or (public.es_cajero_activo() and asociacion_id = public.mi_asociacion()));
create policy acudientes_write on public.acudientes for insert to authenticated
    with check (public.es_cajero_activo() and asociacion_id = public.mi_asociacion());
create policy acudientes_update on public.acudientes for update to authenticated
    using (public.es_cajero_activo() and asociacion_id = public.mi_asociacion())
    with check (public.es_cajero_activo() and asociacion_id = public.mi_asociacion());
create policy acudientes_delete on public.acudientes for delete to authenticated
    using (public.es_cajero_activo() and asociacion_id = public.mi_asociacion());

create policy estudiantes_select on public.estudiantes for select to authenticated
    using (public.es_superadmin() or (public.es_cajero_activo() and asociacion_id = public.mi_asociacion()));
create policy estudiantes_insert on public.estudiantes for insert to authenticated
    with check (public.es_cajero_activo() and asociacion_id = public.mi_asociacion());
create policy estudiantes_update on public.estudiantes for update to authenticated
    using (public.es_cajero_activo() and asociacion_id = public.mi_asociacion())
    with check (public.es_cajero_activo() and asociacion_id = public.mi_asociacion());
create policy estudiantes_delete on public.estudiantes for delete to authenticated
    using (public.es_cajero_activo() and asociacion_id = public.mi_asociacion());

-- transacciones (inmutables salvo anulación por RPC)
create policy transacciones_insert on public.transacciones for insert to authenticated
    with check (public.es_cajero_activo() and cajero_id = auth.uid() and asociacion_id = public.mi_asociacion());
create policy transacciones_select on public.transacciones for select to authenticated
    using (public.es_superadmin()
           or (asociacion_id = public.mi_asociacion() and (public.es_admin() or cajero_id = auth.uid())));

-- detalles_transaccion
create policy detalles_insert on public.detalles_transaccion for insert to authenticated
    with check (exists (select 1 from public.transacciones t
                        where t.id = transaccion_id and t.cajero_id = auth.uid() and public.es_cajero_activo()));
create policy detalles_select on public.detalles_transaccion for select to authenticated
    using (exists (select 1 from public.transacciones t
                   where t.id = transaccion_id
                     and (public.es_superadmin()
                          or (t.asociacion_id = public.mi_asociacion()
                              and (public.es_admin() or t.cajero_id = auth.uid())))));

-- 6. Funciones de administración (solo dentro de la propia asociación) -----------
create or replace function public.anular_cobro(p_id uuid, p_motivo text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
    if not (public.es_superadmin() or public.es_admin()) then
        raise exception 'Solo un administrador puede anular cobros';
    end if;
    if p_motivo is null or length(trim(p_motivo)) < 3 then
        raise exception 'Escribe el motivo de la anulación';
    end if;
    update public.transacciones
       set anulada = true, anulada_at = now(), anulada_por = auth.uid(), motivo_anulacion = trim(p_motivo)
     where id = p_id and anulada = false
       and (public.es_superadmin() or asociacion_id = public.mi_asociacion());
    if not found then
        raise exception 'El cobro no existe, ya está anulado o no pertenece a tu asociación';
    end if;
end;
$$;

create or replace function public.borrar_acudiente_sin_cobros(p_acudiente uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
    if not (public.es_superadmin() or public.es_admin()) then
        raise exception 'Solo un administrador puede borrar registros';
    end if;
    if not exists (select 1 from public.acudientes a
                   where a.id = p_acudiente and (public.es_superadmin() or a.asociacion_id = public.mi_asociacion())) then
        raise exception 'El acudiente no existe en tu asociación';
    end if;
    if exists (
        select 1 from public.transacciones t
        left join public.detalles_transaccion d on d.transaccion_id = t.id
        where t.anulada = false
          and (t.acudiente_id = p_acudiente
               or d.estudiante_id in (select e.id from public.estudiantes e where e.acudiente_id = p_acudiente))
    ) then
        raise exception 'El acudiente tiene cobros válidos y no se puede borrar';
    end if;
    delete from public.detalles_transaccion
     where transaccion_id in (select id from public.transacciones where acudiente_id = p_acudiente);
    delete from public.transacciones where acudiente_id = p_acudiente;
    delete from public.estudiantes where acudiente_id = p_acudiente;
    delete from public.acudientes where id = p_acudiente;
end;
$$;

-- 7. Almacenamiento de logos (bucket público, escritura solo del superadmin o del admin de la asociación)
insert into storage.buckets (id, name, public) values ('logos', 'logos', true)
on conflict (id) do nothing;

drop policy if exists logos_write on storage.objects;
create policy logos_write on storage.objects for all to authenticated
    using (bucket_id = 'logos' and (public.es_superadmin()
           or ((storage.foldername(name))[1] = public.mi_asociacion()::text and public.es_admin())))
    with check (bucket_id = 'logos' and (public.es_superadmin()
           or ((storage.foldername(name))[1] = public.mi_asociacion()::text and public.es_admin())));

-- Las vistas de reporte (security_invoker) ya respetan estas políticas.
-- Para dar acceso de superadministrador a tu cuenta, ejecuta después (con tu correo):
--   update public.usuarios set rol = 'superadmin', asociacion_id = null
--    where id = (select id from auth.users where email = 'TU_CORREO');
