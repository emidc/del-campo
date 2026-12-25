import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

import type { ServiceCaseRequirement } from '@del-campo/db'

import {
  mailDeRenovacion,
  mailsAparteDeRenovacion,
  pasoAparteDeRenovacion,
  proximoPasoDeRenovacion,
  type RenovacionParaMail,
} from './proximo-paso.ts'

const HOY = '2026-12-25'
const requisito = (stage: ServiceCaseRequirement['stage'], name: string, doneAt: string | null = null): ServiceCaseRequirement => ({
  id: name,
  stage,
  name,
  doneAt,
  doneByEmail: null,
  notApplicable: false,
})

const renovacion = (requirements: readonly ServiceCaseRequirement[], cambios: Partial<RenovacionParaMail> = {}): RenovacionParaMail => ({
  status: 'EN_CURSO',
  dueDate: '2027-02-10',
  requirements,
  clienteNombre: 'Bodega Sintética',
  clienteNombreDePila: null,
  poliza: { numero: '123', compania: 'Aseguradora Sintética', ramo: 'Incendio', finDeVigencia: '2027-02-10' },
  ...cambios,
})

const texto = (r: RenovacionParaMail, para: 'CLIENTE' | 'COMPANIA' | null = null) => {
  const paso = proximoPasoDeRenovacion(r)
  assert.ok(paso !== null)
  const elegido = para ?? paso.para
  assert.ok(elegido !== null)
  return mailDeRenovacion(r, paso, elegido, ['Pilar'], HOY)
}

describe('El próximo paso de una renovación', () => {
  it('conoce todos los requisitos que crea la base', () => {
    const migracion = readFileSync(new URL('../../../db/migrations/0069_renovacion_etapas.sql', import.meta.url), 'utf8')
    const nombres = [...migracion.matchAll(/'([A-ZÁÉÍÓÚ][^'\n]{8,})'/g)].flatMap(([, n]) => (n === undefined || /^[A-Z_]+$/.test(n) ? [] : [n]))
    assert.ok(nombres.includes('Cliente avisado del vencimiento') && nombres.includes('Póliza nueva enviada al cliente'), 'se leyeron los nombres')
    // Un requisito desconocido se muestra con su propio nombre: así se detecta el que falta.
    const desconocidos = nombres.filter((n) => proximoPasoDeRenovacion(renovacion([requisito('AVISO', n)]))?.que === n)
    assert.deepEqual(desconocidos, [])
  })

  it('es el primer requisito pendiente, por etapa; cerrada o cumplida, ninguno', () => {
    const reqs = [requisito('DECISION', 'Propuesta presentada al cliente'), requisito('AVISO', 'Cliente avisado del vencimiento')]
    assert.equal(proximoPasoDeRenovacion(renovacion(reqs))?.que, 'Avisarle al cliente que vence la póliza')
    assert.equal(proximoPasoDeRenovacion(renovacion(reqs, { status: 'CERRADA' })), null)
    assert.equal(proximoPasoDeRenovacion(renovacion([requisito('AVISO', 'Cliente avisado del vencimiento', HOY)])), null)
  })

  it('pide en un solo mail todos los datos pendientes del ramo', () => {
    const { asunto, cuerpo } = texto(
      renovacion([
        requisito('RELEVAMIENTO', 'Sumas y ubicaciones actualizadas'),
        requisito('RELEVAMIENTO', 'Mejoras de la última inspección con fotos y protocolos'),
      ]),
    )
    assert.equal(asunto, 'RENOVACIÓN BODEGA SINTÉTICA / PÓLIZA ASEGURADORA SINTÉTICA 123')
    assert.match(cuerpo, /tu póliza de incendio con Aseguradora Sintética \(n\.º 123\), que vence el 10\/02\/2027/)
    assert.match(cuerpo, /1\) Sumas aseguradas[^\n]*\n2\) Ubicaciones[^\n]*\n3\) Estado de las mejoras/)
    assert.match(cuerpo, /Saludos,\nPilar$/)
  })

  it('al pedir cotización a otra compañía no dice con quién está asegurado hoy', () => {
    const { asunto, cuerpo } = texto(renovacion([requisito('COTIZACION', 'Alternativas del mercado recibidas o declinadas')]))
    assert.doesNotMatch(asunto + cuerpo, /Aseguradora Sintética|123/)
    assert.match(cuerpo, /\[completar\]/)
  })

  it('la propuesta y la orden quedan con partes para completar', () => {
    assert.match(texto(renovacion([requisito('DECISION', 'Respuesta del cliente')])).cuerpo, /\[completar/)
    assert.match(texto(renovacion([requisito('EMISION', 'Orden cargada en la compañía')])).cuerpo, /\[completar/)
  })

  it('a otro destinatario va cómo viene la renovación o un pedido de novedades', () => {
    const r = renovacion([requisito('COTIZACION', 'Condiciones de la compañía vigente recibidas')], { status: 'ESPERANDO_COMPANIA' })
    assert.match(texto(r, 'CLIENTE').cuerpo, /estamos esperando la respuesta de la compañía/)
    assert.match(texto(renovacion([requisito('AVISO', 'Cliente avisado del vencimiento')]), 'COMPANIA').cuerpo, /¿Tenés novedades/)
  })

  it('ofrece el reclamo mientras faltan las condiciones y la prórroga sobre el vencimiento sin la orden', () => {
    const condiciones = requisito('COTIZACION', 'Condiciones de la compañía vigente recibidas')
    const orden = requisito('EMISION', 'Orden cargada en la compañía')
    const lejos = renovacion([condiciones, orden])
    assert.deepEqual(mailsAparteDeRenovacion(lejos, HOY), ['RECLAMO'])
    const cerca = renovacion([condiciones, orden], { dueDate: '2027-01-01' })
    assert.deepEqual(mailsAparteDeRenovacion(cerca, HOY), ['RECLAMO', 'PRORROGA'])
    assert.deepEqual(mailsAparteDeRenovacion(renovacion([{ ...orden, doneAt: HOY }], { dueDate: '2027-01-01' }), HOY), [])
    assert.deepEqual(mailsAparteDeRenovacion({ ...cerca, status: 'CERRADA' }, HOY), [])
    assert.equal(pasoAparteDeRenovacion(lejos, 'PRORROGA', HOY), null)
    const paso = pasoAparteDeRenovacion(cerca, 'PRORROGA', HOY)
    assert.ok(paso !== null)
    assert.match(mailDeRenovacion(cerca, paso, 'COMPANIA', [], HOY).cuerpo, /prórroga de la vigencia/)
  })
})
