import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { enlaceAGmail, sugerirGestion, type GestionCandidata } from './temas.ts'

const gestion = (id: string, title: string, policyNumber: string | null = null, status = 'ABIERTA'): GestionCandidata => ({ id, title, status, policyNumber })

describe('gestión sugerida para un hilo (T-0073)', () => {
  const hilo = (asunto: string, ...textos: string[]) => ({ titulo: asunto, asunto, textos })

  it('por el número de póliza en el asunto o en el texto, con o sin puntos', () => {
    const gestiones = [gestion('a', 'Endoso de flota', '12.345.678'), gestion('b', 'Cotización hogar', '99887766')]
    assert.equal(sugerirGestion(hilo('Pedido de endoso póliza 12345678'), gestiones), 'a')
    assert.equal(sugerirGestion(hilo('Consulta', 'Adjunto la póliza N° 99.887.766'), gestiones), 'b')
  })

  it('por el título, si no hay póliza que coincida', () => {
    assert.equal(sugerirGestion(hilo('RE: Endoso de flota'), [gestion('a', 'Endoso de flota'), gestion('b', 'Cotización hogar')]), 'a')
  })

  it('no sugiere si hay dudas, si la gestión está cerrada o si el número es corto', () => {
    assert.equal(sugerirGestion(hilo('Póliza 12345678'), [gestion('a', 'Uno', '12345678'), gestion('b', 'Dos', '12345678')]), null)
    assert.equal(sugerirGestion(hilo('Endoso de flota'), [gestion('a', 'Endoso de flota', null, 'CERRADA')]), null)
    assert.equal(sugerirGestion(hilo('Póliza 123'), [gestion('a', 'Uno', '123')]), null)
    assert.equal(sugerirGestion(hilo('Hola'), [gestion('a', 'Endoso de flota')]), null)
  })

  it('el enlace a Gmail busca el correo por su Message-ID en la cuenta de quien mira', () => {
    assert.equal(
      enlaceAGmail('<CA+abc=1@mail.gmail.com>', 'vgv@delcamposeguros.com'),
      'https://mail.google.com/mail/?authuser=vgv%40delcamposeguros.com#search/rfc822msgid%3ACA%2Babc%3D1%40mail.gmail.com',
    )
    assert.equal(enlaceAGmail('<gmail-18c2@sin-message-id>', 'vgv@delcamposeguros.com'), null)
  })
})
