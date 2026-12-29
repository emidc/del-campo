-- Reversa de 0078. Se pierden los pasos y los números de solicitud; la historia queda.
drop trigger endoso_requisitos_de_fabrica on service_case;
drop function endoso_requisitos_de_fabrica();

delete from service_case_requirement r
using service_case c
where c.id = r.service_case_id and c.kind = 'ENDOSO';

revoke update (request_number) on service_case from broker_app;
alter table service_case drop column request_number;
