import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { TaskSummary } from '@del-campo/api'

import { agruparPorMesDeCierre, diaDeCierre, enlaceDeTareas, filtrarTareas, leerFiltros } from './filtros.ts'
import { SEGMENTOS } from './senales.ts'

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
  lastNote: null,
  agentName: null,
  ...cambios,
})

const HOY = '2026-12-05'
const ids = (lista: readonly TaskSummary[]): string[] => lista.map((t) => t.id)

describe('filtros de tareas', () => {
  it('lee sólo valores conocidos de la dirección', () => {
    assert.deepEqual(leerFiltros({ q: '  flota ', ver: 'hoy', resp: '' }), { q: 'flota', resp: null, ver: 'hoy' })
    assert.equal(leerFiltros({ ver: 'cualquiera' }).ver, null)
    assert.equal(leerFiltros({ ver: 'toString' }).ver, null)
  })

  it('busca en título y cliente sin importar mayúsculas ni tildes, y por responsable', () => {
    const lista = [tarea({ id: 'a', assignedUserId: 'u1' }), tarea({ id: 'b', title: 'Siniestro', partyName: 'Gestión Médica' })]
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ q: 'gestion' }))), ['b'])
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ q: 'FLOTA' }))), ['a'])
    assert.deepEqual(ids(filtrarTareas(lista, leerFiltros({ resp: 'u1' }))), ['a'])
  })

  it('cuenta para hoy también las vencidas', () => {
    const para = (dueDate: string | null) => SEGMENTOS.hoy.entra(tarea({ dueDate }), HOY)
    assert.deepEqual([para('2026-12-01'), para(HOY), para('2026-12-06'), para(null)], [true, true, false, false])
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

