import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { fechaCorta, importeEnTexto, mailDeRecordatorioDePago, mailDePolizaRenovada, saludoDe } from './plantillas.ts'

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

  it('escribe el importe como en Argentina, con su moneda', () => {
    assert.equal(importeEnTexto('60022', 'ARS'), '$ 60.022,00')
    assert.equal(importeEnTexto('49508.03', null), '$ 49.508,03')
    assert.equal(importeEnTexto('1200.5', 'USD'), 'US$ 1.200,50')
    assert.equal(importeEnTexto(null, 'ARS'), null)
    assert.equal(importeEnTexto('', 'ARS'), null)
  })

  it('arma el recordatorio de pago con el texto del equipo', () => {
    const datos = {
      saludo: 'Edgar',
      riesgo: 'Automotores',
      compania: 'Victoria Seguros',
      numero: '3050312',
      cuota: 1,
      total: 3,
      vencimiento: '2026-11-25',
      importe: '$ 60.022,00',
      vencida: false,
      firma: 'Victoria González',
    }
    const mail = mailDeRecordatorioDePago(datos)
    assert.equal(mail.asunto, 'Recordatorio de pago: cuota 1 de tu póliza n.º 3050312')
    assert.equal(
      mail.cuerpo,
      [
        'Hola, Edgar:',
        '',
        'Te escribo para dejarte el detalle de la próxima cuota de tu seguro de Automotores (póliza 3050312 - Victoria Seguros):',
        '',
        '• Cuota: 1 de 3',
        '• Vencimiento: 25/11/2026',
        '• Importe: $ 60.022,00',
        '',
        'Una vez realizado el pago, por favor respondé este correo con el comprobante para que podamos aplicarlo a tu póliza.',
        '',
        'Quedo a disposición por cualquier consulta.',
        '',
        'Saludos,',
        'Victoria González',
        'Del Campo Broker',
      ].join('\n'),
    )
    const vencida = mailDeRecordatorioDePago({ ...datos, vencida: true, importe: null, riesgo: null })
    assert.match(vencida.cuerpo, /el detalle de la cuota pendiente de tu seguro \(póliza 3050312/)
    assert.doesNotMatch(vencida.cuerpo, /Importe/)
  })
})
