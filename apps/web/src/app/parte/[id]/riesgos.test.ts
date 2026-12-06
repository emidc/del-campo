import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { SIN_FILTROS, bandaMasGrave, esBanda, pestanaDe, estaVencida, resumirRiesgos, atributo, banda, bandaDeCelda, celdaDe, codigoSiguiente, esSubseccion, filtrarRiesgos } from './riesgos.ts'

describe('sección Riesgos de la ficha (T-0061)', () => {
  it('sugiere el código siguiente con el formato de la lista', () => {
    assert.equal(codigoSiguiente('R', ['R1', 'R29', 'R14']), 'R30')
    assert.equal(codigoSiguiente('A', ['A01', 'A26']), 'A27')
    assert.equal(codigoSiguiente('T', []), 'T1')
    assert.equal(codigoSiguiente('', ['Z3', 'I1']), '')
  })

  it('reconoce sus pestañas y nombra los atributos', () => {
    assert.equal(esSubseccion('acciones'), true)
    assert.equal(esSubseccion('polizas'), true)
    assert.equal(esSubseccion('cotizaciones'), false)
    assert.equal(pestanaDe('acciones'), 'plan')
    assert.equal(pestanaDe('fuentes'), 'evidencia')
    assert.equal(pestanaDe('riesgos'), 'riesgos')
    assert.equal(atributo('zona_inundable'), 'Zona inundable')
  })
})

describe('bandas, mapa y filtros de Riesgos', () => {
  const r = (riesgo: string, p: string, v: string, i: string, tratamiento?: string) => {
    const fields: Record<string, string> = { riesgo, probabilidad: p, vulnerabilidad: v, impacto: i }
    if (tratamiento !== undefined) fields.tratamiento = tratamiento
    const score = [p, v, i].every((x) => /^[1-5]$/.test(x)) ? Number(p) * Number(v) * Number(i) : null
    return { fields, score }
  }

  it('asigna las bandas fijas', () => {
    assert.equal(banda(null), 'sin_valorar')
    assert.equal(banda(45), 'critico')
    assert.equal(banda(44), 'alto')
    assert.equal(banda(30), 'alto')
    assert.equal(banda(29), 'medio')
    assert.equal(banda(15), 'medio')
    assert.equal(banda(14), 'bajo')
    assert.equal(banda(1), 'bajo')
    assert.equal(esBanda('critico'), true)
    assert.equal(esBanda('constructor'), false)
    assert.equal(bandaMasGrave(['bajo', 'critico', 'medio']), 'critico')
    assert.equal(bandaMasGrave([]), 'sin_valorar')
  })

  it('ubica cada riesgo en su celda del mapa', () => {
    assert.equal(celdaDe(r('x', '3', '3', '5').fields), '5-2')
    assert.equal(celdaDe(r('x', '5', '5', '1').fields), '1-4')
    assert.equal(celdaDe(r('x', '1', '1', '2').fields), '2-0')
    assert.equal(celdaDe(r('x', 'Alta', '3', '5').fields), null)
    assert.equal(bandaDeCelda(5, 4), 'critico')
    assert.equal(bandaDeCelda(1, 0), 'bajo')
  })

  it('filtra por banda, tratamiento, celda y nombre', () => {
    const lista = [r('Incendio en depósito', '3', '4', '5', 'Reducir'), r('Robo de cables', '2', '2', '2'), r('Vuelco de camión', 'x', '2', '4')]
    assert.deepEqual(filtrarRiesgos(lista, { ...SIN_FILTROS, banda: 'critico' }).map((x) => x.fields.riesgo), ['Incendio en depósito'])
    assert.deepEqual(filtrarRiesgos(lista, { ...SIN_FILTROS, banda: 'sin_valorar' }).map((x) => x.fields.riesgo), ['Vuelco de camión'])
    assert.equal(filtrarRiesgos(lista, { ...SIN_FILTROS, tratamiento: 'Sin cargar' }).length, 2)
    assert.equal(filtrarRiesgos(lista, { ...SIN_FILTROS, celda: '2-0' }).length, 1)
    assert.deepEqual(filtrarRiesgos(lista, { ...SIN_FILTROS, buscar: 'DEPOSITO' }).map((x) => x.fields.riesgo), ['Incendio en depósito'])
  })
})

describe('resumen de riesgos', () => {
  const item = (list: string, fields: Record<string, string>, score: number | null = null, retired = false) => ({ list, fields, score, retired })

  it('cuenta riesgos por banda, impacto 5 y sin tratamiento', () => {
    const r = resumirRiesgos(
      [
        item('RIESGO', { impacto: '5', tratamiento: 'Reducir' }, 50),
        item('RIESGO', { impacto: '3' }, 32),
        item('RIESGO', { impacto: '2', tratamiento: 'Sin decidir' }, 8),
        item('RIESGO', {}, null),
        item('RIESGO', { impacto: '5' }, 100, true),
      ],
      '2026-12-06',
    )
    assert.deepEqual(r.porBanda, { critico: 1, alto: 1, medio: 0, bajo: 1, sin_valorar: 1 })
    assert.equal(r.catastroficos, 1)
    assert.equal(r.sinTratamiento, 3)
  })

  it('cuenta acciones por estado y las vencidas', () => {
    const r = resumirRiesgos(
      [
        item('ACCION', { estado: 'Pendiente', fecha_objetivo: '2026-11-30' }),
        item('ACCION', { estado: 'En curso', fecha_objetivo: '2027-01-10' }),
        item('ACCION', { estado: 'Verificada', fecha_objetivo: '2026-10-01' }),
        item('ACCION', { estado: 'Ejecutada por verificar' }),
        item('ACCION', { fecha_objetivo: 'antes de la bajada' }),
      ],
      '2026-12-06',
    )
    assert.deepEqual(r.acciones, { pendientes: 2, enCurso: 1, porVerificar: 1, vencidas: 1, cerradas: 1 })
    assert.equal(estaVencida({ estado: 'Descartada', fecha_objetivo: '2026-01-01' }, '2026-12-06'), false)
  })
})
