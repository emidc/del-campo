// Una importación excepcional no es una novedad para los agentes (dirección, 02/01/2027): lo que
// escribe queda fuera del registro de cambios (0085_registro_de_cambios.sql).

import type postgres from 'postgres'

/**
 * Marca la transacción como una importación y deja constancia en la auditoría. Va primero, adentro
 * de la transacción que importa: la marca termina con ella y ninguna otra la ve. No tiene efecto
 * en una operación de una persona o de un agente, que siempre declara su cuenta.
 */
export const marcarImportacion = async (tx: postgres.TransactionSql, nombre: string): Promise<void> => {
  await tx`select set_config('broker.importacion', ${nombre}, true)`
  await tx`insert into audit_event (origin, action, outcome) values ('cli', ${`importacion.${nombre}`}, 'ok')`
}
