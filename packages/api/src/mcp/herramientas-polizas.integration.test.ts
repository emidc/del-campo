// Las altas de póliza del MCP como las llama el agente: por `conDatos`, a nombre de quien
// conectó el agente, contra Postgres real con datos sintéticos y cada caso revertido.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import { listAgentLoadNotices } from '@del-campo/db'
import postgres from 'postgres'

import type { Principal } from '../session/admission.ts'
import { avisosDeCargasCon, cargasSinLeerCon, marcarCargaLeidaCon } from '../polizas/avisos-de-cargas.ts'
import { cargaDeAgenteCon } from '../polizas/carga-de-agente.ts'
import type { ContextoPolizas } from './herramientas-polizas.ts'
import { HERRAMIENTAS_POLIZAS } from './herramientas-polizas.ts'
import { HERRAMIENTAS_MCP } from './herramientas.ts'
import { ErrorDeHerramienta } from './servidor.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: las herramientas de pólizas requieren PostgreSQL real.')
}

const sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => undefined })

after(async () => {
  await sql.end()
})

class Rollback extends Error {}

const descartable = async (accion: (tx: postgres.TransactionSql) => Promise<void>): Promise<void> => {
  try {
    await sql.begin(async (tx) => {
      await accion(tx)
      throw new Rollback()
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
}

const quien: Principal = { sub: 'sub-agente', email: 'sub-agente@sintetico.test', displayName: null }

const uno = <T>(filas: readonly T[]): T => {
  const [fila] = filas
  if (fila === undefined) throw new Error('se esperaba una fila')
  return fila
}

interface Mundo {
  readonly empresa: string
  readonly aseguradora: string
  readonly poliza: string
}

const sembrar = async (tx: postgres.TransactionSql): Promise<Mundo> => {
  const org = async (nombre: string): Promise<string> => {
    const id = uno(await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', ${nombre}) returning id`).id
    await tx`insert into organization_profile (party_id, legal_name) values (${id}, ${nombre})`
    return id
  }
  const empresa = await org('Bodega Sintética SA')
  const aseguradora = uno(
    await tx<{ id: string }[]>`insert into insurer (organization_party_id, canonical_name) values (${await org('Aseguradora Sintética')}, 'Aseguradora Sintética') returning id`,
  ).id
  const poliza = uno(await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${aseguradora}, 'SINT-FLOTA-1') returning id`).id
  await tx`
    insert into policy_version (policy_id, version_number, effective_from, holder_party_id, product_reference,
                                term_start_date, term_end_date, renewal_mode, status, source_event_type)
    values (${poliza}, 1, '2026-06-01', ${empresa}, 'Flota automotor', '2026-06-01', '2026-12-01', 'MANUAL', 'ACTIVE', 'ISSUANCE')
  `
  const usuario = uno(
    await tx<{ id: string }[]>`
      insert into app_user (email, status, auth_provider, role, display_name)
      values ('sub-agente@sintetico.test', 'ACTIVE', 'google', 'OPERADOR', 'Manu') returning id
    `,
  ).id
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario}, 'google', 'sub-agente')`
  return { empresa, aseguradora, poliza }
}

let aplicacion: ContextoPolizas['aplicacion'] = { connection: 'OAUTH', connectedApp: 'ChatGPT' }

const llamar = async <T = Record<string, unknown>>(tx: postgres.TransactionSql, nombre: string, argumentos: Record<string, unknown>): Promise<T> => {
  const h = HERRAMIENTAS_POLIZAS.find((x) => x.name === nombre)
  if (h === undefined) throw new Error(`no existe ${nombre}`)
  const contexto: ContextoPolizas = { principal: quien, aplicacion, conexion: tx }
  return JSON.parse(JSON.stringify(await h.ejecutar(contexto, argumentos))) as T
}

const modalidadDe = async (tx: postgres.TransactionSql, poliza: string): Promise<string> =>
  uno(await tx<{ m: string }[]>`select renewal_mode as m from policy_version where policy_id = ${poliza} and effective_to is null`).m

const rechaza = async (promesa: Promise<unknown>, patron: RegExp): Promise<void> => {
  await assert.rejects(promesa, (error) => {
    assert.ok(error instanceof ErrorDeHerramienta, String(error))
    assert.match(error.message, patron)
    return true
  })
}

interface Est {
  readonly total: number
  readonly grupos: readonly { renovacion: string; origen: string; cantidad: number; porcentaje: number }[]
}

interface Conflicto {
  readonly resultado: string
  readonly ya_existia: boolean
  readonly numero_endoso?: number
  readonly diferencias: readonly { campo: string; existente: string | null; pedido: string | null }[]
}

interface Resultados {
  readonly resultado: string
  readonly advertencias: readonly { codigo: string; detalle: string }[]
  readonly resultados: readonly { patente: string | null; estado: string; completado?: string[]; titular?: { cliente_id: string; nombre: string } }[]
}

interface Lectura {
  readonly currentVersion: { readonly id: string; readonly versionNumber: number; readonly status: string } | null
  readonly en_fecha: {
    readonly fecha: string
    readonly rige: boolean | null
    readonly situacion: string
    readonly poliza_que_rige: { readonly poliza_id: string } | null
  }
  readonly carga: {
    readonly informacion_completa: boolean
    readonly faltan: readonly string[]
    readonly agente: { readonly agentName: string; readonly renewalModeRequested: string } | null
  }
}

const alta = {
  prima: '243.731,03',
  premio: '323201.97',
  suma_asegurada: '79000000',
  moneda: 'ARS',
  productor: 'Jimena Gonzalez',
  tipo_riesgo: 'Flota automotor',
  forma_pago: 'Debito',
  renovacion: 'MANUAL',
  drive_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view',
}

describe('herramientas MCP de alta de pólizas', () => {
  it('lista las compañías activas', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const { companias } = await llamar<{ companias: { id: string; name: string }[] }>(tx, 'listar_companias', {})
      assert.ok(companias.some((c) => c.id === m.aseguradora))
    })
  })

  it('renueva la póliza: la nueva queda Vigente con el mismo tomador y la anterior Renovada', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const { poliza_id } = await llamar<{ poliza_id: string }>(tx, 'renovar_poliza', {
        ...alta, poliza_anterior_id: m.poliza, numero: 'SINT-FLOTA-2', compania_id: m.aseguradora,
        inicio_vigencia: '2026-12-01', fin_vigencia: '2027-01-01',
      })
      const nueva = uno(await tx<{ renewed_from_policy_id: string; holder_party_id: string; status: string; premium: string; drive_url: string }[]>`
        select p.renewed_from_policy_id, v.holder_party_id, v.status, v.premium::text, p.drive_url
        from policy p join policy_version v on v.policy_id = p.id where p.id = ${poliza_id}`)
      assert.equal(nueva.renewed_from_policy_id, m.poliza)
      assert.equal(nueva.holder_party_id, m.empresa)
      assert.equal(nueva.status, 'ACTIVE')
      assert.equal(nueva.premium, '243731.03')
      assert.equal(nueva.drive_url, alta.drive_url)
      const anterior = uno(await tx<{ status: string }[]>`select status from policy_version where policy_id = ${m.poliza}`)
      assert.equal(anterior.status, 'RENEWED')
      await rechaza(
        llamar(tx, 'renovar_poliza', { ...alta, poliza_anterior_id: m.poliza, numero: 'SINT-FLOTA-3', compania_id: m.aseguradora, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-01-01' }),
        /ya está renovada/,
      )
      const pedido = { ...alta, poliza_anterior_id: m.poliza, numero: 'SINT-FLOTA-2', compania_id: m.aseguradora, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-01-01' }
      const reintento = await llamar<{ resultado: string; poliza_id: string }>(tx, 'renovar_poliza', pedido)
      assert.deepEqual([reintento.resultado, reintento.poliza_id], ['EXISTING', poliza_id])
      const suelta = await llamar<{ poliza_id: string }>(tx, 'crear_poliza', { ...pedido, cliente_id: m.empresa, numero: 'SINT-SUELTA' })
      const sinVinculo = await llamar<Conflicto>(tx, 'renovar_poliza', { ...pedido, poliza_anterior_id: suelta.poliza_id })
      assert.deepEqual(sinVinculo.diferencias, [{ campo: 'poliza_anterior_id', existente: m.poliza, pedido: suelta.poliza_id }])
    })
  })

  it('da de alta al tomador y no duplica un CUIT existente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await tx`update organization_profile set cuit = '30-70604692-1' where party_id = ${m.empresa}`
      const { cliente_id } = await llamar<{ cliente_id: string }>(tx, 'crear_cliente', {
        tipo: 'persona', nombre: 'ana', apellido: 'pérez', dni: '30123456', email: 'ana@ejemplo.test',
      })
      const persona = uno(await tx<{ dni: string; prospecto: boolean }[]>`
        select pp.dni, exists (select 1 from party_role r where r.party_id = pp.party_id and r.role = 'PROSPECT' and r.valid_to is null) as prospecto
        from person_profile pp where pp.party_id = ${cliente_id}`)
      assert.equal(persona.dni.replace(/\D/g, ''), '30123456')
      assert.equal(persona.prospecto, false)
      await rechaza(llamar(tx, 'crear_cliente', { tipo: 'empresa', razon_social: 'Bodega Copia SA', cuit: '30706046921' }), new RegExp(m.empresa))
      const copias = await tx<{ n: number }[]>`select count(*)::int as n from organization_profile where legal_name ilike 'bodega copia%'`
      assert.equal(uno(copias).n, 0)
    })
  })

  it('crea una póliza sin anterior, Vigente con el tomador indicado, y repetirla no la duplica', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const datos = { ...alta, cliente_id: m.empresa, numero: 'SINT-AP-1', compania_id: m.aseguradora, tipo_riesgo: 'Accidentes personales', inicio_vigencia: '2026-12-01', fin_vigencia: '2027-12-01' }
      const { poliza_id } = await llamar<{ poliza_id: string }>(tx, 'crear_poliza', datos)
      const nueva = uno(await tx<{ renewed_from_policy_id: string | null; holder_party_id: string; status: string; product_reference: string }[]>`
        select p.renewed_from_policy_id, v.holder_party_id, v.status, v.product_reference
        from policy p join policy_version v on v.policy_id = p.id where p.id = ${poliza_id}`)
      assert.equal(nueva.renewed_from_policy_id, null)
      assert.equal(nueva.holder_party_id, m.empresa)
      assert.equal(nueva.status, 'ACTIVE')
      assert.equal(nueva.product_reference, 'Accidentes personales')

      const repetida = { ...datos, prima: '243731.030', premio: '$ 323.201,97', tipo_riesgo: 'accidentes PERSONALES', drive_url: `${alta.drive_url}?usp=sharing`, suma_asegurada: '' }
      assert.deepEqual(await llamar(tx, 'crear_poliza', repetida), { resultado: 'EXISTING', ya_existia: true, poliza_id, advertencias: [] })

      const otro = uno(await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', 'Otra Sintética SA') returning id`).id
      const conflicto = await llamar<Conflicto>(tx, 'crear_poliza', { ...datos, cliente_id: otro, premio: '999' })
      assert.equal(conflicto.resultado, 'CONFLICT')
      assert.equal(conflicto.ya_existia, false)
      assert.deepEqual(conflicto.diferencias, [
        { campo: 'cliente_id', existente: m.empresa, pedido: otro },
        { campo: 'premio', existente: '323201.97', pedido: '999' },
      ])
      const guardadas = await tx<{ total_premium: string }[]>`select v.total_premium::text from policy p join policy_version v on v.policy_id = p.id where p.policy_number = 'SINT-AP-1'`
      assert.deepEqual(guardadas.map((g) => g.total_premium), ['323201.97'])
      const registro = await tx<{ outcome: string }[]>`select outcome from agent_operation where policy_id = ${poliza_id} order by created_at`
      assert.deepEqual(registro.map((r) => r.outcome), ['CREATED', 'EXISTING', 'CONFLICT'])
    })
  })

  it('repetir un alta con un texto largo no es un conflicto, y avisa si la póliza ya no rige', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const datos = { ...alta, cliente_id: m.empresa, numero: 'SINT-LARGA-1', compania_id: m.aseguradora, tipo_riesgo: `Riesgo ${'muy largo '.repeat(20)}`, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-12-01' }
      const { poliza_id } = await llamar<{ poliza_id: string }>(tx, 'crear_poliza', datos)
      const repetir = () => llamar<Resultados>(tx, 'crear_poliza', datos)
      const igual = await repetir()
      assert.deepEqual([igual.resultado, igual.advertencias], ['EXISTING', []])
      for (const estado of ['CANCELLED', 'NOT_RENEWED']) {
        await tx`update policy_version set status = ${estado} where policy_id = ${poliza_id}`
        const r = await repetir()
        assert.deepEqual([r.resultado, r.advertencias.map((x) => x.codigo)], ['EXISTING', ['POLICY_NOT_ACTIVE']])
      }
    })
  })

  it('repetir una póliza importada compara con el PDF que tiene vinculado', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const datos = { ...alta, cliente_id: m.empresa, numero: 'SINT-IMP-1', compania_id: m.aseguradora, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-12-01' }
      const { poliza_id } = await llamar<{ poliza_id: string }>(tx, 'crear_poliza', datos)
      await tx`update policy set drive_url = null where id = ${poliza_id}`
      await tx`
        insert into document_link (resource_type, resource_id, drive_file_id, drive_url, drive_item_type, reconciliation_status, link_level)
        values ('POLICY', ${poliza_id}, ${alta.drive_url}, ${alta.drive_url}, 'FILE', 'SYNCED', 'ZOHO_UNVERIFIED')`
      assert.equal((await llamar(tx, 'crear_poliza', datos)).resultado, 'EXISTING')
      const otro = 'https://drive.google.com/file/d/2ZbCdEfGhIjKlMnOpQrStUvWxYz012345/view'
      const conflicto = await llamar<Conflicto>(tx, 'crear_poliza', { ...datos, drive_url: otro })
      assert.deepEqual(conflicto.diferencias, [{ campo: 'drive_url', existente: alta.drive_url, pedido: otro }])
    })
  })

  it('registra una refacturación con el siguiente endoso y un reintento no crea otro', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const r = await llamar<{ numero_endoso: number }>(tx, 'registrar_refacturacion', {
        ...alta, poliza_id: m.poliza, desde: '2026-07-01', inicio_vigencia: '2026-06-01', fin_vigencia: '2026-08-01',
      })
      assert.equal(r.numero_endoso, 1)
      const versiones = await tx<{ n: number }[]>`select count(*)::int as n from policy_version where policy_id = ${m.poliza}`
      assert.equal(uno(versiones).n, 2)
      const datos = { ...alta, poliza_id: m.poliza, desde: '2026-07-01', inicio_vigencia: '2026-06-01', fin_vigencia: '2026-08-01' }
      for (const numero_endoso of [undefined, 1]) {
        const otra = await llamar<{ resultado: string; numero_endoso: number }>(tx, 'registrar_refacturacion', { ...datos, numero_endoso })
        assert.deepEqual([otra.resultado, otra.numero_endoso], ['EXISTING', 1])
      }
      const conflicto = await llamar<Conflicto>(tx, 'registrar_refacturacion', { ...datos, desde: '2026-08-01', numero_endoso: 1, fin_vigencia: '2026-09-01' })
      assert.equal(conflicto.resultado, 'CONFLICT')
      assert.deepEqual(conflicto.diferencias, [
        { campo: 'desde', existente: '2026-07-01', pedido: '2026-08-01' },
        { campo: 'fin_vigencia', existente: '2026-08-01', pedido: '2026-09-01' },
      ])
      await rechaza(llamar(tx, 'registrar_refacturacion', { ...datos, drive_url: '' }), /drive_url/)
      assert.equal(uno(await tx<{ n: number }[]>`select count(*)::int as n from endorsement where policy_id = ${m.poliza}`).n, 1)

      // Otro documento, sin número: es otro endoso.
      const nuevo = await llamar<{ numero_endoso: number }>(tx, 'registrar_refacturacion', { ...datos, desde: '2026-08-01', drive_url: 'https://drive.google.com/file/d/2ZbCdEfGhIjKlMnOpQrStUvWxYz012345/view' })
      assert.equal(nuevo.numero_endoso, 2)
      await tx`update endorsement set effective_from = '2026-07-01', drive_url = ${alta.drive_url} where policy_id = ${m.poliza}`
      const ambiguo = await llamar<Conflicto>(tx, 'registrar_refacturacion', datos)
      assert.equal(ambiguo.resultado, 'CONFLICT')
      assert.deepEqual(ambiguo.diferencias, [{ campo: 'numero_endoso', existente: '1, 2', pedido: null }])
    })
  })

  it('registra un endoso de otro tipo: cambia sólo lo que se manda, avisa y no se duplica', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const base = { poliza_id: m.poliza, inicio_vigencia: '2026-06-01', fin_vigencia: '2026-12-01', agente: 'Dot' }
      await llamar(tx, 'registrar_refacturacion', { ...alta, ...base, desde: '2026-07-01', numero_endoso: 1 })
      const drive_url = 'https://drive.google.com/file/d/3EnDoSoGhIjKlMnOpQrStUvWxYz012345/view'
      const inclusion = { poliza_id: m.poliza, tipo: 'INCLUSION_DE_UNIDAD', numero_endoso: 2, desde: '2026-08-01', drive_url, agente: 'Dot' }
      const r = await llamar<Resultados & { tipo: string }>(tx, 'registrar_endoso', inclusion)
      assert.deepEqual([r.resultado, r.tipo, r.advertencias.map((x) => x.codigo)], ['CREATED', 'INCLUSION_DE_UNIDAD', ['AMOUNTS_KEPT']])

      const version = async () =>
        uno(await tx<Record<string, string | null>[]>`
          select e.kind, e.number, to_char(v.effective_from, 'YYYY-MM-DD') as desde, to_char(v.term_end_date, 'YYYY-MM-DD') as fin,
            v.premium::numeric(14, 2)::text as prima, v.total_premium::numeric(14, 2)::text as premio, v.currency, v.product_reference as riesgo, v.payment_method as pago, v.renewal_mode as modo
          from policy_version v join endorsement e on e.id = v.endorsement_id where v.policy_id = ${m.poliza} and v.effective_to is null`)
      const igual = { fin: '2026-12-01', prima: '243731.03', currency: 'ARS', riesgo: 'Flota automotor', pago: 'Debito', modo: 'MANUAL' }
      assert.deepEqual({ ...(await version()) }, { ...igual, kind: 'INCLUSION_DE_UNIDAD', number: '2', desde: '2026-08-01', premio: '323201.97' })

      assert.equal((await llamar<Conflicto>(tx, 'registrar_endoso', inclusion)).resultado, 'EXISTING')
      const conflicto = await llamar<Conflicto>(tx, 'registrar_endoso', { ...inclusion, tipo: 'EXCLUSION_DE_UNIDAD' })
      assert.deepEqual([conflicto.resultado, conflicto.diferencias], ['CONFLICT', [{ campo: 'tipo_endoso', existente: 'INCLUSION_DE_UNIDAD', pedido: 'EXCLUSION_DE_UNIDAD' }]])

      await llamar(tx, 'registrar_endoso', { ...inclusion, tipo: 'CAMBIO_DE_COBERTURA', numero_endoso: 3, desde: '2026-09-01', premio: '400000' })
      assert.deepEqual({ ...(await version()) }, { ...igual, kind: 'CAMBIO_DE_COBERTURA', number: '3', desde: '2026-09-01', premio: '400000.00' })

      await rechaza(llamar(tx, 'registrar_endoso', { ...inclusion, numero_endoso: 4, desde: '2026-08-15' }), /después del inicio de la versión actual/)
      await rechaza(llamar(tx, 'registrar_endoso', { ...inclusion, numero_endoso: 4, desde: '2026-10-01', moneda: 'USD' }), /cambia la moneda/)
      await rechaza(llamar(tx, 'registrar_endoso', { ...inclusion, numero_endoso: 4, desde: '2026-10-01', tipo: 'REFACTURACION' }), /registrar_refacturacion/)
      await rechaza(llamar(tx, 'registrar_endoso', { ...inclusion, numero_endoso: undefined }), /numero_endoso/)
      assert.equal(uno(await tx<{ n: number }[]>`select count(*)::int as n from endorsement where policy_id = ${m.poliza}`).n, 3)
      const avisos = await listAgentLoadNotices(tx, 0)
      assert.deepEqual(avisos.map((x) => x.tool), ['registrar_endoso', 'registrar_endoso', 'registrar_refacturacion'])
    })
  })

  it('un 0 km se suma con el chasis y después recibe la patente en el mismo automotor', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const auto = { marca: 'Fiat', modelo: 'Cronos', anio: '2026' }
      const sumar = (...automotores: object[]) => llamar<Resultados>(tx, 'sumar_automotores', { poliza_id: m.poliza, automotores })
      const chasis = '8APSINT0001'

      const alta = await sumar({ ...auto, chasis: '8ap-sint-0001' }, auto)
      assert.deepEqual(alta.resultados.map((r) => [r.patente, r.estado]), [[null, 'creado'], [null, 'error']])
      const completa = await sumar({ ...auto, chasis, motor: 'MOT1', patente: 'AH 100 AA' })
      assert.equal(completa.resultado, 'CREATED')
      assert.deepEqual(completa.resultados, [{ patente: 'AH100AA', chasis, estado: 'ya_vinculado', completado: ['patente', 'motor'] }])
      assert.equal((await sumar({ ...auto, chasis, patente: 'AH100AA' })).resultado, 'EXISTING')

      // Lo que contradice lo guardado no cambia nada.
      await sumar({ ...auto, patente: 'AH200BB' })
      const mal = await sumar({ ...auto, chasis, patente: 'AH300CC' }, { ...auto, chasis, patente: 'AH200BB' }, { ...auto, chasis, motor: 'MOT2' })
      assert.equal(mal.resultado, 'CONFLICT')
      assert.deepEqual(mal.resultados.map((r) => r.estado), ['error', 'error', 'error'])
      const autos = await tx`select plate, chassis, engine from vehicle where party_id = ${m.empresa} order by plate`
      assert.deepEqual(autos.map((x) => ({ ...x })), [
        { plate: 'AH100AA', chassis: chasis, engine: 'MOT1' },
        { plate: 'AH200BB', chassis: null, engine: null },
      ])

      const buscado = await llamar<{ patente: string; motor: string }>(tx, 'buscar_automotor', { chasis: '8AP SINT 0001' })
      assert.deepEqual([buscado.patente, buscado.motor], ['AH100AA', 'MOT1'])
      await rechaza(llamar(tx, 'buscar_automotor', {}), /uno de los dos/)
    })
  })

  it('suma automotores: crea, vincula los del tomador, no repite y no toca los de otro cliente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const autos = [{ patente: 'AB 121 WW', marca: 'Chevrolet', modelo: 'Onix', anio: '2017' }]
      const primera = await llamar<Resultados>(tx, 'sumar_automotores', { poliza_id: m.poliza, automotores: autos })
      assert.deepEqual(primera.resultados, [{ patente: 'AB121WW', estado: 'creado' }])
      const segunda = await llamar<Resultados>(tx, 'sumar_automotores', { poliza_id: m.poliza, automotores: autos })
      assert.deepEqual(segunda.advertencias, [])
      assert.deepEqual(segunda.resultados, [{ patente: 'AB121WW', estado: 'ya_vinculado' }])

      await tx`insert into vehicle (party_id, plate, brand, source) values (${m.empresa}, 'AC555XX', 'Ford', 'Zoho')`
      const otro = uno(await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', 'Otra Sintética SA') returning id`).id
      await tx`insert into organization_profile (party_id, legal_name) values (${otro}, 'Otra Sintética SA')`
      await tx`insert into vehicle (party_id, plate, brand, source) values (${otro}, 'AG534BW', 'Fiat', 'Zoho')`
      const tercera = await llamar<Resultados>(tx, 'sumar_automotores', {
        poliza_id: m.poliza,
        automotores: [
          { patente: 'AC555XX', marca: 'Ford', modelo: 'Ka', anio: '2019' },
          { patente: 'AG534BW', marca: 'Fiat', modelo: 'Cronos', anio: '2023' },
        ],
      })
      assert.deepEqual(
        tercera.resultados.map((r) => r.estado),
        ['vinculado', 'conflicto_titularidad'],
      )
      assert.equal(tercera.resultado, 'CREATED')
      assert.deepEqual(tercera.advertencias.map((x) => x.codigo), ['VEHICLES_NOT_ADDED'])
      assert.match(tercera.advertencias[0]?.detalle ?? '', /: AG534BW\./)
      assert.deepEqual(tercera.resultados.find((r) => r.patente === 'AG534BW')?.titular, { cliente_id: otro, nombre: 'Otra Sintética SA' })

      const buscado = await llamar<{ encontrado: boolean; titular: { cliente_id: string }; polizas: { numero: string }[] }>(tx, 'buscar_automotor', {
        patente: 'ab-121-ww',
      })
      assert.equal(buscado.encontrado, true)
      assert.equal(buscado.titular.cliente_id, m.empresa)
      assert.deepEqual(
        buscado.polizas.map((p) => p.numero),
        ['SINT-FLOTA-1'],
      )
      assert.deepEqual(await llamar(tx, 'buscar_automotor', { patente: 'ZZ999ZZ' }), { patente: 'ZZ999ZZ', encontrado: false })
    })
  })

  it('estadisticas_polizas cuenta cada póliza una vez y separa por origen', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const anterior = await llamar<{ poliza_id: string }>(tx, 'crear_poliza', {
        ...alta,
        cliente_id: m.empresa,
        compania_id: m.aseguradora,
        numero: 'SINT-EST-1',
        inicio_vigencia: '2026-01-01',
        fin_vigencia: '2027-01-01',
        renovacion: 'AUTOMATIC',
      })
      await llamar(tx, 'registrar_refacturacion', {
        ...alta,
        poliza_id: anterior.poliza_id,
        desde: '2026-02-01',
        inicio_vigencia: '2026-01-01',
        fin_vigencia: '2027-01-01',
        renovacion: 'AUTOMATIC',
      })
      const todas = await llamar<Est>(tx, 'estadisticas_polizas', { agrupar_por: ['renovacion', 'origen'], filtros: { compania: 'aseguradora sintética' } })
      assert.equal(todas.total, 2)
      assert.deepEqual(
        todas.grupos.map((g) => [g.renovacion, g.origen, g.cantidad]).sort(),
        [
          ['AUTOMATIC', 'Broker OS', 1],
          ['MANUAL', 'Zoho', 1],
        ],
      )
      const zoho = await llamar<Est>(tx, 'estadisticas_polizas', { agrupar_por: ['duracion'], filtros: { compania: 'Aseguradora Sintética', origen: 'Zoho' } })
      assert.deepEqual(zoho.grupos, [{ duracion: 'hasta 6 meses', cantidad: 1, porcentaje: 100 }])
      await rechaza(llamar(tx, 'estadisticas_polizas', { agrupar_por: ['color'] }), /agrupar_por/)
    })
  })

  it('actualizar_cliente completa datos vacíos, no pisa los cargados y no repite documentos', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const persona = async (nombre: string, dni: string | null): Promise<string> => {
        const id = uno(await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('PERSON', ${nombre}) returning id`).id
        await tx`insert into person_profile (party_id, first_name, last_name, dni) values (${id}, ${nombre}, 'Sintético', ${dni})`
        return id
      }
      const sinDni = await persona('Ana', null)
      await persona('Beto', '30111222')
      const r = await llamar<{ completados: string[] }>(tx, 'actualizar_cliente', { cliente_id: sinDni, dni: '28.999.111', fecha_nacimiento: '1980-05-02' })
      assert.deepEqual(r.completados, ['DNI', 'fecha de nacimiento'])
      assert.equal(uno(await tx<{ dni: string }[]>`select dni from person_profile where party_id = ${sinDni}`).dni, '28999111')
      await rechaza(llamar(tx, 'actualizar_cliente', { cliente_id: sinDni, dni: '28999112' }), /ya tiene DNI 28999111/)
      const otra = await persona('Ceci', null)
      await rechaza(llamar(tx, 'actualizar_cliente', { cliente_id: otra, dni: '30111222' }), /ya es de Beto/)
      await rechaza(llamar(tx, 'actualizar_cliente', { cliente_id: m.empresa, dni: '30111222' }), /es una empresa/)
      const cuit = await llamar<{ completados: string[] }>(tx, 'actualizar_cliente', { cliente_id: m.empresa, cuit: '30-70604692-1' })
      assert.deepEqual(cuit.completados, ['CUIT'])
    })
  })

  it('comentar_poliza deja el comentario firmado por quien conectó el agente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await tx`update app_user set role = 'ADMINISTRADOR' where email = 'sub-agente@sintetico.test'`
      const { comentario_id } = await llamar<{ comentario_id: string }>(tx, 'comentar_poliza', {
        poliza_id: m.poliza,
        texto: '  Pendiente: inspección dentro de los 10 días.  ',
      })
      const fila = uno(
        await tx<{ body: string; email: string }[]>`
          select c.body, u.email from policy_comment c join app_user u on u.id = c.created_by_user_id where c.id = ${comentario_id}`,
      )
      assert.deepEqual(fila, { body: 'Pendiente: inspección dentro de los 10 días.', email: 'sub-agente@sintetico.test' })
      const otraVez = await llamar(tx, 'comentar_poliza', { poliza_id: m.poliza, texto: 'Pendiente: inspección dentro de los 10 días.' })
      assert.deepEqual(otraVez, { resultado: 'EXISTING', ya_existia: true, comentario_id, advertencias: [] })
      // El mismo texto escrito desde la app no cuenta: el agente deja el suyo.
      await tx`
        insert into policy_comment (policy_id, body, created_by_user_id)
        select ${m.poliza}, 'Llamar al cliente.', id from app_user where email = 'sub-agente@sintetico.test'`
      assert.equal((await llamar(tx, 'comentar_poliza', { poliza_id: m.poliza, texto: 'Llamar al cliente.' })).resultado, 'CREATED')
      await rechaza(llamar(tx, 'comentar_poliza', { poliza_id: m.poliza, texto: '   ' }), /hasta 5.000/)
      await rechaza(llamar(tx, 'comentar_poliza', { poliza_id: '00000000-0000-4000-8000-000000000000', texto: 'x' }), /No existe/)
    })
  })

  it('registra qué agente cargó la póliza, con lo que declaró y la aplicación conectada', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const datos = { ...alta, cliente_id: m.empresa, numero: 'SINT-AG-1', compania_id: m.aseguradora, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-12-01' }
      const { poliza_id } = await llamar<{ poliza_id: string }>(tx, 'crear_poliza', {
        ...datos, agente: 'Dot', skill: 'emision-polizas', version_skill: '1.1', documento_origen: alta.drive_url, aprobado_por: 'Manu', ejecucion_id: 'corrida-1',
      })
      const carga = await cargaDeAgenteCon(tx, quien, poliza_id)
      assert.ok(carga !== null)
      const { loadedAt, ...resto } = carga
      assert.ok(loadedAt instanceof Date)
      assert.deepEqual({ ...resto }, {
        userName: 'Manu', connection: 'OAUTH', connectedApp: 'ChatGPT', agentName: 'Dot', skillName: 'emision-polizas', skillVersion: '1.1',
        sourceDriveFileId: '1AbCdEfGhIjKlMnOpQrStUvWxYz012345', approvedBy: 'Manu', executionId: 'corrida-1', executionMode: 'SUPERVISADA', renewalModeRequested: 'MANUAL',
      })
      assert.equal(await cargaDeAgenteCon(tx, quien, m.poliza), null)

      const { cliente_id } = await llamar<{ cliente_id: string }>(tx, 'crear_cliente', { tipo: 'persona', nombre: 'Ana', apellido: 'Pérez', dni: '30123456' })
      await llamar(tx, 'comentar_poliza', { poliza_id, texto: 'Pendiente: inspección.' })
      const filas = await tx<{ tool: string; outcome: string; policy_id: string | null; party_id: string | null }[]>`
        select tool, outcome, policy_id, party_id from agent_operation order by created_at`
      assert.deepEqual(filas.map((f) => ({ ...f })), [
        { tool: 'crear_poliza', outcome: 'CREATED', policy_id: poliza_id, party_id: m.empresa },
        { tool: 'crear_cliente', outcome: 'CREATED', policy_id: null, party_id: cliente_id },
        { tool: 'comentar_poliza', outcome: 'CREATED', policy_id: poliza_id, party_id: null },
      ])

      await rechaza(llamar(tx, 'crear_poliza', { ...datos, numero: 'SINT-AG-2', modalidad: 'otra' }), /SUPERVISADA o AUTONOMA/)
      await rechaza(llamar(tx, 'crear_poliza', { ...datos, numero: 'SINT-AG-2', documento_origen: 'https://drive.google.com/drive/folders/1AbC' }), /documento_origen/)
    })
  })

  it('leer_poliza dice qué póliza rige un día, qué le falta y quién la cargó', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const leer = async (poliza_id: string, fecha?: string): Promise<Lectura> => {
        const h = HERRAMIENTAS_MCP.find((x) => x.name === 'leer_poliza')
        assert.ok(h !== undefined)
        const leida = await h.ejecutar({ principal: quien, usuarioId: '', aplicacion, conexion: tx }, { poliza_id, ...(fecha === undefined ? {} : { fecha }) })
        return JSON.parse(JSON.stringify(leida)) as Lectura
      }
      const { poliza_id: nueva } = await llamar<{ poliza_id: string }>(tx, 'renovar_poliza', {
        ...alta, poliza_anterior_id: m.poliza, numero: 'SINT-FLOTA-2', compania_id: m.aseguradora, renovacion: 'SIN_CONFIRMAR',
        inicio_vigencia: '2026-12-01', fin_vigencia: '2027-06-01', agente: 'Dot',
      })

      // La anterior ya figura Renovada, pero rige hasta su fin; la nueva figura Vigente y no empezó.
      const anterior = await leer(m.poliza, '2026-11-30')
      assert.equal(anterior.currentVersion?.status, 'RENEWED')
      assert.deepEqual(anterior.en_fecha, { fecha: '2026-11-30', rige: true, situacion: 'RIGE', poliza_que_rige: null })
      assert.deepEqual(anterior.carga, { informacion_completa: false, faltan: ['prima', 'premio', 'pdf_poliza'], agente: null })
      const antes = await leer(nueva, '2026-11-30')
      assert.equal(antes.currentVersion?.status, 'ACTIVE')
      assert.deepEqual([antes.en_fecha.rige, antes.en_fecha.situacion, antes.en_fecha.poliza_que_rige?.poliza_id], [false, 'NO_EMPEZO', m.poliza])

      // El día del cambio rige la nueva.
      const cambio = await leer(m.poliza, '2026-12-01')
      assert.deepEqual([cambio.en_fecha.rige, cambio.en_fecha.situacion], [false, 'TERMINO'])
      assert.deepEqual(cambio.en_fecha.poliza_que_rige, {
        poliza_id: nueva, numero: 'SINT-FLOTA-2', inicio_vigencia: '2026-12-01', fin_vigencia: '2027-06-01',
      })
      await tx`update policy set complete = true where id = ${nueva}`
      const vigente = await leer(nueva, '2026-12-01')
      assert.equal(vigente.en_fecha.rige, true)
      assert.deepEqual([vigente.carga.informacion_completa, vigente.carga.faltan], [true, []])
      assert.deepEqual([vigente.carga.agente?.agentName, vigente.carga.agente?.renewalModeRequested], ['Dot', 'SIN_CONFIRMAR'])

      // Anulada: de acá en adelante no rige; hacia atrás no se sabe desde cuándo.
      await tx`update policy_version set status = 'CANCELLED' where policy_id = ${m.poliza}`
      await tx`update policy_version set term_start_date = '2020-01-01', effective_from = '2020-01-01', term_end_date = '2999-12-01' where policy_id = ${m.poliza}`
      const anulada = async (fecha: string): Promise<unknown[]> => {
        const { en_fecha } = await leer(m.poliza, fecha)
        return [en_fecha.situacion, en_fecha.rige]
      }
      assert.deepEqual(await anulada('2020-07-01'), ['ANULADA', null])
      assert.deepEqual(await anulada('2999-07-01'), ['ANULADA', false])
      assert.deepEqual(await anulada('2019-07-01'), ['NO_EMPEZO', false])

      assert.match((await leer(nueva)).en_fecha.fecha, /^\d{4}-\d{2}-\d{2}$/)
      await rechaza(leer(nueva, '01/12/2026'), /AAAA-MM-DD/)
      await rechaza(leer(nueva, '2026-02-30'), /AAAA-MM-DD/)
    })
  })

  it('leer_poliza muestra la versión de la fecha cuando hubo una refacturación', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await llamar(tx, 'registrar_refacturacion', {
        ...alta, poliza_id: m.poliza, desde: '2026-09-01', inicio_vigencia: '2026-09-01', fin_vigencia: '2026-12-01', numero_endoso: 1,
      })
      const h = HERRAMIENTAS_MCP.find((x) => x.name === 'leer_poliza')
      const versionEn = async (fecha: string): Promise<{ id: string; versionNumber: number } | null | undefined> =>
        ((await h?.ejecutar({ principal: quien, usuarioId: '', aplicacion, conexion: tx }, { poliza_id: m.poliza, fecha })) as Lectura).currentVersion
      const [vieja, nueva] = [await versionEn('2026-08-31'), await versionEn('2026-09-01')]
      assert.deepEqual([vieja?.versionNumber, nueva?.versionNumber], [1, 2])
      assert.notEqual(vieja?.id, nueva?.id)
    })
  })

  it('avisa a Victoria una sola vez por cada carga exitosa de Dot, y cada aviso se marca como leído', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const integrante = async (correo: string): Promise<Principal> => {
        const u = uno(await tx<{ id: string }[]>`
          insert into app_user (email, status, auth_provider, role) values (${correo}, 'ACTIVE', 'google', 'OPERADOR') returning id`).id
        await tx`insert into user_credential (user_id, provider, subject) values (${u}, 'google', ${correo})`
        return { sub: correo, email: correo, displayName: null }
      }
      const victoria = await integrante('vgv@delcamposeguros.com')
      const emiliano = await integrante('emi.delcampo@gmail.com')
      const vigencia = { inicio_vigencia: '2026-12-01', fin_vigencia: '2027-12-01' }
      const nueva = { ...alta, ...vigencia, renovacion: 'SIN_CONFIRMAR', cliente_id: m.empresa, numero: 'SINT-AV-1', compania_id: m.aseguradora, agente: 'Dot', ejecucion_id: 'corrida-1' }
      const { poliza_id } = await llamar<{ poliza_id: string }>(tx, 'crear_poliza', nueva)
      // Nada de esto avisa: reintento, conflicto, falla, comentario posterior, otro agente ni agente sin nombre.
      assert.equal((await llamar<Conflicto>(tx, 'crear_poliza', nueva)).resultado, 'EXISTING')
      assert.equal((await llamar<Conflicto>(tx, 'crear_poliza', { ...nueva, premio: '999' })).resultado, 'CONFLICT')
      await rechaza(llamar(tx, 'crear_poliza', { ...nueva, numero: 'SINT-AV-X', cliente_id: '00000000-0000-4000-8000-00000000dead' }), /No existe un cliente/)
      await llamar(tx, 'comentar_poliza', { poliza_id, texto: 'Revisar la patente.', agente: 'Dot' })
      await llamar(tx, 'crear_poliza', { ...nueva, numero: 'SINT-AV-2', agente: 'Dorotea' })
      await llamar(tx, 'crear_poliza', { ...nueva, numero: 'SINT-AV-3', agente: undefined })

      const endoso = { ...alta, poliza_id: m.poliza, desde: '2026-09-01', inicio_vigencia: '2026-06-01', fin_vigencia: '2026-12-01', agente: 'Dot', modalidad: 'AUTONOMA', ejecucion_id: 'corrida-1' }
      await llamar(tx, 'registrar_refacturacion', endoso)
      assert.equal((await llamar<Conflicto>(tx, 'registrar_refacturacion', endoso)).resultado, 'EXISTING')
      await llamar(tx, 'renovar_poliza', { ...alta, ...vigencia, poliza_anterior_id: m.poliza, numero: 'SINT-AV-4', compania_id: m.aseguradora, agente: 'Dot (ChatGPT)', ejecucion_id: 'corrida-1' })

      const avisos = await avisosDeCargasCon(tx, victoria)
      assert.deepEqual(
        avisos?.pendientes.map((a) => [a.tool, a.agentName, a.userName, a.executionMode, a.holderName, a.insurer, a.policyNumber]),
        [
          ['renovar_poliza', 'Dot (ChatGPT)', 'Manu', 'SUPERVISADA', 'Bodega Sintética SA', 'Aseguradora Sintética', 'SINT-AV-4'],
          ['registrar_refacturacion', 'Dot', 'Manu', 'AUTONOMA', 'Bodega Sintética SA', 'Aseguradora Sintética', 'SINT-FLOTA-1'],
          ['crear_poliza', 'Dot', 'Manu', 'SUPERVISADA', 'Bodega Sintética SA', 'Aseguradora Sintética', 'SINT-AV-1'],
        ],
      )
      assert.equal(await cargasSinLeerCon(tx, victoria), 3)

      const primera = avisos.pendientes[2]
      assert.ok(primera !== undefined)
      assert.equal(primera.policyId, poliza_id)
      await marcarCargaLeidaCon(tx, quien, primera.id)
      assert.equal(await cargasSinLeerCon(tx, victoria), 3, 'la lectura de otro no cuenta')
      await marcarCargaLeidaCon(tx, victoria, primera.id)
      await marcarCargaLeidaCon(tx, victoria, primera.id)
      await marcarCargaLeidaCon(tx, victoria, 'no-es-un-id')
      const despues = await avisosDeCargasCon(tx, victoria)
      assert.deepEqual([despues?.pendientes.length, despues?.leidas.map((a) => a.id)], [2, [primera.id]])
      assert.equal(await cargasSinLeerCon(tx, victoria), 2)

      // Emiliano ve las últimas cargas, sin marcarlas ni contarlas, y no cambia lo que ve Victoria.
      await marcarCargaLeidaCon(tx, emiliano, avisos.pendientes[0]?.id ?? '')
      const deEmiliano = await avisosDeCargasCon(tx, emiliano)
      assert.deepEqual([deEmiliano?.marca, deEmiliano?.pendientes.length, deEmiliano?.leidas.length], [false, 3, 0])
      assert.equal(await cargasSinLeerCon(tx, emiliano), 0)
      assert.equal(await cargasSinLeerCon(tx, victoria), 2)
      assert.equal(uno(await tx<{ n: number }[]>`select count(*)::int as n from agent_operation_read`).n, 1, 'sólo Victoria marca')

      // Manuel, con cuya cuenta entra Dot, no los recibe.
      assert.equal(await avisosDeCargasCon(tx, quien), null)
      assert.equal(await cargasSinLeerCon(tx, quien), 0)
    })
  })

  it('si falla el registro del agente, no queda la póliza', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const valida = aplicacion
      aplicacion = { connection: 'OAUTH', connectedApp: 'x'.repeat(201) }
      try {
        await assert.rejects(
          llamar(tx, 'crear_poliza', { ...alta, cliente_id: m.empresa, numero: 'SINT-AG-3', compania_id: m.aseguradora, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-12-01' }),
          /agent_operation/,
        )
      } finally {
        aplicacion = valida
      }
      assert.equal((await tx`select 1 from policy where policy_number = 'SINT-AG-3'`).length, 0)
    })
  })

  it('SIN_CONFIRMAR carga la póliza como MANUAL con un solo aviso, aunque se repita', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const datos = { ...alta, cliente_id: m.empresa, numero: 'SINT-MOD-1', compania_id: m.aseguradora, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-12-01', renovacion: 'SIN_CONFIRMAR' }
      const primera = await llamar<{ resultado: string; poliza_id: string; advertencias: { codigo: string }[] }>(tx, 'crear_poliza', datos)
      const segunda = await llamar<{ resultado: string; advertencias: { codigo: string }[] }>(tx, 'crear_poliza', datos)
      assert.deepEqual([primera.resultado, segunda.resultado], ['CREATED', 'EXISTING'])
      for (const r of [primera, segunda]) assert.deepEqual(r.advertencias.map((x) => x.codigo), ['RENEWAL_MODE_UNCONFIRMED'])
      assert.equal(await modalidadDe(tx, primera.poliza_id), 'MANUAL')
      const comentarios = await tx<{ body: string }[]>`select body from policy_comment where policy_id = ${primera.poliza_id}`
      assert.deepEqual(comentarios.map((x) => x.body), ['Modalidad de renovación sin confirmar: cargada como MANUAL'])
      const registro = await tx<{ r: string; s: string }[]>`
        select renewal_mode_requested as r, renewal_mode_saved as s from agent_operation where policy_id = ${primera.poliza_id}`
      assert.deepEqual(registro.map((x) => [x.r, x.s]), [['SIN_CONFIRMAR', 'MANUAL'], ['SIN_CONFIRMAR', 'MANUAL']])

      await rechaza(llamar(tx, 'crear_poliza', { ...datos, numero: 'SINT-MOD-2', renovacion: undefined }), /Falta "renovacion"/)
      await rechaza(llamar(tx, 'crear_poliza', { ...datos, numero: 'SINT-MOD-2', renovacion: 'ANUAL' }), /SIN_CONFIRMAR/)
    })
  })

  it('sin modalidad, la refacturación conserva la vigente y la renovación hereda la anterior', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await tx`update policy_version set renewal_mode = 'AUTOMATIC' where policy_id = ${m.poliza}`
      const sinModalidad = { ...alta, renovacion: undefined }
      await llamar(tx, 'registrar_refacturacion', { ...sinModalidad, poliza_id: m.poliza, desde: '2026-07-01', inicio_vigencia: '2026-06-01', fin_vigencia: '2026-12-01' })
      assert.equal(await modalidadDe(tx, m.poliza), 'AUTOMATIC')
      const { poliza_id } = await llamar<{ poliza_id: string }>(tx, 'renovar_poliza', {
        ...sinModalidad, poliza_anterior_id: m.poliza, numero: 'SINT-FLOTA-2', compania_id: m.aseguradora, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-06-01',
      })
      assert.equal(await modalidadDe(tx, poliza_id), 'AUTOMATIC')
      const registro = await tx<{ r: string | null; s: string }[]>`select renewal_mode_requested as r, renewal_mode_saved as s from agent_operation where policy_id = ${poliza_id}`
      assert.deepEqual(registro.map((x) => [x.r, x.s]), [[null, 'AUTOMATIC']])
    })
  })

  it('una refacturación no borra lo que no se mandó; una renovación avisa lo que quedó vacío', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const vigente = async () =>
        uno(await tx<{ p: string | null; s: string | null; f: string | null }[]>`
          select producer as p, sum_insured::float8::text as s, payment_method as f from policy_version where policy_id = ${m.poliza} and effective_to is null`)
      // 12.500 con tres decimales: no se puede releer como doce mil quinientos.
      await tx`update policy_version set producer = 'Jimena Gonzalez', sum_insured = 12.500, currency = 'ARS', payment_method = 'Efectivo' where policy_id = ${m.poliza}`
      const { productor: _p, suma_asegurada: _s, forma_pago: _f, ...sinOpcionales } = alta
      const endoso = { ...sinOpcionales, poliza_id: m.poliza, desde: '2026-07-01', inicio_vigencia: '2026-06-01', fin_vigencia: '2026-12-01' }
      const r = await llamar<Resultados>(tx, 'registrar_refacturacion', endoso)
      assert.deepEqual([r.resultado, r.advertencias], ['CREATED', []])
      assert.deepEqual(await vigente(), { p: 'Jimena Gonzalez', s: '12.5', f: 'Efectivo' })
      assert.equal((await llamar<Resultados>(tx, 'registrar_refacturacion', endoso)).resultado, 'EXISTING')

      const renovada = await llamar<Resultados & { poliza_id: string }>(tx, 'renovar_poliza', {
        ...sinOpcionales, forma_pago: 'Debito', poliza_anterior_id: m.poliza, numero: 'SINT-FLOTA-2', compania_id: m.aseguradora, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-06-01',
      })
      assert.deepEqual(renovada.advertencias, [
        { codigo: 'FIELDS_LEFT_EMPTY', detalle: 'Quedaron vacíos y la póliza anterior los tenía: productor (Jimena Gonzalez), suma_asegurada (12.50).' },
      ])

      const enDolares = await llamar<Resultados>(tx, 'registrar_refacturacion', { ...endoso, desde: '2026-08-01', moneda: 'USD' })
      assert.deepEqual(enDolares.advertencias.map((x) => x.codigo), ['SUM_INSURED_NOT_KEPT'])
      assert.deepEqual(await vigente(), { p: 'Jimena Gonzalez', s: null, f: 'Efectivo' })
    })
  })

  /** Dos altas a la vez, con dos sesiones de verdad: confirma los datos y al final los borra. */
  const altasALaVez = async (numeros: readonly [string, string]): Promise<{ resultado: string; poliza_id: string }[]> => {
    // Con dos sesiones de verdad, así que confirma los datos y al final los borra.
    const sesiones = [postgres(databaseUrl, { max: 1, prepare: false }), postgres(databaseUrl, { max: 1, prepare: false })]
    const m = await sql.begin((tx) => sembrar(tx))
    try {
      const datos = { ...alta, cliente_id: m.empresa, compania_id: m.aseguradora, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-12-01' }
      const h = HERRAMIENTAS_POLIZAS.find((x) => x.name === 'crear_poliza')
      assert.ok(h !== undefined)
      return (await Promise.all(sesiones.map((conexion, i) => h.ejecutar({ principal: quien, aplicacion, conexion }, { ...datos, numero: numeros[i] })))) as { resultado: string; poliza_id: string }[]
    } finally {
      await Promise.all(sesiones.map((s) => s.end()))
      await sql.begin(async (tx) => {
        // Sin disparadores: la auditoría y las versiones no admiten borrado común.
        await tx`set local session_replication_role = replica`
        const usuarios = tx`select id from app_user where email = 'sub-agente@sintetico.test'`
        const polizas = tx`select id from policy where insurer_id = ${m.aseguradora}`
        await tx`delete from agent_operation where user_id in (${usuarios})`
        await tx`delete from audit_event where actor_user_id in (${usuarios})`
        await tx`delete from policy_version where policy_id in (${polizas})`
        const partes = tx`select id from party where id = ${m.empresa} or id in (select organization_party_id from insurer where id = ${m.aseguradora})`
        await tx`delete from party_role where party_id in (${partes})`
        await tx`delete from organization_profile where party_id in (${partes})`
        await tx`delete from party where id in (${partes})`
        await tx`delete from policy where insurer_id = ${m.aseguradora}`
        await tx`delete from insurer where id = ${m.aseguradora}`
        await tx`delete from user_credential where user_id in (${usuarios})`
        await tx`delete from app_user where email = 'sub-agente@sintetico.test'`
      })
    }
  }

  it('dos altas a la vez dejan una sola póliza, también con el número escrito distinto', async () => {
    for (const numeros of [['SINT-SIM-1', 'SINT-SIM-1'], ['001530268', '1530268']] as const) {
      const r = await altasALaVez(numeros)
      assert.deepEqual(r.map((x) => x.resultado).sort(), ['CREATED', 'EXISTING'])
      assert.equal(r[0]?.poliza_id, r[1]?.poliza_id)
    }
  })

  it('el mismo número con ceros, puntos o guiones no carga otra póliza, y se guarda unificado', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const datos = { ...alta, cliente_id: m.empresa, compania_id: m.aseguradora, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-12-01' }
      const primera = await llamar<{ poliza_id: string }>(tx, 'crear_poliza', { ...datos, numero: '000000272123' })
      for (const numero of ['000000272123', '0272.123', '272-123']) {
        const r = await llamar<Resultados & { poliza_id: string }>(tx, 'crear_poliza', { ...datos, numero })
        assert.deepEqual([r.resultado, r.poliza_id], ['EXISTING', primera.poliza_id])
        assert.deepEqual(r.advertencias, [{ codigo: 'NUMBER_WRITTEN_DIFFERENTLY', detalle: 'En Broker OS figura con el número 272123.' }])
      }
      const otros = await llamar<Conflicto & { poliza_id: string }>(tx, 'crear_poliza', { ...datos, numero: '272123', prima: '1' })
      assert.deepEqual([otros.resultado, otros.poliza_id, otros.diferencias.map((d) => d.campo)], ['CONFLICT', primera.poliza_id, ['prima']])
      // Renovar con el número de una póliza que ya está tampoco crea otra ni marca renovada a la anterior.
      const renovada = await llamar<Conflicto>(tx, 'renovar_poliza', { ...datos, poliza_anterior_id: m.poliza, numero: '272123' })
      assert.deepEqual([renovada.resultado, renovada.diferencias.map((d) => d.campo)], ['CONFLICT', ['poliza_anterior_id']])
      const estado = await tx<{ status: string }[]>`select status from policy_version where policy_id = ${m.poliza}`
      assert.deepEqual(estado.map((x) => x.status), ['ACTIVE'])
      const guardados = await tx<{ n: string }[]>`select policy_number as n from policy where insurer_id = ${m.aseguradora} order by 1`
      assert.deepEqual(guardados.map((x) => x.n), ['272123', 'SINT-FLOTA-1'])
    })
  })

  it('un número que sólo termina igual se carga y avisa', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const datos = { ...alta, cliente_id: m.empresa, compania_id: m.aseguradora, inicio_vigencia: '2026-12-01', fin_vigencia: '2027-12-01' }
      const corta = await llamar<Resultados & { poliza_id: string }>(tx, 'crear_poliza', { ...datos, numero: '614405' })
      assert.deepEqual(corta.advertencias, [])
      const larga = await llamar<Resultados>(tx, 'crear_poliza', { ...datos, numero: '10100614405' })
      assert.equal(larga.resultado, 'CREATED')
      assert.deepEqual(larga.advertencias.map((x) => x.codigo), ['SIMILAR_NUMBER'])
      assert.match(JSON.stringify(larga.advertencias), new RegExp(`614405 \\(poliza_id ${corta.poliza_id}\\)`))
    })
  })

  it('rechaza un alta sin Drive válido o con ids inválidos', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await rechaza(llamar(tx, 'renovar_poliza', { ...alta, poliza_anterior_id: 'x', numero: 'N', compania_id: m.aseguradora }), /poliza_anterior_id/)
      await rechaza(
        llamar(tx, 'registrar_refacturacion', { ...alta, drive_url: 'https://example.com/a.pdf', poliza_id: m.poliza, desde: '2026-07-01', inicio_vigencia: '2026-06-01', fin_vigencia: '2026-08-01' }),
        /Drive/,
      )
    })
  })
})
