import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { RiskItem } from '@del-campo/db'

import { paraLaEmpresa } from './portal.ts'

const item = (list: RiskItem['list'], fields: Record<string, string>, extra: Partial<RiskItem> = {}): RiskItem => ({
  id: `${list}-${String(Object.keys(fields).length)}`,
  list,
  code: 'X1',
  fields,
  score: null,
  retired: false,
  createdAt: '2026-12-01T10:00:00Z',
  createdByName: 'Manu',
  updatedAt: '2026-12-01T10:00:00Z',
  updatedByName: 'Manu',
  updatedByAgent: 'riesgos@1.0',
  statusSince: null,
  versions: 1,
  comments: [{ id: 'c1', body: 'Hola', authorName: 'Manu', agent: 'riesgos@1.0', createdAt: '2026-12-01T10:00:00Z', forClient: true, fromClient: false }],
  ...extra,
})

describe('lo que la empresa ve en su portal', () => {
  it('deja sólo las tres listas, los vigentes y las columnas del portal', () => {
    const visibles = paraLaEmpresa([
      item('RIESGO', { riesgo: 'Incendio', fuentes: 'Visita interna', que_relevar: 'Hidrantes' }),
      item('FUENTE', { fuente: 'Notas' }),
      item('RETENCION', { retencion: 'Deducible' }),
      item('TRANSFERENCIA', { cobertura: 'Incendio', que_confirmar: 'Con la compañía' }, { retired: true }),
    ])
    assert.equal(visibles.length, 1)
    const [riesgo] = visibles
    assert.ok(riesgo)
    assert.deepEqual(riesgo.fields, { riesgo: 'Incendio' })
  })

  it('oculta las acciones marcadas «No» para el cliente y las firmas de agente', () => {
    const visibles = paraLaEmpresa([
      item('ACCION', { accion: 'Hidrantes', vista_cliente: 'Sí' }),
      item('ACCION', { accion: 'Negociar con la compañía', vista_cliente: 'No', estado: 'Pendiente' }),
    ])
    assert.deepEqual(visibles.map((i) => i.fields.accion), ['Hidrantes'])
    const [hidrantes] = visibles
    assert.ok(hidrantes)
    assert.equal(hidrantes.updatedByAgent, null)
    assert.equal(hidrantes.comments[0]?.agent, null)
  })
})
