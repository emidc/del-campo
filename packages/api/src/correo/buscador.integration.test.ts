// El buscador del «+» de una gestión contra Postgres real y con datos sintéticos, con una casilla
// de Gmail de mentira. Cada caso corre en una transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import type { Principal } from '../session/admission.ts'
import { buscarCorreosCon, vincularCorreoCon } from './buscador.ts'
import { cifrar } from './cifrado.ts'
import { guardarRecienteCon } from './recientes.ts'
import type { Dependencias } from './sincronizar.ts'
import { hiloCon, sumarHiloAGestionCon } from './temas.ts'
import { GmailDePrueba } from './testing.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: T-0073 requiere PostgreSQL real.')
}

const sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => undefined })

after(async () => {
  await sql.end()
})

class Rollback extends Error {}

const descartable = async (accion: (tx: postgres.TransactionSql) => Promise<void>): Promise<void> => {
  try {
    await sql.begin(async (tx) => {
      await accion(tx)
      throw new Rollback()
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
}

const CLAVE = randomBytes(32)
const ETIQUETA = 'Label_7'
const VGV = 'vgv@delcamposeguros.com'
const MJC = 'mjc@delcamposeguros.com'
const principal = (email: string): Principal => ({ sub: `sub-${email}`, email, displayName: null })

const id = (filas: readonly { id: string }[]): string => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila.id
}

const integrante = async (tx: postgres.TransactionSql, email: string): Promise<string> => {
  const usuario = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role) values (${email}, 'ACTIVE', 'google', 'OPERADOR') returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario}, 'google', ${`sub-${email}`})`
  return usuario
}

/** Bodega es cliente. Victoria tiene su Gmail conectado; Martín no. */
const sembrar = async (tx: postgres.TransactionSql): Promise<{ readonly bodega: string; readonly vgv: string }> => {
  const bodega = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${bodega}, 'Bodega Sintética SA')`
  await tx`insert into contact_point (party_id, channel, value, normalized_value) values (${bodega}, 'EMAIL', 'ana@bodega.test', 'ana@bodega.test')`
  const vgv = await integrante(tx, VGV)
  await integrante(tx, MJC)
  await tx`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at)
    values (${vgv}, ${VGV}, ${cifrar(`rt-${VGV}`, CLAVE)}, ${ETIQUETA}, '1000', 'ACTIVE', null)`
  return { bodega, vgv }
}

const dependencias = (tx: postgres.TransactionSql, gmail: GmailDePrueba, token: () => Promise<string> = () => Promise.resolve('at')): Dependencias => ({
  sql: tx,
  clave: CLAVE,
  tokenDeAcceso: token,
  gmail: () => gmail,
})

const caso = async (tx: postgres.TransactionSql, parte: string, titulo: string, usuario: string): Promise<string> =>
  id(await tx<{ id: string }[]>`
    insert into service_case (kind, title, party_id, created_by_user_id) values ('COTIZACION', ${titulo}, ${parte}, ${usuario}) returning id`)

const correo = (n: number, from: string, subject: string) =>
  ({ id: `g${String(n)}`, threadId: `h${String(n)}`, messageId: `<${String(n)}@x.test>`, from, to: VGV, subject, date: `Wed, ${String(n)} Dec 2026 10:00:00 -0300` })

describe('El buscador de correos de una gestión', () => {
  it('junta lo guardado con el Gmail propio y vincula al cliente y a la gestión con un clic', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await tx`update app_user set role = 'ADMINISTRADOR'`
      const otro = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
      await tx`insert into organization_profile (party_id, legal_name) values (${otro}, 'Otra Sintética SA')`
      await tx`insert into contact_point (party_id, channel, value, normalized_value) values (${otro}, 'EMAIL', 'eva@otra.test', 'eva@otra.test')`
      const g = await caso(tx, m.bodega, 'Flota', m.vgv)
      const g2 = await caso(tx, m.bodega, 'Incendio', m.vgv)

      const gmail = new GmailDePrueba(VGV)
      gmail.agregar(
        correo(1, 'Ana <ana@bodega.test>', 'Datos de la flota'),
        correo(2, 'laura@alfa.test', 'Cotización Alfa'),
        correo(3, 'eva@otra.test', 'Nota de Eva'),
        correo(4, 'eva@otra.test', 'Otra nota'),
      )
      const deps = dependencias(tx, gmail)
      const yo = principal(VGV)
      const buscar = async (texto: string, con: Dependencias | null = deps) =>
        (await buscarCorreosCon(tx, con, yo, g, texto)).correos.map((c) => [c.origen, c.asunto, c.situacion, c.donde])

      // Al abrir, le pide a Gmail los del cliente; mirar no guarda nada.
      assert.equal((await buscar('')).length, 4)
      assert.equal(gmail.consultas[0], '({from:ana@bodega.test to:ana@bodega.test}) -in:chats -in:drafts')
      const [nada] = await tx<{ n: number }[]>`select count(*)::int as n from communication.email_thread`
      assert.equal(nada?.n, 0)

      // Uno de la compañía, sin cliente, y uno que por la dirección iría a otro: vale lo elegido.
      for (const h of ['h2', 'h3']) assert.equal(await vincularCorreoCon(tx, deps, yo, g, { origen: 'GMAIL', id: h }), 'VINCULADO')
      const vinculados = await tx<{ parte: string; gestion: string; por: string }[]>`
        select party_id as parte, service_case_id as gestion, linked_by_user_id as por from communication.email_thread`
      assert.deepEqual([...vinculados], [1, 2].map(() => ({ parte: m.bodega, gestion: g, por: m.vgv })))

      // Uno ya guardado de otro cliente se muestra y no se mueve; uno de otra gestión del cliente, sí.
      const ajeno = await guardarRecienteCon(deps, yo, 'h4')
      const propio = await guardarRecienteCon(deps, yo, 'h1')
      assert.ok(ajeno.estado === 'GUARDADO' && propio.estado === 'GUARDADO')
      assert.equal(await sumarHiloAGestionCon(tx, yo, propio.hiloId, g2), 'guardado')
      assert.equal(await vincularCorreoCon(tx, deps, yo, g, { origen: 'GUARDADO', id: ajeno.hiloId }), 'OTRO_CLIENTE')
      assert.deepEqual(await buscar('algo'), [
        ['GUARDADO', 'Otra nota', 'OTRO_CLIENTE', 'Otra Sintética SA'],
        ['GUARDADO', 'Nota de Eva', 'VINCULADO', null],
        ['GUARDADO', 'Cotización Alfa', 'VINCULADO', null],
        ['GUARDADO', 'Datos de la flota', 'OTRA_GESTION', 'Incendio'],
      ])
      assert.equal(await vincularCorreoCon(tx, deps, yo, g, { origen: 'GUARDADO', id: propio.hiloId }), 'VINCULADO')
      assert.equal((await hiloCon(tx, yo, propio.hiloId))?.gestionId, g)

      // Sin Gmail, busca en lo guardado, sin importar acentos ni el orden de las palabras.
      assert.deepEqual(await buscar('alfa cotizacion', null), [['GUARDADO', 'Cotización Alfa', 'VINCULADO', null]])
      assert.equal((await buscarCorreosCon(tx, deps, principal(MJC), g, '')).gmail, 'SIN_CONECTAR')
    })
  })
})
