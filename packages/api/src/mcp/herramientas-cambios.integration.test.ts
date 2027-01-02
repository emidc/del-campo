// `listar_cambios` con transacciones que se confirman de verdad: el orden, los cursores y la
// demora no se pueden probar adentro de una transacción que después se revierte. Por eso corre en
// una base propia, creada con las migraciones y eliminada al final. Datos sintéticos.
//
// La transacción abierta más vieja se mira en todo el servidor: no correrlo a la vez que otros tests.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { setTimeout as esperar } from 'node:timers/promises'

import { marcarImportacion } from '../../../db/src/import/marcar-importacion.ts'
import postgres from 'postgres'

import { AccesoDenegado } from '../acceso/datos.ts'
import type { Principal } from '../session/admission.ts'
import { HERRAMIENTAS_MCP } from './herramientas.ts'
import { ErrorDeHerramienta } from './servidor.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: listar_cambios requiere PostgreSQL real.')
}

const propia = new URL(databaseUrl)
propia.pathname = `/delcampo_cambios_${String(process.pid)}_test`
const administrativa = new URL(databaseUrl)
administrativa.pathname = '/postgres'

let sql: postgres.Sql

const MANU: Principal = { sub: 'sub-manu', email: 'manu@sintetico.test', displayName: null }
const EVA: Principal = { sub: 'sub-eva', email: 'eva@sintetico.test', displayName: null }

const id = async (consulta: postgres.PendingQuery<{ id: string }[]>): Promise<string> => {
  const [fila] = await consulta
  if (fila === undefined) throw new Error('se esperaba una fila')
  return fila.id
}

const usuario = async (p: Principal): Promise<string> => {
  const u = await id(sql`insert into app_user (email, status, auth_provider, role) values (${p.email}, 'ACTIVE', 'google', 'OPERADOR') returning id`)
  await sql`insert into user_credential (user_id, provider, subject) values (${u}, 'google', ${p.sub})`
  return u
}

before(async () => {
  execFileSync(process.execPath, [join(import.meta.dirname, '..', '..', '..', 'db', 'src', 'cli.ts'), 'reset'], {
    env: { ...process.env, DATABASE_URL: propia.href },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  sql = postgres(propia.href, { max: 12, prepare: false, onnotice: () => undefined })
  await usuario(MANU)
  await usuario(EVA)
})

after(async () => {
  await sql.end()
  const admin = postgres(administrativa.href, { max: 1, onnotice: () => undefined })
  await admin.unsafe(`drop database if exists "${propia.pathname.slice(1)}" with (force)`)
  await admin.end()
})

interface Cambio {
  readonly tipo: string
  readonly id: string
  readonly operacion: string
  readonly aspectos: readonly string[]
}

interface Respuesta {
  readonly cambios: readonly Cambio[]
  readonly cursor: string
  readonly hay_mas: boolean
  readonly visibilidad: {
    readonly hora_servidor: string
    readonly al_dia: boolean
    readonly demorados: { readonly cantidad: number; readonly desde: string; readonly fichas: readonly { readonly tipo: string; readonly id: string }[] } | null
  }
}

const herramienta = async <T>(nombre: string, argumentos: Record<string, unknown>, principal = MANU, connectedApp = 'ChatGPT'): Promise<T> => {
  const h = HERRAMIENTAS_MCP.find((x) => x.name === nombre)
  if (h === undefined) throw new Error(`no existe ${nombre}`)
  const contexto = { principal, usuarioId: '', aplicacion: { connection: 'OAUTH' as const, connectedApp }, conexion: sql }
  return JSON.parse(JSON.stringify(await h.ejecutar(contexto, argumentos))) as T
}

const listar = (argumentos: Record<string, unknown> = {}, principal = MANU): Promise<Respuesta> => herramienta('listar_cambios', argumentos, principal)
const rechaza = (promesa: Promise<unknown>, patron: RegExp): Promise<void> =>
  assert.rejects(promesa, (error) => error instanceof ErrorDeHerramienta && patron.test(error.message))

/** Un agente cualquiera: guarda su cursor sólo después de procesar cada página. */
class Consumidor {
  cursor = ''
  readonly vistos: string[] = []
  readonly principal: Principal
  constructor(principal: Principal) {
    this.principal = principal
  }
  async empezar(): Promise<void> {
    this.cursor = (await listar({}, this.principal)).cursor
  }
  /** Con `cortarEn`, se cae después de leer esa página y antes de guardar su cursor. */
  async corrida(cortarEn = Infinity): Promise<Respuesta> {
    for (let pagina = 1; ; pagina += 1) {
      const r = await listar({ cursor: this.cursor }, this.principal)
      if (pagina === cortarEn) throw new Error('se cortó')
      this.vistos.push(...r.cambios.map((c) => c.id))
      this.cursor = r.cursor
      if (!r.hay_mas) return r
    }
  }
}

const cliente = (tx: postgres.Sql | postgres.TransactionSql = sql): Promise<string> => id(tx`insert into party (kind) values ('ORGANIZATION') returning id`)
const editar = (ficha: string, valor: string, tx: postgres.Sql | postgres.TransactionSql = sql) => tx`update party set description = ${valor} where id = ${ficha}`

/** Una transacción que queda abierta hasta que se la cierre. */
const abierta = async (accion: (tx: postgres.TransactionSql) => Promise<unknown>): Promise<{ cerrar: (como?: 'confirmar' | 'revertir') => Promise<void> }> => {
  const lista = Promise.withResolvers<undefined>()
  const fin = Promise.withResolvers<'confirmar' | 'revertir'>()
  const transaccion = sql
    .begin(async (tx) => {
      await accion(tx)
      lista.resolve(undefined)
      if ((await fin.promise) === 'revertir') throw new Error('revertida a propósito')
    })
    .catch((error: unknown) => {
      lista.reject(error)
      if (!(error instanceof Error && error.message === 'revertida a propósito')) throw error
    })
  await lista.promise
  return {
    cerrar: async (como = 'confirmar') => {
      fin.resolve(como)
      await transaccion
    },
  }
}

describe('listar_cambios', () => {
  it('empieza sin novedades, entrega una ficha por renglón y después nada', async () => {
    const inicio = await listar()
    assert.deepEqual([inicio.cambios, inicio.hay_mas, inicio.visibilidad.al_dia, inicio.visibilidad.demorados], [[], false, true, null])

    const nuevo = await cliente()
    await sql`insert into organization_profile (party_id, legal_name) values (${nuevo}, 'Sintética SA')`
    await sql`insert into contact_point (party_id, channel, value, normalized_value) values (${nuevo}, 'EMAIL', 'a@sintetico.test', 'a@sintetico.test')`
    const borrado = await cliente()
    await sql`delete from party where id = ${borrado}`

    const r = await listar({ cursor: inicio.cursor })
    assert.deepEqual(r.cambios.map((c) => [c.tipo, c.id, c.operacion, c.aspectos]), [
      ['cliente', nuevo, 'ALTA', ['datos', 'contactos']],
      ['cliente', borrado, 'BAJA', ['datos']],
    ])
    assert.equal(r.visibilidad.al_dia, true)
    await editar(nuevo, 'x')
    const otra = await listar({ cursor: r.cursor })
    assert.deepEqual(otra.cambios.map((c) => [c.id, c.operacion]), [[nuevo, 'CAMBIO']])
    const ultima = await listar({ cursor: otra.cursor })
    assert.deepEqual([ultima.cambios, ultima.cursor, ultima.visibilidad.al_dia], [[], otra.cursor, true])
  })

  it('una transacción larga demora lo que otros confirmaron: lo avisa, nombra las fichas y después entrega todo', async () => {
    const [a, b, c] = [await cliente(), await cliente(), await cliente()]
    const consumidor = new Consumidor(MANU)
    await consumidor.empezar()

    const larga = await abierta((tx) => editar(a, 'larga', tx))
    await editar(b, 'confirmada')
    await editar(c, 'confirmada')
    await editar(b, 'confirmada otra vez')

    const demorada = await consumidor.corrida()
    assert.deepEqual([demorada.cambios, demorada.hay_mas, demorada.visibilidad.al_dia], [[], false, false])
    assert.equal(demorada.visibilidad.demorados?.cantidad, 2)
    // La ficha que nombra ya se puede leer; la de la transacción abierta todavía no existe para nadie.
    assert.deepEqual(demorada.visibilidad.demorados.fichas, [{ tipo: 'cliente', id: b }, { tipo: 'cliente', id: c }])
    assert.ok(demorada.visibilidad.demorados.desde <= demorada.visibilidad.hora_servidor)
    // Quien empieza en ese momento tampoco los pierde.
    const nuevo = new Consumidor(EVA)
    await nuevo.empezar()

    await larga.cerrar()
    const r = await consumidor.corrida()
    assert.deepEqual([[...consumidor.vistos].sort(), r.visibilidad.al_dia, r.visibilidad.demorados], [[a, b, c].sort(), true, null])
    await nuevo.corrida()
    assert.deepEqual([...nuevo.vistos].sort(), [a, b, c].sort())
  })

  it('una transacción abierta que no confirmó nada más no impide estar al día, y si se revierte no deja rastro', async () => {
    const a = await cliente()
    const consumidor = new Consumidor(MANU)
    await consumidor.empezar()
    const larga = await abierta((tx) => editar(a, 'nunca', tx))
    assert.equal((await consumidor.corrida()).visibilidad.al_dia, true)
    await larga.cerrar('revertir')
    assert.deepEqual([(await consumidor.corrida()).visibilidad.al_dia, consumidor.vistos], [true, []])
  })

  it('pagina sin perder ni repetir, aunque se siga guardando entre páginas', async () => {
    const consumidor = new Consumidor(MANU)
    await consumidor.empezar()
    const creados = (await sql<{ id: string }[]>`insert into party (kind) select 'ORGANIZATION' from generate_series(1, 450) returning id`).map((f) => f.id)
    const primera = await listar({ cursor: consumidor.cursor })
    assert.deepEqual([primera.cambios.length, primera.hay_mas, primera.visibilidad.al_dia], [200, true, false])
    consumidor.vistos.push(...primera.cambios.map((c) => c.id))
    consumidor.cursor = primera.cursor
    creados.push(await cliente())
    assert.equal((await consumidor.corrida()).visibilidad.al_dia, true)
    assert.deepEqual([...consumidor.vistos].sort(), creados.sort())
  })

  it('con ocho escritores a la vez, lo entregado es exactamente lo confirmado', async () => {
    const consumidor = new Consumidor(MANU)
    await consumidor.empezar()
    const confirmados: string[] = []
    const escritura = new AbortController()
    const hasta = Date.now() + 1500
    const escritores = Array.from({ length: 8 }, async (_, n) => {
      while (Date.now() < hasta) {
        const larga = Math.random() < 0.2
        const revierte = Math.random() < 0.1
        try {
          const nuevos = await sql.begin(async (tx) => {
            const fichas = [await cliente(tx)]
            if (larga) await esperar(5 + n * 5)
            fichas.push(await cliente(tx))
            if (revierte) throw new Error('revertida a propósito')
            return fichas
          })
          confirmados.push(...nuevos)
        } catch (error) {
          if (!(error instanceof Error && error.message === 'revertida a propósito')) throw error
        }
      }
    })
    const lectura = (async () => {
      while (!escritura.signal.aborted) await consumidor.corrida()
    })()
    await Promise.all(escritores)
    escritura.abort()
    await lectura
    assert.equal((await consumidor.corrida()).visibilidad.al_dia, true)
    assert.ok(confirmados.length > 200, `sólo ${String(confirmados.length)} altas`)
    assert.deepEqual([...new Set(consumidor.vistos)].sort(), confirmados.sort())
  })

  it('dos agentes con distinta frecuencia, uno interrumpido, ven lo mismo sin afectarse', async () => {
    const [dot, gemini] = [new Consumidor(MANU), new Consumidor(EVA)]
    await dot.empezar()
    await gemini.empezar()
    const creados: string[] = []
    for (let vuelta = 0; vuelta < 3; vuelta += 1) {
      creados.push(...(await sql<{ id: string }[]>`insert into party (kind) select 'ORGANIZATION' from generate_series(1, 150) returning id`).map((f) => f.id))
      await dot.corrida()
    }
    // El otro lee todo junto, se cae en la segunda página antes de guardar y retoma desde la primera.
    await assert.rejects(gemini.corrida(2), /se cortó/)
    assert.equal(gemini.vistos.length, 200)
    const guardado = gemini.cursor
    await dot.corrida()
    await gemini.corrida()
    assert.deepEqual([...dot.vistos].sort(), creados.sort())
    assert.deepEqual([...gemini.vistos].sort(), creados)
    // Un cursor viejo sigue sirviendo, y releerlo devuelve lo mismo.
    assert.equal((await listar({ cursor: guardado }, EVA)).cambios.length, 200)
  })

  it('cada cuenta necesita su permiso vigente en cada consulta', async () => {
    const LUZ: Principal = { sub: 'sub-luz', email: 'luz@sintetico.test', displayName: null }
    const luz = await usuario(LUZ)
    const { cursor } = await listar({}, LUZ)
    await sql`update app_user set status = 'INACTIVE' where id = ${luz}`
    await assert.rejects(listar({ cursor }, LUZ), AccesoDenegado)
    assert.equal((await listar({ cursor })).visibilidad.al_dia, true)
  })

  it('una importación no aparece, lo que se guarda a la vez sí, y editar después lo importado también', async () => {
    const conocido = await cliente()
    const consumidor = new Consumidor(MANU)
    await consumidor.empezar()

    let importado = ''
    const importacion = await abierta(async (tx) => {
      await marcarImportacion(tx, 'sintetica')
      importado = await cliente(tx)
      await editar(conocido, 'importado', tx)
    })
    const aLaVez = await cliente()
    assert.deepEqual((await consumidor.corrida()).visibilidad.demorados?.fichas, [{ tipo: 'cliente', id: aLaVez }])
    await importacion.cerrar()
    await consumidor.corrida()
    assert.deepEqual(consumidor.vistos, [aLaVez])

    await editar(importado, 'a mano')
    await editar(conocido, 'a mano')
    await consumidor.corrida()
    assert.deepEqual(consumidor.vistos, [aLaVez, importado, conocido])
  })

  it('recupera con "desde" y las 24 horas anteriores, y avisa si el registro no llega', async () => {
    await rechaza(listar({ desde: new Date().toISOString() }), /DESDE_ANTERIOR_AL_REGISTRO.*lectura completa/)
    // Como si el registro llevara diez días, con un cambio hace 30 horas y otro hace 60.
    const [hace60, hace30] = [await cliente(), await cliente()]
    await sql`update record_change set occurred_at = now() - interval '10 days' where record_type = 'registro'`
    await sql`update record_change set occurred_at = now() - interval '9 days' where record_type <> 'registro'`
    await sql`update record_change set occurred_at = now() - interval '60 hours' where record_id = ${hace60}`
    await sql`update record_change set occurred_at = now() - interval '30 hours' where record_id = ${hace30}`
    const desde = (horas: number): string => new Date(Date.now() - horas * 3_600_000).toISOString()
    assert.deepEqual((await listar({ desde: desde(12) })).cambios.map((c) => c.id), [hace30])
    assert.deepEqual((await listar({ desde: desde(40) })).cambios.map((c) => c.id), [hace60, hace30])
    assert.deepEqual((await listar({ desde: desde(1) })).cambios, [])

    await rechaza(listar({ desde: desde(-5) }), /DESDE_INVALIDO/)
    for (const malo of ['ayer', '2027-01-02', '2027-01-02T08:00:00']) await rechaza(listar({ desde: malo }), /DESDE_INVALIDO/)
    await rechaza(listar({ desde: desde(1), cursor: 'x' }), /no van juntos/)
  })

  it('un cursor dañado, de otra base o de un registro reiniciado da error, nunca una lista vacía', async () => {
    const { cursor } = await listar()
    const [, xid, n, at] = Buffer.from(cursor, 'base64url').toString().split('.')
    const armar = (x: string, i: string, t: string): string => Buffer.from(`1.${x}.${i}.${t}`).toString('base64url')
    assert.equal(armar(xid ?? '', n ?? '', at ?? ''), cursor)
    const malos = [
      'cualquiera',
      cursor.slice(0, -4),
      armar(xid ?? '', String(Number(n) + 1000), at ?? ''),
      // Otra base con la misma posición, anotada en otro momento.
      armar(xid ?? '', n ?? '', String(Number(at) + 1)),
      armar('9999999999999999999', '1', '1'),
    ]
    for (const malo of malos) await rechaza(listar({ cursor: malo }), /^CURSOR_INVALIDO.*lectura completa/)

    // Un volcado restaurado en otro servidor trae anotaciones de transacciones que acá no existieron.
    await sql`insert into record_change (xid, record_type, record_id, aspect, operation) values ('4000000000', 'cliente', gen_random_uuid(), 'datos', 'CAMBIO')`
    for (const argumentos of [{}, { cursor }]) await rechaza(listar(argumentos), /^REGISTRO_NO_DISPONIBLE/)

    // La resincronización de docs/despliegue/registro-de-cambios.md.
    await sql`truncate record_change`
    await rechaza(listar(), /REGISTRO_NO_DISPONIBLE/)
    await sql`insert into record_change (record_type, record_id, aspect, operation) values ('registro', gen_random_uuid(), 'datos', 'ALTA')`
    await rechaza(listar({ cursor }), /^CURSOR_INVALIDO/)
    const consumidor = new Consumidor(MANU)
    await consumidor.empezar()
    const nuevo = await cliente()
    await consumidor.corrida()
    assert.deepEqual(consumidor.vistos, [nuevo])

    // Recién reiniciado, con una operación anterior abierta: todavía no hay desde dónde empezar.
    const vieja = await abierta((tx) => tx`select pg_current_xact_id()`)
    await sql`truncate record_change`
    await sql`insert into record_change (record_type, record_id, aspect, operation) values ('registro', gen_random_uuid(), 'datos', 'ALTA')`
    await rechaza(listar(), /^REGISTRO_OCUPADO/)
    await vieja.cerrar()
    assert.equal((await listar()).visibilidad.al_dia, true)
  })
})
