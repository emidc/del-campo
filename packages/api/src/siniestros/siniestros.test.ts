import assert from 'node:assert/strict'
import { test } from 'node:test'

import { resumenDeSiniestralidad } from './siniestros.ts'

test('la siniestralidad se resume por tipo, sin sumar plurales a los nombres', () => {
  assert.equal(resumenDeSiniestralidad({ total: 0, open: 0, recent: 0, recentByType: [] }, 3), null)
  assert.equal(
    resumenDeSiniestralidad({ total: 2, open: 0, recent: 0, recentByType: [] }, 3),
    '2 siniestros en total, ninguno en los últimos 3 años',
  )
  assert.equal(
    resumenDeSiniestralidad(
      {
        total: 5,
        open: 1,
        recent: 3,
        recentByType: [
          { eventType: 'CHOQUE', count: 2 },
          { eventType: null, count: 1 },
        ],
      },
      3,
    ),
    '3 siniestros en los últimos 3 años: choque (2), sin tipo (1); 5 en total',
  )
  assert.equal(
    resumenDeSiniestralidad({ total: 1, open: 1, recent: 1, recentByType: [{ eventType: 'CRISTALES', count: 1 }] }, 3),
    '1 siniestro en los últimos 3 años: cristales (1)',
  )
})
