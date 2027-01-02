-- Reversa de 0085. Se pierde el registro; clientes, pólizas y tareas quedan como están.
drop function anotar_cambio() cascade;
drop table record_change;
