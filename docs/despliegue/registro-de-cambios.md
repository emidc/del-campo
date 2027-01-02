# El registro de cambios

`record_change` (migración 0085) lo escriben disparadores con cada guardado de la app, del MCP y
de los procesos automáticos.

## Importar sin generar novedades

Una importación excepcional o una migración masiva de datos históricos queda afuera: marca su
propia transacción. Los importadores lo hacen con `marcarImportacion`
(`packages/db/src/import/marcar-importacion.ts`), que además deja constancia en `audit_event`. Una
migración SQL, con una línea al principio:

```sql
select set_config('broker.importacion', '0099_datos_historicos', true);
```

La marca termina con la transacción: no afecta a lo que otros guardan al mismo tiempo, y lo que se
edite después en esos registros se anota como siempre. Como los agentes no se enteran de la
importación, el inventario documental se concilia aparte, a propósito.

## Resincronizar

Es excepcional. Hace falta si la base:

- se restauró desde una copia, o se pasó a otro servidor;
- tuvo una modificación con los disparadores desactivados (`session_replication_role = replica`,
  `disable trigger`) o un `truncate`.

1. Antes de volver a abrir el acceso, reiniciar el registro:

   ```sql
   begin;
   truncate record_change;
   insert into record_change (record_type, record_id, aspect, operation)
   values ('registro', gen_random_uuid(), 'datos', 'ALTA');
   commit;
   ```

2. Los cursores anteriores pasan a dar error. Cada agente pide un cursor nuevo, después lee
   todo y recién entonces guarda ese cursor.

El reinicio borra sólo anotaciones. Clientes, pólizas, tareas, su historia y la auditoría no se tocan.
