import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { cancelOption, effectiveStatus, inForce, parseAmount, statusFromZoho } from './policy-edit.ts'

describe('datos de póliza', () => {
  it('lee importes como los escribe el equipo', () => {
    assert.equal(parseAmount('1.234,56'), '1234.56')
    assert.equal(parseAmount('$ 12.000'), '12000')
    assert.equal(parseAmount('1234.5'), '1234.5')
    assert.equal(parseAmount('AR$ 39,204,000.00'), '39204000.00')
    assert.equal(parseAmount('AR$ 81,526.36'), '81526.36')
    assert.equal(parseAmount('US$ 1.500,50'), '1500.50')
    assert.equal(parseAmount('125,5'), '125.5')
    assert.equal(parseAmount(''), null)
    assert.equal(parseAmount('doce'), undefined)
  })

  it('traduce el Estado de Zoho y deja lo desconocido como vino', () => {
    assert.equal(statusFromZoho('VIGENTE'), 'ACTIVE')
    assert.equal(statusFromZoho('Renovada'), 'RENEWED')
    assert.equal(statusFromZoho('Suspendida'), 'Suspendida')
    assert.equal(statusFromZoho(''), null)
  })

  it('una Vigente cuyo fin llegó se ve Vencida aunque el vencimiento no haya corrido', () => {
    assert.equal(effectiveStatus('ACTIVE', '2026-11-08', '2026-11-08'), 'EXPIRED')
    assert.equal(effectiveStatus('ACTIVE', '2026-11-08', '2026-11-07'), 'ACTIVE')
    assert.equal(effectiveStatus('RENEWED', '2026-11-08', '2026-12-01'), 'RENEWED')
  })

  it('ofrece anular una Vigente o deshacer una Anulada, sólo con fin de vigencia futuro', () => {
    assert.equal(cancelOption('ACTIVE', '2026-12-31', '2026-11-27'), 'anular')
    assert.equal(cancelOption('RENEWED', '2026-12-31', '2026-11-27'), null)
    assert.equal(cancelOption(null, '2026-12-31', '2026-11-27'), null)
    assert.equal(cancelOption('CANCELLED', '2026-12-31', '2026-11-27'), 'deshacer')
    assert.equal(cancelOption('ACTIVE', '2026-11-27', '2026-11-27'), null, 'vence hoy')
    assert.equal(cancelOption('EXPIRED', '2026-12-31', '2026-11-27'), null)
    assert.equal(cancelOption('CANCELLED', '2026-10-31', '2026-11-27'), null)
  })
})

describe('inForce', () => {
  const poliza = (id: string, status: string | null, termEndDate: string) => ({ id, currentVersion: { status, termEndDate } })
  it('deja sólo las Vigentes que no llegaron a su fin de vigencia', () => {
    const polizas = [
      poliza('vigente', 'ACTIVE', '2027-03-01'),
      poliza('vence-hoy', 'ACTIVE', '2026-11-28'),
      poliza('vencida', 'EXPIRED', '2026-01-01'),
      poliza('anulada', 'CANCELLED', '2027-03-01'),
      poliza('renovada', 'RENEWED', '2027-03-01'),
      poliza('sin-estado', null, '2027-03-01'),
      { id: 'sin-version', currentVersion: null },
    ]
    assert.deepEqual(inForce(polizas, '2026-11-28').map((p) => p.id), ['vigente'])
  })
})
