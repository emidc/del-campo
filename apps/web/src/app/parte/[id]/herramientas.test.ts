import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { alertas, buscarCobertura, palabrasDe, repartir } from './riesgos.ts'

describe('calculadora de pérdida retenida', () => {
  const base = { perdida: 300_000, valor: 2_600_000, sumaAsegurada: 2_600_000, sublimite: 0, deduciblePct: 10, deducibleMinimo: 5_000, prorrata: true }

  it('aplica el deducible antes del límite', () => {
    const r = repartir({ ...base, perdida: 5_000_000, sumaAsegurada: 5_000_000, valor: 0, prorrata: false })
    assert.equal(r.deducible, 500_000)
    assert.equal(r.indemnizacion, 4_500_000)
    assert.equal(r.retenido, 500_000)
  })

  it('respeta el sublímite y el mínimo del deducible', () => {
    const r = repartir({ ...base, sublimite: 100_000 })
    assert.equal(r.deducible, 30_000)
    assert.equal(r.indemnizacion, 100_000)
    assert.equal(r.sobreLimite, 170_000)
    assert.equal(r.retenido, 200_000)
    assert.equal(repartir({ ...base, perdida: 20_000 }).deducible, 5_000)
  })

  it('reduce por infraseguro sólo a prorrata', () => {
    const r = repartir({ ...base, sumaAsegurada: 1_300_000 })
    assert.equal(r.infraseguro, 150_000)
    assert.equal(r.deducible, 15_000)
    assert.equal(r.indemnizacion, 135_000)
    assert.equal(repartir({ ...base, sumaAsegurada: 1_300_000, prorrata: false }).infraseguro, 0)
  })

  it('sin suma asegurada ni sublímite no paga nada', () => {
    assert.equal(repartir({ ...base, sumaAsegurada: 0, prorrata: false }).indemnizacion, 0)
  })

  it('no da números negativos con datos vacíos', () => {
    const r = repartir({ ...base, perdida: 0 })
    assert.equal(r.indemnizacion, 0)
    assert.equal(r.retenido, 0)
  })
})

const item = (code: string, list: string, fields: Record<string, string>, score: number | null = null) => ({ id: code, code, list, fields, score, retired: false })

describe('alertas', () => {
  it('ordena de lo más urgente a lo menos', () => {
    const a = alertas(
      [
        item('R1', 'RIESGO', { riesgo: 'Incendio' }, 60),
        item('R2', 'RIESGO', { riesgo: 'Robo', tratamiento: 'Reducir' }, 60),
        item('R3', 'RIESGO', { riesgo: 'Sin datos' }),
        item('A1', 'ACCION', { accion: 'Matafuegos', estado: 'En curso', fecha_objetivo: '2026-11-01' }),
        item('A2', 'ACCION', { accion: 'Rociadores', estado: 'Ejecutada por verificar' }),
        item('T1', 'TRANSFERENCIA', { cobertura: 'RC Productos', brecha: 'GAP comprobado' }),
      ],
      '2026-12-06',
    )
    assert.deepEqual(
      a.map((x) => `${x.tipo}:${x.codigo}`),
      ['vencida:A1', 'brecha:T1', 'sin_decision:R1', 'por_verificar:A2', 'sin_valorar:R3'],
    )
  })
})

describe('¿Estoy cubierto si…?', () => {
  const coberturas = [
    item('T1', 'TRANSFERENCIA', { cobertura: 'Incendio edificio', que_cubre: 'Incendio, rayo y daños por agua' }),
    item('T2', 'TRANSFERENCIA', { cobertura: 'RC Operaciones', que_excluye: 'Inundación y contaminación gradual' }),
    item('T3', 'TRANSFERENCIA', { cobertura: 'Robo de contenido' }),
  ]

  it('saca las palabras vacías', () => {
    assert.deepEqual(palabrasDe('¿Estoy cubierto si se inunda el depósito?'), ['inunda', 'deposito'])
    assert.deepEqual(palabrasDe('pérdida de gas'), ['perdida', 'gas'])
  })

  it('encuentra por raíz y separa lo que excluye', () => {
    const r = buscarCobertura(coberturas, 'se inunda el depósito')
    assert.equal(r.length, 1)
    const [primera] = r
    assert.ok(primera)
    assert.equal(primera.item.code, 'T2')
    assert.equal(primera.enExclusiones, 1)
    assert.deepEqual(buscarCobertura(coberturas, 'si'), [])
  })
})

describe('alerta de comentario de la empresa', () => {
  const item = (comments: { fromClient: boolean; forClient: boolean }[]) => ({
    id: 'r1',
    code: 'R1',
    list: 'RIESGO',
    retired: false,
    fields: { riesgo: 'Incendio', probabilidad: '1', impacto: '1', vulnerabilidad: '1' },
    score: 1,
    comments,
  })
  const consultas = (comments: { fromClient: boolean; forClient: boolean }[]) => alertas([item(comments)], '2026-12-06').filter((a) => a.tipo === 'consulta').length

  it('avisa hasta que el equipo le contesta a la empresa; una nota interna no cuenta', () => {
    assert.equal(consultas([{ fromClient: true, forClient: true }]), 1)
    assert.equal(consultas([{ fromClient: true, forClient: true }, { fromClient: false, forClient: false }]), 1)
    assert.equal(consultas([{ fromClient: true, forClient: true }, { fromClient: false, forClient: true }]), 0)
    assert.equal(consultas([]), 0)
  })
})
