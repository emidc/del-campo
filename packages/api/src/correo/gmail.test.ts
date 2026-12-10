import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { almacenSupabase } from './almacen.ts'
import { HistorialVencido, PermisoRevocado, gmailCon, tokenDeAcceso, type Fetch } from './gmail.ts'
import { cuerpoDe, destinoDe } from './testing.ts'

interface Llamada {
  readonly url: string
  readonly init: RequestInit | undefined
}

const fetchDePrueba = (respuestas: Response[], llamadas: Llamada[]): Fetch =>
  (url, init) => {
    llamadas.push({ url: destinoDe(url), init })
    const respuesta = respuestas.shift()
    return respuesta === undefined ? Promise.reject(new Error('sin respuesta')) : Promise.resolve(respuesta)
  }

const GOOGLE = { clientId: 'cliente', clientSecret: 'secreto', baseUrl: 'https://broker.example.test' }

describe('clientes HTTP del correo (T-0073)', () => {
  it('invalid_grant al renovar es un permiso revocado', async () => {
    const llamadas: Llamada[] = []
    await assert.rejects(
      tokenDeAcceso(GOOGLE, '1//p', fetchDePrueba([Response.json({ error: 'invalid_grant' }, { status: 400 })], llamadas)),
      PermisoRevocado,
    )
    assert.equal(llamadas[0]?.url, 'https://oauth2.googleapis.com/token')
    const token = await tokenDeAcceso(GOOGLE, '1//p', fetchDePrueba([Response.json({ access_token: 'at' })], []))
    assert.equal(token, 'at')
  })

  it('el historial vencido y el token rechazado se distinguen', async () => {
    const llamadas: Llamada[] = []
    const gmail = gmailCon('at', fetchDePrueba([new Response(null, { status: 404 }), new Response(null, { status: 401 })], llamadas))
    await assert.rejects(gmail.historial('123'), HistorialVencido)
    await assert.rejects(gmail.hilo('h'), PermisoRevocado)
    assert.match(llamadas[0]?.url ?? '', /history\?startHistoryId=123&historyTypes=messageAdded&historyTypes=labelAdded/)
    assert.deepEqual(llamadas[0]?.init?.headers, { authorization: 'Bearer at' })
  })

  it('los adjuntos llegan en base64url', async () => {
    const gmail = gmailCon('at', fetchDePrueba([Response.json({ data: Buffer.from('ñandú').toString('base64url') })], []))
    assert.equal((await gmail.adjunto('m', 'a')).toString(), 'ñandú')
  })

  it('Storage: crea el bucket privado si falta y manda la clave nueva sólo como apikey', async () => {
    const llamadas: Llamada[] = []
    const almacen = almacenSupabase(
      { url: 'https://p.supabase.test', key: 'sb_secret_x', bucket: 'correo' },
      fetchDePrueba(
        [new Response('{"error":"Bucket not found"}', { status: 400 }), new Response('{}', { status: 200 }), new Response('{}', { status: 200 })],
        llamadas,
      ),
    )
    await almacen.guardar('adjuntos/abc', Buffer.from('x'), 'application/pdf')
    assert.deepEqual(
      llamadas.map((l) => l.url),
      ['https://p.supabase.test/storage/v1/object/correo/adjuntos/abc', 'https://p.supabase.test/storage/v1/bucket', 'https://p.supabase.test/storage/v1/object/correo/adjuntos/abc'],
    )
    assert.deepEqual(JSON.parse(cuerpoDe(llamadas[1]?.init)), { id: 'correo', name: 'correo', public: false })
    assert.deepEqual(llamadas[0]?.init?.headers, { apikey: 'sb_secret_x', 'content-type': 'application/pdf', 'x-upsert': 'true' })
  })

  it('Storage: el enlace de descarga es firmado, vence y lleva el nombre del adjunto', async () => {
    const llamadas: Llamada[] = []
    const almacen = almacenSupabase(
      { url: 'https://p.supabase.test', key: 'sb_secret_x', bucket: 'correo' },
      fetchDePrueba([Response.json({ signedURL: '/object/sign/correo/adjuntos/abc?token=t' })], llamadas),
    )
    assert.equal(
      await almacen.enlace('adjuntos/abc', 'Póliza 12.pdf', 60),
      'https://p.supabase.test/storage/v1/object/sign/correo/adjuntos/abc?token=t&download=P%C3%B3liza%2012.pdf',
    )
    assert.equal(llamadas[0]?.url, 'https://p.supabase.test/storage/v1/object/sign/correo/adjuntos/abc')
    assert.deepEqual(JSON.parse(cuerpoDe(llamadas[0].init)), { expiresIn: 60 })
  })
})
