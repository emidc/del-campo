import assert from 'node:assert/strict'
import { test } from 'node:test'

import { claveDeProveedor, fechaYHoraDeZoho, montoDeZoho, planDeSiniestro, tipoDeZoho } from './siniestros-zoho.ts'

const fila = (extra: Record<string, string>): Record<string, string> => ({
  'ID de registro': 'zcrm_1',
  Estado: 'Cierre',
  'Hora de creación': '2024-03-01 10:00:00',
  'Hora de modificación': '2024-05-02 11:30:00',
  'Fecha y hora': '2024-02-28 18:45:00',
  'Tipo de evento': 'Choque',
  Moneda: 'ARS',
  'Verificación de contacto': 'false',
  'Verificar cobertura financiera': 'false',
  'Informe compañia': 'false',
  'Informe a compañia realizado': 'false',
  'Informe a asegurado realizado': 'false',
  'Asegurado envio documentacion a liquidador': 'false',
  'Liquidación realizada': 'false',
  'Indemnizacion transferida por la compañia': 'false',
  'Cliente recibio trnasferencia de indemnizacion': 'false',
  ...extra,
})

test('el tipo de evento de Zoho se normaliza; uno desconocido es Otros y vacío es sin tipo', () => {
  assert.equal(tipoDeZoho('Choque'), 'CHOQUE')
  assert.equal(tipoDeZoho(' responsabilidad Civil '), 'RESPONSABILIDAD_CIVIL')
  assert.equal(tipoDeZoho('Accidentes Personales'), 'ACCIDENTES_PERSONALES')
  assert.equal(tipoDeZoho('Incendio1'), 'INCENDIO')
  assert.equal(tipoDeZoho('Granizo Automotor'), 'GRANIZO')
  assert.equal(tipoDeZoho('Inundación'), 'OTROS')
  assert.equal(tipoDeZoho(''), null)
})

test('fecha y hora del evento: la hora 00:00 es «sin hora»; lo ilegible queda vacío', () => {
  assert.deepEqual(fechaYHoraDeZoho('2018-01-08 14:30:00'), { fecha: '2018-01-08', hora: '14:30' })
  assert.deepEqual(fechaYHoraDeZoho('2018-01-08 00:00:00'), { fecha: '2018-01-08', hora: null })
  assert.deepEqual(fechaYHoraDeZoho('08/01/2018'), { fecha: null, hora: null })
})

test('montos: cero, vacío o ilegible no se cargan', () => {
  assert.equal(montoDeZoho('45000'), '45000.00')
  assert.equal(montoDeZoho('41867.5'), '41867.50')
  assert.equal(montoDeZoho('0'), null)
  assert.equal(montoDeZoho(''), null)
  assert.equal(montoDeZoho('12,5'), null)
})

test('un siniestro en Cierre entra cerrado, con los tildes de Zoho como requisitos cumplidos', () => {
  const p = planDeSiniestro(
    fila({
      'Verificación de contacto': 'true',
      'Liquidación realizada': 'true',
      'Número de siniestro': '91066395',
      'Estudio Liquidador': 'Estudio Sintético',
      'Email Liquidador': 'liq@sintetico.test',
      'Tel Liquidador': '4232377',
      'Siniestro Propietario': 'Del Campo Administración',
      Etiqueta: 'EN GESTION JUDICIAL',
      'Monto liquidacion': '16900',
    }),
  )
  assert.ok(p)
  assert.equal(p.cerrado, true)
  assert.equal(p.etapa, 'CIERRE')
  assert.equal(p.creado, '2024-03-01T10:00:00-03:00')
  assert.deepEqual([p.fecha, p.hora, p.tipo, p.liquidado], ['2024-02-28', '18:45', 'CHOQUE', '16900.00'])
  // El número de siniestro de la compañía alcanza para dar por presentada la denuncia.
  assert.deepEqual(p.cumplidos, [
    'Contacto del asegurado verificado',
    'Denuncia presentada a la compañía',
    'Liquidación o rechazo de la compañía',
  ])
  assert.deepEqual(p.liquidador, { nombre: 'Estudio Sintético', contacto: 'liq@sintetico.test · 4232377' })
  assert.equal(
    p.nota,
    'Importado del módulo Siniestros de Zoho.\nResponsable en Zoho: Del Campo Administración.\nEtiqueta en Zoho: EN GESTION JUDICIAL.',
  )
})

test('Apertura entra en Denuncia; Seguimiento, en la etapa más avanzada con un tilde y como mínimo Documentación', () => {
  assert.equal(planDeSiniestro(fila({ Estado: 'Apertura' }))?.etapa, 'DENUNCIA')
  assert.equal(planDeSiniestro(fila({ Estado: 'Seguimiento', 'Informe a asegurado realizado': 'true' }))?.etapa, 'DOCUMENTACION')
  assert.equal(planDeSiniestro(fila({ Estado: 'Seguimiento' }))?.etapa, 'DOCUMENTACION')
  assert.equal(planDeSiniestro(fila({ Estado: 'Seguimiento', 'Liquidación realizada': 'true' }))?.etapa, 'LIQUIDACION')
  assert.equal(planDeSiniestro(fila({ Estado: 'Seguimiento', 'Indemnizacion transferida por la compañia': 'true' }))?.etapa, 'PAGO')
  assert.equal(planDeSiniestro(fila({ Estado: 'Seguimiento' }))?.cerrado, false)
})

test('un estado con el nombre de una etapa entra en esa etapa, abierto', () => {
  const plan = planDeSiniestro(fila({ Estado: 'Liquidacion' }))
  assert.deepEqual([plan?.etapa, plan?.cerrado, plan?.estadoDesconocido], ['LIQUIDACION', false, null])
  assert.equal(planDeSiniestro(fila({ Estado: 'Inspección' }))?.etapa, 'INSPECCION')
  assert.equal(planDeSiniestro(fila({ Estado: 'Pendiente' }))?.estadoDesconocido, 'Pendiente')
})

test('una fila sin «ID de registro» no se importa', () => {
  assert.equal(planDeSiniestro(fila({ 'ID de registro': ' ' })), null)
})

test('un proveedor escrito de varias formas da la misma clave', () => {
  assert.equal(claveDeProveedor('Estudio RVL S.R.L.'), 'rvl')
  assert.equal(claveDeProveedor('rvl'), 'rvl')
  assert.equal(claveDeProveedor('Scan Loss S.R.L'), claveDeProveedor('SCAN LOSS'))
  assert.equal(claveDeProveedor('Estudio Santa Marina'), claveDeProveedor('estudio santamarina'))
  assert.equal(claveDeProveedor('Lican SA (Mendoza)'), 'lican')
  assert.equal(claveDeProveedor('La Mercantil Andina'), claveDeProveedor('MERCANTIL ANDINA'))
  assert.equal(claveDeProveedor('-'), '')
})
