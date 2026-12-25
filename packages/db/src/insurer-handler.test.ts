import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { cleanInsurerHandler, mergeHandlerSuggestions, nameFromAddress, splitContact } from './insurer-handler.ts'

describe('datos de un gestor', () => {
  it('limpia el nombre, deja el mail en minúsculas y vacíos el teléfono y el mail que no vinieron', () => {
    assert.deepEqual(cleanInsurerHandler({ name: '  Laura   Sintética ', phone: ' ', email: ' Laura.S@Aseguradora.com.ar ' }), {
      kind: 'ok',
      data: { name: 'Laura Sintética', phone: null, email: 'laura.s@aseguradora.com.ar' },
    })
    assert.deepEqual(cleanInsurerHandler({ name: 'Pablo', phone: '+54 9 261 555-1234 int. 12', email: '' }), {
      kind: 'ok',
      data: { name: 'Pablo', phone: '+54 9 261 555-1234 int. 12', email: null },
    })
  })

  it('dice qué falta', () => {
    assert.deepEqual(cleanInsurerHandler({ name: ' ', phone: '', email: '' }), { kind: 'invalid', problem: 'nombre' })
    assert.deepEqual(cleanInsurerHandler({ name: 'Ana', phone: 'llamar', email: '' }), { kind: 'invalid', problem: 'telefono' })
    assert.deepEqual(cleanInsurerHandler({ name: 'Ana', phone: '1234', email: '' }), { kind: 'invalid', problem: 'telefono' })
    assert.deepEqual(cleanInsurerHandler({ name: 'Ana', phone: '', email: 'ana@' }), { kind: 'invalid', problem: 'mail' })
  })
})

describe('contacto escrito a mano', () => {
  it('separa mails y teléfonos', () => {
    assert.deepEqual(splitContact('261 555-1234 · Ana@Sintetica.com.ar'), { emails: ['ana@sintetica.com.ar'], phones: ['261 555-1234'] })
    assert.deepEqual(splitContact(null), { emails: [], phones: [] })
    assert.deepEqual(splitContact('ver con Pilar'), { emails: [], phones: [] })
  })

  it('arma un nombre con la dirección', () => {
    assert.equal(nameFromAddress('juan.perez@sintetica.com.ar'), 'Juan Perez')
    assert.equal(nameFromAddress('siniestros@sintetica.com.ar'), 'Siniestros')
  })
})

describe('sugerencias de gestores', () => {
  const en = (dia: number) => new Date(Date.UTC(2026, 11, dia))

  it('junta a la misma persona por mail y por nombre, y cuenta sus siniestros', () => {
    const sugeridos = mergeHandlerSuggestions(
      'Aseguradora Sintética',
      [
        { name: 'Laura Gómez', contact: '261 555-1234', emails: [], phones: [], caseId: 'c1', at: en(1) },
        { name: 'laura gomez', contact: null, emails: [], phones: [], caseId: 'c2', at: en(2) },
        { name: 'Pablo Ruiz', contact: null, emails: [], phones: [], caseId: 'c3', at: en(3) },
      ],
      [
        { email: 'LGomez@sintetica.com.ar', name: 'Laura Gómez', caseIds: ['c2', 'c4'], lastAt: en(10) },
        { email: 'siniestros@sintetica.com.ar', name: null, caseIds: ['c5'], lastAt: en(5) },
      ],
      [],
    )
    assert.deepEqual(
      sugeridos.map((s) => [s.name, s.phone, s.email, s.claims, s.fromClaimContacts, s.fromEmails]),
      [
        ['Laura Gómez', '261 555-1234', 'lgomez@sintetica.com.ar', 3, true, true],
        ['Siniestros', null, 'siniestros@sintetica.com.ar', 1, false, true],
        ['Pablo Ruiz', null, null, 1, true, false],
      ],
    )
    assert.deepEqual(sugeridos[0]?.lastSeen, en(10))
  })

  it('deja afuera a los ya cargados y al interlocutor que es sólo la compañía', () => {
    const sugeridos = mergeHandlerSuggestions(
      'Aseguradora Sintética',
      [
        { name: 'Aseguradora  Sintetica', contact: null, emails: [], phones: [], caseId: 'c1', at: en(1) },
        { name: 'Aseguradora Sintética', contact: 'denuncias@sintetica.com.ar', emails: [], phones: [], caseId: 'c1', at: en(1) },
        { name: 'Pablo Ruiz', contact: null, emails: [], phones: [], caseId: 'c3', at: en(3) },
      ],
      [{ email: 'ana@sintetica.com.ar', name: 'Ana', caseIds: ['c2'], lastAt: en(2) }],
      [
        { name: 'PABLO RUIZ', email: null },
        { name: 'Ana Otra', email: 'ana@sintetica.com.ar' },
      ],
    )
    assert.deepEqual(
      sugeridos.map((s) => [s.name, s.email]),
      [['Aseguradora Sintética', 'denuncias@sintetica.com.ar']],
    )
  })
})
