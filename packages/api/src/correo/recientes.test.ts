import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { BUSQUEDA_MAXIMA, consultaDeRecientes } from './recientes.ts'

describe('búsqueda de «Mis correos recientes» (T-0073)', () => {
  it('sin búsqueda, los últimos sin chats, borradores, promociones ni redes', () => {
    assert.equal(consultaDeRecientes('  '), '-in:chats -in:drafts -category:promotions -category:social')
  })

  it('con búsqueda, la de la persona entre paréntesis y sin chats ni borradores', () => {
    assert.equal(consultaDeRecientes(' from:ana@bodega.test OR siniestro '), '(from:ana@bodega.test OR siniestro) -in:chats -in:drafts')
    assert.equal(consultaDeRecientes('x'.repeat(BUSQUEDA_MAXIMA + 50)), `(${'x'.repeat(BUSQUEDA_MAXIMA)}) -in:chats -in:drafts`)
  })
})
