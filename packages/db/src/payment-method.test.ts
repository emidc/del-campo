import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { bankFromCbu, cardBrandFromNumber, cleanPaymentMethod, isValidCbu, parseCardExpiry, passesLuhn } from './payment-method.ts'

/** Completa un número de tarjeta inventado con su dígito de Luhn. */
const conLuhn = (sinDigito: string): string => {
  for (let d = 0; d <= 9; d++) if (passesLuhn(`${sinDigito}${String(d)}`)) return `${sinDigito}${String(d)}`
  throw new Error('sin dígito')
}

/** Arma un CBU inventado con sus dos dígitos verificadores. */
const cbu = (entidadYSucursal: string, cuenta: string): string => {
  const dv = (bloque: string, pesos: number[]) => (10 - (pesos.reduce((s, p, i) => s + p * Number(bloque[i]), 0) % 10)) % 10
  return `${entidadYSucursal}${String(dv(entidadYSucursal, [7, 1, 3, 9, 7, 1, 3]))}${cuenta}${String(dv(cuenta, [3, 9, 7, 1, 3, 9, 7, 1, 3, 9, 7, 1, 3]))}`
}

describe('número de tarjeta', () => {
  it('Luhn acepta los números de prueba de las redes y rechaza un dígito cambiado', () => {
    for (const n of ['4111111111111111', '5555555555554444', '378282246310005', '30569309025904', '2223003122003222']) assert.ok(passesLuhn(n), n)
    assert.equal(passesLuhn('4111111111111112'), false)
  })

  it('la marca sale del principio del número; la que no reconoce la elige el equipo', () => {
    assert.equal(cardBrandFromNumber('4111111111111111'), 'VISA')
    assert.equal(cardBrandFromNumber('5555555555554444'), 'MASTERCARD')
    assert.equal(cardBrandFromNumber('2223003122003222'), 'MASTERCARD')
    assert.equal(cardBrandFromNumber('378282246310005'), 'AMEX')
    assert.equal(cardBrandFromNumber('30569309025904'), 'DINERS')
    assert.equal(cardBrandFromNumber(conLuhn('604201000000000')), null)
    assert.equal(cardBrandFromNumber(conLuhn('589562000000000')), null)
  })

  it('el vencimiento se escribe MM/AA o MM/AAAA y queda como el primer día del mes', () => {
    assert.equal(parseCardExpiry('08/29'), '2029-08-01')
    assert.equal(parseCardExpiry(' 8/2031 '), '2031-08-01')
    assert.equal(parseCardExpiry('1229'), '2029-12-01')
    for (const v of ['13/29', '00/29', '08', 'agosto 29', '']) assert.equal(parseCardExpiry(v), null, v)
  })
})

describe('CBU', () => {
  it('valida los dos dígitos verificadores y dice el banco o la billetera', () => {
    const galicia = cbu('0070999', '0000012345678')
    assert.ok(isValidCbu(galicia))
    assert.equal(bankFromCbu(galicia), 'Banco Galicia')
    assert.equal(bankFromCbu(cbu('0110599', '0000012345678')), 'Banco Nación')
    assert.equal(bankFromCbu(cbu('0000003', '1000012345678')), 'Mercado Pago')
    assert.equal(bankFromCbu(cbu('9990001', '0000012345678')), null)

    const cambiado = `${galicia.slice(0, 10)}${String((Number(galicia[10]) + 1) % 10)}${galicia.slice(11)}`
    assert.equal(isValidCbu(cambiado), false)
    assert.equal(isValidCbu(galicia.slice(1)), false)
  })
})

describe('datos de un medio de pago', () => {
  const tarjeta = { kind: 'CREDITO', number: '4111 1111-1111.1111', cardBrand: '', holderName: ' ana  sintética ', cardExpiry: '08/29', bank: ' Banco Galicia ' }

  it('una tarjeta: número sin separadores, marca por el número y titular en una línea', () => {
    assert.deepEqual(cleanPaymentMethod(tarjeta), {
      kind: 'ok',
      data: { kind: 'CREDITO', cardBrand: 'VISA', holderName: 'ana sintética', cardExpiry: '2029-08-01', bank: 'Banco Galicia', number: '4111111111111111' },
    })
  })

  it('la marca del número le gana a la elegida; si el número no la dice, vale la elegida', () => {
    const visa = cleanPaymentMethod({ ...tarjeta, cardBrand: 'CABAL' })
    assert.equal(visa.kind === 'ok' ? visa.data.cardBrand : null, 'VISA')
    const cabal = cleanPaymentMethod({ ...tarjeta, number: conLuhn('604201000000000'), cardBrand: 'CABAL' })
    assert.equal(cabal.kind === 'ok' ? cabal.data.cardBrand : null, 'CABAL')
    assert.deepEqual(cleanPaymentMethod({ ...tarjeta, number: conLuhn('604201000000000') }), { kind: 'invalid', problem: 'marca' })
  })

  it('un débito: el banco sale del CBU si quedó vacío, y el escrito le gana', () => {
    const numero = cbu('0720999', '0000012345678')
    assert.deepEqual(cleanPaymentMethod({ kind: 'DEBITO', number: numero, cardBrand: 'VISA', holderName: 'x', cardExpiry: '08/29', bank: '' }), {
      kind: 'ok',
      data: { kind: 'DEBITO', cardBrand: null, holderName: null, cardExpiry: null, bank: 'Banco Santander', number: numero },
    })
    const escrito = cleanPaymentMethod({ kind: 'DEBITO', number: numero, cardBrand: '', holderName: '', cardExpiry: '', bank: 'Santander Río' })
    assert.equal(escrito.kind === 'ok' ? escrito.data.bank : null, 'Santander Río')
    assert.deepEqual(cleanPaymentMethod({ kind: 'DEBITO', number: cbu('9990001', '0000012345678'), cardBrand: '', holderName: '', cardExpiry: '', bank: '' }), {
      kind: 'invalid',
      problem: 'banco',
    })
  })

  it('al editar manda el tipo que era, y sin número nuevo quedan el número y la marca', () => {
    assert.deepEqual(cleanPaymentMethod({ ...tarjeta, kind: 'DEBITO', number: '' }, { kind: 'CREDITO', cardBrand: 'NARANJA' }), {
      kind: 'ok',
      data: { kind: 'CREDITO', cardBrand: 'NARANJA', holderName: 'ana sintética', cardExpiry: '2029-08-01', bank: 'Banco Galicia', number: null },
    })
    assert.deepEqual(cleanPaymentMethod({ kind: 'CREDITO', number: '', cardBrand: '', holderName: '', cardExpiry: '', bank: '' }, { kind: 'DEBITO', cardBrand: null }), {
      kind: 'ok',
      data: { kind: 'DEBITO', cardBrand: null, holderName: null, cardExpiry: null, bank: null, number: null },
    })
  })

  it('al editar, titular y banco pueden quedar vacíos (como los que vienen de Zoho); uno nuevo los pide', () => {
    assert.deepEqual(cleanPaymentMethod({ ...tarjeta, number: '', holderName: ' ', bank: '' }, { kind: 'CREDITO', cardBrand: 'VISA' }), {
      kind: 'ok',
      data: { kind: 'CREDITO', cardBrand: 'VISA', holderName: null, cardExpiry: '2029-08-01', bank: null, number: null },
    })
    assert.deepEqual(cleanPaymentMethod({ ...tarjeta, holderName: ' ' }), { kind: 'invalid', problem: 'titular' })
  })

  it('dice qué falta', () => {
    const casos: [Partial<typeof tarjeta>, string][] = [
      [{ kind: 'EFECTIVO' }, 'tipo'],
      [{ number: '' }, 'numero'],
      [{ number: '4111111111111112' }, 'numero'],
      [{ number: '411111111111' }, 'numero'],
      [{ holderName: '  ' }, 'titular'],
      [{ cardExpiry: '13/29' }, 'vencimiento'],
      [{ bank: '' }, 'banco'],
      [{ kind: 'DEBITO', number: '' }, 'cbu'],
      [{ kind: 'DEBITO', number: '0070999000000001234567' }, 'cbu'],
    ]
    for (const [cambio, problema] of casos) assert.deepEqual(cleanPaymentMethod({ ...tarjeta, ...cambio }), { kind: 'invalid', problem: problema }, problema)
  })
})
