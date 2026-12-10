import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { GmailMessage } from './gmail.ts'
import { direcciones, leerCorreo, seGuarda, textoDeHtml, titulo } from './mime.ts'
import { mensaje } from './testing.ts'

const b64 = (bytes: Buffer): string => bytes.toString('base64url')

describe('lectura de correos de Gmail (T-0073)', () => {
  it('separa direcciones con nombres, comillas y comas', () => {
    assert.deepEqual(direcciones('Ana Pérez <Ana@Cliente.test>, "Gómez, Luis" <luis@cliente.test>, otra@x.test, sin-arroba'), [
      { address: 'ana@cliente.test', name: 'Ana Pérez' },
      { address: 'luis@cliente.test', name: 'Gómez, Luis' },
      { address: 'otra@x.test', name: null },
    ])
    assert.deepEqual(direcciones(null), [])
  })

  it('saca del asunto los RE:, RV: y Fwd: repetidos', () => {
    assert.equal(titulo('RE: RV: Fwd: Siniestro camioneta'), 'Siniestro camioneta')
    assert.equal(titulo('Re[2]: ENC: Renovación'), 'Renovación')
    assert.equal(titulo('   '), 'Sin asunto')
    assert.equal(titulo('Reclamo pendiente'), 'Reclamo pendiente')
  })

  it('lee encabezados, texto, HTML y adjuntos', () => {
    const correo = leerCorreo(
      mensaje({
        id: 'm1',
        threadId: 't1',
        messageId: '<abc@cliente.test>',
        from: 'Ana <ana@cliente.test>',
        cc: 'otro@cliente.test',
        subject: 'Póliza',
        texto: 'Hola, adjunto la póliza.',
        html: '<p>Hola</p>',
        inReplyTo: '<previo@cliente.test>',
        adjuntos: [{ id: 'a1', nombre: 'poliza.pdf', tipo: 'application/pdf', contenido: 'PDF' }],
      }),
    )
    assert.equal(correo.rfcMessageId, '<abc@cliente.test>')
    assert.equal(correo.inReplyTo, '<previo@cliente.test>')
    assert.deepEqual(correo.from, { address: 'ana@cliente.test', name: 'Ana' })
    assert.deepEqual(correo.to, ['gestion@delcampobroker.com'])
    assert.deepEqual(correo.cc, ['otro@cliente.test'])
    assert.equal(correo.bodyText, 'Hola, adjunto la póliza.')
    assert.equal(correo.bodyHtml, '<p>Hola</p>')
    assert.equal(correo.sentAt.toISOString(), '2026-12-07T13:00:00.000Z')
    assert.deepEqual(
      correo.adjuntos.map((a) => [a.filename, a.mimeType, a.attachmentId]),
      [['poliza.pdf', 'application/pdf', 'a1']],
    )
  })

  it('respeta el charset y arma texto desde HTML si no hay parte de texto', () => {
    const latin1: GmailMessage = {
      id: 'm2',
      threadId: 't2',
      payload: {
        mimeType: 'multipart/alternative',
        headers: [{ name: 'From', value: 'x@y.test' }],
        parts: [
          {
            mimeType: 'text/html',
            filename: '',
            headers: [{ name: 'Content-Type', value: 'text/html; charset="ISO-8859-1"' }],
            body: { data: b64(Buffer.from('<p>Daño en p&oacute;liza</p>', 'latin1')) },
          },
        ],
      },
    }
    const correo = leerCorreo(latin1)
    assert.equal(correo.bodyText, 'Daño en póliza')
    // Sin Message-ID, uno propio a partir del id de Gmail.
    assert.equal(correo.rfcMessageId, '<gmail-m2@sin-message-id>')
    assert.equal(textoDeHtml('<style>x{}</style><div>Uno<br>Dos</div>&amp; &#241; &#xe9;'), 'Uno\nDos\n& ñ é')
  })

  it('no toma como adjunto el logo incrustado de una firma', () => {
    const conLogo: GmailMessage = {
      id: 'm3',
      threadId: 't3',
      payload: {
        mimeType: 'multipart/related',
        headers: [{ name: 'From', value: 'x@y.test' }],
        parts: [
          { mimeType: 'text/plain', filename: '', body: { data: b64(Buffer.from('hola')) } },
          { mimeType: 'image/png', filename: 'logo.png', headers: [{ name: 'Content-ID', value: '<logo>' }, { name: 'Content-Disposition', value: 'inline' }], body: { attachmentId: 'img' } },
          { mimeType: 'image/jpeg', filename: 'foto-del-daño.jpg', headers: [{ name: 'Content-Disposition', value: 'attachment' }], body: { attachmentId: 'foto' } },
        ],
      },
    }
    assert.deepEqual(leerCorreo(conLogo).adjuntos.map((a) => a.filename), ['foto-del-daño.jpg'])
  })

  it('no guarda borradores, spam ni papelera', () => {
    assert.equal(seGuarda({ id: '1', threadId: '1', labelIds: ['INBOX'] }), true)
    assert.equal(seGuarda({ id: '1', threadId: '1', labelIds: ['DRAFT'] }), false)
    assert.equal(seGuarda({ id: '1', threadId: '1', labelIds: ['SPAM'] }), false)
    assert.equal(seGuarda({ id: '1', threadId: '1', labelIds: ['TRASH'] }), false)
  })
})
