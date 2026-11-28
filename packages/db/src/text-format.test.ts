import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { formatCuit, formatDni, properName, sentenceCase, upperName } from './text-format.ts'

describe('properName', () => {
  it('pone mayúscula en la primera letra de cada palabra', () => {
    assert.equal(properName('  juan   carlos pérez '), 'Juan Carlos Pérez')
  })
  it('lleva a nombre propio lo que viene todo en mayúsculas', () => {
    assert.equal(properName('MARÍA JOSÉ ÑANCO'), 'María José Ñanco')
    assert.equal(properName('ANA-LUZ O\'NEILL'), 'Ana-Luz O\'Neill')
  })
  it('respeta las mayúsculas internas si no viene todo en mayúsculas', () => {
    assert.equal(properName('mcDonald'), 'McDonald')
  })
})

describe('upperName', () => {
  it('pasa la razón social a mayúsculas', () => {
    assert.equal(upperName(' Bodegas  del Sur s.a. '), 'BODEGAS DEL SUR S.A.')
  })
})

describe('sentenceCase', () => {
  it('pone mayúscula al empezar cada oración', () => {
    assert.equal(sentenceCase('cliente desde 2019. paga con débito'), 'Cliente desde 2019. Paga con débito')
  })
  it('lleva a minúsculas lo que viene todo en mayúsculas', () => {
    assert.equal(sentenceCase('FLOTA DE CAMIONES. ¿RENUEVA EN MARZO?'), 'Flota de camiones. ¿Renueva en marzo?')
  })
  it('respeta las siglas en un texto con minúsculas', () => {
    assert.equal(sentenceCase('proveedor de YPF'), 'Proveedor de YPF')
  })
})

describe('formatCuit y formatDni', () => {
  it('muestra el CUIT con guiones, venga como venga', () => {
    assert.equal(formatCuit('20340688334'), '20-34068833-4')
    assert.equal(formatCuit('20-34068833-4'), '20-34068833-4')
    assert.equal(formatCuit('123'), '123')
    assert.equal(formatCuit(null), null)
  })
  it('muestra el DNI sólo con números', () => {
    assert.equal(formatDni('30.123 456'), '30123456')
    assert.equal(formatDni(null), null)
  })
})
