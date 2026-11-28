-- Unifica los nombres de productores, riesgos y compañías que Zoho trae escritos de varias
-- formas, para que los desplegables de Renovaciones y Pagos muestren una opción por
-- persona, riesgo o compañía. Es la misma lista que `src/valores-canonicos.ts`, que el
-- importador aplica a lo que entra desde Zoho.
--
-- Sólo toca versiones abiertas: las cerradas son inmutables (INV-PV-005) y quedan como
-- historia con el nombre que tenían.

create temporary table canonico (campo text, variante text, valor text) on commit drop;

insert into canonico (campo, variante, valor) values
  ('producer', 'jimena', 'Jimena Gonzalez'),
  ('producer', 'jimena gonzalez', 'Jimena Gonzalez'),
  ('producer', 'jose', 'Josefina del Campo'),
  ('producer', 'josefina', 'Josefina del Campo'),
  ('producer', 'josefina del campo', 'Josefina del Campo'),
  ('producer', 'manu', 'Manuel del Campo'),
  ('producer', 'manuel', 'Manuel del Campo'),
  ('producer', 'manuel del campo', 'Manuel del Campo'),
  ('producer', 'victoria', 'Victoria Gonzalez'),
  ('producer', 'victoria gonzalez', 'Victoria Gonzalez'),
  ('producer', 'cristina', 'Cristina Dilello'),
  ('producer', 'cristina dilello', 'Cristina Dilello'),
  ('producer', 'cristina di lello', 'Cristina Dilello'),
  ('producer', 'norden brokers', 'Norden Brokers'),
  ('producer', 'norden brokers s.a.', 'Norden Brokers'),
  ('producer', 'norden brokers sa', 'Norden Brokers'),
  ('riesgo', 'trailer', 'Trailer'),
  ('riesgo', 'resp. civil patronal', 'Responsabilidad civil patronal'),
  ('riesgo', 'responsabilidad civil patronal', 'Responsabilidad civil patronal'),
  ('compania', 'galicia', 'Galicia');

update policy_version pv
set producer = c.valor
from canonico c
where c.campo = 'producer'
  and pv.effective_to is null
  and lower(regexp_replace(btrim(pv.producer), '\s+', ' ', 'g')) = c.variante
  and pv.producer is distinct from c.valor;

update policy_version pv
set product_reference = c.valor
from canonico c
where c.campo = 'riesgo'
  and pv.effective_to is null
  and lower(regexp_replace(btrim(pv.product_reference), '\s+', ' ', 'g')) = c.variante
  and pv.product_reference is distinct from c.valor;

update party pa
set display_name_cache = c.valor
from insurer i, canonico c
where c.campo = 'compania'
  and pa.id = i.organization_party_id
  and lower(btrim(i.canonical_name)) = c.variante
  and pa.display_name_cache is distinct from c.valor;

update insurer i
set canonical_name = c.valor
from canonico c
where c.campo = 'compania'
  and lower(btrim(i.canonical_name)) = c.variante
  and i.canonical_name is distinct from c.valor;
