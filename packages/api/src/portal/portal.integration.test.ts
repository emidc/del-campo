// T-0064 — El portal de empresa contra Postgres real, con datos sintéticos y cada caso en una
// transacción revertida. La regla que no se negocia: un cliente nunca ve datos de otra
// empresa. Requiere DATABASE_URL con 0041 aplicada.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { AccesoDenegado } from '../acceso/datos.ts'
import { resolverUsuarioMcp } from '../mcp/tokens.ts'
import { carteraDeRiesgosCon, comentarItemCon, crearItemCon, darDeBajaItemCon, editarItemCon, riesgosDeEmpresaCon } from '../riesgos/seccion.ts'
import type { Principal } from '../session/admission.ts'
import { accesosDeEmpresaCon, comentarEnPortalCon, invitarAlPortalCon, panelDeEmpresaCon, quitarDelPortalCon, rolDeCon } from './portal.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: T-0064 requiere PostgreSQL real.')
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

const principal = (sub: string): Principal => ({ sub, email: `${sub}@sintetico.test`, displayName: null })
const equipo = principal('sub-portal-equipo')
const cliente = principal('sub-portal-cliente')

const usuario = async (tx: postgres.TransactionSql, sub: string, rol: string): Promise<string> => {
  const [fila] = await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name)
    values (${`${sub}@sintetico.test`}, 'ACTIVE', 'google', ${rol}, ${rol === 'CLIENTE' ? 'Laura de Bodega A' : 'Manu'}) returning id
  `
  if (fila === undefined) throw new Error('sin usuario')
  await tx`insert into user_credential (user_id, provider, subject) values (${fila.id}, 'google', ${sub})`
  return fila.id
}

const empresa = async (tx: postgres.TransactionSql, nombre: string): Promise<string> => {
  const [fila] = await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', ${nombre}) returning id`
  if (fila === undefined) throw new Error('sin empresa')
  await tx`insert into organization_profile (party_id, legal_name) values (${fila.id}, ${nombre})`
  return fila.id
}

interface Escenario {
  readonly a: string
  readonly b: string
  readonly clienteId: string
  readonly equipoId: string
}

/** Dos empresas con ítems en todas las listas, una persona del equipo y una cliente de la empresa A. */
const sembrar = async (tx: postgres.TransactionSql): Promise<Escenario> => {
  const equipoId = await usuario(tx, equipo.sub, 'ADMINISTRADOR')
  const clienteId = await usuario(tx, cliente.sub, 'CLIENTE')
  const a = await empresa(tx, 'Bodega A Sintética')
  const b = await empresa(tx, 'Bodega B Sintética')
  await tx`insert into client_assignment (user_id, client_party_id, assigned_by) values (${clienteId}, ${a}, ${equipoId})`
  for (const parte of [a, b]) {
    assert.equal(await crearItemCon(tx, equipo, parte, 'RIESGO', 'R1', { riesgo: 'Incendio', probabilidad: '3', impacto: '5', vulnerabilidad: '4', fuentes: 'Notas de visita' }), 'guardado')
    assert.equal(await crearItemCon(tx, equipo, parte, 'ACCION', 'A1', { accion: 'Hidrantes' }), 'guardado')
    assert.equal(await crearItemCon(tx, equipo, parte, 'ACCION', 'A2', { accion: 'Negociar tasa', vista_cliente: 'No' }), 'guardado')
    assert.equal(await crearItemCon(tx, equipo, parte, 'TRANSFERENCIA', 'T1', { cobertura: 'Incendio' }), 'guardado')
    assert.equal(await crearItemCon(tx, equipo, parte, 'RETENCION', 'RT1', { retencion: 'Deducible' }), 'guardado')
    assert.equal(await crearItemCon(tx, equipo, parte, 'FUENTE', 'F1', { fuente: 'Notas internas' }), 'guardado')
  }
  return { a, b, clienteId, equipoId }
}

const idDe = async (tx: postgres.TransactionSql, parte: string, codigo: string): Promise<string> => {
  const item = (await riesgosDeEmpresaCon(tx, equipo, parte)).items.find((i) => i.code === codigo)
  assert.ok(item, `sin ${codigo}`)
  return item.id
}

describe('portal de empresa (T-0064)', () => {
  it('la cliente ve sólo el panel de su empresa: tres listas, sin columnas internas ni comentarios internos', async () => {
    await descartable(async (tx) => {
      const { a, b } = await sembrar(tx)
      const r1 = await idDe(tx, a, 'R1')
      assert.equal(await comentarItemCon(tx, equipo, a, r1, 'Nota interna'), 'guardado')
      assert.equal(await comentarItemCon(tx, equipo, a, r1, 'Para que lo vea la empresa', true), 'guardado')
      assert.equal(await comentarItemCon(tx, equipo, b, await idDe(tx, b, 'R1'), 'De la otra empresa', true), 'guardado')

      assert.equal(await rolDeCon(tx, cliente), 'CLIENTE')
      const panel = await panelDeEmpresaCon(tx, cliente)
      assert.ok(panel)
      assert.equal(panel.empresa.partyId, a)
      assert.equal(panel.empresa.name, 'Bodega A Sintética')
      assert.deepEqual(panel.items.map((i) => i.code).sort(), ['A1', 'R1', 'T1'])
      const riesgo = panel.items.find((i) => i.code === 'R1')
      assert.ok(riesgo)
      assert.equal(riesgo.fields.fuentes, undefined)
      assert.deepEqual(riesgo.comments.map((c) => c.body), ['Para que lo vea la empresa'])
    })
  })

  it('la cliente no llega a nada de otra empresa ni a lo demás de Broker OS', async () => {
    await descartable(async (tx) => {
      const { a, b } = await sembrar(tx)
      const r1DeB = await idDe(tx, b, 'R1')
      assert.equal(await comentarEnPortalCon(tx, cliente, r1DeB, 'Hola'), 'inexistente')
      assert.equal(await comentarItemCon(tx, cliente, b, r1DeB, 'Hola', true), 'inexistente')
      assert.equal(await crearItemCon(tx, cliente, b, 'RIESGO', 'R9', { riesgo: 'Robo' }).catch(() => 'rechazado'), 'rechazado')
      assert.equal((await riesgosDeEmpresaCon(tx, cliente, b)).items.length, 0)
      // Tampoco edita ni da de baja los de su propia empresa: la base no lo deja.
      const r1DeA = (await panelDeEmpresaCon(tx, cliente))?.items.find((i) => i.code === 'R1')
      assert.ok(r1DeA)
      assert.equal(await editarItemCon(tx, cliente, a, r1DeA.id, 'RIESGO', { riesgo: 'Otro' }).catch(() => 'rechazado'), 'rechazado')
      assert.equal(await darDeBajaItemCon(tx, cliente, a, r1DeA.id, true).catch(() => 'rechazado'), 'rechazado')
      assert.equal((await carteraDeRiesgosCon(tx, cliente)).length, 0)
      const partes = await tx.savepoint(async (sp) => {
        await sp`select set_config('role', 'broker_app', true), set_config('authz.usuario_id', (select id::text from app_user where email = ${cliente.email}), true)`
        return sp<{ id: string }[]>`select id from party where id = ${b}`
      })
      assert.equal(partes.length, 0)
      assert.equal(await resolverUsuarioMcp(tx, (await tx<{ id: string }[]>`select id from app_user where email = ${cliente.email}`)[0]?.id ?? ''), null)
    })
  })

  it('la cliente comenta un ítem de su empresa y el equipo lo ve marcado como de la empresa', async () => {
    await descartable(async (tx) => {
      const { a, equipoId } = await sembrar(tx)
      const a1 = await idDe(tx, a, 'A1')
      assert.equal(await comentarEnPortalCon(tx, cliente, a1, '  '), 'vacio')
      assert.equal(await comentarEnPortalCon(tx, cliente, a1, 'Ya pedimos presupuesto'), 'guardado')
      // Una acción oculta para el cliente no se comenta desde el portal.
      assert.equal(await comentarEnPortalCon(tx, cliente, await idDe(tx, a, 'A2'), 'Hola'), 'inexistente')
      // Un comentario interno, aunque lo intente por otro camino, la base no se lo deja escribir.
      assert.equal(await comentarItemCon(tx, cliente, a, a1, 'Interno', false).catch(() => 'rechazado'), 'rechazado')

      const delEquipo = (await riesgosDeEmpresaCon(tx, equipo, a)).items.find((i) => i.code === 'A1')
      assert.ok(delEquipo)
      assert.deepEqual(delEquipo.comments.map((c) => [c.body, c.fromClient, c.forClient, c.authorName]), [['Ya pedimos presupuesto', true, true, 'Laura de Bodega A']])

      // Una compañera de la misma empresa ve el comentario como de la empresa, con el nombre.
      const companeraId = await usuario(tx, 'sub-portal-companera', 'CLIENTE')
      await tx`insert into client_assignment (user_id, client_party_id, assigned_by) values (${companeraId}, ${a}, ${equipoId})`
      const vista = (await panelDeEmpresaCon(tx, principal('sub-portal-companera')))?.items.find((i) => i.code === 'A1')
      assert.deepEqual(vista?.comments.map((c) => [c.fromClient, c.authorName]), [[true, 'Laura de Bodega A']])
      assert.equal((await carteraDeRiesgosCon(tx, equipo)).find((i) => i.id === a1)?.pendingClientComment, true)
    })
  })

  it('un operador no da acceso; un administrador se lo devuelve a quien se lo quitaron', async () => {
    await descartable(async (tx) => {
      const { a, clienteId } = await sembrar(tx)
      const operador = principal('sub-portal-operador')
      await usuario(tx, operador.sub, 'OPERADOR')
      assert.equal(await invitarAlPortalCon(tx, operador, a, 'otra@bodega-a.test'), 'ACTOR_NO_AUTORIZADO')
      assert.equal(await quitarDelPortalCon(tx, operador, a, clienteId), 'ACTOR_NO_AUTORIZADO')
      assert.equal(await quitarDelPortalCon(tx, equipo, a, clienteId), null)
      assert.equal(await invitarAlPortalCon(tx, equipo, a, cliente.email), null)
      assert.equal((await panelDeEmpresaCon(tx, cliente))?.empresa.partyId, a)
    })
  })

  it('un administrador invita y quita a personas de la empresa; sólo a las de esa empresa', async () => {
    await descartable(async (tx) => {
      const { a, b, clienteId } = await sembrar(tx)
      assert.equal(await invitarAlPortalCon(tx, equipo, a, 'nueva@bodega-a.test'), null)
      assert.equal(await invitarAlPortalCon(tx, equipo, a, 'nueva@bodega-a.test'), 'YA_EXISTE')
      assert.equal(await invitarAlPortalCon(tx, equipo, a, 'sin-arroba'), 'EMAIL_INVALIDO')
      const accesos = await accesosDeEmpresaCon(tx, equipo, a)
      assert.equal(accesos.administro, true)
      assert.deepEqual(accesos.usuarios.map((u) => [u.email, u.status]), [
        ['nueva@bodega-a.test', 'INVITED'],
        [cliente.email, 'ACTIVE'],
      ])
      assert.equal((await accesosDeEmpresaCon(tx, equipo, b)).usuarios.length, 0)
      assert.equal(await quitarDelPortalCon(tx, equipo, b, clienteId), 'USUARIO_INEXISTENTE')
      assert.equal(await quitarDelPortalCon(tx, equipo, a, clienteId), null)
      await assert.rejects(panelDeEmpresaCon(tx, cliente), AccesoDenegado)
    })
  })
})
