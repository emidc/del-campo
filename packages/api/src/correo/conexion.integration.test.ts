// T-0073 — «Conectar mi Gmail» contra Postgres real, con Google de mentira. Cada caso
// corre en una transacción revertida. Requiere DATABASE_URL con 0042 aplicada.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import type { Principal } from '../session/admission.ts'
import { descifrar } from './cifrado.ts'
import type { CorreoConfig } from './config.ts'
import { completarConexion, desconectar, iniciarConexion, miCasillaCon } from './conexion.ts'
import type { Fetch } from './gmail.ts'
import { cuerpoDe, destinoDe } from './testing.ts'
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

const SECRETO = 'secreto-de-sesion-de-prueba-0123456789'
const CONFIG: CorreoConfig = {
  google: { clientId: 'cliente.apps.test', clientSecret: 'secreto', baseUrl: 'https://broker.example.test' },
  tokenKey: randomBytes(32),
}
const TODOS = 'https://www.googleapis.com/auth/gmail.modify'

const principal = (email: string): Principal => ({ sub: `sub-${email}`, email, displayName: null })

const sembrar = async (tx: postgres.TransactionSql, email: string): Promise<string> => {
  const [fila] = await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role) values (${email}, 'ACTIVE', 'google', 'OPERADOR') returning id`
  if (fila === undefined) throw new Error('sin usuario')
  await tx`insert into user_credential (user_id, provider, subject) values (${fila.id}, 'google', ${`sub-${email}`})`
  return fila.id
}

/** Google de mentira: el canje devuelve `scope`, y se anotan las revocaciones. */
const google = (scope: string, revocados: string[]): Fetch =>
  (url, init) => {
    const destino = destinoDe(url)
    if (destino.endsWith('/token')) {
      return Promise.resolve(Response.json({ access_token: 'at-1', refresh_token: '1//permiso-nuevo', scope }))
    }
    if (destino.endsWith('/revoke')) {
      revocados.push(new URLSearchParams(cuerpoDe(init)).get('token') ?? '')
      return Promise.resolve(new Response(null, { status: 200 }))
    }
    return Promise.reject(new Error(`llamada inesperada: ${destino}`))
  }

/** Arranca la conexión y arma la vuelta de Google con su `state`. */
const ida = async (tx: postgres.TransactionSql, quien: Principal) => {
  const inicio = await iniciarConexion(tx, quien, CONFIG, SECRETO)
  if (inicio === null) throw new Error('sin inicio')
  const url = new URL(inicio.url)
  return { cookie: inicio.cookie, url, vuelta: new URLSearchParams({ state: url.searchParams.get('state') ?? '', code: 'codigo' }) }
}

describe('conectar Gmail (T-0073)', () => {
  it('pide a Google leer y etiquetar, y Drive para adjuntar y compartir pólizas, con la cuenta de quien está en sesión', async () => {
    await descartable(async (tx) => {
      await sembrar(tx, 'vgv@delcamposeguros.com')
      const { url } = await ida(tx, principal('vgv@delcamposeguros.com'))
      assert.equal(url.searchParams.get('scope'), `${TODOS} https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/calendar.events`)
      assert.equal(url.searchParams.get('login_hint'), 'vgv@delcamposeguros.com')
      assert.equal(url.searchParams.get('redirect_uri'), 'https://broker.example.test/api/correo/google/callback')
      assert.equal(url.searchParams.get('access_type'), 'offline')
      assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    })
  })

  it('guarda el permiso cifrado, crea la etiqueta y queda para traer lo ya marcado', async () => {
    await descartable(async (tx) => {
      const id = await sembrar(tx, 'vgv@delcamposeguros.com')
      const quien = principal('vgv@delcamposeguros.com')
      const { cookie, vuelta } = await ida(tx, quien)
      const gmail = new GmailDePrueba('VGV@delcamposeguros.com')
      gmail.historyId = '777'

      const resultado = await completarConexion(tx, quien, CONFIG, SECRETO, cookie, vuelta, google(TODOS, []), () => gmail)
      assert.deepEqual(resultado, { ok: true, email: 'vgv@delcamposeguros.com' })
      assert.deepEqual(gmail.labels, [{ id: 'Label_1', name: 'Broker OS' }])

      const [casilla] = await tx<{ token: Buffer; label: string; history: string; status: string; ultima: Date | null; scopes: string[] }[]>`
        select refresh_token as token, label_id as label, history_id as history, status, last_sync_at as ultima, scopes
        from communication.mailbox where user_id = ${id}`
      assert.equal(casilla === undefined ? null : descifrar(casilla.token, CONFIG.tokenKey), '1//permiso-nuevo')
      assert.deepEqual(
        { ...casilla, token: null },
        { token: null, label: 'Label_1', history: '777', status: 'ACTIVE', ultima: null, scopes: [TODOS] },
      )

      const vista = await miCasillaCon(tx, quien, true)
      assert.deepEqual(vista, { configurado: true, estado: 'ACTIVE', email: 'vgv@delcamposeguros.com', ultimaSincronizacion: null, puedeEtiquetar: true, usaDrive: false, usaCalendar: false })

      // Volver a conectar reutiliza la etiqueta que ya existe.
      const otra = await ida(tx, quien)
      await completarConexion(tx, quien, CONFIG, SECRETO, otra.cookie, otra.vuelta, google(TODOS, []), () => gmail)
      assert.equal(gmail.labels.length, 1)
    })
  })

  it('rechaza otra cuenta de Google y permisos incompletos, y revoca lo que Google entregó', async () => {
    await descartable(async (tx) => {
      const id = await sembrar(tx, 'vgv@delcamposeguros.com')
      const quien = principal('vgv@delcamposeguros.com')
      const revocados: string[] = []

      const a = await ida(tx, quien)
      const otraCuenta = await completarConexion(tx, quien, CONFIG, SECRETO, a.cookie, a.vuelta, google(TODOS, revocados), () => new GmailDePrueba('jgv@delcamposeguros.com'))
      assert.deepEqual(otraCuenta, { ok: false, motivo: 'OTRA_CUENTA' })

      const b = await ida(tx, quien)
      const sinPermisos = await completarConexion(tx, quien, CONFIG, SECRETO, b.cookie, b.vuelta, google('https://www.googleapis.com/auth/gmail.readonly', revocados), () => new GmailDePrueba('vgv@delcamposeguros.com'))
      assert.deepEqual(sinPermisos, { ok: false, motivo: 'SIN_PERMISOS' })

      assert.deepEqual(revocados, ['1//permiso-nuevo', '1//permiso-nuevo'])
      assert.equal((await tx`select 1 from communication.mailbox where user_id = ${id}`).length, 0)
    })
  })

  it('no acepta una vuelta sin el pedido de la misma persona', async () => {
    await descartable(async (tx) => {
      await sembrar(tx, 'vgv@delcamposeguros.com')
      await sembrar(tx, 'jgv@delcamposeguros.com')
      const victoria = principal('vgv@delcamposeguros.com')
      const { cookie, vuelta } = await ida(tx, victoria)
      const nunca = (() => {
        throw new Error('no debería llamar a Google')
      }) as unknown as Fetch

      const otraPersona = await completarConexion(tx, principal('jgv@delcamposeguros.com'), CONFIG, SECRETO, cookie, vuelta, nunca)
      assert.deepEqual(otraPersona, { ok: false, motivo: 'VENCIDO' })
      const sinCookie = await completarConexion(tx, victoria, CONFIG, SECRETO, undefined, vuelta, nunca)
      assert.deepEqual(sinCookie, { ok: false, motivo: 'VENCIDO' })
      const otroState = await completarConexion(tx, victoria, CONFIG, SECRETO, cookie, new URLSearchParams({ state: 'x', code: 'c' }), nunca)
      assert.deepEqual(otroState, { ok: false, motivo: 'VENCIDO' })
      const cancelado = await completarConexion(tx, victoria, CONFIG, SECRETO, cookie, new URLSearchParams({ state: vuelta.get('state') ?? '', error: 'access_denied' }), nunca)
      assert.deepEqual(cancelado, { ok: false, motivo: 'CANCELADO' })
    })
  })

  it('desconectar revoca el permiso en Google y lo borra', async () => {
    await descartable(async (tx) => {
      const id = await sembrar(tx, 'vgv@delcamposeguros.com')
      const quien = principal('vgv@delcamposeguros.com')
      assert.equal((await miCasillaCon(tx, quien, true)).estado, 'SIN_CONECTAR')
      const { cookie, vuelta } = await ida(tx, quien)
      await completarConexion(tx, quien, CONFIG, SECRETO, cookie, vuelta, google(TODOS, []), () => new GmailDePrueba('vgv@delcamposeguros.com'))

      const revocados: string[] = []
      await desconectar(tx, quien, CONFIG, google(TODOS, revocados))
      assert.deepEqual(revocados, ['1//permiso-nuevo'])
      const [casilla] = await tx<{ status: string; token: Buffer | null }[]>`
        select status, refresh_token as token from communication.mailbox where user_id = ${id}`
      assert.deepEqual(casilla, { status: 'DISCONNECTED', token: null })
      assert.equal((await miCasillaCon(tx, quien, true)).estado, 'DISCONNECTED')
    })
  })
})
