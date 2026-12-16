import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { htmlDeTexto, mensajeMime } from './redactar.ts'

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

  it('codifica un nombre con coma y parte un asunto largo en palabras de hasta 75 caracteres', () => {
    const raw = mensajeMime({
      de: { nombre: 'Gonzalez, Victoria', direccion: 'vgv@delcamposeguros.com' },
      para: 'ana@bodega.test',
      asunto: `Tu póliza renovada: ${'Compañía Sintética '.repeat(6)}n.º 41083248`,
      cuerpo: 'x',
    })
    const [encabezados = ''] = leer(raw).split('\r\n\r\n')
    assert.match(encabezados, /^From: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?= <vgv@delcamposeguros\.com>\r\n/, 'la coma no separa direcciones')
    const asunto = /\r\nSubject: ((?:.|\r\n )*)\r\n/.exec(encabezados)?.[1] ?? ''
    const palabras = asunto.split('\r\n ')
    assert.ok(palabras.length > 1)
    for (const p of palabras) assert.ok(p.length <= 75, p)
    const texto = palabras.map((p) => Buffer.from(/^=\?UTF-8\?B\?(.*)\?=$/.exec(p)?.[1] ?? '', 'base64').toString('utf8')).join('')
    assert.equal(texto, `Tu póliza renovada: ${'Compañía Sintética '.repeat(6)}n.º 41083248`)
  })

  it('no deja agregar encabezados por el asunto ni mandar a una dirección rara', () => {
    const base = { de: { nombre: 'Victoria', direccion: 'vgv@delcamposeguros.com' }, para: 'ana@bodega.test', asunto: 'Hola', cuerpo: '' }
    assert.throws(() => mensajeMime({ ...base, asunto: 'Hola\r\nBcc: otro@x.test' }))
    assert.throws(() => mensajeMime({ ...base, para: 'ana@bodega.test, otro@x.test' }))
    assert.throws(() => mensajeMime({ ...base, para: 'Ana <ana@bodega.test>' }))
    assert.throws(() => mensajeMime({ ...base, para: 'ana@bodega.test; otro@x.test' }))
    assert.throws(() => mensajeMime({ ...base, para: [] }))
    assert.throws(() => mensajeMime({ ...base, para: ['ana@bodega.test', 'otro@x.test\r\nBcc: z@x.test'] }))
  })

  it('va a varios destinatarios en el mismo «To»', () => {
    const raw = mensajeMime({ de: { nombre: 'Victoria', direccion: 'vgv@delcamposeguros.com' }, para: ['ana@bodega.test', 'admin@bodega.test'], asunto: 'Hola', cuerpo: 'x' })
    assert.match(Buffer.from(raw, 'base64url').toString('utf8'), /\r\nTo: ana@bodega\.test, admin@bodega\.test\r\n/)
  })

  it('con firma va en texto y en HTML, con un límite que no aparece en el texto', () => {
    const raw = mensajeMime({
      de: { nombre: 'Victoria', direccion: 'vgv@delcamposeguros.com' },
      para: 'ana@bodega.test',
      asunto: 'Hola',
      cuerpo: 'Hola.',
      firma: '<div>Victoria<br>Del Campo</div>',
    })
    const texto = leer(raw)
    const limite = /\r\nContent-Type: multipart\/alternative; boundary="(limite-[0-9a-f]{24})"\r\n/.exec(texto)?.[1] ?? ''
    assert.notEqual(limite, '')
    const partes = texto.split(`--${limite}`)
    assert.equal(partes.length, 4, 'texto, HTML y el cierre')
    assert.match(partes[1] ?? '', /^\r\nContent-Type: text\/plain; charset=UTF-8\r\n/)
    assert.match(partes[2] ?? '', /^\r\nContent-Type: text\/html; charset=UTF-8\r\n/)
    assert.match(partes[3] ?? '', /^--\r\n/)
    const decodificar = (parte: string): string => Buffer.from(parte.split('\r\n\r\n')[1]?.replace(/\r\n/g, '') ?? '', 'base64').toString('utf8')
    assert.equal(decodificar(partes[1] ?? ''), 'Hola.\r\n\r\nVictoria\r\nDel Campo')
    assert.equal(decodificar(partes[2] ?? ''), '<div dir="ltr">Hola.<br>\r\n<br>\r\n<div dir="ltr" class="gmail_signature"><div>Victoria<br>Del Campo</div></div></div>')
  })

  it('con un adjunto va en multipart/mixed: el texto primero y el archivo después, con su nombre', () => {
    const contenido = Buffer.from('%PDF-1.7 póliza sintética')
    const raw = mensajeMime({
      de: { nombre: 'Victoria', direccion: 'vgv@delcamposeguros.com' },
      para: 'ana@bodega.test',
      asunto: 'Hola',
      cuerpo: 'Va adjunta.',
      adjuntos: [{ nombre: 'Póliza "2027".pdf', tipo: 'application/pdf', contenido }],
    })
    const texto = leer(raw)
    const limite = /\r\nContent-Type: multipart\/mixed; boundary="(limite-[0-9a-f]{24})"\r\n/.exec(texto)?.[1] ?? ''
    assert.notEqual(limite, '')
    const partes = texto.split(`--${limite}`)
    assert.equal(partes.length, 4, 'texto, adjunto y el cierre')
    assert.match(partes[1] ?? '', /^\r\nContent-Type: text\/plain; charset=UTF-8\r\n/)
    assert.match(partes[2] ?? '', /^\r\nContent-Type: application\/pdf\r\nContent-Disposition: attachment; filename\*=UTF-8''P%C3%B3liza%202027\.pdf\r\n/)
    assert.deepEqual(Buffer.from(partes[2]?.split('\r\n\r\n')[1]?.replace(/\r\n/g, '') ?? '', 'base64'), contenido)
  })

  it('un tipo de archivo raro va como binario y no puede agregar encabezados', () => {
    const texto = leer(
      mensajeMime({
        de: { nombre: 'Victoria', direccion: 'vgv@delcamposeguros.com' },
        para: 'ana@bodega.test',
        asunto: 'Hola',
        cuerpo: 'Va adjunta.',
        adjuntos: [{ nombre: 'poliza.pdf\r\nBcc: x@afuera.test', tipo: 'application/pdf\r\nBcc: x@afuera.test', contenido: Buffer.from('x') }],
      }),
    )
    assert.doesNotMatch(texto, /\r\nBcc:/)
    assert.match(texto, /Content-Type: application\/octet-stream\r\nContent-Disposition: attachment; filename="poliza.pdfBcc: x@afuera.test"/)
  })

  it('el texto escrito pasa a HTML sin poder meter etiquetas, y los enlaces se pueden tocar', () => {
    assert.equal(
      htmlDeTexto('Hola <b>Ana</b> & "cía":\nhttps://drive.google.com/file/d/x/view'),
      'Hola &lt;b&gt;Ana&lt;/b&gt; &amp; &quot;cía&quot;:<br>\n<a href="https://drive.google.com/file/d/x/view">https://drive.google.com/file/d/x/view</a>',
    )
  })
})
