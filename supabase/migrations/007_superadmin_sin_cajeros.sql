-- 007: El superadministrador gestiona asociaciones y administradores, pero no ve ni edita cajeros.
-- Los cajeros solo son visibles para su administrador (y su propia cuenta).

drop policy if exists usuarios_select on public.usuarios;
create policy usuarios_select on public.usuarios for select to authenticated
    using (id = auth.uid()
           or (public.es_superadmin() and rol = 'admin')
           or (public.es_admin() and asociacion_id = public.mi_asociacion()));

drop policy if exists usuarios_superadmin on public.usuarios;
create policy usuarios_superadmin on public.usuarios for all to authenticated
    using (public.es_superadmin() and rol = 'admin')
    with check (public.es_superadmin() and rol = 'admin');
