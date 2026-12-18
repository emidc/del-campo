import assert from 'node:assert/strict'
import { test } from 'node:test'

import { coincide, diasQuieta, masBaratas, ordenDeGestiones, urgenciaDe, vencimientoDe } from './senales.ts'

const HOY = '2026-12-18'
const abierta = { status: 'EN_CURSO' as const, dueDate: null, updatedAt: '2026-12-17 10:00:00+00' }

test('el vencimiento dice cuánto hace que venció o cuánto falta, en palabras cortas', () => {
  const vence = (dueDate: string) => vencimientoDe({ ...abierta, dueDate }, HOY)
  assert.deepEqual(vence('2026-12-13'), { tipo: 'VENCIDA', texto: 'Vencida hace 5 d' })
  assert.deepEqual(vence('2026-12-17'), { tipo: 'VENCIDA', texto: 'Venció ayer' })
  assert.deepEqual(vence('2026-12-18'), { tipo: 'POR_VENCER', texto: 'Vence hoy' })
  assert.deepEqual(vence('2026-12-19'), { tipo: 'POR_VENCER', texto: 'Vence mañana' })
  assert.deepEqual(vence('2026-12-21'), { tipo: 'POR_VENCER', texto: 'Vence en 3 días' })
  assert.deepEqual(vence('2026-12-28'), { tipo: 'EN_FECHA', texto: 'Vence 28/12' })
  assert.deepEqual(vence('2027-01-07'), { tipo: 'EN_FECHA', texto: 'Vence 07/01/2027' })
})

test('una gestión sin fecha o cerrada no tiene vencimiento que mostrar', () => {
  assert.equal(vencimientoDe(abierta, HOY), null)
  assert.equal(vencimientoDe({ ...abierta, dueDate: '2026-12-01', status: 'CERRADA' }, HOY), null)
})

test('una gestión abierta queda «quieta» desde los 7 días sin movimiento', () => {
  assert.equal(diasQuieta({ ...abierta, updatedAt: '2026-12-12 23:00:00+00' }, HOY), null)
  assert.equal(diasQuieta({ ...abierta, updatedAt: '2026-12-11 09:00:00+00' }, HOY), 7)
  assert.equal(diasQuieta({ ...abierta, updatedAt: '2026-11-01 09:00:00+00', status: 'CERRADA' }, HOY), null)
})

test('la urgencia prioriza el vencimiento sobre la quietud', () => {
  const vieja = '2026-11-01 09:00:00+00'
  assert.equal(urgenciaDe({ ...abierta, dueDate: '2026-12-10', updatedAt: vieja }, HOY), 'VENCIDO')
  assert.equal(urgenciaDe({ ...abierta, dueDate: '2026-12-18', updatedAt: vieja }, HOY), 'POR_VENCER')
  assert.equal(urgenciaDe({ ...abierta, dueDate: '2027-01-30', updatedAt: vieja }, HOY), 'QUIETO')
  assert.equal(urgenciaDe(abierta, HOY), null)
})

test('la lista va por vencimiento y deja al final las que no tienen fecha, las más quietas primero', () => {
  const g = (id: string, dueDate: string | null, updatedAt: string) => ({ id, dueDate, updatedAt })
  const orden = ordenDeGestiones([
    g('sin-fecha-reciente', null, '2026-12-17'),
    g('vence-pronto', '2026-12-20', '2026-12-17'),
    g('vencida', '2026-12-10', '2026-12-17'),
    g('sin-fecha-quieta', null, '2026-11-20'),
    g('vence-lejos', '2027-01-10', '2026-12-01'),
  ]).map((x) => x.id)
  assert.deepEqual(orden, ['vencida', 'vence-pronto', 'vence-lejos', 'sin-fecha-quieta', 'sin-fecha-reciente'])
})

test('la búsqueda mira el nombre, el cliente y la póliza, sin mayúsculas ni tildes', () => {
  const g = { title: 'Alta de camión', partyName: 'Bodega Los Álamos SA', policyNumber: 'FLO-7781' }
  assert.equal(coincide(g, ''), true)
  assert.equal(coincide(g, 'camion'), true)
  assert.equal(coincide(g, 'alamos'), true)
  assert.equal(coincide(g, 'flo-77'), true)
  assert.equal(coincide(g, 'siniestro'), false)
  assert.equal(coincide({ ...g, partyName: null, policyNumber: null }, 'alamos'), false)
})

test('la más barata se compara dentro de la misma moneda y con al menos dos cotizaciones', () => {
  const o = (id: string, status: 'PEDIDA' | 'COTIZADA' | 'DECLINADA' | 'ELEGIDA', premium: string | null, currency: 'ARS' | 'USD' = 'ARS') => ({
    id,
    status,
    premium,
    currency,
  })
  assert.deepEqual([...masBaratas([o('alfa', 'COTIZADA', '845000.00'), o('beta', 'ELEGIDA', '912300.50'), o('gama', 'PEDIDA', null)])], ['alfa'])
  assert.deepEqual([...masBaratas([o('alfa', 'COTIZADA', '845000.00'), o('delta', 'COTIZADA', '900.00', 'USD')])], [])
  assert.deepEqual([...masBaratas([o('alfa', 'COTIZADA', '100.00'), o('beta', 'COTIZADA', '100.00'), o('gama', 'DECLINADA', null)])], ['alfa', 'beta'])
})
