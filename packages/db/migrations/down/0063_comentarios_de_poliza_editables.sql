-- Reversa de 0063. Los comentarios vuelven a no editarse; se pierde quién los editó.
drop policy policy_comment_editar on policy_comment;
revoke update on policy_comment from broker_app;
alter table policy_comment
  drop constraint policy_comment_edicion,
  drop column updated_at,
  drop column updated_by_user_id;
