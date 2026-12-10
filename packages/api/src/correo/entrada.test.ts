import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { describe, it } from 'node:test'

import { correoConfig } from './config.ts'
import { copiarCorreoAlUsar, tareaDeCorreo } from './entrada.ts'

const SECRETO = 'x'.repeat(40)
const COMPLETO = {
  CRON_SECRET: SECRETO,
  GMAIL_OAUTH_CLIENT_ID: 'cliente',
  GMAIL_OAUTH_CLIENT_SECRET: 'secreto',
  GMAIL_TOKEN_KEY: randomBytes(32).toString('base64'),
  VS01_BASE_URL: 'https://broker.example.test/',
  SUPABASE_URL: 'https://proyecto.supabase.test',
  SUPABASE_SECRET_KEY: 'sb_secret_prueba',
}
const pedido = (secreto?: string): Request =>
  new Request('https://broker.example.test/api/jobs/correo', secreto === undefined ? {} : { headers: { authorization: `Bearer ${secreto}` } })
const sinBase = () => {
  throw new Error('no debería tocar la base')
}

describe('entradas del correo (T-0073)', () => {
  it('la configuración está completa o el correo queda apagado', () => {
    assert.equal(correoConfig({}), null)
    assert.equal(correoConfig({ ...COMPLETO, SUPABASE_SECRET_KEY: '' }), null)
    const config = correoConfig(COMPLETO)
    assert.ok(config)
    assert.equal(config.google.baseUrl, 'https://broker.example.test')
    assert.equal(config.storage.bucket, 'correo')
    assert.throws(() => correoConfig({ ...COMPLETO, GMAIL_TOKEN_KEY: 'corta' }), /32 bytes/)
  })

  it('la sincronización exige CRON_SECRET y responde 503 sin configuración', async () => {
    assert.equal((await tareaDeCorreo(pedido(), COMPLETO, sinBase)).status, 401)
    assert.equal((await tareaDeCorreo(pedido('otro'.repeat(10)), COMPLETO, sinBase)).status, 401)
    assert.equal((await tareaDeCorreo(pedido(SECRETO), { CRON_SECRET: SECRETO }, sinBase)).status, 503)
  })

  it('la copia al abrir Broker OS nunca rompe la pantalla y no se repite en el mismo minuto', async (t) => {
    t.mock.method(console, 'error', () => undefined)
    let usos = 0
    const caida = () => {
      usos += 1
      throw new Error('base caída')
    }
    await copiarCorreoAlUsar(COMPLETO, caida)
    await copiarCorreoAlUsar(COMPLETO, caida)
    assert.equal(usos, 1)
  })
})
