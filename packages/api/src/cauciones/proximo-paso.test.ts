import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { QuoteOption } from '@del-campo/db'
import { SURETY_RELEASE_REQUIREMENTS as B, SURETY_RELEASE_STAGES, SURETY_REQUIREMENTS as R } from '@del-campo/db'

import { mailAparteDeCaucion, mailDeBaja, mailDeCaucion, pasoAparteDeCaucion, proximoPasoDeCaucion, type CaucionParaMail, type DestinatarioDeCaucion } from './proximo-paso.ts'

const ETAPA: Readonly<Record<string, 'PEDIDO' | 'COTIZACION' | 'EMISION' | 'ENTREGA'>> = {
  [R.datos]: 'PEDIDO', [R.pliego]: 'PEDIDO',
  [R.pedido]: 'COTIZACION', [R.respuestas]: 'COTIZACION', [R.costo]: 'COTIZACION', [R.aceptacion]: 'COTIZACION',
  [R.orden]: 'EMISION', [R.recibida]: 'EMISION',
}

/** Una caución con todo cumplido hasta `paso`, que es el primero pendiente. */
const caucion = (paso: string, cambios: Partial<CaucionParaMail> = {}): CaucionParaMail => {
  const nombres = Object.values(R) as string[]
  return {
    status: 'EN_CURSO',
    dueDate: '2027-01-10',
    requirements: nombres.map((name, i) => ({
      id: String(i), stage: ETAPA[name] ?? 'ENTREGA', name, doneAt: i < nombres.indexOf(paso) ? '2026-12-29' : null, doneByEmail: null, notApplicable: false,
    })),
    quoteOptions: [],
    datos: {
      guaranteeType: 'Cumplimiento de contrato', amount: '$ 12.500.000', beneficiary: 'Ministerio Sintético', beneficiaryTaxId: '30-00000000-0',
      beneficiaryAddress: 'Calle Falsa 123', subject: 'Licitación 1/2026', term: '12 meses', policyNumber: null, obligationEndsOn: null,
    },
    clienteNombre: 'Constructora Sintética',
    clienteNombreDePila: null,
    clienteCuit: '30-11111111-1',
    ...cambios,
  }
}

const opcion = (insurerName: string, status: QuoteOption['status'], premium: string | null): QuoteOption => ({
  id: insurerName, insurerId: insurerName, insurerName, status, premium, currency: 'ARS', validUntil: null, note: null, updatedAt: '2026-12-29',
})

const texto = (c: CaucionParaMail, para: DestinatarioDeCaucion): string => {
  const paso = proximoPasoDeCaucion(c)
  assert.ok(paso)
  return mailDeCaucion(c, paso, para, ['Lucía']).cuerpo
}

describe('El próximo paso de una caución', () => {
  it('es el primer requisito pendiente; cerrada, no hay', () => {
    assert.equal(proximoPasoDeCaucion(caucion(R.orden))?.requisito?.nombre, R.orden)
    assert.equal(proximoPasoDeCaucion(caucion(R.orden, { status: 'CERRADA' })), null)
  })

  it('al cliente le pide sólo los datos que faltan', () => {
    const c = caucion(R.datos)
    const cuerpo = texto({ ...c, datos: { ...c.datos, term: null } }, 'CLIENTE')
    assert.match(cuerpo, /1\) Plazo de la obra o del contrato\n2\) El pliego o el contrato, completo/)
    assert.doesNotMatch(cuerpo, /Beneficiario:/)
  })

  it('el pedido y la orden llevan los datos de la garantía; lo que falta queda para completar', () => {
    const c = caucion(R.pedido)
    assert.match(texto(c, 'COMPANIA'), /Tomador: Constructora Sintética \(CUIT 30-11111111-1\)[\s\S]*Objeto: Licitación 1\/2026[\s\S]*Fecha límite: 10\/01\/2027/)
    assert.match(texto({ ...c, datos: { ...c.datos, amount: null } }, 'COMPANIA'), /- Suma: \[completar\]/)
    const orden = caucion(R.orden, { quoteOptions: [opcion('Alfa', 'COTIZADA', '100000.00'), opcion('Beta', 'ELEGIDA', '90000.00')] })
    assert.match(texto(orden, 'COMPANIA'), /Costo aceptado: \$ 90\.000,00/)
  })

  it('el costo sale de lo cotizado: una sola, o todas si el cliente todavía no eligió', () => {
    const una = texto(caucion(R.costo, { quoteOptions: [opcion('Alfa', 'COTIZADA', '100000.00'), opcion('Beta', 'DECLINADA', null)] }), 'CLIENTE')
    assert.match(una, /- Costo: \$ 100\.000,00 \(Alfa\)/)
    const dos = texto(caucion(R.costo, { quoteOptions: [opcion('Alfa', 'COTIZADA', '100000.00'), opcion('Beta', 'COTIZADA', '90000.00')] }), 'CLIENTE')
    assert.match(dos, /- Alfa: \$ 100\.000,00\n- Beta: \$ 90\.000,00/)
  })

  it('ofrece reclamar mientras espera a la compañía y corregir mientras controla', () => {
    assert.equal(mailAparteDeCaucion(caucion(R.pedido)), null)
    assert.equal(mailAparteDeCaucion(caucion(R.respuestas)), 'RECLAMO')
    assert.equal(mailAparteDeCaucion(caucion(R.recibida)), 'RECLAMO')
    const control = caucion(R.control)
    assert.equal(pasoAparteDeCaucion(control, 'RECLAMO'), null)
    const paso = pasoAparteDeCaucion(control, 'CORRECCION')
    assert.ok(paso)
    assert.match(mailDeCaucion(control, paso, 'COMPANIA', []).cuerpo, /Qué corregir: \[completar/)
  })
})

describe('El próximo paso de una baja', () => {
  const nombres = Object.values(B) as string[]
  const baja = (paso: string): CaucionParaMail => ({
    ...caucion(R.datos),
    requirements: nombres.map((name, i) => ({
      id: String(i), stage: SURETY_RELEASE_STAGES[i === 0 ? 0 : i < 3 ? 1 : i < 5 ? 2 : 3], name,
      doneAt: i < nombres.indexOf(paso) ? '2026-12-29' : null, doneByEmail: null, notApplicable: false,
    })),
  })
  const cuerpo = (paso: string, para: DestinatarioDeCaucion, numeroDePoliza: string | null = 'C-123'): string => {
    const c = baja(paso)
    const p = proximoPasoDeCaucion(c)
    assert.equal(p?.requisito?.nombre, paso)
    return mailDeBaja({ ...c, datos: { ...c.datos, obligationEndsOn: '2027-01-20' }, numeroDePoliza }, p, para, ['Lucía']).cuerpo
  }

  it('al cliente le pregunta si terminó y después le pide la nota', () => {
    assert.match(cuerpo(B.fin, 'CLIENTE'), /terminara el 20\/01\/2027/)
    assert.match(cuerpo(B.nota, 'CLIENTE'), /Firma, aclaración y sello/)
  })

  it('a la compañía le pide la baja, y la reclama si el endoso no llega', () => {
    assert.match(cuerpo(B.pedido, 'COMPANIA'), /Póliza: C-123/)
    assert.match(cuerpo(B.pedido, 'COMPANIA', null), /Póliza: \[completar: número\]/)
    const c = baja(B.endoso)
    const aparte = pasoAparteDeCaucion(c, 'RECLAMO')
    assert.ok(aparte)
    assert.match(mailDeBaja({ ...c, numeroDePoliza: 'C-123' }, aparte, 'COMPANIA', []).cuerpo, /Todavía no recibimos el endoso/)
  })
})
