-- Emiliano, que administra Broker OS, también ve y carga las comisiones (Emiliano, 29/12/2026).
-- Con Jimena y Manuel (0078), son tres.

update app_user set sees_commissions = true where lower(email) = 'emi.delcampo@gmail.com';
