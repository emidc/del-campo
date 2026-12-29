-- Reversa de 0073. No borra oportunidades: con alguna cargada, falla y no cambia nada.
do $$
begin
  if exists (select 1 from public.service_case where kind = 'COMERCIAL') then
    raise exception 'hay oportunidades comerciales cargadas: 0073 no se revierte';
  end if;
end;
$$;

drop table commercial_review;
drop table commercial_opportunity;

alter table service_case_event
  drop constraint service_case_event_contacto_con_canal,
  drop column next_step,
  drop column goal,
  drop column channel;
alter table service_case_event drop constraint service_case_event_kind_check;
alter table service_case_event add constraint service_case_event_kind_check check (kind in (
  'ALTA', 'NOTA', 'ESTADO', 'CIERRE', 'ASIGNACION', 'ETAPA', 'REQUISITO', 'PROPUESTA', 'INTERLOCUTOR'
));

alter table service_case_requirement drop column answer;
alter table service_case_requirement drop constraint service_case_requirement_stage_check;
alter table service_case_requirement add constraint service_case_requirement_stage_check
  check (stage in (
    'DENUNCIA', 'DOCUMENTACION', 'INSPECCION', 'LIQUIDACION', 'PAGO', 'CIERRE',
    'AVISO', 'RELEVAMIENTO', 'COTIZACION', 'ESTRATEGIA', 'DECISION', 'EMISION'
  ));

alter table service_case drop constraint service_case_kind_check;
alter table service_case add constraint service_case_kind_check check (kind in (
  'SINIESTRO', 'ENDOSO', 'COTIZACION', 'RENOVACION', 'RECLAMO_COMPANIA', 'FACTURACION', 'OTRO'
));
