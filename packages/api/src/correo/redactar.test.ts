import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { mensajeMime } from './redactar.ts'

const leer = (raw: string): string => Buffer.from(raw, 'base64url').toString('utf8')

describe('mail de texto para Gmail', () => {
  it('codifica asunto y nombre con acentos, y el cuerpo en base64', () => {
    const raw = mensajeMime({
      de: { nombre: 'Victoria González', direccion: 'vgv@delcamposeguros.com' },
      para: 'ana@bodega.test',
      asunto: 'Tu póliza renovada',
      cuerpo: 'Hola, Ana:\n\nYa está renovada.',
    })
    const texto = leer(raw)
    const [encabezados = '', cuerpo = ''] = texto.split('\r\n\r\n')
    assert.match(encabezados, /^From: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?= <vgv@delcamposeguros\.com>\r\n/)
    assert.match(encabezados, /\r\nTo: ana@bodega\.test\r\n/)
    assert.match(encabezados, /\r\nSubject: =\?UTF-8\?B\?VHUgcMOzbGl6YSByZW5vdmFkYQ==\?=\r\n/)
    assert.equal(Buffer.from(cuerpo.replace(/\r\n/g, ''), 'base64').toString('utf8'), 'Hola, Ana:\r\n\r\nYa está renovada.')
  })

  it('no deja agregar encabezados por el asunto ni mandar a una dirección rara', () => {
    const base = { de: { nombre: 'Victoria', direccion: 'vgv@delcamposeguros.com' }, para: 'ana@bodega.test', asunto: 'Hola', cuerpo: '' }
    assert.throws(() => mensajeMime({ ...base, asunto: 'Hola\r\nBcc: otro@x.test' }))
    assert.throws(() => mensajeMime({ ...base, para: 'ana@bodega.test, otro@x.test' }))
    assert.throws(() => mensajeMime({ ...base, para: 'Ana <ana@bodega.test>' }))
  })
})
