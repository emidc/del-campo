-- Renovaciones por etapas: Aviso, Relevamiento, Cotización, Estrategia, Decisión y Emisión.
--
-- Una gestión RENOVACION de una póliza de renovación manual nace con los requisitos de cada etapa en `service_case_requirement`,
-- como un siniestro. La etapa no se guarda: es la del primer requisito pendiente, así que
-- avanza sola al cumplirse los de la anterior. Autos, motos y seguros de la vivienda tienen
-- las mismas etapas con menos requisitos; en el resto, los datos que se piden dependen del ramo.
-- Una póliza de renovación automática no lleva etapas: la renueva la compañía.

alter table service_case_requirement drop constraint service_case_requirement_stage_check;
alter table service_case_requirement add constraint service_case_requirement_stage_check
  check (stage in (
    'DENUNCIA', 'DOCUMENTACION', 'INSPECCION', 'LIQUIDACION', 'PAGO', 'CIERRE',
    'AVISO', 'RELEVAMIENTO', 'COTIZACION', 'ESTRATEGIA', 'DECISION', 'EMISION'
  ));

-- Corre con los permisos de quien crea o reabre la gestión: RLS aplica. No repite requisitos.
create function renovacion_crear_requisitos(gestion uuid, poliza uuid) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  ramo text;
  modo text;
begin
  if exists (select 1 from service_case_requirement r where r.service_case_id = gestion) then
    return;
  end if;
  select lower(btrim(v.product_reference)), v.renewal_mode into ramo, modo
  from policy_version v
  where v.policy_id = poliza
  order by (v.effective_to is null) desc, v.version_number desc
  limit 1;
  if modo = 'AUTOMATIC' then
    return;
  end if;
  ramo := coalesce(ramo, '');

  if ramo ~ '^(automotor|motoveh|trailer|bicicleta|combinado familiar|multicobertura vivienda)' then
    insert into service_case_requirement (service_case_id, stage, name, position)
    values
      (gestion, 'AVISO', 'Cliente avisado del vencimiento', 1),
      (gestion, 'RELEVAMIENTO', 'Póliza vigente revisada: cobertura, suma, premio y siniestros', 1),
      (gestion, 'COTIZACION', 'Condiciones de renovación recibidas de la compañía', 1),
      (gestion, 'ESTRATEGIA', 'Estrategia elegida: mantener, cambiar de compañía, ajustar cobertura o conversar antes', 1),
      (gestion, 'DECISION', 'Respuesta del cliente', 1),
      (gestion, 'EMISION', 'Orden cargada en la compañía', 1),
      (gestion, 'EMISION', 'Póliza nueva controlada contra lo acordado', 2),
      (gestion, 'EMISION', 'Póliza nueva enviada al cliente', 3);
    return;
  end if;

  insert into service_case_requirement (service_case_id, stage, name, position)
  values
    (gestion, 'AVISO', 'Cliente avisado del vencimiento', 1),
    (gestion, 'AVISO', 'Alcance definido: sólo la compañía vigente o también el mercado', 2),
    (gestion, 'RELEVAMIENTO', 'Póliza vigente revisada: cobertura, suma, premio y siniestros', 1),
    (gestion, 'RELEVAMIENTO', case
      when ramo ~ '^(todo riesgo|incendio|integral)' then 'Sumas y ubicaciones actualizadas'
      when ramo ~ '^transporte' then 'MAE, MRV y cláusulas de seguridad actualizados'
      when ramo ~ '^responsabilidad civil' then 'Facturación y empleados actualizados, con el formulario firmado'
      when ramo ~ '^(accidentes personales|vida)' then 'Nómina o cantidad de personas actualizada'
      when ramo ~ '^(seguro t.cnico|equipos)' then 'Listado de máquinas o equipos actualizado'
      when ramo ~ '^flota' then 'Listado de vehículos actualizado'
      else 'Datos del riesgo actualizados'
    end, 2),
    (gestion, 'COTIZACION', 'Condiciones de la compañía vigente recibidas', 1),
    (gestion, 'COTIZACION', 'Alternativas del mercado recibidas o declinadas', 2),
    (gestion, 'ESTRATEGIA', 'Opciones comparadas con la póliza vigente', 1),
    (gestion, 'ESTRATEGIA', 'Exposición y sumas evaluadas', 2),
    (gestion, 'ESTRATEGIA', 'Recomendación escrita con su motivo', 3),
    (gestion, 'DECISION', 'Propuesta presentada al cliente', 1),
    (gestion, 'DECISION', 'Respuesta del cliente por escrito', 2),
    (gestion, 'DECISION', 'Plan de cuotas elegido', 3),
    (gestion, 'EMISION', 'Orden cargada en la compañía', 1),
    (gestion, 'EMISION', 'Póliza nueva controlada contra lo acordado', 2),
    (gestion, 'EMISION', 'Póliza nueva enviada al cliente', 3);
  if ramo ~ '^(todo riesgo|incendio|integral)' then
    insert into service_case_requirement (service_case_id, stage, name, position)
    values (gestion, 'RELEVAMIENTO', 'Mejoras de la última inspección con fotos y protocolos', 3);
  end if;
end;
$$;

create function renovacion_requisitos_de_fabrica() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  perform renovacion_crear_requisitos(new.id, new.policy_id);
  return null;
end;
$$;

create trigger renovacion_requisitos_de_fabrica
  after insert on service_case
  for each row when (new.kind = 'RENOVACION')
  execute function renovacion_requisitos_de_fabrica();

-- Una renovación cerrada antes de esta migración no tiene requisitos: los recibe si se reabre.
create trigger renovacion_requisitos_al_reabrir
  after update of status on service_case
  for each row when (new.kind = 'RENOVACION' and old.status = 'CERRADA' and new.status <> 'CERRADA')
  execute function renovacion_requisitos_de_fabrica();

-- Las renovaciones manuales abiertas arrancan con todos sus requisitos pendientes.
select renovacion_crear_requisitos(id, policy_id)
from service_case where kind = 'RENOVACION' and status <> 'CERRADA';
