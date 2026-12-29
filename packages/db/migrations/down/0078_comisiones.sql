-- Reversa de 0078. Se pierden las comisiones cargadas e importadas.
drop table commission;
drop table commission_account;
drop table price_index;
drop function authz.ve_comisiones();
alter table app_user drop column sees_commissions;
