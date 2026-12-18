import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { FilaDeMedios } from './medios-de-pago-zoho.ts'
import { columnasDeMediosDePago, marcaDeZoho, planificarMediosDePagoZoho, vencimientoDeZoho } from './medios-de-pago-zoho.ts'

// Números de prueba de las redes y un CBU inventado del Banco Galicia (007) con sus dígitos bien.
const VISA = '4111111111111111'
const CBU = '0070999000000123456784'
const CLIENTE = '00000000-0000-4000-8000-000000000001'
const clientes = new Map([['Contactos:z1', CLIENTE]])

const fila = (cambios: Partial<FilaDeMedios> = {}): FilaDeMedios => ({
  entidad: 'Contactos',
  zohoId: 'z1',
  banco: ' Galicia ',
  cbu: `${CBU} (CA)`,
  tarjetaNumero: '4111 1111 1111 1111',
  tarjetaMarca: 'Visa',
  tarjetaVencimiento: '1/6/27',
  ...cambios,
})

describe('medios de pago de Zoho', () => {
  it('el vencimiento de Zoho, como fecha o como MM/AA, queda como el primer día del mes', () => {
    assert.equal(vencimientoDeZoho('1/6/27'), '2027-06-01')
    assert.equal(vencimientoDeZoho('2027-06-01'), '2027-06-01')
    assert.equal(vencimientoDeZoho('01/06/2027'), '2027-06-01')
    assert.equal(vencimientoDeZoho('06/27'), '2027-06-01')
    for (const v of ['', 'junio', '1/13/27', '13/27']) assert.equal(vencimientoDeZoho(v), null, v)
  })

  it('el número de la tarjeta se llama «Tarjeta número» en Contactos y «Tarjeta» en Cuentas; el código de seguridad no se lee', () => {
    const cuentas = columnasDeMediosDePago(['ID de registro', 'CBU', 'Tipo de cuenta banco', 'Banco', 'Tarjeta marca', 'Tarjeta', 'Tarjeta vencimiento', 'Tarjeta código seg.'])
    assert.deepEqual(cuentas, {
      ok: true,
      columnas: { banco: 'Banco', cbu: 'CBU', tarjetaNumero: 'Tarjeta', tarjetaMarca: 'Tarjeta marca', tarjetaVencimiento: 'Tarjeta vencimiento' },
    })
    const contactos = columnasDeMediosDePago(['Banco', 'CBU', 'Tarjeta número', 'Tarjeta marca', 'Tarjeta vencimiento'])
    assert.equal(contactos.ok && contactos.columnas.tarjetaNumero, 'Tarjeta número')
    assert.deepEqual(columnasDeMediosDePago(['Banco', 'CBU']), { ok: false, faltan: ['«Tarjeta número» o «Tarjeta»', '«Tarjeta marca»', '«Tarjeta vencimiento»'] })
  })

  it('la marca como la escribe Zoho', () => {
    assert.equal(marcaDeZoho(' Master Card '), 'MASTERCARD')
    assert.equal(marcaDeZoho('AMEX'), 'AMEX')
    assert.equal(marcaDeZoho('Cabal'), 'CABAL')
    assert.equal(marcaDeZoho('otra'), null)
  })

  it('de una fila salen el débito por el CBU, con el banco del CBU, y la tarjeta, con el banco de Zoho y sin titular', () => {
    const plan = planificarMediosDePagoZoho([fila()], clientes, [])
    assert.deepEqual(plan.altas, [
      { partyId: CLIENTE, kind: 'DEBITO', cardBrand: null, cardExpiry: null, bank: 'Banco Galicia', number: CBU },
      { partyId: CLIENTE, kind: 'CREDITO', cardBrand: 'VISA', cardExpiry: '2027-06-01', bank: 'Galicia', number: VISA },
    ])
    assert.deepEqual([plan.yaCargados, plan.repetidos, plan.revisar], [0, 0, []])
  })

  it('no carga dos veces: ni repetidos en Zoho ni lo que ya está en Broker OS', () => {
    const plan = planificarMediosDePagoZoho([fila(), fila({ zohoId: 'z1', tarjetaNumero: VISA })], clientes, [{ partyId: CLIENTE, kind: 'DEBITO', last4: '6784' }])
    assert.deepEqual(
      plan.altas.map((a) => a.kind),
      ['CREDITO'],
    )
    assert.deepEqual([plan.yaCargados, plan.repetidos], [1, 2])
  })

  it('lo que no pasa queda para revisar con el ID de Zoho y el motivo, nunca con el número', () => {
    const plan = planificarMediosDePagoZoho(
      [
        fila({ zohoId: 'sin-cliente' }),
        fila({ cbu: '0070999000000123456785', tarjetaNumero: '4111 11XX XXXX 1111' }),
        fila({ cbu: '', tarjetaNumero: '6042010000000006', tarjetaMarca: '' }),
        fila({ cbu: '', tarjetaVencimiento: '' }),
        fila({ cbu: '', tarjetaNumero: '' }),
      ],
      clientes,
      [],
    )
    assert.deepEqual(plan.altas, [])
    assert.deepEqual(
      plan.revisar.map((r) => [r.zohoId, r.campo, r.motivo]),
      [
        ['sin-cliente', 'CBU', 'sin-cliente'],
        ['sin-cliente', 'Tarjeta', 'sin-cliente'],
        ['z1', 'CBU', 'cbu-invalido'],
        ['z1', 'Tarjeta', 'tarjeta-invalida'],
        ['z1', 'Tarjeta', 'marca'],
        ['z1', 'Tarjeta', 'vencimiento'],
      ],
    )
    assert.equal(JSON.stringify(plan.revisar).includes('4111'), false)
  })

  it('si el número no dice la marca, vale la de Zoho', () => {
    const [alta] = planificarMediosDePagoZoho([fila({ cbu: '', tarjetaNumero: '6042010000000006', tarjetaMarca: 'CABAL' })], clientes, []).altas
    assert.equal(alta?.cardBrand, 'CABAL')
  })
})
