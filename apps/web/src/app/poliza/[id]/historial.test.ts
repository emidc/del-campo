import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { filasVisibles } from './historial.ts'

describe('historial de versiones', () => {
  it('muestra las 5 más recientes y suma 5 por clic', () => {
    assert.equal(filasVisibles(9, 0), 5)
    assert.equal(filasVisibles(9, 1), 9)
    assert.equal(filasVisibles(3, 0), 3)
    assert.equal(filasVisibles(12, 1), 10)
  })
})
