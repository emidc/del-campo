import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { TaskSummary } from '@del-campo/api'

import { agruparPorMesDeCierre, diaDeCierre, enlaceDeTareas, filtrarTareas, hayFiltros, leerFiltros } from './filtros.ts'

const tarea = (cambios: Partial<TaskSummary>): TaskSummary => ({
  id: 't',
  title: 'Renovar flota',
  status: 'PENDIENTE',
  partyId: 'p',
  partyName: 'Transportes Andinos',
  policyId: null,
  policyNumber: null,
  serviceCaseId: null,
  serviceCaseTitle: null,
  assignedEmail: null,
  assignedUserId: null,
  assignedName: null,
  assignedToMe: false,
  dueDate: null,
  priority: null,
  followUp: null,
  weekly: false,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  doneAt: null,
  myPendingActions: null,
  ...cambios,
})

const HOY = '2026-12-05'
const ids = (lista: readonly TaskSummary[]): string[] => lista.map((t) => t.id)

describe('filtros de tareas', () => {
  it('lee sólo valores conocidos de la dirección', () => {
    const f = leerFiltros({ q: '  flota ', prio: 'URGENTE', vence: 'vencidas', est: 'HECHA', resp: '' })
    assert.deepEqual(f, { q: 'flota', resp: null, prio: null, vence: 'vencidas', est: 'HECHA' })
    assert.equal(hayFiltros(leerFiltros({ semana: '1' })), false)
    assert.equal(hayFiltros(f), true)
  })

  it('busca en título y cliente sin importar mayúsculas ni tildes', () => {
    const lista = [tarea({ id: 'a' }), tarea({ id: 'b', title: 'Siniestro', partyName: 'Gestión Médica' })]
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ q: 'gestion' }), HOY)), ['b'])
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ q: 'FLOTA' }), HOY)), ['a'])
  })

  it('filtra por responsable, prioridad y estado', () => {
    const lista = [
      tarea({ id: 'a', assignedUserId: 'u1', priority: 'ALTA' }),
      tarea({ id: 'b', status: 'TRABADA' }),
    ]
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ resp: 'u1' }), HOY)), ['a'])
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ resp: 'nadie' }), HOY)), ['b'])
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ prio: 'sin' }), HOY)), ['b'])
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ est: 'TRABADA' }), HOY)), ['b'])
  })

  it('filtra por vencimiento: vencidas sin las hechas, próximos 7 días y sin fecha', () => {
    const lista = [
      tarea({ id: 'vencida', dueDate: '2026-12-01' }),
      tarea({ id: 'hecha', dueDate: '2026-12-01', status: 'HECHA' }),
      tarea({ id: 'proxima', dueDate: '2026-12-12' }),
      tarea({ id: 'lejana', dueDate: '2026-12-20' }),
      tarea({ id: 'sin' }),
    ]
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ vence: 'vencidas' }), HOY)), ['vencida'])
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ vence: 'semana' }), HOY)), ['proxima'])
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ vence: 'sin' }), HOY)), ['sin'])
  })

  it('arma enlaces que conservan los demás parámetros', () => {
    const params = { semana: '1', q: 'flota', tarea: 'x' }
    assert.equal(enlaceDeTareas(params, { tarea: null }), '/tareas?semana=1&q=flota')
    assert.equal(enlaceDeTareas(params, { tarea: 'y' }), '/tareas?semana=1&q=flota&tarea=y')
    assert.equal(enlaceDeTareas({}, {}), '/tareas')
  })

  it('agrupa las hechas por el mes en que se cerraron, en hora de Mendoza', () => {
    const meses = agruparPorMesDeCierre([
      tarea({ id: 'a', status: 'HECHA', doneAt: '2026-12-13 21:56:06.62+00' }),
      tarea({ id: 'b', status: 'HECHA', doneAt: '2026-12-01 02:00:00+00' }),
      tarea({ id: 'c', status: 'HECHA', doneAt: '2026-11-20 10:00:00+00' }),
    ])
    assert.deepEqual(
      meses.map((m) => [m.clave, m.etiqueta, ids(m.tareas)]),
      [
        ['2026-12', 'Diciembre de 2026', ['a']],
        // Las 02:00 UTC del 1 de diciembre son las 23:00 del 30 de noviembre en Mendoza.
        ['2026-11', 'Noviembre de 2026', ['b', 'c']],
      ],
    )
    assert.equal(diaDeCierre('2026-12-01 02:00:00+00'), '30/11/2026')
  })
})

