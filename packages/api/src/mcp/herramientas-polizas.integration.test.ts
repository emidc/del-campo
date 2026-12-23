// Las altas de póliza del MCP como las llama el agente: por `conDatos`, a nombre de quien
// conectó el agente, contra Postgres real con datos sintéticos y cada caso revertido.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import type { Principal } from '../session/admission.ts'
import { cargaDeAgenteCon } from '../polizas/carga-de-agente.ts'
import type { ContextoPolizas } from './herramientas-polizas.ts'
import { HERRAMIENTAS_POLIZAS } from './herramientas-polizas.ts'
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

interface Resultados {
  readonly resultados: readonly { patente: string; estado: string; titular?: { cliente_id: string; nombre: string } }[]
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

  it('crea una póliza sin anterior, Vigente con el tomador indicado, y rechaza un número repetido', async () => {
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
      await rechaza(llamar(tx, 'crear_poliza', datos), /Ya existe la póliza SINT-AP-1/)
    })
  })

  it('registra una refacturación con el siguiente endoso y rechaza un número usado', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const r = await llamar<{ numero_endoso: number }>(tx, 'registrar_refacturacion', {
        ...alta, poliza_id: m.poliza, desde: '2026-07-01', inicio_vigencia: '2026-06-01', fin_vigencia: '2026-08-01',
      })
      assert.equal(r.numero_endoso, 1)
      const versiones = await tx<{ n: number }[]>`select count(*)::int as n from policy_version where policy_id = ${m.poliza}`
      assert.equal(uno(versiones).n, 2)
      await rechaza(
        llamar(tx, 'registrar_refacturacion', { ...alta, poliza_id: m.poliza, desde: '2026-08-01', numero_endoso: 1, inicio_vigencia: '2026-06-01', fin_vigencia: '2026-09-01' }),
        /próximo libre es el 2/,
      )
    })
  })

  it('suma automotores: crea, vincula los del tomador, no repite y no toca los de otro cliente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const autos = [{ patente: 'AB 121 WW', marca: 'Chevrolet', modelo: 'Onix', anio: '2017' }]
      const primera = await llamar<Resultados>(tx, 'sumar_automotores', { poliza_id: m.poliza, automotores: autos })
      assert.deepEqual(primera.resultados, [{ patente: 'AB121WW', estado: 'creado' }])
      const segunda = await llamar<Resultados>(tx, 'sumar_automotores', { poliza_id: m.poliza, automotores: autos })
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
        sourceDriveFileId: '1AbCdEfGhIjKlMnOpQrStUvWxYz012345', approvedBy: 'Manu', executionId: 'corrida-1', executionMode: 'SUPERVISADA',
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
