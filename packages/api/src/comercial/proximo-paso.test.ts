import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { Opportunity } from '@del-campo/db'
import { COMMERCIAL_REQUIREMENTS as R, commercialRequirementsFor } from '@del-campo/db'

import {
  PLANTILLAS_COMERCIALES,
  antesDelVencimiento,
  mailComercial,
  nombreParaSaludar,
  pasoSugerido,
  proximoContactoTras,
  proximoPasoComercial,
  tareasSugeridas,
  whatsappComercial,
} from './proximo-paso.ts'

const HOY = '2026-12-28'

/** Una oportunidad inventada con los requisitos cumplidos hasta el que se nombra, sin incluirlo. */
const con = (pendiente: string, cambios: Partial<Opportunity> = {}, datos: Readonly<Record<string, string>> = {}): Opportunity => {
  const coverage = cambios.coverage ?? 'Integral de comercio'
  const nombres = commercialRequirementsFor(coverage)
  const corte = nombres.findIndex((r) => r.name === pendiente)
  assert.notEqual(corte, -1, pendiente)
  return {
    id: 'o', partyId: 'p', partyName: 'Bodega Sintética', firstName: null, isProspect: true, phone: null, origin: 'REFERIDO',
    assignedUserId: null, nextContactOn: HOY, nextStep: null, goal: null, pauseReason: null, currentPolicyEndsOn: null, dataRequested: false,
    proposal: null, proposalSentOn: null, proposalValidUntil: null, unanswered: 0, acceptanceSent: false, stageAdvancedAt: null,
    result: null, closedOn: null, outcome: null, lastNote: null,
    ...cambios,
    coverage,
    requirements: nombres.map((r, i) => ({ id: String(i), stage: r.stage, name: r.name, done: i < corte, notApplicable: false, answer: datos[r.name] ?? null })),
  }
}

describe('El próximo paso comercial', () => {
  it('sigue el primer requisito pendiente de la etapa', () => {
    const plantilla = (o: Opportunity) => pasoSugerido(o, HOY).plantilla
    assert.equal(plantilla(con(R.primerContacto)), 'PRIMER_CONTACTO')
    assert.equal(plantilla(con(R.primerContacto, { coverage: 'ART' })), 'PRIMER_CONTACTO_ART')
    assert.equal(plantilla(con(R.decide)), null)
    assert.equal(plantilla(con('Actividad y superficie')), 'PEDIR_DATOS')
    assert.equal(plantilla(con('Actividad y superficie', { dataRequested: true })), 'RECORDAR_DATOS')
    assert.equal(plantilla(con(R.pedida)), 'PEDIR_COTIZACION')
    assert.equal(plantilla(con(R.respuestas)), 'RECLAMAR_COTIZACION')
    assert.equal(plantilla(con(R.presentada)), 'PROPUESTA')
    assert.equal(plantilla(con(R.emision)), 'ACEPTACION')
    assert.equal(plantilla(con(R.emision, { acceptanceSent: true })), 'PEDIR_EMISION')
    assert.equal(plantilla(con(R.posterior)), 'POSTERIOR')
  })

  it('después de la propuesta propone tres seguimientos y recién en su fecha pide decidir', () => {
    const plantillas = [0, 1, 2, 3].map((unanswered) => pasoSugerido(con(R.respuesta, { unanswered, nextContactOn: '2026-12-30' }), HOY).plantilla)
    assert.deepEqual(plantillas, ['SEGUIMIENTO_1', 'SEGUIMIENTO_2', 'SEGUIMIENTO_3', null])
    assert.equal(pasoSugerido(con(R.respuesta, { unanswered: 3, nextContactOn: '2026-12-30' }), HOY).urgente, null)
    assert.equal(pasoSugerido(con(R.respuesta, { unanswered: 3 }), HOY).urgente, 'SIN_RESPUESTA')
  })

  it('una cotización vencida le gana a lo acordado; si vale hasta hoy, no', () => {
    const o = con(R.respuesta, { nextStep: 'Llamar a la socia', proposalValidUntil: '2026-12-27' })
    assert.equal(proximoPasoComercial(o, HOY), 'Actualizar la cotización: venció el 27/12')
    assert.equal(proximoPasoComercial({ ...o, proposalValidUntil: HOY }, HOY), 'Llamar a la socia')
  })

  it('cuenta el seguimiento desde el envío de la propuesta', () => {
    const o = con(R.respuesta, { proposalSentOn: '2026-12-25' })
    assert.equal(proximoContactoTras(o, 'SEGUIMIENTO_1', HOY), '2027-01-01')
    assert.equal(proximoContactoTras(o, 'SEGUIMIENTO_2', HOY), '2027-01-09')
    assert.equal(proximoContactoTras({ ...o, proposalSentOn: '2026-11-01' }, 'SEGUIMIENTO_1', HOY), '2027-01-01', 'si ya pasó, desde hoy')
  })

  it('sugiere volver sesenta días antes del vencimiento, si no pasó', () => {
    assert.equal(antesDelVencimiento(con(R.decide, { currentPolicyEndsOn: '2027-06-30' }), HOY), '2027-05-01')
    assert.equal(antesDelVencimiento(con(R.decide, { currentPolicyEndsOn: '2027-01-30' }), HOY), null)
  })
})

describe('Los mails comerciales', () => {
  it('ninguna plantilla deja una variable sin resolver', () => {
    for (const o of [con(R.primerContacto), con(R.primerContacto, { coverage: 'ART' }), con(R.respuesta, { coverage: 'Otra' })])
      for (const p of PLANTILLAS_COMERCIALES) {
        const { asunto, cuerpo } = mailComercial(o, p, ['Pilar Sintética'])
        assert.doesNotMatch(asunto + cuerpo, /\{\w*\}|undefined|null/, p)
        assert.match(cuerpo, /Saludos,\nPilar Sintética$/)
        assert.doesNotMatch(asunto, /\n/)
      }
    assert.doesNotMatch(whatsappComercial(con(R.respuesta), 'SEGUIMIENTO_3'), /\{/)
  })

  it('usa lo que se cargó y deja para revisar lo que es una nota interna', () => {
    const o = con(R.presentada, { proposal: 'Compañía Ejemplo, $ 100.000' }, { [R.decide]: 'Laura Sintética, dueña', [R.busca]: 'pagar menos' })
    const { cuerpo } = mailComercial(o, 'PROPUESTA', [])
    assert.match(cuerpo, /^Hola, Laura\./)
    assert.match(cuerpo, /Te proponemos: Compañía Ejemplo, \$ 100\.000/)
    assert.match(cuerpo, /\[revisar: pagar menos\]/)
  })

  it('saluda por el nombre sólo si es un nombre', () => {
    assert.equal(nombreParaSaludar(con(R.busca, {}, { [R.decide]: 'La dueña' })), null)
    assert.equal(nombreParaSaludar(con(R.busca, {}, { [R.decide]: 'el contador' })), null)
    assert.equal(nombreParaSaludar(con(R.decide, { firstName: 'Ana' })), 'Ana')
    assert.match(mailComercial(con(R.primerContacto), 'PEDIR_COTIZACION', []).cuerpo, /^Buen día\./)
  })

  it('no sugiere visitar para una ART', () => {
    assert.ok(!tareasSugeridas(con('Formulario F.931 actualizado', { coverage: 'ART' })).includes('Preparar la visita'))
  })
})
