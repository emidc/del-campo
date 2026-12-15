import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { formatCuit, formatDni, properName, sentenceCase, sentenceCaseByLine, vehicleModel } from './text-format.ts'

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
  it('deja en minúscula «de», «del», «y» y los artículos después de «de», salvo al principio', () => {
    assert.equal(properName('MARIA DE LOS ANGELES'), 'Maria de los Angeles')
    assert.equal(properName('DE LA ROSA'), 'De la Rosa')
    assert.equal(properName('PEREZ Y CIA'), 'Perez y Cia')
    assert.equal(properName('ESTANCIA LA PAMPA'), 'Estancia La Pampa')
  })
  it('lleva una razón social a nombre propio y deja las siglas en mayúsculas', () => {
    assert.equal(properName('TRANSPORTES DEL SUR S.A.'), 'Transportes del Sur S.A.')
    assert.equal(properName('BODEGAS DE LA COSTA SRL'), 'Bodegas de la Costa SRL')
    assert.equal(properName('YPF SA'), 'YPF SA')
    assert.equal(properName(' Bodegas  del Sur s.a. '), 'Bodegas del Sur S.A.')
    assert.equal(properName('AV. SAN MARTIN 1234, GODOY CRUZ'), 'Av. San Martin 1234, Godoy Cruz')
  })
})

describe('vehicleModel', () => {
  it('pone el modelo como nombre propio y deja las versiones cortas en mayúsculas', () => {
    assert.equal(vehicleModel('AMAROK 2.0 TDI 4X2 HIGHLINE'), 'Amarok 2.0 TDI 4X2 Highline')
    assert.equal(vehicleModel('GOL 1.6 5 P TREND'), 'Gol 1.6 5 P Trend')
    assert.equal(vehicleModel('Hilux SRV'), 'Hilux SRV')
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
  it('en un texto largo en mayúsculas, conserva los renglones', () => {
    assert.equal(sentenceCaseByLine('CHOQUE EN RUTA 7.\nTERCERO SE DIO A LA FUGA'), 'Choque en ruta 7.\nTercero se dio a la fuga')
    assert.equal(sentenceCaseByLine('Choque.\nSIN TERCEROS'), 'Choque.\nSIN TERCEROS')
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
