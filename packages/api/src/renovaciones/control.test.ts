// El control de la póliza nueva contra la anterior, sin base ni red.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { CheckedPolicy } from '@del-campo/db'

import { cambioDeFranquicia, compararPolizas, datosTildados, mailDeCorreccion } from './control.ts'

type Cobertura = CheckedPolicy['coverages'][number]

let n = 0
const cobertura = (c: Partial<Cobertura>): Cobertura => ({
  id: `c${String(++n)}`,
  endorsementId: null,
  endorsementNumber: null,
  kind: 'COBERTURA',
  coverage: 'Incendio',
  locationId: null,
  locationName: null,
  asset: null,
  limitAmount: '100000',
  currency: 'USD',
  limitBasis: null,
  deductible: null,
  detail: null,
  effectiveFrom: '2026-01-01',
  replacesId: null,
  sourceDocument: 'Póliza.pdf',
  sourceLocation: 'pág. 3',
  confirmed: false,
  ...c,
})

const poliza = (p: Partial<CheckedPolicy>): CheckedPolicy => ({
  id: 'p',
  number: 'SINT-1',
  insurerName: 'Aseguradora Sintética',
  insurerPartyId: 'x',
  productReference: 'Integral',
  termStartDate: '2026-01-01',
  termEndDate: '2027-01-01',
  premium: '1000',
  totalPremium: '1300',
  sumInsured: '500000',
  currency: 'USD',
  paymentMethod: 'Débito',
  driveUrl: null,
  coverages: [cobertura({})],
  ...p,
})
const nueva = (p: Partial<CheckedPolicy>): CheckedPolicy => poliza({ number: 'SINT-2', termStartDate: '2027-01-01', termEndDate: '2028-01-01', ...p })
const avisos = (c: ReturnType<typeof compararPolizas>) => c.revisar.map((d) => [d.que, d.antes, d.ahora, d.aviso])

describe('El control de la póliza nueva', () => {
  it('sin diferencias, sólo cambia la vigencia', () => {
    const c = compararPolizas(poliza({}), nueva({}))
    assert.deepEqual(c.revisar, [])
    assert.deepEqual(c.otros.map((d) => d.clave), ['vigencia'])
    assert.equal(c.sinCoberturas, null)
    assert.ok(c.iguales.some((d) => d.que === 'Incendio'))
  })

  it('la franquicia que pasa de USD 500 a USD 5.000 queda para revisar', () => {
    const c = compararPolizas(
      poliza({ coverages: [cobertura({ deductible: 'USD 500 por evento' })] }),
      nueva({ coverages: [cobertura({ coverage: 'INCENDIO ', deductible: 'USD 5.000 por evento' })] }),
    )
    assert.deepEqual(avisos(c), [['INCENDIO: franquicia', 'USD 500 por evento', 'USD 5.000 por evento', 'Franquicia más alta']])
  })

  it('sabe si una franquicia sube o baja sólo cuando el resto dice lo mismo', () => {
    assert.equal(cambioDeFranquicia('10%', '5%'), 'BAJA')
    assert.equal(cambioDeFranquicia('USD 1.500,50', 'USD 1500.40'), 'BAJA')
    assert.equal(cambioDeFranquicia('USD 500', '$ 5.000'), null)
    assert.equal(cambioDeFranquicia('10% mínimo USD 500', '10% mínimo USD 5.000'), null)
    assert.equal(cambioDeFranquicia('USD 5000', 'USD 5.000'), null)
  })

  it('una ubicación cambiada es una que no figura y otra nueva, nunca la misma', () => {
    const c = compararPolizas(
      poliza({ coverages: [cobertura({ locationId: 'a', locationName: 'Planta Norte' })] }),
      nueva({ coverages: [cobertura({ locationId: 'b', locationName: 'Planta Sur' })] }),
    )
    assert.deepEqual(c.revisar.map((d) => [d.que, d.detalle, d.aviso]), [['Incendio', 'Planta Norte', 'No figura']])
    assert.ok(c.otros.some((d) => d.que === 'Incendio' && d.detalle === 'Planta Sur' && d.antes === null))
  })

  it('con el nombre repetido junta las que dicen lo mismo y no adivina las demás', () => {
    const c = compararPolizas(
      poliza({ coverages: [cobertura({ limitAmount: '1' }), cobertura({ limitAmount: '2' }), cobertura({ limitAmount: '3' })] }),
      nueva({ coverages: [cobertura({ limitAmount: '3' }), cobertura({ limitAmount: '4' }), cobertura({ limitAmount: '5' })] }),
    )
    assert.deepEqual(c.revisar.map((d) => d.antes), ['USD 1', 'USD 2'])
    assert.equal(c.iguales.filter((d) => d.que === 'Incendio').length, 1)
    const claves = [...c.revisar, ...c.otros, ...c.iguales].map((d) => d.clave)
    assert.equal(new Set(claves).size, claves.length)
  })

  it('separa lo que puede perjudicar al cliente de los demás cambios', () => {
    const c = compararPolizas(
      poliza({
        coverages: [
          cobertura({ limitAmount: '100000' }),
          cobertura({ coverage: 'Robo', limitAmount: '10' }),
          cobertura({ coverage: 'Granizo', currency: 'ARS' }),
          cobertura({ kind: 'EXCLUSION', coverage: 'Guerra', limitAmount: null, currency: null }),
        ],
      }),
      nueva({
        termStartDate: '2027-01-09',
        sumInsured: '400000',
        premium: '1500',
        coverages: [
          cobertura({ limitAmount: '80000' }),
          cobertura({ coverage: 'Robo', limitAmount: '20' }),
          cobertura({ coverage: 'Granizo', currency: 'USD' }),
          cobertura({ kind: 'EXCLUSION', coverage: 'Inundación', limitAmount: null, currency: null }),
        ],
      }),
    )
    assert.deepEqual(new Set(c.revisar.map((d) => d.aviso)), new Set(['Límite más bajo', 'Cambió la moneda', 'Exclusión nueva', '8 días sin cobertura', 'Suma más baja']))
    assert.deepEqual(c.otros.map((d) => d.que).sort(), ['Exclusión: Guerra', 'Prima', 'Robo: límite'].sort())
  })

  it('sin las coberturas de las dos pólizas compara sólo los datos generales y lo dice', () => {
    const c = compararPolizas(poliza({}), nueva({ coverages: [] }))
    assert.equal(c.sinCoberturas, 'NUEVA')
    assert.deepEqual(c.revisar, [])
    assert.equal(compararPolizas(poliza({ coverages: [] }), nueva({ coverages: [] })).sinCoberturas, 'LAS_DOS')
  })

  it('el mail cita lo tildado y deja por completar lo acordado de lo que no cambió', () => {
    const c = compararPolizas(
      poliza({ coverages: [cobertura({ deductible: 'USD 500' }), cobertura({ coverage: 'Robo' })] }),
      nueva({ coverages: [cobertura({ deductible: 'USD 5.000' })] }),
    )
    const claves = [...c.revisar.map((d) => d.clave), 'suma', 'inventada']
    const mail = mailDeCorreccion(nueva({}), 'Ana Sintética', datosTildados(c, claves), ['Pilar'])
    assert.equal(mail.asunto, 'CORRECCIÓN PÓLIZA SINT-2 ANA SINTÉTICA')
    assert.match(mail.cuerpo, /1\) Incendio: franquicia: dice USD 5\.000\. La póliza anterior tenía: USD 500\n2\) Robo: no figura\. La póliza anterior tenía: USD 100\.000/)
    assert.match(mail.cuerpo, /3\) Suma asegurada: dice USD 500\.000\. Lo acordado es: \[completar\]/)
  })
})
