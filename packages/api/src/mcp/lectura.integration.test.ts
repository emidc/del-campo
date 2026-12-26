// La conexión MCP de sólo lectura, de punta a punta en el servidor: token, lista de herramientas
// y llamadas directas a cada escritura. Postgres real con datos sintéticos, revertidos.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { HERRAMIENTAS_MCP } from './herramientas.ts'
import { mcpBrokerOsLectura } from './http.ts'
import { canjear, credencialesManuales, emitirCodigo } from './oauth.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: la conexión de lectura requiere PostgreSQL real.')
}

const SECRETO = 'x'.repeat(48)
process.env.VS01_SESSION_SECRET = SECRETO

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

const NUEVE = [
  'buscar_automotor',
  'buscar_clientes',
  'cifras_de_cartera',
  'estadisticas_polizas',
  'leer_cliente',
  'leer_coberturas_poliza',
  'leer_poliza',
  'leer_riesgos_empresa',
  'listar_companias',
]

const crearUsuario = async (tx: postgres.TransactionSql): Promise<string> => {
  const [fila] = await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role)
    values ('sub-lectura@sintetico.test', 'ACTIVE', 'google', 'OPERADOR') returning id`
  if (fila === undefined) throw new Error('sin usuario')
  await tx`insert into user_credential (user_id, provider, subject) values (${fila.id}, 'google', 'sub-lectura')`
  return fila.id
}

const tokenPara = async (usuarioId: string): Promise<string> => {
  const redirectUri = 'https://chatgpt.com/callback'
  const cred = credencialesManuales(redirectUri, SECRETO)
  assert.ok(cred !== null)
  const pedido = { clientId: cred.clientId, nombreCliente: 'ChatGPT', redirectUri, state: null, codeChallenge: null }
  const r = await canjear(
    new Request('https://broker.example/api/oauth/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: new URL(await emitirCodigo(pedido, usuarioId, SECRETO)).searchParams.get('code') ?? '',
        redirect_uri: redirectUri,
        client_id: cred.clientId,
        client_secret: cred.clientSecret,
      }),
    }),
    SECRETO,
  )
  return ((await r.json()) as { access_token: string }).access_token
}

const llamar = (tx: postgres.TransactionSql, token: string, method: string, params: object = {}): Promise<Response> =>
  mcpBrokerOsLectura(
    new Request('https://broker.example/api/mcp/lectura', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
    tx,
  )

const nombres = async (r: Response): Promise<string[]> =>
  ((await r.json()) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name).sort()

/** Filas escritas por la transacción en todas las tablas: no depende de saber qué toca cada herramienta. */
const escrituras = async (tx: postgres.TransactionSql): Promise<unknown> =>
  tx`select relname, n_tup_ins, n_tup_upd, n_tup_del from pg_stat_xact_user_tables
     where n_tup_ins + n_tup_upd + n_tup_del > 0 order by relname`

describe('conexión MCP de sólo lectura', () => {
  it('ofrece exactamente las nueve lecturas', async () => {
    await descartable(async (tx) => {
      assert.deepEqual(await nombres(await llamar(tx, await tokenPara(await crearUsuario(tx)), 'tools/list')), NUEVE)
    })
  })

  it('llamar directamente a cada escritura no la encuentra y no cambia ninguna tabla', async () => {
    await descartable(async (tx) => {
      const token = await tokenPara(await crearUsuario(tx))
      const antes = await escrituras(tx)
      const prohibidas = HERRAMIENTAS_MCP.filter((h) => !NUEVE.includes(h.name))
      assert.ok(prohibidas.length >= 14)
      for (const { name } of prohibidas) {
        const r = (await (await llamar(tx, token, 'tools/call', { name, arguments: {} })).json()) as { error?: { message: string } }
        assert.equal(r.error?.message, `Herramienta desconocida: ${name}`)
      }
      assert.deepEqual(await escrituras(tx), antes)
    })
  })

  it('sin un token válido responde 401', async () => {
    await descartable(async (tx) => {
      assert.equal((await llamar(tx, 'inventado', 'tools/list')).status, 401)
    })
  })
})
