-- Reversa de 0068. Vuelven a su escritura anterior las que cambió la migración, salvo que
-- después se les haya corregido el número. Las cargadas después quedan unificadas.
drop trigger policy_number_normalize on policy;
drop function policy_number_normalize();
update policy p set policy_number = p.policy_number_before_0068
from insurer i
where i.id = p.insurer_id
  and p.policy_number = policy_number_canonical(i.canonical_name, p.policy_number_before_0068);
alter table policy drop column policy_number_before_0068;
drop function policy_number_canonical(text, text);
