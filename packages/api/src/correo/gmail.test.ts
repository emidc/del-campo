import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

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

  it('la lista de recientes busca con la consulta y pide sólo los encabezados de cada hilo', async () => {
    const llamadas: Llamada[] = []
    const gmail = gmailCon('at', fetchDePrueba([Response.json({ threads: [{ id: 'a1' }, { id: 'b2' }] }), Response.json({ id: 'a1' })], llamadas))
    assert.deepEqual(await gmail.buscarHilos('(siniestro) -in:chats', 20), ['a1', 'b2'])
    await gmail.resumenDeHilo('a1')
    const busqueda = new URL(llamadas[0]?.url ?? '')
    assert.equal(busqueda.pathname, '/gmail/v1/users/me/threads')
    assert.equal(busqueda.searchParams.get('q'), '(siniestro) -in:chats')
    assert.equal(busqueda.searchParams.get('maxResults'), '20')
    const resumen = new URL(llamadas[1]?.url ?? '')
    assert.equal(resumen.pathname, '/gmail/v1/users/me/threads/a1')
    assert.equal(resumen.searchParams.get('format'), 'metadata')
    assert.deepEqual(resumen.searchParams.getAll('metadataHeaders'), ['From', 'To', 'Cc', 'Subject', 'Date', 'Message-ID'])
  })

  it('poner y sacar la etiqueta modifica el hilo entero', async () => {
    const llamadas: Llamada[] = []
    const gmail = gmailCon('at', fetchDePrueba([Response.json({ id: 'a1' })], llamadas))
    await gmail.etiquetarHilo('a1', [], ['Label_7'])
    assert.equal(llamadas[0]?.url, 'https://gmail.googleapis.com/gmail/v1/users/me/threads/a1/modify')
    assert.equal(llamadas[0].init?.method, 'POST')
    assert.deepEqual(JSON.parse(cuerpoDe(llamadas[0].init)), { addLabelIds: [], removeLabelIds: ['Label_7'] })
  })

  it('un mail grande, con adjuntos, va por la subida de Gmail y no en el JSON', async () => {
    const llamadas: Llamada[] = []
    const gmail = gmailCon('at', fetchDePrueba([Response.json({ id: 'm1', threadId: 't1' }), Response.json({ id: 'm2', threadId: 't2' })], llamadas))
    assert.deepEqual(await gmail.enviar(Buffer.from('chico').toString('base64url')), { id: 'm1', threadId: 't1' })
    assert.equal(llamadas[0]?.url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send')

    const grande = Buffer.alloc(2 * 1024 * 1024, 'a')
    assert.deepEqual(await gmail.enviar(grande.toString('base64url')), { id: 'm2', threadId: 't2' })
    assert.equal(llamadas[1]?.url, 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media')
    assert.deepEqual(llamadas[1].init?.headers, { authorization: 'Bearer at', 'content-type': 'message/rfc822' })
    assert.deepEqual(llamadas[1].init.body, grande)
  })

  it('los alias son la dirección propia y los verificados, con su nombre y su firma', async () => {
    const llamadas: Llamada[] = []
    const sendAs = [
      { sendAsEmail: 'ana@delcampo.test', displayName: '', isPrimary: true, isDefault: false, signature: '<b>Ana</b>' },
      { sendAsEmail: 'info@delcampo.test', displayName: 'Del Campo Broker', isDefault: true, verificationStatus: 'accepted' },
      { sendAsEmail: 'pendiente@delcampo.test', verificationStatus: 'pending' },
    ]
    const gmail = gmailCon('at', fetchDePrueba([Response.json({ sendAs })], llamadas))
    assert.deepEqual(await gmail.alias(), [
      { direccion: 'ana@delcampo.test', nombre: '', predeterminado: false, firma: '<b>Ana</b>' },
      { direccion: 'info@delcampo.test', nombre: 'Del Campo Broker', predeterminado: true, firma: '' },
    ])
    assert.equal(llamadas[0]?.url, 'https://gmail.googleapis.com/gmail/v1/users/me/settings/sendAs')
  })
})
