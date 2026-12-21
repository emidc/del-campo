-- Los comentarios de la póliza se pueden editar (Emiliano, 21/12/2026): cualquiera del equipo
-- que puede comentar puede corregir cualquier comentario. Se guarda quién lo editó por última
-- vez y cuándo, para mostrar «editado por…». El autor y la fecha original no cambian.

alter table policy_comment
  add column updated_by_user_id uuid references app_user (id),
  add column updated_at timestamptz,
  add constraint policy_comment_edicion check ((updated_by_user_id is null) = (updated_at is null));

grant update (body, updated_by_user_id, updated_at) on policy_comment to broker_app;

create policy policy_comment_editar on policy_comment for update to broker_app
  using ((select authz.es_admin()) and authz.ve_poliza(policy_id))
  with check ((select authz.es_admin()) and authz.ve_poliza(policy_id) and updated_by_user_id = (select authz.usuario()));
