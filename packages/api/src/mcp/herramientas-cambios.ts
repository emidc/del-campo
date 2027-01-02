// Qué clientes, pólizas y tareas cambiaron desde la última lectura de un agente. Sirve igual para
// cualquier agente: cada uno guarda su cursor y el servidor no guarda ninguno.

import type { ChangedRecordType, ChangeEntry, ChangePosition } from '@del-campo/db'
import { isKnownPosition, isLogFromHere, lastPosition, listChanges, positionBefore } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import { texto } from './argumentos.ts'
import type { ContextoDeEscritura } from './registro.ts'
import type { Herramienta } from './servidor.ts'
import { ErrorDeHerramienta } from './servidor.ts'

/** Anotaciones por página. Varias de una misma ficha salen juntas: los cambios suelen ser menos. */
const TOPE = 200
/** Cuántas fichas demoradas se nombran. */
const TOPE_DEMORADAS = 50
const HORAS_DE_SOLAPE = 24

const COMO_RECUPERAR = 'Pedí un cursor nuevo llamando sin argumentos, después hacé una lectura completa y recién entonces guardá ese cursor.'

const NO_DISPONIBLE =
  'REGISTRO_NO_DISPONIBLE: la base se restauró o el registro está vacío: hay que reiniciarlo. Avisá al equipo y, mientras tanto, hacé lecturas completas.'

const codificar = (p: ChangePosition): string => Buffer.from(`1.${p.xid}.${p.id}.${p.at}`).toString('base64url')

const MAYOR_BIGINT = 2n ** 63n - 1n
const decodificar = (cursor: string): ChangePosition | null => {
  const [, xid, id, at] = /^1\.(\d{1,19})\.(\d{1,19})\.(\d{1,19})$/.exec(Buffer.from(cursor, 'base64url').toString('latin1')) ?? []
  if (xid === undefined || id === undefined || at === undefined) return null
  return [xid, id, at].every((n) => BigInt(n) <= MAYOR_BIGINT) ? { xid, id, at } : null
}

/** El instante desde el que se lee: el pedido menos el solape. */
const conSolape = (desde: string): string => {
  const momento = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(desde) ? Date.parse(desde) : Number.NaN
  if (Number.isNaN(momento)) throw new ErrorDeHerramienta('DESDE_INVALIDO: "desde" es fecha y hora con zona, como 2027-01-02T08:00:00-03:00.')
  if (momento > Date.now() + 60_000) throw new ErrorDeHerramienta('DESDE_INVALIDO: "desde" es una hora futura.')
  return new Date(momento - HORAS_DE_SOLAPE * 3_600_000).toISOString()
}

interface Cambio {
  readonly tipo: ChangedRecordType
  readonly id: string
  operacion: ChangeEntry['operation']
  readonly aspectos: string[]
  ultimo_cambio: string
}

/** Una ficha por renglón, en el orden en que apareció. */
const porFicha = (entradas: readonly ChangeEntry[]): Cambio[] => {
  const fichas = new Map<string, Cambio>()
  for (const e of entradas) {
    if (e.recordType === 'registro') continue
    const clave = `${e.recordType}:${e.recordId}`
    const c = fichas.get(clave) ?? { tipo: e.recordType, id: e.recordId, operacion: 'CAMBIO', aspectos: [], ultimo_cambio: e.occurredAt }
    if (e.operation === 'BAJA' || (e.operation === 'ALTA' && c.operacion === 'CAMBIO')) c.operacion = e.operation
    if (!c.aspectos.includes(e.aspect)) c.aspectos.push(e.aspect)
    if (e.occurredAt > c.ultimo_cambio) c.ultimo_cambio = e.occurredAt
    fichas.set(clave, c)
  }
  return [...fichas.values()]
}

const listarCambios: Herramienta<ContextoDeEscritura> = {
  name: 'listar_cambios',
  description:
    'Dice qué clientes, pólizas y tareas cambiaron desde tu última lectura, para releer sólo esos. Para empezar, llamarla sin ' +
    'argumentos: devuelve un cursor; después hacer la lectura completa y guardar ese cursor. En cada corrida, pasarlo en ' +
    '"cursor", releer lo que devuelve con leer_cliente, leer_poliza y buscar_tareas (tarea_ids), seguir mientras hay_mas sea ' +
    'true y guardar el último cursor sólo cuando todo quedó procesado: un cambio puede venir repetido. El cursor es tuyo: otros ' +
    'agentes no lo mueven. operacion es ALTA, CAMBIO o BAJA de la ficha; aspectos, qué parte cambió, sin los valores. Si al ' +
    'releer un id ya no existe, es una baja. hay_mas en false no alcanza para afirmar que no hay novedades: lo dice ' +
    'visibilidad.al_dia. En true, entregó todo lo guardado en Broker OS antes de visibilidad.hora_servidor. ' +
    'visibilidad.demorados son cambios ya guardados que se van a entregar en otra llamada, porque otra operación sigue abierta: ' +
    'si son urgentes, leer esas fichas directamente, sin tocar el cursor. Un error CURSOR_INVALIDO pide una lectura completa. ' +
    '"desde" es para recuperarse sin cursor: repite las 24 horas anteriores y no reemplaza a la lectura completa. No incluye ' +
    'siniestros, gestiones, cuotas, comisiones, correos ni importaciones excepcionales, ni avisa vencimientos por fecha.',
  soloLectura: true,
  inputSchema: {
    type: 'object',
    properties: {
      cursor: { type: 'string', description: 'El último que guardaste, tal como vino' },
      desde: { type: 'string', description: 'Sólo sin cursor. Fecha y hora con zona: 2027-01-02T08:00:00-03:00' },
    },
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const [cursor, desde] = [texto(a, 'cursor'), texto(a, 'desde')]
    if (cursor !== '' && desde !== '') throw new ErrorDeHerramienta('"cursor" y "desde" no van juntos.')
    const pedida = cursor === '' ? null : decodificar(cursor)
    const momento = desde === '' ? null : conSolape(desde)
    return conDatos(c.conexion ?? sql(), c.principal, async (tx) => {
      if (!(await isLogFromHere(tx))) throw new ErrorDeHerramienta(NO_DISPONIBLE)
      if (cursor !== '' && (pedida === null || !(await isKnownPosition(tx, pedida))))
        throw new ErrorDeHerramienta(`CURSOR_INVALIDO: el cursor está dañado o es de otra base, o el registro se reinició. ${COMO_RECUPERAR}`)
      const posicion = pedida ?? (momento === null ? await lastPosition(tx) : await positionBefore(tx, momento))
      if (posicion === null)
        throw new ErrorDeHerramienta(
          momento === null
            ? 'REGISTRO_OCUPADO: el registro es nuevo y todavía hay una operación anterior abierta. Volvé a probar en unos minutos.'
            : `DESDE_ANTERIOR_AL_REGISTRO: el registro no llega hasta ${momento}, que es "desde" menos 24 horas. ${COMO_RECUPERAR}`,
        )
      const pagina = await listChanges(tx, posicion, TOPE, TOPE_DEMORADAS)
      const d = pagina.delayed
      return {
        cambios: porFicha(pagina.entries),
        cursor: codificar(pagina.entries.at(-1)?.position ?? posicion),
        hay_mas: pagina.hasMore,
        visibilidad: {
          hora_servidor: pagina.readAt,
          al_dia: !pagina.hasMore && d === null,
          demorados:
            d === null ? null : { cantidad: d.records, desde: d.since, fichas: d.sample.map((f) => ({ tipo: f.recordType, id: f.recordId })) },
        },
      }
    })
  },
}

export const HERRAMIENTAS_CAMBIOS: readonly Herramienta<ContextoDeEscritura>[] = [listarCambios]
