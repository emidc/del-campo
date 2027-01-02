-- Registro de cambios de clientes, pólizas y tareas (dirección, 02/01/2027), para que un agente
-- pregunte qué cambió desde su última lectura en vez de releer todo.
--
-- Una anotación dice qué ficha cambió, en qué aspecto, cuándo y con qué cuenta. No guarda valores
-- ni textos: el detalle se lee con las herramientas de siempre, que aplican los permisos. La
-- escriben disparadores, así que entra lo que guardan la app, los agentes y los procesos
-- automáticos. Nadie más escribe en la tabla y no se depura.
--
-- Una importación excepcional o una migración masiva de datos históricos no es una novedad: su
-- transacción se marca con `select set_config('broker.importacion', '<nombre>', true)` y no se
-- anota. La marca termina con la transacción, las demás no la ven, y no vale si la operación
-- declaró la cuenta de una persona: nada de la app ni de un agente puede quedar afuera.
--
-- El orden es (xid, id) y no id solo: una transacción larga puede confirmar después que otra más
-- nueva, con números más bajos. Quien lee se detiene en `pg_snapshot_xmin`, antes de la transacción
-- más vieja que siga abierta: una transacción larga demora las novedades, no las pierde.
--
-- La primera fila, de tipo `registro`, identifica al registro y marca desde cuándo existe. Cómo
-- reiniciarlo después de restaurar la base: docs/despliegue/registro-de-cambios.md.

create table record_change (
  id bigint generated always as identity,
  xid xid8 not null default pg_current_xact_id(),
  occurred_at timestamptz not null default clock_timestamp(),
  record_type text not null check (record_type in ('cliente', 'poliza', 'tarea', 'registro')),
  record_id uuid not null,
  aspect text not null,
  -- De la ficha, no de la fila: un contacto nuevo es un CAMBIO del cliente.
  operation text not null check (operation in ('ALTA', 'CAMBIO', 'BAJA')),
  -- La cuenta declarada, o nulo si fue un proceso automático. Sin clave foránea: nunca frena una escritura.
  actor_user_id uuid,
  primary key (xid, id)
);

insert into record_change (record_type, record_id, aspect, operation) values ('registro', gen_random_uuid(), 'datos', 'ALTA');

alter table record_change enable row level security;
grant select on record_change to broker_app;
create policy record_change_leer on record_change for select to broker_app using ((select authz.es_admin()));

-- Argumentos: tipo de ficha, columna con su id, aspecto y, en document_link, el tipo de recurso.
create function anotar_cambio() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  -- Lo que cambia solo, sin que cambie ningún dato.
  sellos constant text[] := array['updated_at', 'updated_by_user_id', 'last_seen_at'];
  antes jsonb;
  despues jsonb;
  fila jsonb;
  ficha uuid;
  anterior uuid;
begin
  if coalesce(current_setting('broker.importacion', true), '') <> '' and authz.usuario_declarado() is null then return null; end if;
  if tg_op <> 'INSERT' then antes := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then despues := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and antes - sellos = despues - sellos then return null; end if;

  foreach fila in array array[antes, despues] loop
    ficha := (fila ->> tg_argv[1])::uuid;
    -- Una fila que pasa de una ficha a otra es un cambio de las dos.
    continue when ficha is null or ficha = anterior or (tg_nargs > 3 and fila ->> 'resource_type' <> tg_argv[3]);
    anterior := ficha;
    insert into record_change (record_type, record_id, aspect, operation, actor_user_id)
    values (tg_argv[0], ficha, tg_argv[2],
      case when tg_argv[1] <> 'id' or tg_op = 'UPDATE' then 'CAMBIO' when tg_op = 'INSERT' then 'ALTA' else 'BAJA' end,
      authz.usuario_declarado());
  end loop;

  -- El automotor es del cliente, pero también se lee en cada póliza que lo cubre.
  if tg_table_name = 'vehicle' and tg_op = 'UPDATE' then
    insert into record_change (record_type, record_id, aspect, operation, actor_user_id)
    select 'poliza', pv.policy_id, 'automotores', 'CAMBIO', authz.usuario_declarado()
    from policy_vehicle pv where pv.vehicle_id = new.id;
  end if;
  return null;
end;
$$;
revoke all on function anotar_cambio() from public;

create trigger anotar_cambio after insert or update or delete on party for each row execute function anotar_cambio('cliente', 'id', 'datos');
create trigger anotar_cambio after insert or update or delete on person_profile for each row execute function anotar_cambio('cliente', 'party_id', 'datos');
create trigger anotar_cambio after insert or update or delete on organization_profile for each row execute function anotar_cambio('cliente', 'party_id', 'datos');
create trigger anotar_cambio after insert or update or delete on contact_point for each row execute function anotar_cambio('cliente', 'party_id', 'contactos');
create trigger anotar_cambio after insert or update or delete on organization_membership for each row execute function anotar_cambio('cliente', 'organization_party_id', 'contactos');
create trigger anotar_cambio_persona after insert or update or delete on organization_membership for each row execute function anotar_cambio('cliente', 'person_party_id', 'contactos');
create trigger anotar_cambio after insert or update or delete on client_location for each row execute function anotar_cambio('cliente', 'party_id', 'ubicaciones');
create trigger anotar_cambio after insert or update or delete on vehicle for each row execute function anotar_cambio('cliente', 'party_id', 'automotores');

create trigger anotar_cambio after insert or update or delete on policy for each row execute function anotar_cambio('poliza', 'id', 'datos');
-- La anterior muestra por cuál se renovó.
create trigger anotar_cambio_renovacion after insert or update of renewed_from_policy_id or delete on policy for each row execute function anotar_cambio('poliza', 'renewed_from_policy_id', 'renovacion');
create trigger anotar_cambio after insert or update or delete on policy_version for each row execute function anotar_cambio('poliza', 'policy_id', 'versiones');
create trigger anotar_cambio after insert or update or delete on endorsement for each row execute function anotar_cambio('poliza', 'policy_id', 'endosos');
create trigger anotar_cambio after insert or update or delete on policy_comment for each row execute function anotar_cambio('poliza', 'policy_id', 'comentarios');
create trigger anotar_cambio after insert or update or delete on policy_renewal_comment for each row execute function anotar_cambio('poliza', 'policy_id', 'comentarios');
create trigger anotar_cambio after insert or update or delete on policy_vehicle for each row execute function anotar_cambio('poliza', 'policy_id', 'automotores');
create trigger anotar_cambio after insert or update or delete on policy_coverage for each row execute function anotar_cambio('poliza', 'policy_id', 'coberturas');
create trigger anotar_cambio after insert or update or delete on policy_document_reference for each row execute function anotar_cambio('poliza', 'policy_id', 'documentos');

create trigger anotar_cambio_poliza after insert or update or delete on document_link for each row execute function anotar_cambio('poliza', 'resource_id', 'documentos', 'POLICY');
create trigger anotar_cambio_cliente after insert or update or delete on document_link for each row execute function anotar_cambio('cliente', 'resource_id', 'documentos', 'PARTY');

create trigger anotar_cambio after insert or update or delete on task for each row execute function anotar_cambio('tarea', 'id', 'datos');
create trigger anotar_cambio after insert or update or delete on task_event for each row execute function anotar_cambio('tarea', 'task_id', 'historia');
create trigger anotar_cambio after insert or update or delete on task_action for each row execute function anotar_cambio('tarea', 'task_id', 'asignaciones');
