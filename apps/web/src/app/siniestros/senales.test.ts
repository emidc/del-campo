import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  diasSinNovedades,
  esperaDe,
  novedadesParaElCliente,
  ordenDeJuicios,
  ordenDelTablero,
  plazoDeLaCompania,
  senalDeTarjeta,
  urgenciaDe,
} from './senales.ts'

const base = {
  stage: 'LIQUIDACION' as const,
  status: 'EN_CURSO' as const,
  documentationCompleteAt: '2026-11-01',
  insurerResponded: false,
  litigation: null,
  firstPending: null,
  stageTotal: 2,
  stageDone: 2,
  lastActivityAt: '2026-12-10 10:00:00+00',
}

test('el plazo de la compañía corre 30 días desde la documentación completa, sólo en Inspección y Liquidación', () => {
  assert.deepEqual(plazoDeLaCompania(base, '2026-11-28'), { vence: '2026-12-01', faltan: 3 })
  assert.deepEqual(plazoDeLaCompania(base, '2026-12-05'), { vence: '2026-12-01', faltan: -4 })
  assert.equal(plazoDeLaCompania({ ...base, stage: 'DOCUMENTACION' }, '2026-12-05'), null)
  assert.equal(plazoDeLaCompania({ ...base, status: 'CERRADA' }, '2026-12-05'), null)
  assert.equal(plazoDeLaCompania({ ...base, documentationCompleteAt: null }, '2026-12-05'), null)
  // Cuando la compañía liquidó o rechazó, el plazo deja de correr aunque el asegurado no haya aceptado.
  assert.equal(plazoDeLaCompania({ ...base, insurerResponded: true }, '2026-12-05'), null)
  assert.equal(senalDeTarjeta({ ...base, insurerResponded: true }, '2026-12-05').tipo, 'LISTO')
})

test('una sola señal por tarjeta: plazo vencido, después qué falta, después listo para avanzar', () => {
  assert.deepEqual(senalDeTarjeta(base, '2026-12-05'), { tipo: 'PLAZO_VENCIDO', texto: 'Venció el plazo de la compañía hace 4 días' })
  assert.deepEqual(senalDeTarjeta({ ...base, firstPending: 'Liquidación aceptada por el asegurado', stageDone: 0 }, '2026-11-20'), {
    tipo: 'FALTA',
    texto: 'Falta: Liquidación aceptada por el asegurado y 1 más',
  })
  assert.deepEqual(senalDeTarjeta(base, '2026-11-20'), { tipo: 'LISTO', texto: 'Listo para avanzar a Pago' })
  assert.deepEqual(senalDeTarjeta({ ...base, stage: 'PAGO' }, '2026-11-20'), { tipo: 'LISTO', texto: 'Listo para cerrar' })
})

test('sin novedades desde los 14 días, y nunca en un cerrado', () => {
  assert.equal(diasSinNovedades(base, '2026-12-23'), null)
  assert.equal(diasSinNovedades(base, '2026-12-24'), 14)
  assert.equal(diasSinNovedades({ ...base, status: 'CERRADA' }, '2027-02-01'), null)
})

test('en cada columna van primero los de plazo vencido y después los más quietos', () => {
  const lista = [
    { ...base, id: 'reciente', documentationCompleteAt: null, lastActivityAt: '2026-12-14 10:00:00+00' },
    { ...base, id: 'quieto', documentationCompleteAt: null, lastActivityAt: '2026-11-01 10:00:00+00' },
    { ...base, id: 'vencido', lastActivityAt: '2026-12-15 09:00:00+00' },
  ]
  assert.deepEqual(ordenDelTablero(lista, '2026-12-15').map((s) => s.id), ['vencido', 'quieto', 'reciente'])
})

test('en juicio manda la próxima fecha: ni requisitos, ni plazo, ni días quieto', () => {
  const con = (nextDate: string | null) => ({ ...base, documentationCompleteAt: null, litigation: { since: '2026-10-01', lawyer: null, fileNumber: null, nextDate } })
  assert.deepEqual(senalDeTarjeta(con('2027-02-10'), '2026-12-24'), { tipo: 'JUICIO', texto: 'Próxima fecha: 10/02/2027' })
  assert.deepEqual(senalDeTarjeta(con('2026-12-20'), '2026-12-24'), { tipo: 'JUICIO', texto: 'Pasó la fecha del 20/12/2026: cargá la próxima' })
  assert.deepEqual(senalDeTarjeta(con(null), '2026-12-24'), { tipo: 'JUICIO', texto: 'Sin próxima fecha cargada' })
  assert.equal(urgenciaDe(con('2027-02-10'), '2027-02-01'), null)
  assert.equal(urgenciaDe(con('2027-02-10'), '2027-02-05'), 'POR_VENCER')
  assert.equal(urgenciaDe(con('2026-12-20'), '2026-12-24'), 'POR_VENCER')
  assert.equal(urgenciaDe(con(null), '2027-06-01'), null)
  assert.deepEqual(ordenDeJuicios([con(null), con('2027-03-01'), con('2027-01-10')]).map((s) => s.litigation.nextDate), ['2027-01-10', '2027-03-01', null])
})

test('quién tiene que mover: Abierta y En curso son «nos toca»', () => {
  assert.equal(esperaDe('ABIERTA'), 'NOS_TOCA')
  assert.equal(esperaDe('EN_CURSO'), 'NOS_TOCA')
  assert.equal(esperaDe('ESPERANDO_COMPANIA'), 'COMPANIA')
  assert.equal(esperaDe('ESPERANDO_CLIENTE'), 'CLIENTE')
})

test('las novedades para el cliente dicen etapa y qué se espera', () => {
  assert.equal(
    novedadesParaElCliente({ nombre: 'Carla', insurerName: 'La Compañía', claimNumber: '123', etapa: 'Liquidación', espera: 'COMPANIA' }),
    'Hola Carla, te cuento cómo va tu siniestro n.º 123 de La Compañía: está en la etapa de Liquidación. Estamos esperando la respuesta de la compañía. Cualquier cosa, escribinos.',
  )
  assert.equal(
    novedadesParaElCliente({ nombre: null, insurerName: null, claimNumber: null, etapa: 'Documentación', espera: 'CLIENTE' }),
    'Hola, te cuento cómo va tu siniestro: está en la etapa de Documentación. Para seguir, necesitamos lo que te pedimos. Cualquier cosa, escribinos.',
  )
})

test('la urgencia de una tarjeta: plazo vencido, por vencer o quieto', async () => {
  const { urgenciaDe } = await import('./senales.ts')
  assert.equal(urgenciaDe(base, '2026-12-05'), 'VENCIDO')
  assert.equal(urgenciaDe(base, '2026-11-26'), 'POR_VENCER')
  assert.equal(urgenciaDe({ ...base, stage: 'DOCUMENTACION' }, '2026-12-30'), 'QUIETO')
  assert.equal(urgenciaDe({ ...base, stage: 'DOCUMENTACION' }, '2026-12-12'), null)
})

test('cuándo fue, corto: hoy, ayer, sin año en el mismo año', async () => {
  const { cuandoFue } = await import('./senales.ts')
  assert.equal(cuandoFue('2026-12-16 19:47:00', '2026-12-16'), 'hoy 19:47')
  assert.equal(cuandoFue('2026-12-15 08:05:00', '2026-12-16'), 'ayer 08:05')
  assert.equal(cuandoFue('2026-11-02 10:00:00', '2026-12-16'), '02/11 10:00')
  assert.equal(cuandoFue('2025-11-02 10:00:00', '2026-12-16'), '02/11/2025 10:00')
})

test('un teléfono argentino como número de WhatsApp', async () => {
  const { numeroDeWhatsapp } = await import('./senales.ts')
  assert.equal(numeroDeWhatsapp('261 555 0101'), '5492615550101')
  assert.equal(numeroDeWhatsapp('+54 9 261 555-0101'), '5492615550101')
  assert.equal(numeroDeWhatsapp('0261 155550101'), null)
  assert.equal(numeroDeWhatsapp('4250101'), null)
})
