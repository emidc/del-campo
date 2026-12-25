import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { MarketingClient, MarketingSnapshot } from '@del-campo/db'

import {
  aniosComoCliente,
  aniversarios,
  aumento,
  bienvenidas,
  cumpleEnVentana,
  cumpleanos,
  enRiesgo,
  esAutomotor,
  esHogar,
  esRcGeneral,
  oportunidades,
  resultados,
  umbralSemestral,
  ventanaDeCumpleanos,
} from './reglas.ts'

const HOY = '2026-12-22' // martes

const cliente = (partyId: string, resto: Partial<MarketingClient> = {}): MarketingClient => ({
  partyId,
  kind: 'PERSON',
  name: partyId,
  birthDate: null,
  responsible: null,
  consent: null,
  consentChannel: null,
  consentOn: null,
  doNotContact: false,
  firstPolicyAt: new Date('2025-01-10T15:00:00Z'),
  hasRenewal: true,
  lastBirthday: null,
  welcomedAt: null,
  clientSince: null,
  lastAnniversary: null,
  emails: [],
  phones: [],
  ...resto,
})

const vacio: MarketingSnapshot = {
  strongIncreasePct: 40,
  policies: [],
  clients: [],
  opportunities: [],
  untransferred: [],
  lost: [],
  renewals: [],
  claims: [],
  renewalTally: [],
  retention: { before: 0, kept: 0 },
}

const poliza = (partyId: string, policyId: string, productReference: string, termEndDate = '2027-06-01', createdAt = new Date('2026-01-01T12:00:00Z')) => ({
  partyId,
  policyId,
  policyNumber: `N-${policyId}`,
  insurerName: 'Sintética',
  productReference,
  termEndDate,
  createdAt,
})

describe('ventana de cumpleaños', () => {
  it('va de ayer a mañana, y el lunes suma el fin de semana', () => {
    assert.deepEqual(ventanaDeCumpleanos(HOY), { desde: '2026-12-21', hasta: '2026-12-23' })
    assert.deepEqual(ventanaDeCumpleanos('2026-12-21'), { desde: '2026-12-19', hasta: '2026-12-22' })
  })

  it('encuentra el día aunque cruce el año, y el 29 de febrero cae el 28 en un año común', () => {
    assert.equal(cumpleEnVentana('1980-01-01', '2026-12-31', '2027-01-02'), '2027-01-01')
    assert.equal(cumpleEnVentana('1984-02-29', '2027-02-27', '2027-03-01'), '2027-02-28')
    assert.equal(cumpleEnVentana('1984-02-29', '2028-02-28', '2028-03-01'), '2028-02-29')
    assert.equal(cumpleEnVentana('1980-05-05', '2026-12-21', '2026-12-23'), null)
  })
})

describe('ramos', () => {
  it('reconoce automotor, vivienda y RC general; la RC de una flota o la patronal no cuentan', () => {
    assert.ok(esAutomotor('Automotor'))
    assert.ok(esAutomotor('Moto'))
    assert.ok(!esAutomotor('Incendio'))
    assert.ok(esHogar('Combinado Familiar'))
    assert.ok(esHogar('Incendio vivienda'))
    assert.ok(!esHogar('Incendio en depósito'))
    assert.ok(esRcGeneral('Responsabilidad civil'))
    assert.ok(esRcGeneral('RC General'))
    assert.ok(!esRcGeneral('Responsabilidad civil patronal'))
    assert.ok(!esRcGeneral('RC Automotor flota'))
  })
})

describe('momentos', () => {
  it('lista los cumpleaños de personas con póliza vigente que no se saludaron este año', () => {
    const datos: MarketingSnapshot = {
      ...vacio,
      policies: [poliza('ana', 'p1', 'Automotor'), poliza('beto', 'p2', 'Hogar'), poliza('caro', 'p3', 'Hogar'), poliza('dani', 'p4', 'Hogar')],
      clients: [
        cliente('ana', { birthDate: '1990-12-23', phones: ['2615550101'], emails: ['ana@x.test'] }),
        cliente('beto', { birthDate: '1970-12-22', lastBirthday: new Date('2026-12-22T12:00:00Z') }),
        cliente('caro', { birthDate: '1970-12-21', doNotContact: true }),
        cliente('dani', { birthDate: '1970-12-21', lastBirthday: new Date('2025-12-21T12:00:00Z') }),
        cliente('eva', { birthDate: '1970-12-22' }),
      ],
    }
    const lista = cumpleanos(datos, HOY)
    assert.deepEqual(
      lista.map((c) => [c.partyId, c.dia, c.edad, c.polizaId]),
      [
        ['dani', '2026-12-21', 56, 'p4'],
        ['ana', '2026-12-23', 36, 'p1'],
      ],
      'beto ya fue saludado, caro no quiere contacto, eva no tiene póliza vigente',
    )
    assert.equal(lista[1]?.conCelular, true)
    assert.equal(lista[1].conMail, true)
  })

  it('da la bienvenida a clientes nuevos de los últimos 14 días que no la recibieron', () => {
    const datos: MarketingSnapshot = {
      ...vacio,
      policies: [
        poliza('nuevo', 'p0', 'Hogar', '2027-01-10', new Date('2026-12-12T12:00:00Z')),
        poliza('nuevo', 'p1', 'Automotor', '2027-06-01', new Date('2026-12-10T12:00:00Z')),
        poliza('viejo', 'p2', 'Hogar'), poliza('saludado', 'p3', 'Hogar'), poliza('renueva', 'p4', 'Hogar')],
      clients: [
        cliente('nuevo', { firstPolicyAt: new Date('2026-12-10T15:00:00Z'), hasRenewal: false }),
        cliente('viejo', { firstPolicyAt: new Date('2026-12-01T15:00:00Z'), hasRenewal: false }),
        cliente('saludado', { firstPolicyAt: new Date('2026-12-20T15:00:00Z'), hasRenewal: false, welcomedAt: new Date() }),
        cliente('renueva', { firstPolicyAt: new Date('2026-12-20T15:00:00Z'), hasRenewal: true }),
      ],
    }
    assert.deepEqual(bienvenidas(datos, HOY).map((b) => [b.partyId, b.polizaId, b.desde]), [['nuevo', 'p1', '2026-12-10']], 'con la primera póliza cargada')
  })
})

describe('aniversario como cliente', () => {
  it('saluda a quien cumple un año o más con una póliza vigente y no fue saludado este año', () => {
    const datos: MarketingSnapshot = {
      ...vacio,
      policies: [poliza('ana', 'p1', 'Hogar'), poliza('beto', 'p2', 'Hogar'), poliza('caro', 'p3', 'Hogar'), poliza('nuevo', 'p4', 'Hogar')],
      clients: [
        cliente('ana', { kind: 'ORGANIZATION', clientSince: '2021-12-23' }),
        cliente('beto', { clientSince: '2020-12-22', lastAnniversary: new Date('2026-12-21T12:00:00Z') }),
        cliente('caro', { clientSince: '2019-12-20' }),
        cliente('nuevo', { clientSince: '2026-12-22' }),
        cliente('sinvigente', { clientSince: '2015-12-22' }),
      ],
    }
    assert.deepEqual(
      aniversarios(datos, HOY).map((a) => [a.partyId, a.dia, a.anios, a.polizaId]),
      [['ana', '2026-12-23', 5, 'p1']],
      'beto ya fue saludado, caro cumplió fuera de la ventana, nuevo no llega al año, sinvigente no tiene póliza vigente',
    )
    assert.equal(aniosComoCliente('2021-12-23', HOY), 5, 'el de mañana ya cuenta el año que cumple')
  })
})

describe('en riesgo', () => {
  it('marca pólizas perdidas sin reemplazo, aumentos sobre el umbral y siniestros demorados', () => {
    const datos: MarketingSnapshot = {
      ...vacio,
      strongIncreasePct: 40,
      policies: [poliza('reemplazo', 'p9', 'Automotor')],
      clients: [cliente('perdio'), cliente('reemplazo'), cliente('aumento'), cliente('chico'), cliente('siniestro')],
      lost: [
        { partyId: 'perdio', policyId: 'p1', policyNumber: '1', insurerName: 'S', productReference: 'Hogar', reason: 'ANULADA', lostOn: '2026-12-01' },
        { partyId: 'reemplazo', policyId: 'p2', policyNumber: '2', insurerName: 'S', productReference: 'automotor', reason: 'NO_RENOVADA', lostOn: '2026-12-01' },
      ],
      renewals: [
        { partyId: 'aumento', policyId: 'r1', policyNumber: 'R1', insurerName: 'S', productReference: 'Automotor', termStartDate: '2026-12-01', premium: '150000', termDays: 182, currency: 'ARS', previousPremium: '100000', previousTermDays: 182, previousCurrency: 'ARS' },
        { partyId: 'chico', policyId: 'r2', policyNumber: 'R2', insurerName: 'S', productReference: 'Automotor', termStartDate: '2026-12-01', premium: '130000', termDays: 365, currency: 'ARS', previousPremium: '100000', previousTermDays: 365, previousCurrency: 'ARS' },
      ],
      claims: [
        { partyId: 'siniestro', caseId: 'c1', title: 'Choque', openedOn: '2026-10-01' },
        { partyId: 'chico', caseId: 'c2', title: 'Granizo', openedOn: '2026-12-01' },
      ],
    }
    const lista = enRiesgo(datos, HOY)
    assert.deepEqual(lista.map((r) => [r.partyId, r.senal]).sort(), [
      ['aumento', 'AUMENTO'],
      ['perdio', 'PERDIDA'],
      ['siniestro', 'SINIESTRO'],
    ])
    assert.match(lista.find((r) => r.senal === 'AUMENTO')?.detalle ?? '', /50 %/)
    const [primera, segunda] = datos.renewals
    assert.ok(primera !== undefined && segunda !== undefined)
    const conAumento = (premium: string, termDays: number) => enRiesgo({ ...datos, renewals: [{ ...segunda, premium, termDays, previousTermDays: termDays }] }, HOY).some((r) => r.senal === 'AUMENTO')
    assert.deepEqual([conAumento('124000', 184), conAumento('125000', 184)], [false, true], 'semestral: 25 %')
    assert.deepEqual([conAumento('139000', 365), conAumento('140000', 365)], [false, true], 'anual: 40 %')
    assert.equal(umbralSemestral(32), 20, 'baja con el anual')
    assert.equal(aumento({ ...primera, currency: 'USD' }), null, 'otra moneda no se compara')
  })
})

describe('oportunidades', () => {
  it('detecta cada tipo y deja afuera a quien está en riesgo, con siniestro abierto, ganada o descartada este año', () => {
    const datos: MarketingSnapshot = {
      ...vacio,
      policies: [
        poliza('empresa', 'e1', 'Incendio', '2027-01-15'),
        poliza('empresa', 'e2', 'RC Automotor flota', '2027-03-01'),
        poliza('conrc', 'r1', 'Incendio'),
        poliza('conrc', 'r2', 'Responsabilidad civil'),
        poliza('auto', 'a1', 'Automotor'),
        poliza('autohogar', 'h1', 'Automotor'),
        poliza('autohogar', 'h2', 'Hogar'),
        poliza('siniestro', 's1', 'Automotor'),
        poliza('descartada', 'd1', 'Automotor'),
        poliza('vieja', 'v1', 'Automotor'),
      ],
      clients: [
        cliente('empresa', { kind: 'ORGANIZATION', consent: true }),
        cliente('conrc', { kind: 'ORGANIZATION' }),
        cliente('auto'),
        cliente('autohogar'),
        cliente('siniestro'),
        cliente('descartada'),
        cliente('vieja'),
        cliente('bodega', { kind: 'ORGANIZATION' }),
      ],
      claims: [{ partyId: 'siniestro', caseId: 'c1', title: 'Choque', openedOn: '2026-12-10' }],
      untransferred: [
        { itemId: 'i1', partyId: 'bodega', code: 'T01', risks: 'Incendio', coverage: 'Pérdida de beneficios', createdAt: new Date('2026-10-01T12:00:00Z') },
        { itemId: 'i2', partyId: 'bodega', code: 'T02', risks: null, coverage: null, createdAt: new Date('2026-12-10T12:00:00Z') },
      ],
      opportunities: [
        { id: 'o1', partyId: 'descartada', kind: 'AUTO_SIN_HOGAR', riskItemId: null, status: 'DESCARTADA', discardReason: 'Alquila', wonPolicyId: null, offeredAt: null, updatedAt: new Date('2026-06-01T12:00:00Z'), updatedBy: 'Manu' },
        { id: 'o2', partyId: 'vieja', kind: 'AUTO_SIN_HOGAR', riskItemId: null, status: 'DESCARTADA', discardReason: 'Alquila', wonPolicyId: null, offeredAt: null, updatedAt: new Date('2025-06-01T12:00:00Z'), updatedBy: 'Manu' },
        { id: 'o3', partyId: 'auto', kind: 'AUTO_SIN_HOGAR', riskItemId: null, status: 'OFRECIDA', discardReason: null, wonPolicyId: null, offeredAt: new Date('2026-12-01T12:00:00Z'), updatedAt: new Date('2026-12-01T12:00:00Z'), updatedBy: 'Manu' },
      ],
    }
    const lista = oportunidades(datos, HOY)
    assert.deepEqual(
      lista.map((o) => [o.partyId, o.tipo, o.estado]).sort(),
      [
        ['auto', 'AUTO_SIN_HOGAR', 'OFRECIDA'],
        ['bodega', 'RIESGO_SIN_TRANSFERIR', 'NUEVA'],
        ['empresa', 'EMPRESA_SIN_RC', 'NUEVA'],
        ['vieja', 'AUTO_SIN_HOGAR', 'NUEVA'],
      ],
    )
    const empresa = lista.find((o) => o.partyId === 'empresa')
    assert.equal(empresa?.vencimiento?.fecha, '2027-01-15', 'el próximo vencimiento del cliente')
    assert.equal(empresa.permiso, true)
    assert.equal(lista.find((o) => o.partyId === 'auto')?.esperarHasta, '2027-01-30', 'una oferta cada 60 días')
  })
})

describe('resultados', () => {
  it('cuenta renovación, retención, pólizas por cliente, alcance y conversión', () => {
    const datos: MarketingSnapshot = {
      ...vacio,
      policies: [poliza('a', 'p1', 'Automotor'), poliza('a', 'p2', 'Hogar'), poliza('b', 'p3', 'Automotor')],
      clients: [cliente('a', { phones: ['261 555 0101'], emails: ['a@x.test'], consent: false }), cliente('b', { phones: ['4250101'] }), cliente('c')],
      renewalTally: [
        { productReference: 'Automotor', insurerName: 'S', expired: 4, renewed: 3 },
        { productReference: 'automotor', insurerName: 'T', expired: 1, renewed: 0 },
      ],
      retention: { before: 10, kept: 8 },
      opportunities: [
        { id: 'o1', partyId: 'a', kind: 'AUTO_SIN_HOGAR', riskItemId: null, status: 'GANADA', discardReason: null, wonPolicyId: 'p2', offeredAt: null, updatedAt: new Date('2026-12-01T12:00:00Z'), updatedBy: null },
        { id: 'o2', partyId: 'b', kind: 'AUTO_SIN_HOGAR', riskItemId: null, status: 'DESCARTADA', discardReason: 'x', wonPolicyId: null, offeredAt: null, updatedAt: new Date('2026-12-01T12:00:00Z'), updatedBy: null },
      ],
    }
    const r = resultados(datos, HOY)
    assert.deepEqual(r.renovacionPorRamo, [{ nombre: 'Automotor', de: 3, sobre: 5 }])
    assert.deepEqual(r.renovacionPorCompania.map((t) => t.nombre), ['S', 'T'])
    assert.deepEqual(r.retencion, { nombre: 'Retención', de: 8, sobre: 10 })
    assert.equal(r.clientesActivos, 2)
    assert.equal(r.polizasActivas, 3)
    assert.equal(r.conUnaSola, 1)
    assert.deepEqual(r.alcance, { conCelular: 1, conMail: 1, aceptan: 0, respondieron: 1 })
    assert.deepEqual(r.conversion.find((t) => t.nombre === 'Auto sin hogar'), { nombre: 'Auto sin hogar', de: 1, sobre: 2 })
  })
})
