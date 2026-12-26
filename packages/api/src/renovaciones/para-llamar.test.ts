import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { inflacionDe, motivoDeLlamado } from './para-llamar.ts'

type Renovacion = Parameters<typeof motivoDeLlamado>[0]

const semestral = { termStartDate: '2026-07-01', termEndDate: '2027-01-01' }
const anual = { termStartDate: '2026-01-01', termEndDate: '2027-01-01' }

const auto = (vigencia: typeof anual, premium: string | null, cambios: Partial<Renovacion> = {}): Renovacion => ({
  policyId: 'p',
  productReference: 'Automotor',
  state: premium === null ? 'PENDIENTE' : 'RENOVADA',
  ...vigencia,
  premium: '100000',
  currency: 'ARS',
  successor:
    premium === null
      ? null
      : {
          complete: true,
          insurerName: 'S',
          driveUrl: null,
          termStartDate: '2027-01-01',
          termEndDate: vigencia === anual ? '2028-01-01' : '2027-07-01',
          premium,
          totalPremium: null,
          sumInsured: null,
          currency: 'ARS',
          producer: null,
          productReference: 'Automotor',
          paymentMethod: null,
          renewalMode: 'AUTOMATIC',
        },
  ...cambios,
})

const motivo = (r: Renovacion, siniestros: readonly string[] = []) => motivoDeLlamado(r, 40, new Set(siniestros))?.motivo ?? null

describe('Autos para llamar', () => {
  it('30 % es fuerte en una semestral y no en una anual', () => {
    assert.equal(motivo(auto(semestral, '130000')), 'AUMENTO')
    assert.equal(motivo(auto(anual, '130000')), null)
    assert.equal(motivo(auto(anual, '141000')), 'AUMENTO')
  })

  it('trae los datos del cálculo, y el límite justo entra aunque el semestre tenga tres días menos', () => {
    const m = motivoDeLlamado(auto(semestral, '125000'), 40, new Set())
    assert.ok(m?.motivo === 'AUMENTO')
    assert.deepEqual([m.pct, m.antes, m.ahora, m.meses, m.umbral, m.mismaVigencia], [25, 100000, 125000, 6, 25, true])
    assert.equal(Math.round(m.inflacion?.delPeriodo ?? 0), 15)
    assert.equal(Math.round(inflacionDe(365) * 10) / 10, 31.9)
  })

  it('el siniestro abierto marca sólo la que todavía no se renovó', () => {
    assert.equal(motivo(auto(semestral, null), ['p']), 'SINIESTRO')
    assert.equal(motivo(auto(semestral, null)), null)
    assert.equal(motivo(auto(semestral, '105000'), ['p']), null)
  })

  it('deja afuera otros ramos, las anuladas y las de otra moneda', () => {
    assert.equal(motivo(auto(semestral, '200000', { productReference: 'Incendio' })), null)
    assert.equal(motivo(auto(semestral, null, { state: 'ANULADA' }), ['p']), null)
    assert.equal(motivo(auto(semestral, '200000', { currency: 'USD' })), null)
    assert.equal(motivo(auto(semestral, null, { productReference: 'Motovehículo' }), ['p']), 'SINIESTRO')
  })
})
