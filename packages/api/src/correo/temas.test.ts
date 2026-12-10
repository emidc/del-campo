import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { sugerirGestion, type GestionCandidata } from './temas.ts'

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
})
