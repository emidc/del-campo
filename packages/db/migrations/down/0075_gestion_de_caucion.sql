-- Reversa de 0075. No borra cauciones: con alguna cargada, falla y no cambia nada.
do $$
begin
  if exists (select 1 from public.service_case where kind = 'CAUCION') then
    raise exception 'hay gestiones de caución cargadas: 0075 no se revierte';
  end if;
end;
$$;

drop table surety_request;
drop trigger caucion_requisitos_de_fabrica on service_case;
drop function caucion_requisitos_de_fabrica();

create or replace function cotizacion_solo_propuestas() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from service_case c where c.id = new.service_case_id and c.kind = 'COTIZACION') then
    raise exception 'sólo una cotización tiene propuestas';
  end if;
  return new;
end;
$$;

alter table service_case_requirement drop constraint service_case_requirement_stage_check;
alter table service_case_requirement add constraint service_case_requirement_stage_check
  check (stage in (
    'DENUNCIA', 'DOCUMENTACION', 'INSPECCION', 'LIQUIDACION', 'PAGO', 'CIERRE',
    'AVISO', 'RELEVAMIENTO', 'COTIZACION', 'ESTRATEGIA', 'DECISION', 'EMISION',
    'CONTACTO', 'DATOS', 'PROPUESTA'
  ));

alter table service_case drop constraint service_case_kind_check;
alter table service_case add constraint service_case_kind_check check (kind in (
  'SINIESTRO', 'ENDOSO', 'COTIZACION', 'RENOVACION', 'RECLAMO_COMPANIA', 'FACTURACION', 'OTRO', 'COMERCIAL'
));
