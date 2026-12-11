import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { LoteZoho } from './nuevos-zoho.ts'
import { elegirRepetida, unAnioAntes } from './nuevos-zoho.ts'
import { vigentesPorRefacturacion } from './vigentes-por-refacturacion.ts'

const poliza = (id: string, estado: string, fin: string, cuenta: string) => ({
  'ID de registro': id, Estado: estado, 'Vigencia Fin': fin, 'Cuenta.id': cuenta, 'Contacto.id': '',
})
const endoso = (id: string, poliza: string, tipo: string, fin: string) => ({
  'ID de registro': id, 'Pertenece a póliza N°.id': poliza, 'Tipo Endoso': tipo, 'Fin vigencia': fin,
})

describe('vigentes por refacturación', () => {
  it('deja sólo las pólizas no anuladas que siguen vigentes por sus refacturaciones, con sus endosos y clientes', () => {
    const lote: LoteZoho = {
      cuentas: [{ 'ID de registro': 'c1' }, { 'ID de registro': 'c2' }],
      contactos: [],
      polizas: [
        poliza('p-refacturada', 'Vencida', '2026-10-13', 'c1'),
        poliza('p-vencida', 'Vencida', '2026-10-13', 'c2'),
        poliza('p-anulada', 'Anulada', '2026-10-13', 'c2'),
        poliza('p-otro-endoso', 'Otro', '2026-10-13', 'c2'),
        poliza('p-fin-propio', 'Otro', '2027-01-20', 'c1'),
      ],
      endosos: [
        endoso('e1', 'p-refacturada', 'Refacturacion', '2027-01-13'),
        endoso('e2', 'p-refacturada', 'Refacturacion', '2026-11-13'),
        endoso('e3', 'p-anulada', 'Refacturacion', '2027-01-13'),
        endoso('e4', 'p-otro-endoso', 'Actualizacion SA', '2027-01-13'),
        endoso('e5', 'p-vencida', 'Refacturacion', '2026-11-13'),
      ],
      automotores: [{ 'Póliza.id': 'p-refacturada' }, { 'Póliza.id': 'p-vencida' }],
    }

    const r = vigentesPorRefacturacion(lote, '2026-12-11')
    assert.deepEqual(r.polizas.map((p) => p['ID de registro']), ['p-refacturada', 'p-fin-propio'])
    assert.deepEqual(r.endosos.map((e) => e['ID de registro']), ['e1', 'e2'])
    assert.deepEqual(r.cuentas.map((c) => c['ID de registro']), ['c1'])
    assert.equal(r.automotores.length, 1)
  })
})

describe('pólizas de Zoho incompletas o repetidas', () => {
  it('sin inicio de vigencia, toma un año antes del fin', () => {
    assert.equal(unAnioAntes('2026-10-13'), '2025-10-13')
    assert.equal(unAnioAntes('2028-02-29'), '2027-02-28')
  })

  it('de dos con el mismo número queda la más completa, y si empatan la del riesgo preferido', () => {
    const rc = { Riesgo: 'Responsabilidad civil', Prima: '100', Premio: '' }
    const maquinaria = { Riesgo: 'Responsabilidad Civil Maquinaria', Prima: '100', Premio: '' }
    const completa = { Riesgo: 'Responsabilidad civil', Prima: '100', Premio: '120' }
    assert.equal(elegirRepetida([rc, maquinaria]), maquinaria)
    assert.equal(elegirRepetida([completa, maquinaria]), completa)
    assert.equal(elegirRepetida([{ Riesgo: 'Vida colectivo' }, { Riesgo: 'Vida obligatorio' }])?.Riesgo, 'Vida obligatorio')
    assert.equal(elegirRepetida([{ Riesgo: 'Incendio' }, { Riesgo: 'Robo' }]), null)
  })
})
