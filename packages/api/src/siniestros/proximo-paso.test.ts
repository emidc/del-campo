import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { ClaimDetail, ServiceCaseRequirement } from '@del-campo/db'

import { mailDelPaso, plazoVencido, proximoPaso } from './proximo-paso.ts'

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
  ].map(([stage, name], i) => req(`r${String(i)}`, stage as ServiceCaseRequirement['stage'], name ?? '', i < hechos))

type S = Parameters<typeof proximoPaso>[0]

const siniestro = (cambios: Partial<S> = {}): S =>
  ({
    stage: 'DENUNCIA',
    status: 'EN_CURSO',
    documentationCompleteAt: null,
    insurerResponded: false,
    claimNumber: null,
    policyNumber: '123-456',
    insurerName: 'Aseguradora Sintética',
    partyName: 'Ana Sintética',
    partyFirstName: 'Ana',
    eventType: 'CHOQUE',
    occurredOn: '2026-12-10',
    location: 'Mendoza',
    narrative: 'Choque en un semáforo.',
    case: { requirements: FABRICA(0) } as unknown as ClaimDetail['case'],
    ...cambios,
  })

const DATOS = { hoy: '2026-12-24', nombre: 'Laura Gestora', cierre: ['Pilar Sintética', 'Del Campo Broker'] }

describe('El próximo paso del siniestro', () => {
  it('sale del primer requisito pendiente de la etapa actual', () => {
    const paso = proximoPaso(siniestro(), '2026-12-24', false)
    assert.equal(paso?.que, 'Confirmarle al asegurado que recibimos el aviso')
    assert.equal(paso.para, 'ASEGURADO')
    assert.equal(paso.requisito?.id, 'r0')

    const denuncia = proximoPaso(siniestro({ case: { requirements: FABRICA(2) } as unknown as ClaimDetail['case'] }), '2026-12-24', false)
    assert.equal(denuncia?.para, 'GESTOR')
    assert.equal(denuncia.cumpleAlEnviar, true)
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
    assert.equal(paso?.plazoVencido, true)
    assert.equal(paso.para, 'LIQUIDADOR')
    const mail = mailDelPaso(s, paso, 'LIQUIDADOR', DATOS)
    assert.match(mail.asunto, /pronunciamiento/)
    assert.match(mail.cuerpo, /^Hola, Laura, ¿cómo estás\?/)
    assert.match(mail.cuerpo, /art\. 56, Ley 17\.418/)
    assert.match(mail.cuerpo, /01\/11\/2026/)
  })

  it('un requisito propio se le pide al asegurado; sin pendientes, se le cuenta cómo va; cerrado, nada', () => {
    const propio = siniestro({ case: { requirements: [req('x', 'DENUNCIA', 'Copia de la denuncia policial')] } as unknown as ClaimDetail['case'] })
    assert.equal(proximoPaso(propio, '2026-12-24', false)?.que, 'Pedirle al asegurado: Copia de la denuncia policial')
    assert.equal(proximoPaso(siniestro({ case: { requirements: [] } as unknown as ClaimDetail['case'] }), '2026-12-24', false)?.que, 'Contarle al asegurado cómo va el siniestro')
    assert.equal(proximoPaso(siniestro({ status: 'CERRADA' }), '2026-12-24', false), null)
  })
})

describe('El mail del paso', () => {
  it('le pide al asegurado la documentación que falta, por su nombre y con el cierre', () => {
    const s = siniestro({ stage: 'DOCUMENTACION', case: { requirements: FABRICA(4) } as unknown as ClaimDetail['case'] })
    const paso = proximoPaso(s, '2026-12-24', false)
    assert.ok(paso !== null)
    const mail = mailDelPaso(s, paso, 'ASEGURADO', DATOS)
    assert.equal(mail.asunto, 'Tu siniestro: nos falta documentación')
    assert.match(mail.cuerpo, /^Hola, Ana:/)
    assert.match(mail.cuerpo, /tu siniestro de choque con Aseguradora Sintética/)
    assert.match(mail.cuerpo, /• Fotos o constancias del daño\n• Presupuesto o detalle de daños/)
    assert.doesNotMatch(mail.cuerpo, /Pedido de documentación/)
    assert.match(mail.cuerpo, /Saludos,\nPilar Sintética\nDel Campo Broker$/)
  })

  it('presenta la denuncia al gestor con los datos para ubicarlo', () => {
    const s = siniestro({ case: { requirements: FABRICA(2) } as unknown as ClaimDetail['case'] })
    const paso = proximoPaso(s, '2026-12-24', false)
    assert.ok(paso !== null)
    const mail = mailDelPaso(s, paso, 'GESTOR', { ...DATOS, cierre: [] })
    assert.equal(mail.asunto, 'Siniestro · Póliza 123-456 · Ana Sintética — denuncia de siniestro')
    assert.match(mail.cuerpo, /• Asegurado: Ana Sintética\n• Póliza: 123-456\n• Fecha del hecho: 10\/12\/2026\n• Lugar: Mendoza/)
    assert.match(mail.cuerpo, /Qué pasó: Choque en un semáforo\./)
    assert.match(mail.cuerpo, /Saludos,$/, 'con firma de Gmail, termina en «Saludos,»')
  })

  it('a otro destinatario que el del paso le pide novedades o le cuenta cómo va', () => {
    const s = siniestro({ case: { requirements: FABRICA(2) } as unknown as ClaimDetail['case'] })
    const paso = proximoPaso(s, '2026-12-24', false)
    assert.ok(paso !== null)
    assert.match(mailDelPaso(s, paso, 'ASEGURADO', DATOS).cuerpo, /está en la etapa de Denuncia/)
    const aseg = proximoPaso(siniestro(), '2026-12-24', false)
    assert.ok(aseg !== null)
    assert.match(mailDelPaso(siniestro(), aseg, 'LIQUIDADOR', DATOS).asunto, /novedades$/)
  })
})
