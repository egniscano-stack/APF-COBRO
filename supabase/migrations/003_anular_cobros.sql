-- Anulación de cobros (solo administrador). El cobro no se borra: queda marcado,
-- y deja de contar en el arqueo y en el informe de seguro.

alter table public.transacciones
    add column if not exists anulada boolean not null default false,
    add column if not exists anulada_at timestamptz,
    add column if not exists anulada_por uuid references public.usuarios(id),
    add column if not exists motivo_anulacion text;

create or replace function public.anular_cobro(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not public.es_admin() then
        raise exception 'Solo un administrador puede anular cobros';
    end if;
    if p_motivo is null or length(trim(p_motivo)) < 3 then
        raise exception 'Escribe el motivo de la anulación';
    end if;
    update public.transacciones
       set anulada = true,
           anulada_at = now(),
           anulada_por = auth.uid(),
           motivo_anulacion = trim(p_motivo)
     where id = p_id and anulada = false;
    if not found then
        raise exception 'El cobro no existe o ya está anulado';
    end if;
end;
$$;

-- Vistas de reporte: excluyen los cobros anulados.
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
where t.anulada = false
group by t.cajero_id, u.nombre, date(t.fecha_hora), d.rubro_nombre;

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
where d.rubro_nombre = 'Seguro de vida'
  and t.anulada = false;
