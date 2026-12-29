import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { TaskAssignment } from '@del-campo/api'

import { GRUPOS_DE_ASIGNACIONES, filtrarAsignaciones, leerGrupo } from './grupos-de-asignaciones.ts'

const asignacion = (cambios: Partial<TaskAssignment>) =>
  ({ description: '', originTitle: '', partyName: null, assignedName: null, requestedByName: null, status: 'PENDIENTE', assignedToMe: true, ...cambios }) as TaskAssignment

test('cada asignación cae en un solo grupo', () => {
  const grupos = (a: TaskAssignment) => Object.entries(GRUPOS_DE_ASIGNACIONES).filter(([, g]) => g.entra(a)).map(([clave]) => clave)
  assert.deepEqual(grupos(asignacion({})), ['mias'])
  assert.deepEqual(grupos(asignacion({ assignedToMe: false })), ['pedidas'])
  assert.deepEqual(grupos(asignacion({ status: 'HECHA' })), ['listas'])
  assert.equal(leerGrupo('otra'), 'mias')
})

test('busca en la asignación, su tarea, su cliente y las personas', () => {
  const lista = [asignacion({ description: 'Confirmar', assignedName: 'Lucía' }), asignacion({ originTitle: 'Visita', partyName: 'Olivares' })]
  assert.equal(filtrarAsignaciones(lista, 'lucia').length, 1)
  assert.equal(filtrarAsignaciones(lista, 'VISITA').length, 1)
  assert.equal(filtrarAsignaciones(lista, '').length, 2)
})
