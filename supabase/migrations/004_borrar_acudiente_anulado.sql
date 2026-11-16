-- Borra un acudiente con todos sus estudiantes y cobros ANULADOS.
-- Solo administrador. Se niega si el acudiente o alguno de sus estudiantes tiene un cobro válido.

create or replace function public.borrar_acudiente_sin_cobros(p_acudiente uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not public.es_admin() then
        raise exception 'Solo un administrador puede borrar registros';
    end if;
    if exists (
        select 1
        from public.transacciones t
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
