-- Un solo formato para el número de póliza, en todas las compañías (pedido de Emiliano, 25/12/2026).
--
-- La misma póliza llegaba como 60.525.989, 002-030-0060525989-000000 o 30-60525989 según el
-- papel. Desde acá se guarda y se muestra sólo el número, sin puntos, guiones, espacios ni
-- ceros adelante, venga de la app, de un agente o de Zoho: lo hace un trigger sobre `policy`.
--
-- El sufijo /1, /2 se conserva: suele ser otra vigencia, que se guarda como otra póliza. Un
-- número con letras no se toca. Las reglas propias de una compañía están en la función.

create function policy_number_canonical(insurer_name text, number text) returns text
language plpgsql immutable
set search_path = public, pg_temp
as $$
declare
  company constant text := translate(lower(btrim(coalesce(insurer_name, ''))), 'áéíóú', 'aeiou');
  n text := btrim(regexp_replace(number, '\s+', ' ', 'g'));
begin
  if n is null or n !~ '^[0-9 ./-]*[0-9][0-9 ./-]*$' then
    return n;
  end if;
  n := replace(n, ' ', '');

  -- 1.116.812 son miles; en 104358.5 lo que sigue al punto es el sufijo.
  if n !~ '^[0-9]{1,3}([.][0-9]{3})+([/-]|$)' then
    n := regexp_replace(n, '[.]([0-9]{1,2})$', '/\1');
  end if;
  n := replace(n, '.', '');

  if company like 'la segunda%' then
    -- Sucursal, sección, póliza en diez dígitos y endoso; o sección y póliza.
    n := regexp_replace(n, '^[0-9]{1,3}-[0-9]{3}-([0-9]{10})(-[0-9]{1,6})?$', '\1');
    n := regexp_replace(n, '^[0-9]{1,2}-([0-9]{8})$', '\1');
  elsif company = 'san cristobal' then
    -- 01-07-01-30123456: la póliza son los últimos ocho dígitos.
    n := regexp_replace(n, '^([0-9]{2}-){2,3}([0-9]{8})(/[0-9]+)?$', '\2\3');
    n := regexp_replace(n, '^[0-9]{6}([0-9]{8})(/[0-9]+)?$', '\1\2');
  elsif company = 'la mercantil andina' then
    -- El 5 es la sección Automotores; el PDF trae la póliza sin él, como 016123456.
    n := regexp_replace(n, '^0*5-?([0-9]{8})(/[0-9]+)?$', '\1\2');
  elsif company = 'berkley' then
    n := regexp_replace(n, '^[0-9]-([0-9]{7})$', '\1');
  elsif company = 'smg' then
    -- Póliza-endoso.
    n := regexp_replace(n, '^([0-9]{5,7})-0$', '\1');
  elsif company in ('zurich', 'qbe') then
    -- Sección y póliza de siete dígitos: 14-8865 y 14-0008865 son 140008865.
    if n ~ '^[0-9]{1,2}-[0-9]{1,7}$' then
      n := split_part(n, '-', 1) || lpad(split_part(n, '-', 2), 7, '0');
    end if;
  elsif company = 'la caja' and n ~ '^[0-9]{4}-?[0-9]{7}(-?[0-9]{2})?(/[0-9]+)?$' then
    -- Conserva su guion, que es como se la encuentra en Drive; los dos dígitos finales son de control.
    return regexp_replace(n, '^([0-9]{4})-?([0-9]{7})(-?[0-9]{2})?(/[0-9]+)?$', '\1-\2\4');
  end if;

  return regexp_replace(replace(n, '-', ''), '^0+(?=[0-9])', '');
end;
$$;

-- Como estaba escrito antes de esta migración, para poder volver atrás.
alter table policy add column policy_number_before_0068 text;

-- Si dos pólizas de una compañía quedarían con el mismo número, no se toca ninguna: hay que
-- mirarlas. La búsqueda las encuentra igual y se siguen pudiendo editar.
with wanted as (
  select p.id, p.policy_number, policy_number_canonical(i.canonical_name, p.policy_number) as number,
    count(*) over (partition by p.insurer_id, policy_number_canonical(i.canonical_name, p.policy_number)) as same
  from policy p join insurer i on i.id = p.insurer_id
)
update policy p
set policy_number_before_0068 = p.policy_number, policy_number = w.number
from wanted w
where w.id = p.id and w.same = 1 and w.number <> p.policy_number;

create function policy_number_normalize() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' or new.policy_number is distinct from old.policy_number then
    new.policy_number := policy_number_canonical(
      (select i.canonical_name from insurer i where i.id = new.insurer_id), new.policy_number);
  end if;
  return new;
end;
$$;

create trigger policy_number_normalize
  before insert or update of policy_number on policy
  for each row execute function policy_number_normalize();
