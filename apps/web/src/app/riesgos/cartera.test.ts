import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { RiskList } from '@del-campo/api'

import type { ItemDeCartera } from './cartera.ts'
import { accionesConFecha, filtrarPorBanda, leerBanda, resumirCartera, sumarDias, totalPorBanda } from './cartera.ts'

let n = 0
const item = (partyId: string, list: RiskList, fields: Record<string, string>, score: number | null = null, updatedAt = '2026-12-01T10:00:00Z'): ItemDeCartera => {
  n += 1
  return { id: `i${String(n)}`, partyId, partyName: partyId === 'a' ? 'Bodega Andina' : partyId === 'b' ? 'Olivares del Sur' : null, list, code: `X${String(n)}`, fields, score, retired: false, updatedAt, pendingClientComment: false }
}

const HOY = '2026-12-06'

describe('cartera de riesgos', () => {
  const items = [
    item('b', 'RIESGO', { riesgo: 'Granizo', impacto: '3' }, 20),
    item('a', 'RIESGO', { riesgo: 'Incendio', impacto: '5', tratamiento: 'Sin decidir' }, 60, '2026-12-03T09:00:00Z'),
    item('a', 'RIESGO', { riesgo: 'Robo' }, 32),
    item('a', 'ACCION', { accion: 'Hidrantes', fecha_objetivo: '2026-12-01', estado: 'En curso' }),
    item('a', 'ACCION', { accion: 'Cerco', fecha_objetivo: '2026-12-20' }),
    item('a', 'ACCION', { accion: 'Alarmas', fecha_objetivo: '2026-11-01', estado: 'Verificada' }),
    item('b', 'ACCION', { accion: 'Malla', fecha_objetivo: '2027-03-01' }),
    item('a', 'TRANSFERENCIA', { cobertura: 'Incendio', brecha: 'GAP comprobado' }),
    item('c', 'ACCION', { accion: 'Relevar', fecha_objetivo: '2026-12-10', a_cargo_de: 'Del Campo' }),
  ]

  it('arma una fila por empresa, de la más expuesta a la menos', () => {
    const filas = resumirCartera(items, HOY)
    assert.deepEqual(filas.map((f) => [f.nombre, f.masGrave]), [['Bodega Andina', 'critico'], ['Olivares del Sur', 'medio'], ['Sin nombre', null]])
    const [andina] = filas
    assert.ok(andina)
    assert.equal(andina.resumen.catastroficos, 1)
    assert.equal(andina.resumen.acciones.vencidas, 1)
    assert.equal(andina.brechas, 1)
    // Hidrantes vencida, la brecha, e Incendio (crítico) y Robo (alto) sin decisión.
    assert.equal(andina.alertas, 4)
    assert.equal(andina.actualizado, '2026-12-03T09:00:00Z')
  })

  it('filtra por banda y suma la cartera', () => {
    const filas = resumirCartera(items, HOY)
    assert.deepEqual(filtrarPorBanda(filas, 'medio').map((f) => f.nombre), ['Olivares del Sur'])
    assert.equal(filtrarPorBanda(filas, null).length, 3)
    assert.deepEqual(totalPorBanda(filas).alto, { riesgos: 1, empresas: 1 })
    assert.deepEqual(totalPorBanda(filas).sin_valorar, { riesgos: 0, empresas: 0 })
    assert.equal(leerBanda('alto'), 'alto')
    assert.equal(leerBanda(['bajo', 'alto']), 'bajo')
    assert.equal(leerBanda('constructor'), null)
  })

  it('lista las acciones abiertas vencidas o de los próximos 30 días', () => {
    const acciones = accionesConFecha(items, HOY)
    assert.deepEqual(acciones.map((a) => [a.item.fields.accion, a.vencida, a.empresa]), [
      ['Hidrantes', true, 'Bodega Andina'],
      ['Relevar', false, 'Sin nombre'],
      ['Cerco', false, 'Bodega Andina'],
    ])
    assert.equal(sumarDias('2026-12-20', 30), '2027-01-19')
  })
})
