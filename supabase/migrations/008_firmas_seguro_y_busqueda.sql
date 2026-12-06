-- 008: Firma del cajero, fecha de nacimiento en el reporte de seguro.

-- 1. Firma del cajero (la sube el administrador de la asociación)
alter table public.usuarios add column if not exists firma_url text;

insert into storage.buckets (id, name, public) values ('firmas', 'firmas', true)
on conflict (id) do nothing;

drop policy if exists firmas_write on storage.objects;
create policy firmas_write on storage.objects for all to authenticated
    using (bucket_id = 'firmas' and public.es_admin()
           and (storage.foldername(name))[1] = public.mi_asociacion()::text)
    with check (bucket_id = 'firmas' and public.es_admin()
           and (storage.foldername(name))[1] = public.mi_asociacion()::text);

-- 2. Reporte de seguro: agrega la fecha de nacimiento (al final, para no romper columnas existentes)
create or replace view public.v_reporte_seguro
with (security_invoker = true) as
select
    e.nombres,
    e.apellidos,
    e.cedula,
    e.grado,
    extract(year from age(current_date, e.fecha_nacimiento))::int as edad,
    t.fecha_hora,
    d.monto,
    e.fecha_nacimiento
from public.detalles_transaccion d
join public.transacciones t on t.id = d.transaccion_id
join public.estudiantes   e on e.id = d.estudiante_id
where d.rubro_nombre = 'Seguro de vida'
  and t.anulada = false;
