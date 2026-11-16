-- 006: Rubros y precios libres por asociación.
-- Cada asociación define sus rubros, montos, tipo (Familiar / Estudiante) y orden.

-- 1. Orden de presentación
alter table public.configuracion_precios add column if not exists orden integer not null default 0;
update public.configuracion_precios set orden = case rubro_nombre
    when 'Asociación' then 1
    when 'Banda' then 2
    when 'Folclore' then 3
    when 'Basura' then 4
    when 'Seguro de vida' then 5
    else 0 end
 where orden = 0;

-- 2. Precios por defecto para nuevas asociaciones (incluyen el orden)
create or replace function public.seed_precios_asociacion()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
    insert into public.configuracion_precios (asociacion_id, rubro_nombre, monto, tipo, orden) values
        (new.id, 'Asociación', 5.00, 'Familiar', 1),
        (new.id, 'Banda', 1.00, 'Familiar', 2),
        (new.id, 'Folclore', 1.00, 'Familiar', 3),
        (new.id, 'Basura', 1.00, 'Familiar', 4),
        (new.id, 'Seguro de vida', 4.50, 'Estudiante', 5);
    return new;
end;
$$;

-- 3. Validación del detalle según el tipo del rubro DE LA ASOCIACIÓN del cobro
create or replace function public.validar_detalle_estudiante()
returns trigger
language plpgsql
as $$
declare
    v_tipo text;
begin
    select p.tipo into v_tipo
    from public.configuracion_precios p
    join public.transacciones t on t.asociacion_id = p.asociacion_id
    where t.id = new.transaccion_id and p.rubro_nombre = new.rubro_nombre;

    if v_tipo is null then
        raise exception 'El rubro % no existe en la asociación de este cobro', new.rubro_nombre;
    end if;
    if v_tipo = 'Estudiante' and new.estudiante_id is null then
        raise exception 'El rubro % requiere estudiante_id', new.rubro_nombre;
    end if;
    if v_tipo = 'Familiar' and new.estudiante_id is not null then
        raise exception 'El rubro % es familiar y no debe tener estudiante_id', new.rubro_nombre;
    end if;
    return new;
end;
$$;
