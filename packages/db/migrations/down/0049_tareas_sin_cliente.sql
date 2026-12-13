-- Reversa de 0049: falla si hay tareas sin cliente; hay que asignarles uno o borrarlas antes.
alter table task alter column party_id set not null;
