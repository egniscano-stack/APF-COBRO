-- 012: Mover un estudiante a otro acudiente (solo si no tiene cobros válidos).
-- Sirve cuando el estudiante ya existe en la asociación con otro acudiente.

create or replace function public.reasignar_estudiante(p_estudiante uuid, p_acudiente uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
    v_est_asoc uuid;
    v_acu_asoc uuid;
    v_validos bigint;
begin
    if not public.es_cajero_activo() then
        raise exception 'No tienes permiso para mover estudiantes';
    end if;

    select asociacion_id into v_est_asoc from public.estudiantes where id = p_estudiante;
    select asociacion_id into v_acu_asoc from public.acudientes where id = p_acudiente;
    if v_est_asoc is null or v_acu_asoc is null then
        raise exception 'El estudiante o el acudiente no existe';
    end if;
    if v_est_asoc <> public.mi_asociacion() or v_acu_asoc <> public.mi_asociacion() then
        raise exception 'El registro no pertenece a tu asociación';
    end if;

    select count(*) into v_validos
    from public.detalles_transaccion d
    join public.transacciones t on t.id = d.transaccion_id
    where d.estudiante_id = p_estudiante and t.anulada = false;
    if v_validos > 0 then
        raise exception 'El estudiante tiene cobros válidos con su acudiente actual y no se puede mover';
    end if;

    update public.estudiantes set acudiente_id = p_acudiente, updated_at = now() where id = p_estudiante;
end;
$$;

grant execute on function public.reasignar_estudiante(uuid, uuid) to authenticated;
