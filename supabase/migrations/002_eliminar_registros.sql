-- Permite eliminar acudientes y estudiantes desde la terminal y el dashboard.
-- La base sigue protegiendo los datos: no se puede borrar un acudiente o estudiante
-- que tenga cobros registrados (claves foráneas con ON DELETE RESTRICT).

drop policy if exists estudiantes_delete on public.estudiantes;
create policy estudiantes_delete on public.estudiantes
    for delete to authenticated
    using (public.es_cajero_activo() or public.es_admin());

drop policy if exists acudientes_delete on public.acudientes;
create policy acudientes_delete on public.acudientes
    for delete to authenticated
    using (public.es_cajero_activo() or public.es_admin());
