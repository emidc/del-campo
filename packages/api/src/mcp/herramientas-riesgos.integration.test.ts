// T-0062 — Las herramientas del agente de riesgos como las llama Claude: por `conDatos`, como
// `broker_app`, a nombre de quien conectó el agente. Contra Postgres real, con datos sintéticos
// y cada caso en una transacción revertida. Requiere DATABASE_URL con 0030 aplicada.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import type { Principal } from '../session/admission.ts'
import type { ContextoRiesgos } from './herramientas-riesgos.ts'
import { HERRAMIENTAS_RIESGOS } from './herramientas-riesgos.ts'
import { ErrorDeHerramienta } from './servidor.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: T-0062 requiere PostgreSQL real.')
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
  readonly otra: string
  readonly poliza: string
  readonly endoso: string
}

const sembrar = async (tx: postgres.TransactionSql): Promise<Mundo> => {
  const org = async (nombre: string): Promise<string> => {
    const id = uno(await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', ${nombre}) returning id`).id
    await tx`insert into organization_profile (party_id, legal_name) values (${id}, ${nombre})`
    return id
  }
  const empresa = await org('Bodega Sintética SA')
  const otra = await org('Otra Sintética SA')
  const insurer = uno(
    await tx<{ id: string }[]>`insert into insurer (organization_party_id, canonical_name) values (${await org('Aseguradora Sintética')}, 'Aseguradora Sintética') returning id`,
  ).id
  const poliza = uno(await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${insurer}, 'SINT-TRO-1') returning id`).id
  await tx`
    insert into policy_version (policy_id, version_number, effective_from, holder_party_id, product_reference,
                                term_start_date, term_end_date, renewal_mode, status, source_event_type)
    values (${poliza}, 1, '2026-08-17', ${empresa}, 'TODO RIESGO OPERATIVO', '2026-08-17', '2027-08-17', 'MANUAL', 'ACTIVE', 'ISSUANCE')
  `
  const endoso = uno(
    await tx<{ id: string }[]>`
      insert into endorsement (policy_id, number, kind, effective_from, source_reference)
      values (${poliza}, '0001', 'MODIFICACION', '2026-09-29', 'sintetico:0001') returning id
    `,
  ).id
  const usuario = uno(
    await tx<{ id: string }[]>`
      insert into app_user (email, status, auth_provider, role, display_name)
      values ('sub-agente@sintetico.test', 'ACTIVE', 'google', 'OPERADOR', 'Manu') returning id
    `,
  ).id
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario}, 'google', 'sub-agente')`
  return { empresa, otra, poliza, endoso }
}

const herramienta = (nombre: string) => {
  const h = HERRAMIENTAS_RIESGOS.find((x) => x.name === nombre)
  if (h === undefined) throw new Error(`no existe ${nombre}`)
  return h
}

const llamar = async <T = Record<string, unknown>>(tx: postgres.TransactionSql, nombre: string, argumentos: Record<string, unknown>): Promise<T> => {
  const contexto: ContextoRiesgos = { principal: quien, conexion: tx, aplicacion: { connection: 'TOKEN', connectedApp: null } }
  // Como lo recibe el agente: en JSON.
  return JSON.parse(JSON.stringify(await herramienta(nombre).ejecutar(contexto, argumentos))) as T
}

const rechaza = async (promesa: Promise<unknown>, patron: RegExp): Promise<void> => {
  await assert.rejects(promesa, (error) => {
    assert.ok(error instanceof ErrorDeHerramienta, String(error))
    assert.match(error.message, patron)
    return true
  })
}

describe('herramientas MCP del agente de riesgos (T-0062)', () => {
  it('el agente carga ubicación, condiciones, coberturas, relevamiento y conclusión, y lo lee firmado', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const { ubicacion_id: hotel } = await llamar<{ ubicacion_id: string }>(tx, 'registrar_ubicacion', {
        cliente_id: m.empresa, nombre: 'Hotel', localidad: 'Tupungato', provincia: 'Mendoza',
      })
      const { condicion_ids: condiciones } = await llamar<{ condicion_ids: string[] }>(tx, 'registrar_condiciones', {
        cliente_id: m.empresa,
        condiciones: [
          { ubicacion_id: hotel, atributo: 'subsuelo', valor: 'si', estado: 'declarado', fuente: 'cliente', observado_el: '2026-11-17' },
          { ubicacion_id: hotel, atributo: 'carga_ve', valor: 'probable', estado: 'PROPUESTO', fuente: 'AGENTE' },
        ],
      })
      const { cobertura_ids: coberturas } = await llamar<{ cobertura_ids: string[] }>(tx, 'registrar_coberturas', {
        poliza_id: m.poliza,
        coberturas: [
          { tipo: 'SUBLIMITE', cobertura: 'Inundación', monto: 1000000, moneda: 'usd', rige_desde: '2026-08-17', documento: 'Póliza TRO', pagina_o_clausula: 'p. 4' },
          { tipo: 'EXCLUSION', cobertura: 'Granizo sobre viñedos', rige_desde: '2026-08-17', documento: 'Póliza TRO', pagina_o_clausula: 'Cláusula 12' },
        ],
      })
      const [inundacion, granizo] = coberturas
      await llamar(tx, 'registrar_coberturas', {
        poliza_id: m.poliza, endoso_id: m.endoso,
        coberturas: [{ tipo: 'SUBLIMITE', cobertura: 'Inundación', monto: 2000000, moneda: 'USD', rige_desde: '2026-09-29', reemplaza_id: inundacion, documento: 'Endoso 0001', pagina_o_clausula: 'p. 1' }],
      })
      await llamar(tx, 'registrar_relevamiento', {
        cliente_id: m.empresa, ubicacion_id: hotel, fecha_visita: '2026-11-17', realizado_por: 'Del Campo',
        hallazgos: [{ sector: 'Sala de bombas', tema: 'bomba_incendio', aspecto: 'PRUEBA', resultado: 'NO_VERIFICADO', prioridad: 'ALTA', descripcion: 'Sin registro de prueba semanal' }],
      })
      const { conclusion_id: _c, estado } = await llamar<{ conclusion_id: string; estado: string }>(tx, 'registrar_conclusion', {
        cliente_id: m.empresa, ubicacion_id: hotel, nivel: 2, enunciado: 'El hotel está expuesto a inundación del subsuelo.',
        nota_id: 'cli-004', evidencia: [{ condicion_id: condiciones[0] }],
      })
      assert.equal(estado, 'RESPALDADA')
      const pendiente = await llamar<{ estado: string }>(tx, 'registrar_conclusion', {
        cliente_id: m.empresa, nivel: 3, poliza_id: m.poliza, sentido: 'NO_CUBRE',
        enunciado: 'No se ve cobertura de remoción de escombros.', nota_id: 'LIM-001',
        falta: 'Condiciones particulares y endosos vigentes de la póliza TRO',
      })
      assert.equal(pendiente.estado, 'PENDIENTE')
      const excluido = await llamar<{ estado: string }>(tx, 'registrar_conclusion', {
        cliente_id: m.empresa, nivel: 3, poliza_id: m.poliza, sentido: 'NO_CUBRE',
        enunciado: 'El granizo sobre viñedos está excluido.', nota_id: 'CLI-004', evidencia: [{ cobertura_id: granizo }],
      })
      assert.equal(excluido.estado, 'RESPALDADA')

      const vigentes = await llamar<{ coberturas: { coverage: string; limitAmount: string | null; confirmed: boolean }[] }>(
        tx, 'leer_coberturas_poliza', { poliza_id: m.poliza, fecha: '2026-10-01' },
      )
      assert.deepEqual(vigentes.coberturas.map((c) => [c.coverage, c.limitAmount, c.confirmed]), [
        ['Granizo sobre viñedos', null, false],
        ['Inundación', '2000000', false],
      ])

      const vista = await llamar<{
        ubicaciones: unknown[]; condiciones: { status: string }[]; relevamientos: { findings: unknown[] }[]
        conclusiones: { agent: string; status: string; review: string | null }[]
      }>(tx, 'leer_riesgos_empresa', { cliente_id: m.empresa })
      assert.equal(vista.ubicaciones.length, 1)
      assert.deepEqual(vista.condiciones.map((c) => c.status).sort(), ['DECLARADO', 'PROPUESTO'])
      assert.equal(vista.relevamientos[0]?.findings.length, 1)
      assert.deepEqual(vista.conclusiones.map((c) => [c.agent, c.status, c.review]), [
        ['riesgos@1', 'RESPALDADA', null],
        ['riesgos@1', 'PENDIENTE', null],
        ['riesgos@1', 'RESPALDADA', null],
      ])
      const firmas = await tx<{ agent: string | null; email: string }[]>`
        select f.agent, u.email from location_fact f join app_user u on u.id = f.created_by_user_id where f.party_id = ${m.empresa}`
      assert.deepEqual(firmas.map((f) => [f.agent, f.email]), [['riesgos@1', 'sub-agente@sintetico.test'], ['riesgos@1', 'sub-agente@sintetico.test']])

      const cartera = await llamar<{ resultados: { result: string; companies: number }[] }>(tx, 'cifras_de_cartera', { tema: 'bomba_incendio', aspecto: 'PRUEBA' })
      assert.deepEqual(cartera.resultados, [{ result: 'NO_VERIFICADO', companies: 1 }])
    })
  })

  it('no deja concluir "no cubre" por ausencia, ni caracterizar sin la condición declarada', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const { cobertura_ids: [sublimite] } = await llamar<{ cobertura_ids: string[] }>(tx, 'registrar_coberturas', {
        poliza_id: m.poliza,
        coberturas: [{ tipo: 'SUBLIMITE', cobertura: 'Inundación', monto: 1, moneda: 'USD', rige_desde: '2026-08-17', documento: 'Póliza', pagina_o_clausula: 'p. 4' }],
      })
      const { condicion_ids: [propuesta] } = await llamar<{ condicion_ids: string[] }>(tx, 'registrar_condiciones', {
        cliente_id: m.empresa, condiciones: [{ atributo: 'zona_inundable', valor: 'si', estado: 'PROPUESTO', fuente: 'AGENTE' }],
      })
      await rechaza(
        llamar(tx, 'registrar_conclusion', {
          cliente_id: m.empresa, nivel: 3, poliza_id: m.poliza, sentido: 'NO_CUBRE', enunciado: 'No cubre remoción de escombros',
          nota_id: 'LIM-001', evidencia: [{ cobertura_id: sublimite }],
        }),
        /no alcanza/,
      )
      await rechaza(
        llamar(tx, 'registrar_conclusion', { cliente_id: m.empresa, nivel: 3, enunciado: 'x', nota_id: 'LIM-001' }),
        /poliza_id/,
      )
      await rechaza(
        llamar(tx, 'registrar_conclusion', {
          cliente_id: m.empresa, nivel: 2, enunciado: 'Expuesta a inundación', nota_id: 'CLI-004', evidencia: [{ condicion_id: propuesta }],
        }),
        /declarada por el cliente o confirmada/,
      )
      await rechaza(
        llamar(tx, 'registrar_conclusion', { cliente_id: m.empresa, nivel: 2, enunciado: 'x', nota_id: 'nota-libre' }),
        /nota_id/,
      )
      // La evidencia de otra empresa no sirve.
      await rechaza(
        llamar(tx, 'registrar_conclusion', {
          cliente_id: m.otra, nivel: 2, enunciado: 'x', nota_id: 'CLI-004', evidencia: [{ condicion_id: propuesta }],
        }),
        /no es de esa empresa/,
      )
      const conclusiones = await tx`select 1 from risk_conclusion where party_id in (${m.empresa}, ${m.otra})`
      assert.equal(conclusiones.length, 0)
    })
  })

  it('las reglas de la base llegan al agente como un motivo legible', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await rechaza(
        llamar(tx, 'registrar_condiciones', {
          cliente_id: m.empresa, condiciones: [{ atributo: 'rociadores', valor: 'si', estado: 'CONFIRMADO', fuente: 'CLIENTE' }],
        }),
        /CONFIRMADO necesita fuente VISITA/,
      )
      await rechaza(
        llamar(tx, 'registrar_condiciones', {
          cliente_id: m.empresa, condiciones: [{ atributo: 'rociadores', valor: 'si', estado: 'DECLARADO', fuente: 'AGENTE' }],
        }),
        /agente va con fuente AGENTE y estado PROPUESTO/,
      )
      await rechaza(
        llamar(tx, 'registrar_condiciones', { cliente_id: m.empresa, condiciones: [{ atributo: 'Zona Inundable', estado: 'DESCONOCIDO', fuente: 'CLIENTE' }] }),
        /condiciones\[0\]: "atributo"/,
      )
      await rechaza(
        llamar(tx, 'registrar_coberturas', {
          poliza_id: m.poliza, coberturas: [{ tipo: 'SUBLIMITE', cobertura: 'Robo', monto: 5, rige_desde: '2026-08-17', documento: 'P', pagina_o_clausula: 'p. 1' }],
        }),
        /monto va con su moneda/,
      )
    })
  })

  it('crea, edita sólo lo enviado, da de baja y comenta ítems de las listas', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const { item_id: item } = await llamar<{ item_id: string }>(tx, 'guardar_item_riesgo', {
        cliente_id: m.empresa, lista: 'RIESGO', codigo: 'r1', campos: { riesgo: 'Incendio en sala de barricas', impacto: '4' },
      })
      await rechaza(
        llamar(tx, 'guardar_item_riesgo', { cliente_id: m.empresa, lista: 'RIESGO', codigo: 'R1', campos: { riesgo: 'Otro' } }),
        /Ya hay un ítem R1/,
      )
      await rechaza(
        llamar(tx, 'guardar_item_riesgo', { cliente_id: m.empresa, lista: 'RIESGO', codigo: 'R2', campos: { puntaje: '80' } }),
        /no tiene: puntaje/,
      )
      await rechaza(
        llamar(tx, 'guardar_item_riesgo', { cliente_id: m.empresa, lista: 'RIESGO', codigo: 'R2', campos: { impacto: 'Alto' } }),
        /"Alto" no sirve: Impacto va de 1 a 5/,
      )
      await llamar(tx, 'guardar_item_riesgo', { cliente_id: m.empresa, lista: 'RIESGO', item_id: item, campos: { impacto: '5', probabilidad: '2', vulnerabilidad: '3', sector: 'Bodega' } })
      await llamar(tx, 'guardar_item_riesgo', { cliente_id: m.empresa, lista: 'RIESGO', item_id: item, campos: { sector: '' }, dar_de_baja: true })
      await llamar(tx, 'comentar_item_riesgo', { cliente_id: m.empresa, item_id: item, texto: 'Revisar con Manuel' })
      await rechaza(llamar(tx, 'comentar_item_riesgo', { cliente_id: m.otra, item_id: item, texto: 'x' }), /No hay un ítem/)

      const vista = await llamar<{ items: { fields: Record<string, string>; score: number | null; retired: boolean; versions: number; updatedByAgent: string; comments: { agent: string }[] }[] }>(
        tx, 'leer_riesgos_empresa', { cliente_id: m.empresa },
      )
      const [r1] = vista.items
      assert.ok(r1)
      assert.deepEqual(r1.fields, { riesgo: 'Incendio en sala de barricas', impacto: '5', probabilidad: '2', vulnerabilidad: '3' })
      assert.equal(r1.score, 30)
      assert.equal(r1.retired, true)
      assert.equal(r1.versions, 4)
      assert.equal(r1.updatedByAgent, 'riesgos@1')
      assert.deepEqual(r1.comments.map((c) => c.agent), ['riesgos@1'])
    })
  })

  it('guarda la fecha objetivo como fecha, el plazo en texto en el disparador y el estado de la acción', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await rechaza(
        llamar(tx, 'guardar_item_riesgo', { cliente_id: m.empresa, lista: 'ACCION', codigo: 'A01', campos: { fecha_objetivo: '30 días' } }),
        /"30 días" no sirve: Fecha objetivo va como fecha AAAA-MM-DD; un plazo en texto va en el disparador/,
      )
      await llamar(tx, 'guardar_item_riesgo', {
        cliente_id: m.empresa, lista: 'ACCION', codigo: 'A01',
        campos: { accion: 'Probar la bomba de incendio', fecha_objetivo: '2027-01-15', disparador: 'Antes de la próxima bajada', estado: 'pendiente' },
      })
      const vista = await llamar<{ items: { list: string; fields: Record<string, string>; statusSince: string | null }[] }>(
        tx, 'leer_riesgos_empresa', { cliente_id: m.empresa },
      )
      const a01 = vista.items.find((i) => i.list === 'ACCION')
      assert.ok(a01)
      assert.equal(a01.fields.fecha_objetivo, '2027-01-15')
      assert.equal(a01.fields.estado, 'Pendiente')
      assert.ok(a01.statusSince !== null)
    })
  })

  const NADIE = '00000000-0000-4000-8000-000000000001'
  const fila = { tipo: 'COBERTURA', cobertura: 'Incendio', monto: 100, moneda: 'USD', rige_desde: '2026-08-17', documento: 'Póliza', pagina_o_clausula: 'p. 1' }
  const DOT = { agente: 'Dot', skill: 'coberturas-del-campo', version_skill: 'V0.1.0', aprobado_por: 'Manuel', ejecucion_id: 'corrida-1', documento_origen: 'archivo-sintetico-1' }

  interface Carga {
    readonly resultado: string
    readonly conciliada: boolean
    readonly guardadas: number
    readonly resumen: Readonly<Record<string, number>>
    readonly ubicaciones_pendientes: readonly string[]
    readonly advertencias: readonly { readonly codigo: string }[]
    readonly anuladas: number
    readonly anulaciones: readonly { readonly estado: string; readonly motivo: string | null }[]
    readonly cobertura_ids: readonly (string | null)[]
    readonly filas: readonly {
      readonly estado: string
      readonly cobertura_id: string | null
      readonly repeticion: number
      readonly motivo: string | null
      readonly diferencias: readonly { readonly campo: string; readonly existente: string | null; readonly pedido: string | null }[]
    }[]
  }
  const cargar = (tx: postgres.TransactionSql, datos: Record<string, unknown>) => llamar<Carga>(tx, 'registrar_coberturas', { ...DOT, ...datos })
  const cuantasFilas = async (tx: postgres.TransactionSql, poliza: string) => (await tx`select 1 from policy_coverage where policy_id = ${poliza}`).length

  interface Lectura {
    readonly poliza: { readonly numero: string; readonly inicio_vigencia: string; readonly fecha_en_vigencia: boolean }
    readonly alcance: { readonly acceso_comprobado: boolean; readonly cargadas_en_total: number; readonly rigen_en_la_fecha: number }
    readonly coberturas: readonly { readonly coverage: string; readonly limitAmount: string; readonly agent: string; readonly loadedBy: string }[]
    readonly historial?: readonly { readonly limitAmount: string }[]
  }

  it('una lista vacía es que no hay nada; sin acceso o sin póliza es un error', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await rechaza(llamar(tx, 'leer_coberturas_poliza', { poliza_id: NADIE }), /No existe una póliza/)
      await rechaza(llamar(tx, 'leer_riesgos_empresa', { cliente_id: NADIE }), /No existe un cliente/)
      await rechaza(llamar(tx, 'registrar_coberturas', { poliza_id: NADIE, coberturas: [fila] }), /No existe una póliza/)
      await rechaza(llamar(tx, 'registrar_ubicacion', { cliente_id: NADIE, nombre: 'Planta' }), /No existe un cliente/)

      const vacia = await llamar<Lectura>(tx, 'leer_coberturas_poliza', { poliza_id: m.poliza, fecha: '2026-09-01' })
      assert.equal(vacia.poliza.numero, 'SINT-TRO-1')
      assert.deepEqual([vacia.alcance.acceso_comprobado, vacia.alcance.cargadas_en_total, vacia.coberturas.length], [true, 0, 0])

      // Un usuario que no es del equipo no recibe una lista vacía.
      await tx`update app_user set role = 'REVISOR' where email = ${'sub-agente@sintetico.test'}`
      await rechaza(llamar(tx, 'leer_coberturas_poliza', { poliza_id: m.poliza }), /no puede leer/)
    })
  })

  it('una póliza que no empezó informa lo cargado, y el historial trae lo reemplazado', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const { cobertura_ids: [base] } = await llamar<{ cobertura_ids: string[] }>(tx, 'registrar_coberturas', { ...DOT, poliza_id: m.poliza, coberturas: [fila] })
      const antes = await llamar<Lectura>(tx, 'leer_coberturas_poliza', { poliza_id: m.poliza, fecha: '2026-08-01' })
      assert.deepEqual([antes.poliza.fecha_en_vigencia, antes.alcance.cargadas_en_total, antes.alcance.rigen_en_la_fecha], [false, 1, 0])
      assert.equal(antes.historial, undefined)

      // Un endoso con efecto desde el inicio reemplaza el mismo día.
      await llamar(tx, 'registrar_coberturas', { ...DOT, poliza_id: m.poliza, coberturas: [{ ...fila, monto: 200, documento: 'Endoso 1', reemplaza_id: base }] })
      const inicio = await llamar<Lectura>(tx, 'leer_coberturas_poliza', { poliza_id: m.poliza, fecha: '2026-08-17', historial: true })
      assert.deepEqual(inicio.coberturas.map((c) => [c.limitAmount, c.agent, c.loadedBy]), [['200', 'dot@0.1.0', 'Manu']])
      assert.deepEqual(inicio.historial?.map((c) => c.limitAmount), ['100', '200'])
      const doble = await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...fila, monto: 300, rige_desde: '2026-09-01', reemplaza_id: base }] })
      assert.deepEqual([doble.resultado, doble.filas[0]?.estado], ['CONFLICT', 'CONFLICTO'])
      assert.match(doble.filas[0]?.motivo ?? '', /ya fue reemplazada/)
    })
  })

  it('la carga queda en el registro de agentes, y el agente de riesgos sigue sin declarar nada', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const deDot = await llamar<{ advertencias: unknown[] }>(tx, 'registrar_coberturas', { ...DOT, poliza_id: m.poliza, coberturas: [fila] })
      assert.deepEqual(deDot.advertencias, [])
      const deRiesgos = await llamar<{ cobertura_ids: string[]; advertencias: { codigo: string }[] }>(tx, 'registrar_coberturas', { poliza_id: m.poliza, coberturas: [{ ...fila, cobertura: 'Robo' }] })
      assert.equal(deRiesgos.cobertura_ids.length, 1)
      assert.deepEqual(deRiesgos.advertencias.map((x) => x.codigo), ['METADATOS_FALTANTES'])
      const operaciones = await tx`
        select tool, agent_name, skill_name, skill_version, approved_by, execution_id, source_drive_file_id from agent_operation where policy_id = ${m.poliza} order by created_at`
      assert.deepEqual(operaciones.map((o) => ({ ...o })), [
        { tool: 'registrar_coberturas', agent_name: 'Dot', skill_name: 'coberturas-del-campo', skill_version: 'V0.1.0', approved_by: 'Manuel', execution_id: 'corrida-1', source_drive_file_id: 'archivo-sintetico-1' },
        { tool: 'registrar_coberturas', agent_name: null, skill_name: null, skill_version: null, approved_by: null, execution_id: null, source_drive_file_id: null },
      ])
      // La aprobación de la carga no confirma las coberturas.
      const filas = await tx`select agent, confirmed_at from policy_coverage where policy_id = ${m.poliza} order by coverage`
      assert.deepEqual(filas.map((f) => [f.agent as string, f.confirmed_at as null]), [['dot@0.1.0', null], ['riesgos@1', null]])

      await rechaza(llamar(tx, 'registrar_coberturas', { ...DOT, agente: undefined, poliza_id: m.poliza, coberturas: [fila] }), /Falta "agente"/)
      await rechaza(llamar(tx, 'registrar_coberturas', { agente: 'Dot', poliza_id: m.poliza, coberturas: [fila] }), /version_skill/)
    })
  })

  it('una ubicación repetida devuelve la existente y una dudosa no se elige sola', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      interface R { readonly estado: string; readonly ubicacion_id?: string; readonly candidatas?: readonly { readonly id: string }[] }
      const registrar = (datos: Record<string, unknown>) => llamar<R>(tx, 'registrar_ubicacion', { ...DOT, cliente_id: m.empresa, ...datos })
      const cuantas = async () => (await tx`select 1 from client_location where party_id = ${m.empresa}`).length
      const lujan = { nombre: 'Depósito', direccion: 'Ruta 7, km 1050', localidad: 'Luján de Cuyo', provincia: 'Mendoza' }

      assert.equal((await registrar({ ...lujan, solo_comprobar: true })).estado, 'NUEVA')
      assert.equal(await cuantas(), 0)
      assert.equal((await tx`select 1 from agent_operation where party_id = ${m.empresa}`).length, 0)

      const creada = await registrar(lujan)
      const repetida = await registrar({ nombre: 'DEPOSITO ', direccion: 'ruta 7 km 1050', localidad: 'Lujan de Cuyo' })
      assert.deepEqual([creada.estado, repetida.estado, repetida.ubicacion_id], ['CREADA', 'EXISTENTE', creada.ubicacion_id])

      // Nombre genérico sin domicilio, con otro domicilio, u otro nombre en el mismo domicilio.
      const maipu = { nombre: 'Depósito', direccion: 'San Martín 100', localidad: 'Maipú' }
      for (const dudosa of [{ nombre: 'Depósito' }, { nombre: 'Depósito', direccion: 'Ruta 7, km 1050' }, maipu, { ...lujan, nombre: 'Bodega vieja' }, { nombre: 'Depósito', es_otra: true }]) {
        const r = await registrar(dudosa)
        assert.deepEqual([r.estado, r.ubicacion_id, r.candidatas?.map((c) => c.id)], ['AMBIGUA', undefined, [creada.ubicacion_id]], JSON.stringify(dudosa))
      }
      assert.equal(await cuantas(), 1)

      // Con la confirmación de una persona se crea, y repetirlo no la duplica.
      const otra = await registrar({ ...maipu, es_otra: true })
      const reintento = await registrar({ ...maipu, es_otra: true })
      assert.deepEqual([otra.estado, reintento.estado, reintento.ubicacion_id], ['CREADA', 'EXISTENTE', otra.ubicacion_id])
      assert.equal((await registrar({ nombre: 'depósito' })).candidatas?.length, 2)

      // Sin domicilio y sin parecidas se crea; el reintento la muestra en vez de duplicarla.
      const finca = await registrar({ nombre: 'Finca' })
      assert.deepEqual((await registrar({ nombre: 'Finca' })).candidatas?.map((c) => c.id), [finca.ubicacion_id])
      // Las de otra empresa no son candidatas.
      assert.equal((await registrar({ ...lujan, cliente_id: m.otra })).estado, 'CREADA')
    })
  })

  it('repetir la carga no duplica: ni completa, ni parcial, ni en otro orden', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const coberturas = Array.from({ length: 40 }, (_, i) => ({ ...fila, cobertura: `Capital ${String(i)}`, monto: i }))
      assert.equal((await cargar(tx, { poliza_id: m.poliza, coberturas: coberturas.slice(0, 10) })).guardadas, 10)
      const resto = await cargar(tx, { poliza_id: m.poliza, coberturas })
      assert.deepEqual([resto.guardadas, resto.resumen.existentes, resto.conciliada], [30, 10, true])
      const otraVez = await cargar(tx, { poliza_id: m.poliza, coberturas: [...coberturas].reverse() })
      assert.deepEqual([otraVez.resultado, otraVez.guardadas, otraVez.conciliada], ['EXISTING', 0, true])
      assert.deepEqual([...otraVez.cobertura_ids].reverse(), resto.cobertura_ids)
      assert.equal(await cuantasFilas(tx, m.poliza), 40)
    })
  })

  it('las coberturas que el contrato repite se cargan con su número, y el orden no las cruza', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const sinNumero = await cargar(tx, { poliza_id: m.poliza, coberturas: [fila, fila] })
      assert.deepEqual([sinNumero.guardadas, sinNumero.resumen.conflictos], [0, 2])

      const [cien, doscientos] = [{ ...fila, repeticion: 1 }, { ...fila, monto: 200, repeticion: 2 }]
      const primera = await cargar(tx, { poliza_id: m.poliza, coberturas: [cien, doscientos] })
      assert.equal(primera.guardadas, 2)
      // Las mismas dos, leídas al revés: el número cambió de fila y el contenido no.
      const alReves = await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...doscientos, repeticion: 1 }, { ...cien, repeticion: 2 }] })
      assert.deepEqual([alReves.guardadas, alReves.conciliada], [0, true])
      assert.deepEqual(alReves.cobertura_ids, [...primera.cobertura_ids].reverse())
      // Y una tercera igual a la primera se distingue.
      const tercera = await cargar(tx, { poliza_id: m.poliza, coberturas: [cien, doscientos, { ...fila, repeticion: 3 }] })
      assert.deepEqual([tercera.guardadas, await cuantasFilas(tx, m.poliza)], [1, 3])
    })
  })

  it('distingue un conflicto, un detalle contractual distinto y un cambio de página', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const base = { ...fila, franquicia: 'USD 10', detalle: 'Incluye mercadería a la intemperie' }
      const { cobertura_ids: [cargada] } = await cargar(tx, { poliza_id: m.poliza, coberturas: [base] })

      const pagina = await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...base, cobertura: 'INCENDIO', pagina_o_clausula: 'p. 9' }] })
      assert.deepEqual([pagina.conciliada, pagina.filas[0]?.estado, pagina.cobertura_ids[0]], [true, 'EXISTENTE_CON_OTRA_REFERENCIA', cargada])
      assert.deepEqual(pagina.filas[0]?.diferencias, [{ campo: 'pagina_o_clausula', existente: 'p. 1', pedido: 'p. 9' }])

      const robo = { ...fila, cobertura: 'Robo' }
      const detalle = await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...base, detalle: 'Excluye mercadería a la intemperie' }, robo] })
      assert.deepEqual(detalle.filas.map((f) => f.estado), ['DIFERENCIA_CONTRACTUAL', 'NUEVA'])
      assert.deepEqual([detalle.conciliada, detalle.guardadas, detalle.cobertura_ids[0]], [false, 1, null])
      assert.deepEqual(detalle.advertencias.map((x) => x.codigo), ['REQUIERE_REVISION'])
      assert.deepEqual(detalle.filas[0]?.diferencias.map((d) => [d.campo, d.existente, d.pedido]), [['detalle', base.detalle, 'Excluye mercadería a la intemperie']])

      const conflicto = await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...base, monto: 999 }, { ...fila, cobertura: 'Cristales' }] })
      assert.deepEqual([conflicto.resultado, conflicto.guardadas, conflicto.conciliada], ['CONFLICT', 0, false])
      assert.deepEqual(conflicto.filas[0]?.diferencias.map((d) => d.campo), ['monto'])
      assert.equal(await cuantasFilas(tx, m.poliza), 2)

      // La misma con otra fecha y sin decir que reemplaza: casi seguro falta reemplaza_id.
      const suelta = await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...base, monto: 300, rige_desde: '2026-10-01' }] })
      assert.match(suelta.filas[0]?.motivo ?? '', /reemplaza_id/)
      // Un reemplazo que no cambia nada, como el que arma quien relee y vuelve a cargar.
      const vacio = await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...base, rige_desde: '2026-10-01', reemplaza_id: cargada }] })
      assert.match(vacio.filas[0]?.motivo ?? '', /no cambia nada/)
    })
  })

  it('comprueba la historia completa con cero ubicaciones, sin escribir, y después la carga', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const propuesta = [
        { ...fila, ref: 'chacayes', ubicacion_ref: 'chacayes', item: '12' },
        { ...fila, ref: 'traslado', monto: 150, rige_desde: '2026-09-29', documento: 'Endoso 1', ubicacion_ref: 'diamante', item: '3', reemplaza_ref: 'chacayes' },
        { ...fila, cobertura: 'Robo', reemplaza_ref: 'no-esta' },
      ]
      const previa = await cargar(tx, { poliza_id: m.poliza, solo_comprobar: true, coberturas: propuesta })
      assert.deepEqual(previa.filas.map((f) => f.estado), ['NUEVA', 'NUEVA', 'REFERENCIA_FALTANTE'])
      assert.deepEqual(previa.ubicaciones_pendientes, ['chacayes', 'diamante'])
      assert.deepEqual([previa.resultado, previa.conciliada, previa.guardadas, previa.resumen.nuevas], ['COMPROBADO', false, 0, 2])
      assert.equal(await cuantasFilas(tx, m.poliza), 0)
      assert.equal((await tx`select 1 from agent_operation where policy_id = ${m.poliza}`).length, 0)
      await rechaza(cargar(tx, { poliza_id: m.poliza, coberturas: propuesta }), /ubicacion_ref/)

      const ubicar = async (cliente: string, nombre: string) =>
        (await llamar<{ ubicacion_id: string }>(tx, 'registrar_ubicacion', { ...DOT, cliente_id: cliente, nombre })).ubicacion_id
      const reales = { chacayes: await ubicar(m.empresa, 'Finca Chacayes'), diamante: await ubicar(m.empresa, 'Finca Diamante') }
      const definitiva = propuesta.slice(0, 2).map((f, i) => ({ ...f, ubicacion_ref: undefined, ubicacion_id: i === 0 ? reales.chacayes : reales.diamante }))
      const carga = await cargar(tx, { poliza_id: m.poliza, coberturas: definitiva })
      assert.deepEqual([carga.guardadas, carga.conciliada], [2, true])
      assert.deepEqual([(await cargar(tx, { poliza_id: m.poliza, coberturas: definitiva })).guardadas], [0])
      const en = async (fecha: string) =>
        (await llamar<{ coberturas: { locationName: string; itemNumber: string; limitAmount: string }[] }>(tx, 'leer_coberturas_poliza', { poliza_id: m.poliza, fecha })).coberturas
          .map((c) => [c.locationName, c.itemNumber, c.limitAmount])
      assert.deepEqual(await en('2026-09-28'), [['Finca Chacayes', '12', '100']])
      assert.deepEqual(await en('2026-09-29'), [['Finca Diamante', '3', '150']])

      // Una ubicación de otra empresa no entra por la herramienta ni por la base.
      const ajena = await ubicar(m.otra, 'Ajena')
      const rechazada = await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...fila, cobertura: 'Robo', ubicacion_id: ajena }] })
      assert.deepEqual([rechazada.guardadas, rechazada.filas[0]?.estado], [0, 'REFERENCIA_FALTANTE'])
    })
  })

  interface Vigente { readonly coverage: string; readonly limitAmount: string | null; readonly locationName: string | null; readonly itemNumber: string | null; readonly kind: string }
  interface ConHistorial { readonly coberturas: readonly Vigente[]; readonly alcance: { readonly cargadas_en_total: number; readonly anuladas_por_error: number }; readonly historial: readonly (Vigente & { readonly isRemoval: boolean; readonly voidedAt: string | null; readonly voidedBy: string | null; readonly voidReason: string | null })[] }
  const leer = (tx: postgres.TransactionSql, poliza: string, fecha: string) => llamar<ConHistorial>(tx, 'leer_coberturas_poliza', { poliza_id: poliza, fecha, historial: true })

  it('una baja contractual termina la cobertura desde su fecha, y puede volver con una fila nueva', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const { cobertura_ids: [base] } = await cargar(tx, { poliza_id: m.poliza, coberturas: [fila] })
      const baja = { rige_desde: '2026-10-10', documento: 'Endoso 2', pagina_o_clausula: 'p. 1' }
      const r = await cargar(tx, { poliza_id: m.poliza, bajas: [{ ...baja, reemplaza_id: base }] })
      assert.deepEqual([r.guardadas, r.conciliada], [1, true])
      const hay = async (fecha: string) => (await leer(tx, m.poliza, fecha)).coberturas.map((c) => c.limitAmount)
      assert.deepEqual([await hay('2026-10-09'), await hay('2026-10-10'), await hay('2027-01-01')], [['100'], [], []])

      assert.deepEqual([(await cargar(tx, { poliza_id: m.poliza, bajas: [{ ...baja, reemplaza_id: base }] })).guardadas], [0])
      const otraFecha = await cargar(tx, { poliza_id: m.poliza, bajas: [{ ...baja, rige_desde: '2026-11-01', reemplaza_id: base }] })
      assert.match(otraFecha.filas[0]?.motivo ?? '', /ya fue reemplazada/)
      const sobreBaja = await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...fila, rige_desde: '2026-12-01', reemplaza_id: r.cobertura_ids[0] }] })
      assert.match(sobreBaja.filas[0]?.motivo ?? '', /ya está dada de baja/)
      await rechaza(cargar(tx, { poliza_id: m.poliza, bajas: [baja] }), /la cobertura que termina/)
      await rechaza(cargar(tx, { poliza_id: m.poliza }), /Mandar "coberturas", "bajas" o "anulaciones"/)

      await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...fila, monto: 120, rige_desde: '2026-12-01', documento: 'Endoso 3' }] })
      assert.deepEqual([await hay('2026-11-30'), await hay('2026-12-01')], [[], ['120']])
    })
  })

  it('un error de carga se anula: no rigió en ninguna fecha y queda quién lo corrigió', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const inexistente = { ...fila, cobertura: 'Terrorismo' }
      const { cobertura_ids: [mal] } = await cargar(tx, { poliza_id: m.poliza, coberturas: [inexistente] })
      const anular = { poliza_id: m.poliza, anulaciones: [{ cobertura_id: mal, motivo: 'La póliza no la tiene' }] }
      const previa = await cargar(tx, { ...anular, solo_comprobar: true })
      assert.deepEqual([previa.anuladas, previa.conciliada, previa.anulaciones[0]?.estado], [0, false, 'A_ANULAR'])
      const hecha = await cargar(tx, anular)
      assert.deepEqual([hecha.resultado, hecha.anuladas, hecha.anulaciones[0]?.estado], ['CREATED', 1, 'ANULADA'])
      const otraVez = await cargar(tx, anular)
      assert.deepEqual([otraVez.anuladas, otraVez.conciliada, otraVez.anulaciones[0]?.estado], [0, true, 'YA_ANULADA'])

      const lectura = await leer(tx, m.poliza, '2026-08-17')
      assert.deepEqual([lectura.coberturas.length, lectura.alcance.cargadas_en_total, lectura.alcance.anuladas_por_error], [0, 0, 1])
      const [h] = lectura.historial
      assert.deepEqual([h?.voidReason, h?.voidedBy, h?.voidedAt !== null, h?.isRemoval], ['La póliza no la tiene', 'Manu', true, false])

      // Repetir la carga vieja no la trae de vuelta, salvo que una persona lo confirme.
      const vieja = await cargar(tx, { poliza_id: m.poliza, coberturas: [inexistente] })
      assert.match(vieja.filas[0]?.motivo ?? '', /se anuló por error de carga: La póliza no la tiene/)
      assert.equal((await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...inexistente, aunque_anulada: true }] })).guardadas, 1)
    })
  })

  it('al anular un reemplazo vuelve a regir lo anterior, y la correcta entra en la misma llamada', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const cambio = { ...fila, rige_desde: '2026-09-29', documento: 'Endoso 1', reemplaza_ref: 'a' }
      const { cobertura_ids: [a, b] } = await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...fila, ref: 'a' }, { ...cambio, monto: 9999 }] })
      const { cobertura_ids: [c] } = await cargar(tx, { poliza_id: m.poliza, coberturas: [{ ...cambio, monto: 300, rige_desde: '2026-11-01', reemplaza_ref: undefined, reemplaza_id: b }] })

      const suelta = await cargar(tx, { poliza_id: m.poliza, anulaciones: [{ cobertura_id: b, motivo: 'Monto mal leído' }] })
      assert.deepEqual([suelta.anuladas, suelta.anulaciones[0]?.estado], [0, 'CONFLICTO'])
      const correccion = {
        poliza_id: m.poliza,
        anulaciones: [{ cobertura_id: b, motivo: 'Monto mal leído' }, { cobertura_id: c, motivo: 'Reemplazaba a la mal leída' }],
        coberturas: [
          { ...cambio, ref: 'b', monto: 200, reemplaza_ref: undefined, reemplaza_id: a },
          { ...cambio, monto: 300, rige_desde: '2026-11-01', reemplaza_ref: 'b' },
        ],
      }
      const r = await cargar(tx, correccion)
      assert.deepEqual([r.anuladas, r.guardadas, r.conciliada], [2, 2, true], JSON.stringify(r))
      const en = async (fecha: string) => (await leer(tx, m.poliza, fecha)).coberturas.map((x) => x.limitAmount)
      assert.deepEqual([await en('2026-09-28'), await en('2026-09-29'), await en('2026-11-01')], [['100'], ['200'], ['300']])
      const reintento = await cargar(tx, correccion)
      assert.deepEqual([reintento.anuladas, reintento.guardadas, reintento.conciliada], [0, 0, true])

      // Lo que confirmó el equipo no lo anula un agente.
      const [ultima] = await tx<{ id: string }[]>`select id from policy_coverage where policy_id = ${m.poliza} and limit_amount = 300 and voided_at is null`
      await tx`update policy_coverage set confirmed_at = now(), confirmed_by_user_id = created_by_user_id where id = ${ultima?.id ?? ''}`
      const confirmada = await cargar(tx, { poliza_id: m.poliza, anulaciones: [{ cobertura_id: ultima?.id, motivo: 'x' }] })
      assert.match(confirmada.anulaciones[0]?.motivo ?? '', /ya confirmó/)
    })
  })

  it('reconstruye una póliza con cuatro endosos sin tocar la póliza', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await tx`update policy_version set status = 'RENEWED', premium = 10000, total_premium = 13000 where policy_id = ${m.poliza}`
      const administrativo = async () => ({
        versiones: (await tx`select version_number, effective_from::text, effective_to::text, status, premium::text, total_premium::text, endorsement_id from policy_version where policy_id = ${m.poliza} order by 1`).map((v) => ({ ...v })),
        endosos: (await tx`select id from endorsement where policy_id = ${m.poliza}`).length,
      })
      const antes = await administrativo()

      // 13 ubicaciones y 24 capitales por USD 11.528.000: once con dos y dos con uno.
      const lugares: string[] = []
      for (let i = 1; i <= 13; i++)
        lugares.push((await llamar<{ ubicacion_id: string }>(tx, 'registrar_ubicacion', { ...DOT, cliente_id: m.empresa, nombre: i === 12 ? 'Finca Chacayes' : `Finca ${String(i)}` })).ubicacion_id)
      const capital = (lugar: number, bien: string, monto: number) => ({ ...fila, ubicacion_id: lugares[lugar - 1], item: String(lugar), bien, monto, ref: `${String(lugar)}-${bien}` })
      const emision = Array.from({ length: 13 }, (_, i) => i + 1).flatMap((l) =>
        l === 11 ? [capital(l, 'Edificio', 200_000)]
        : l === 13 ? [capital(l, 'Edificio', 235_000)]
        : [capital(l, 'Edificio', l === 1 ? 593_000 : 500_000), capital(l, 'Maquinaria', 500_000)])
      const sublimite = { ...fila, tipo: 'SUBLIMITE', cobertura: 'Granizo', monto: 50_000 }
      const historia = {
        poliza_id: m.poliza,
        coberturas: [
          ...emision,
          { ...sublimite, ref: 'granizo' },
          // Endoso 1, con efecto desde el inicio; endoso 2, otro cambio; el 3 es impositivo y no mueve coberturas.
          { ...sublimite, ref: 'granizo-1', monto: 80_000, documento: 'Endoso 1', reemplaza_ref: 'granizo' },
          { ...sublimite, monto: 90_000, rige_desde: '2026-10-01', documento: 'Endoso 2', reemplaza_ref: 'granizo-1' },
          { ...capital(2, 'Maquinaria', 500_000), ref: 'traslado', rige_desde: '2026-10-01', documento: 'Endoso 2', reemplaza_ref: '1-Maquinaria' },
        ],
        bajas: [
          { reemplaza_ref: '11-Edificio', rige_desde: '2026-10-01', documento: 'Endoso 2', pagina_o_clausula: 'p. 2' },
          { reemplaza_ref: '13-Edificio', rige_desde: '2026-12-01', documento: 'Endoso 4', pagina_o_clausula: 'p. 1' },
        ],
      }
      const previa = await cargar(tx, { ...historia, solo_comprobar: true })
      assert.deepEqual([previa.resumen.nuevas, previa.resumen.conflictos], [30, 0], JSON.stringify(previa.filas.filter((f) => f.motivo !== null)))
      assert.equal((await cargar(tx, historia)).guardadas, 30)
      assert.deepEqual([(await cargar(tx, historia)).guardadas], [0])

      const composicion = async (fecha: string) => {
        const { coberturas } = await leer(tx, m.poliza, fecha)
        const capitales = coberturas.filter((c) => c.kind === 'COBERTURA')
        return [new Set(capitales.map((c) => c.locationName)).size, capitales.length, capitales.reduce((n, c) => n + Number(c.limitAmount), 0), coberturas.find((c) => c.kind === 'SUBLIMITE')?.limitAmount]
      }
      assert.deepEqual(await composicion('2026-08-17'), [13, 24, 11_528_000, '80000'])
      assert.deepEqual(await composicion('2026-10-01'), [12, 23, 11_328_000, '90000'])
      assert.deepEqual(await composicion('2026-12-01'), [11, 22, 11_093_000, '90000'])
      const { coberturas, historial } = await leer(tx, m.poliza, '2026-12-01')
      assert.equal(historial.find((c) => c.kind === 'SUBLIMITE')?.limitAmount, '50000')
      assert.deepEqual([coberturas.filter((c) => c.locationName === 'Finca 1').length, coberturas.filter((c) => c.locationName === 'Finca 2').length], [1, 3])
      assert.deepEqual(new Set(coberturas.filter((c) => c.locationName === 'Finca Chacayes').map((c) => c.itemNumber)), new Set(['12']))
      assert.deepEqual(await administrativo(), antes)
    })
  })
})
