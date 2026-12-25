-- Reversa de 0069. Borra los requisitos de las renovaciones; su historia queda.
drop trigger renovacion_requisitos_al_reabrir on service_case;
drop trigger renovacion_requisitos_de_fabrica on service_case;
drop function renovacion_requisitos_de_fabrica();
drop function renovacion_crear_requisitos(uuid, uuid);

delete from service_case_requirement
where stage in ('AVISO', 'RELEVAMIENTO', 'COTIZACION', 'ESTRATEGIA', 'DECISION', 'EMISION');

alter table service_case_requirement drop constraint service_case_requirement_stage_check;
alter table service_case_requirement add constraint service_case_requirement_stage_check
  check (stage in ('DENUNCIA', 'DOCUMENTACION', 'INSPECCION', 'LIQUIDACION', 'PAGO', 'CIERRE'));
