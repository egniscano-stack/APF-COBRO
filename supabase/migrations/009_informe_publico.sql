-- 009: Informe general público (QR para padres) y firmas de presidente y tesorero.

-- 1. Enlace secreto por asociación (cambiable por el administrador)
alter table public.asociaciones add column if not exists token_informe uuid not null default gen_random_uuid();
create unique index if not exists asociaciones_token_informe on public.asociaciones (token_informe);

-- 2. Firmas y nombres del presidente y del tesorero
alter table public.asociaciones add column if not exists presidente_nombre text;
alter table public.asociaciones add column if not exists presidente_firma_url text;
alter table public.asociaciones add column if not exists tesorero_nombre text;
alter table public.asociaciones add column if not exists tesorero_firma_url text;

-- 3. Informe público: solo totales por rubro (sin nombres ni cédulas). Acceso con el enlace secreto.
create or replace function public.informe_publico(p_token uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
    a record;
    v_rubros jsonb;
    v_total numeric;
    v_cobros bigint;
begin
    select id, nombre, logo_url into a
    from public.asociaciones
    where token_informe = p_token and activa = true;
    if not found then
        return null;
    end if;

    with cobros as (
        select d.rubro_nombre as nombre, sum(d.monto) as total, count(*) as cobros
        from public.detalles_transaccion d
        join public.transacciones t on t.id = d.transaccion_id
        where t.asociacion_id = a.id and t.anulada = false
        group by d.rubro_nombre
    ),
    lista as (
        select p.rubro_nombre as nombre, p.orden, coalesce(c.total, 0) as total, coalesce(c.cobros, 0) as cobros
        from public.configuracion_precios p
        left join cobros c on c.nombre = p.rubro_nombre
        where p.asociacion_id = a.id and p.activo = true
        union all
        select c.nombre, 0, c.total, c.cobros
        from cobros c
        where c.nombre not in (select rubro_nombre from public.configuracion_precios
                               where asociacion_id = a.id and activo = true)
    )
    select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'cobros', cobros, 'total', total)
                              order by orden, nombre), '[]'::jsonb),
           coalesce(sum(total), 0),
           coalesce(sum(cobros), 0)
      into v_rubros, v_total, v_cobros
      from lista;

    return jsonb_build_object(
        'asociacion', a.nombre,
        'logo_url', a.logo_url,
        'rubros', v_rubros,
        'total_general', v_total,
        'total_cobros', v_cobros,
        'actualizado', now()
    );
end;
$$;

grant execute on function public.informe_publico(uuid) to anon, authenticated;
