import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { ClaimDetail, ServiceCaseRequirement } from '@del-campo/db'

import { limiteDePago, mailDelPaso, mailsAparte, pasoAparte, plazoVencido, proximoPaso } from './proximo-paso.ts'

const req = (id: string, stage: ServiceCaseRequirement['stage'], name: string, hecho = false): ServiceCaseRequirement => ({
  id,
  stage,
  name,
  doneAt: hecho ? '2026-12-01T10:00:00Z' : null,
  doneByEmail: null,
  notApplicable: false,
})

const FABRICA = (hechos: number): ServiceCaseRequirement[] =>
  [
    ['DENUNCIA', 'Contacto del asegurado verificado'],
    ['DENUNCIA', 'Cobertura financiera verificada'],
    ['DENUNCIA', 'Denuncia presentada a la compañía'],
    ['DOCUMENTACION', 'Pedido de documentación enviado al asegurado'],
    ['DOCUMENTACION', 'Fotos o constancias del daño'],
    ['DOCUMENTACION', 'Presupuesto o detalle de daños'],
    ['DOCUMENTACION', 'Documentación completa entregada a la compañía o al liquidador'],
    ['INSPECCION', 'Inspección o peritaje realizado'],
    ['LIQUIDACION', 'Liquidación o rechazo de la compañía'],
    ['LIQUIDACION', 'Liquidación aceptada por el asegurado'],
    ['PAGO', 'Indemnización transferida por la compañía'],
  ].map(([stage, name], i) => req(`r${String(i)}`, stage as ServiceCaseRequirement['stage'], name ?? '', i < hechos))

type S = Parameters<typeof proximoPaso>[0]

const siniestro = (cambios: Partial<S> = {}): S =>
  ({
    stage: 'DENUNCIA',
    status: 'EN_CURSO',
    documentationCompleteAt: null,
    insurerResponded: false,
    litigation: null,
    claimNumber: null,
    policyNumber: '123-456',
    insurerName: 'Aseguradora Sintética',
    partyName: 'Ana Sintética',
    partyFirstName: 'Ana',
    eventType: 'CHOQUE',
    risk: 'Automotor',
    occurredOn: '2026-12-10',
    location: 'Mendoza',
    narrative: 'Choque en un semáforo.',
    case: { requirements: FABRICA(0) } as unknown as ClaimDetail['case'],
    ...cambios,
  })

const DATOS = { nombre: 'Laura Gestora', cierre: ['Pilar Sintética', 'Del Campo Broker'] }

describe('El próximo paso del siniestro', () => {
  it('sale del primer requisito pendiente de la etapa actual', () => {
    const paso = proximoPaso(siniestro(), '2026-12-24', false)
    assert.equal(paso?.que, 'Pedirle al asegurado los datos para la denuncia')
    assert.equal(paso.para, 'ASEGURADO')
    assert.equal(paso.requisito?.id, 'r0')

    const denuncia = proximoPaso(siniestro({ case: { requirements: FABRICA(2) } as unknown as ClaimDetail['case'] }), '2026-12-24', false)
    assert.equal(denuncia?.para, 'GESTOR')
    assert.equal(denuncia.cumpleAlEnviar, 'A_CONFIRMAR', 'el mail no prueba que se cargó en la web')
  })

  it('manda los pasos de la compañía al liquidador si hay uno', () => {
    const s = siniestro({ stage: 'DOCUMENTACION', case: { requirements: FABRICA(6) } as unknown as ClaimDetail['case'] })
    assert.equal(proximoPaso(s, '2026-12-24', false)?.para, 'GESTOR')
    assert.equal(proximoPaso(s, '2026-12-24', true)?.para, 'LIQUIDADOR')
  })

  it('con el plazo de la compañía vencido, propone reclamarle citando el art. 56', () => {
    const s = siniestro({ stage: 'LIQUIDACION', documentationCompleteAt: '2026-11-01', case: { requirements: FABRICA(8) } as unknown as ClaimDetail['case'] })
    assert.equal(plazoVencido(s, '2026-12-24'), true)
    assert.equal(plazoVencido(s, '2026-11-20'), false)
    const paso = proximoPaso(s, '2026-12-24', true)
    assert.equal(paso?.tema, 'RECLAMO_RESPUESTA')
    assert.equal(paso.para, 'LIQUIDADOR')
    const mail = mailDelPaso(s, paso, 'LIQUIDADOR', DATOS)
    assert.match(mail.cuerpo, /^Hola, Laura\./)
    assert.match(mail.cuerpo, /art\. 56, Ley 17\.418/)
    assert.match(mail.cuerpo, /01\/11\/2026/)
  })

  it('un requisito propio se le pide al asegurado; sin pendientes, se le cuenta cómo va; cerrado, nada', () => {
    const propio = siniestro({ case: { requirements: [req('x', 'DENUNCIA', 'Copia de la denuncia policial')] } as unknown as ClaimDetail['case'] })
    assert.equal(proximoPaso(propio, '2026-12-24', false)?.que, 'Pedirle al asegurado: Copia de la denuncia policial')
    assert.equal(proximoPaso(siniestro({ case: { requirements: [] } as unknown as ClaimDetail['case'] }), '2026-12-24', false)?.que, 'Contarle al asegurado cómo va el siniestro')
    assert.equal(proximoPaso(siniestro({ status: 'CERRADA' }), '2026-12-24', false), null)
    const enJuicio = { since: '2026-12-01', lawyer: null, fileNumber: null, nextDate: null }
    assert.equal(proximoPaso(siniestro({ litigation: enJuicio }), '2026-12-24', false), null, 'en juicio no propone mails')
  })
})

const con = (hechos: number, cambios: Partial<S> = {}): S => siniestro({ case: { requirements: FABRICA(hechos) } as unknown as ClaimDetail['case'], ...cambios })
const mailDe = (s: S, para: Parameters<typeof mailDelPaso>[2], cierre = DATOS.cierre) => {
  const paso = proximoPaso(s, '2026-12-24', false)
  assert.ok(paso !== null)
  return mailDelPaso(s, paso, para, { ...DATOS, cierre })
}

describe('El mail del paso', () => {
  it('pide los datos de la denuncia según el tipo de siniestro', () => {
    const auto = mailDe(con(0), 'ASEGURADO')
    assert.equal(auto.asunto, 'SINIESTRO ANA SINTÉTICA (choque) / PÓLIZA ASEGURADORA SINTÉTICA 123-456')
    assert.match(auto.cuerpo, /^Hola, Ana\./)
    assert.match(auto.cuerpo, /Si participó otro vehículo:\n1\) Compañía de seguro/)
    assert.match(auto.cuerpo, /Saludos,\nPilar Sintética\nDel Campo Broker$/)
    const robo = mailDe(con(0, { eventType: 'ROBO', risk: 'Combinado familiar' }), 'ASEGURADO')
    assert.match(robo.cuerpo, /Denuncia policial o de fiscalía, con la misma dirección exacta/)
    assert.match(robo.cuerpo, /persona de contacto, para coordinar la inspección/)
    const cristal = mailDe(con(0, { eventType: 'CRISTALES' }), 'ASEGURADO')
    assert.match(cristal.cuerpo, /qué cristal se rompió/)
    assert.match(cristal.cuerpo, /Foto del carnet de conducir/)
    assert.doesNotMatch(robo.cuerpo, /vehículo/)
  })

  it('verificar la cobertura es interno: no ofrece mail', () => {
    assert.equal(proximoPaso(con(1), '2026-12-24', false)?.interno, true)
    assert.equal(proximoPaso(con(2), '2026-12-24', false)?.interno, false)
  })

  it('el primer pedido de un robo lleva la lista del liquidador; el recordatorio, sólo lo que falta', () => {
    const robo = { stage: 'DOCUMENTACION', eventType: 'ROBO', risk: 'Integral de comercio' } as const
    assert.match(mailDe(con(3, robo), 'ASEGURADO').cuerpo, /Facturas de compra de lo robado/)
    assert.match(mailDe(con(3, robo), 'ASEGURADO').cuerpo, /CBU de una cuenta en pesos/)
    assert.match(mailDe(con(5, robo), 'ASEGURADO').cuerpo, /nos está faltando:\n\n1\) Presupuesto o detalle de daños\n\n/)
  })

  it('le manda la denuncia al gestor con los datos para ubicarla', () => {
    const mail = mailDe(con(2), 'GESTOR', [])
    assert.match(mail.cuerpo, /- Asegurado: Ana Sintética\n- Póliza: 123-456\n- Fecha del hecho: 10\/12\/2026\n- Lugar: Mendoza/)
    assert.match(mail.cuerpo, /Qué pasó: Choque en un semáforo\./)
    assert.match(mail.cuerpo, /Saludos,$/, 'con firma de Gmail, termina en «Saludos,»')
  })

  it('a otro destinatario que el del paso le pide novedades o le cuenta cómo va', () => {
    assert.match(mailDe(con(2), 'ASEGURADO').cuerpo, /está en la etapa de Denuncia/)
    assert.match(mailDe(con(0), 'LIQUIDADOR').cuerpo, /¿Tenés novedades de este siniestro\?/)
  })

  it('reclama el pago citando el art. 49 recién a los 15 días de aceptada y vencido el plazo del 56', () => {
    // Todo cumplido el 01/12: el del art. 56 termina el 31/12, después que los 15 días.
    const s = con(10, { stage: 'PAGO' })
    assert.equal(limiteDePago(s), '2026-12-31')
    assert.equal(proximoPaso(s, '2026-12-31', false)?.que, 'Pedir la fecha de pago')
    const paso = proximoPaso(s, '2027-01-01', true)
    assert.equal(paso?.tema, 'RECLAMO_PAGO')
    assert.equal(paso.para, 'GESTOR', 'paga la compañía, no el liquidador')
    const cuerpo = mailDelPaso(s, paso, 'GESTOR', DATOS).cuerpo
    assert.match(cuerpo, /aceptó la liquidación de este siniestro el 01\/12\/2026/)
    assert.match(cuerpo, /art\. 49, Ley 17\.418/)
    assert.doesNotMatch(cuerpo, /art\. 56/)

    const tarde = con(10, { stage: 'PAGO' })
    const requirements = tarde.case.requirements.map((r) => (r.name.startsWith('Documentación completa') ? { ...r, doneAt: '2026-10-01T10:00:00Z' } : r))
    assert.equal(limiteDePago({ ...tarde, case: { requirements } as unknown as ClaimDetail['case'] }), '2026-12-16')
    assert.equal(limiteDePago(con(11, { stage: 'PAGO' })), null, 'ya transfirió')
  })

  it('con la compañía pronunciada ofrece pedir la revisión o la reconsideración, con partes a completar', () => {
    assert.deepEqual(mailsAparte(con(8, { stage: 'LIQUIDACION' })), [])
    const s = con(9, { stage: 'LIQUIDACION' })
    assert.deepEqual(mailsAparte(s), ['REVISION', 'RECONSIDERACION'])
    assert.deepEqual(mailsAparte(con(10, { stage: 'LIQUIDACION' })), [], 'el asegurado ya aceptó')
    assert.equal(pasoAparte(con(10, { stage: 'PAGO' }), 'REVISION', true), null)
    const juicio = { since: '2026-12-10', lawyer: null, fileNumber: null, nextDate: null }
    assert.deepEqual(mailsAparte(con(9, { stage: 'LIQUIDACION', litigation: juicio })), [], 'en juicio, lo mueve el estudio')

    const revision = pasoAparte(s, 'REVISION', true)
    assert.equal(revision?.para, 'LIQUIDADOR')
    assert.match(mailDelPaso(s, revision, 'LIQUIDADOR', DATOS).cuerpo, /Antes de que el asegurado la acepte.*\n\n1\) \[completar: la quita/)
    assert.match(mailDelPaso(s, revision, 'ASEGURADO', DATOS).cuerpo, /está en la etapa de Liquidación/)

    const reconsideracion = pasoAparte(s, 'RECONSIDERACION', true)
    assert.equal(reconsideracion?.para, 'GESTOR')
    assert.match(mailDelPaso(s, reconsideracion, 'GESTOR', DATOS).cuerpo, /en qué texto de la póliza se funda el rechazo[^]*no implica renunciar/)
  })

  it('un rechazo en Pago, con la aceptación en «No aplica», sólo se puede reconsiderar', () => {
    const s = con(10, { stage: 'PAGO' })
    const requirements = s.case.requirements.map((r) => (r.name.startsWith('Liquidación aceptada') ? { ...r, notApplicable: true } : r))
    const rechazado = { ...s, case: { requirements } as unknown as ClaimDetail['case'] }
    assert.deepEqual(mailsAparte(rechazado), ['RECONSIDERACION'])
    assert.equal(limiteDePago(rechazado), null, 'sin aceptación no corre el plazo de pago')
  })
})
