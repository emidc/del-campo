-- Dos listas más en la sección Riesgos (modelo v2, ejercicio de Construcción y Minería del
-- 01/12/2026): RETENCION (riesgos aceptados o retenidos: deducibles, sublímites superados,
-- exclusiones, falta de cobertura) y FALTANTE (información que falta y a quién pedirla).
-- Las columnas siguen viviendo en `packages/db/src/listas-de-riesgos.ts`.

alter table risk_item drop constraint risk_item_list_check;
alter table risk_item add constraint risk_item_list_check
  check (list in ('RIESGO', 'ACCION', 'TRANSFERENCIA', 'RETENCION', 'FALTANTE', 'FUENTE'));
