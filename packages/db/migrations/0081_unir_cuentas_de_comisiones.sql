-- Unir compañías repetidas de Comisiones (Emiliano, 29/12/2026): los cobros pasan a la que
-- queda y la otra se borra. Hasta acá la app no podía borrar una cuenta (0078).

grant delete on commission_account to broker_app;
create policy commission_account_borrar on commission_account for delete to broker_app using ((select authz.ve_comisiones()));
