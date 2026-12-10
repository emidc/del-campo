import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { fechaCorta, mailDePolizaRenovada, saludoDe } from './plantillas.ts'

describe('textos para el cliente', () => {
  it('saluda a una persona por su nombre de pila y a una empresa sin mayúsculas sostenidas', () => {
    assert.equal(saludoDe('VICTORIA EUGENIA', 'Victoria Eugenia Gonzalez Villanueva'), 'Victoria')
    assert.equal(saludoDe(null, 'GRUPO COMUNICARTE SRL'), 'Grupo Comunicarte SRL')
    assert.equal(saludoDe(null, 'Bodega Sintética SA'), 'Bodega Sintética SA')
    assert.equal(saludoDe(null, 'TRANSPORTE DEL SUR S.R.L.'), 'Transporte del Sur S.R.L.')
    assert.equal(saludoDe(null, 'BODEGA DE LA SIERRA SA'), 'Bodega de la Sierra SA')
    assert.equal(saludoDe(null, null), '')
    assert.equal(fechaCorta('2026-12-01'), '01/12/2026')
  })

  it('arma el mail de la póliza renovada sin el premio', () => {
    const mail = mailDePolizaRenovada({
      saludo: 'Ana',
      riesgo: 'Combinado familiar',
      compania: 'La Segunda',
      numero: '41083248',
      inicio: '2026-12-01',
      fin: '2027-12-01',
      formaDePago: 'Débito',
      enlace: 'https://drive.google.com/file/d/abc/view',
      firma: 'Victoria González',
    })
    assert.equal(mail.asunto, 'Tu póliza renovada: La Segunda n.º 41083248')
    assert.match(mail.cuerpo, /^Hola, Ana:\n/)
    assert.match(mail.cuerpo, /tu póliza de combinado familiar con La Segunda\./)
    assert.match(mail.cuerpo, /• Vigencia: del 01\/12\/2026 al 01\/12\/2027\n• Forma de pago: Débito\n/)
    assert.match(mail.cuerpo, /\nhttps:\/\/drive\.google\.com\/file\/d\/abc\/view\n/)
    assert.match(mail.cuerpo, /Saludos,\nVictoria González\nDel Campo Broker$/)
    assert.doesNotMatch(mail.cuerpo, /premio/i)
  })
})
