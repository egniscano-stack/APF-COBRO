-- 011: Rol "consulta" (administración del plantel): solo lectura dentro de su asociación.
-- Puede ver reporte de seguro, informe general, listado de padres y buscar estudiantes y padres.
-- No puede cobrar, anular, borrar, ni administrar cajeros, precios o asociaciones.

alter table public.usuarios drop constraint if exists usuarios_rol_check;
alter table public.usuarios add constraint usuarios_rol_check
    check (rol in ('superadmin', 'admin', 'cajero', 'consulta'));

create or replace function public.es_consulta()
returns boolean
language sql stable security definer set search_path = public
as $$
    select exists (select 1 from public.usuarios where id = auth.uid() and rol = 'consulta' and activo = true);
$$;

create or replace function public.es_admin_o_consulta()
returns boolean
language sql stable security definer set search_path = public
as $$
    select exists (select 1 from public.usuarios where id = auth.uid() and rol in ('admin', 'consulta') and activo = true);
$$;

-- Lectura para el rol consulta (solo select; las escrituras no cambian)
drop policy if exists usuarios_select on public.usuarios;
create policy usuarios_select on public.usuarios for select to authenticated
    using (id = auth.uid()
           or (public.es_superadmin() and rol = 'admin')
           or (public.es_admin_o_consulta() and asociacion_id = public.mi_asociacion()));

drop policy if exists precios_select on public.configuracion_precios;
create policy precios_select on public.configuracion_precios for select to authenticated
    using (public.es_superadmin()
           or ((public.es_cajero_activo() or public.es_consulta()) and asociacion_id = public.mi_asociacion()));

drop policy if exists acudientes_select on public.acudientes;
create policy acudientes_select on public.acudientes for select to authenticated
    using (public.es_superadmin()
           or ((public.es_cajero_activo() or public.es_consulta()) and asociacion_id = public.mi_asociacion()));

drop policy if exists estudiantes_select on public.estudiantes;
create policy estudiantes_select on public.estudiantes for select to authenticated
    using (public.es_superadmin()
           or ((public.es_cajero_activo() or public.es_consulta()) and asociacion_id = public.mi_asociacion()));

drop policy if exists transacciones_select on public.transacciones;
create policy transacciones_select on public.transacciones for select to authenticated
    using (public.es_superadmin()
           or (asociacion_id = public.mi_asociacion()
               and (public.es_admin_o_consulta() or cajero_id = auth.uid())));

drop policy if exists detalles_select on public.detalles_transaccion;
create policy detalles_select on public.detalles_transaccion for select to authenticated
    using (exists (select 1 from public.transacciones t
                   where t.id = transaccion_id
                     and (public.es_superadmin()
                          or (t.asociacion_id = public.mi_asociacion()
                              and (public.es_admin_o_consulta() or t.cajero_id = auth.uid())))));
