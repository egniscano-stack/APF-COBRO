-- 010: Consulta pública de seguro por cédula del estudiante (desde el enlace del informe).
-- Solo devuelve nombre completo y si está asegurado (pagó el seguro de vida del año de cobro de la asociación y no anulado).

-- Año del seguro que se cobra (por asociación). Cambiarlo cuando inicie otro período.
alter table public.asociaciones add column if not exists anio_seguro integer not null default 2027;

create or replace function public.estado_seguro_publico(p_token uuid, p_cedula text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
    v_asociacion uuid;
    e record;
    v_asegurado boolean;
begin
    select id into v_asociacion
    from public.asociaciones
    where token_informe = p_token and activa = true;
    if v_asociacion is null then
        return null;
    end if;

    select id, nombres, apellidos into e
    from public.estudiantes
    where asociacion_id = v_asociacion and cedula = trim(p_cedula)
    limit 1;
    if not found then
        return jsonb_build_object('encontrado', false);
    end if;

    select exists (
        select 1
        from public.detalles_transaccion d
        join public.transacciones t on t.id = d.transaccion_id
        where d.estudiante_id = e.id
          and d.rubro_nombre = 'Seguro de vida'
          and t.anulada = false
          and date_part('year', t.fecha_hora) = (select anio_seguro from public.asociaciones where id = v_asociacion)
    ) into v_asegurado;

    return jsonb_build_object(
        'encontrado', true,
        'nombre', e.nombres || ' ' || e.apellidos,
        'asegurado', v_asegurado
    );
end;
$$;

grant execute on function public.estado_seguro_publico(uuid, text) to anon, authenticated;
