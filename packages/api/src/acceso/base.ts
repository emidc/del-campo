// Admisión de Broker OS en la base (T-0035, D-0022, D-0077). Dos momentos:
//
// - **Al volver de Google** (`ingresar`): la identidad (proveedor, sujeto) se busca entre
//   las credenciales; si no hay, se busca una invitación vigente para ese email
//   verificado. La regla es `decidirLogin`, pura y probada en `@del-campo/identidad`;
//   acá sólo se leen sus entradas y se aplica su resultado, en una transacción.
// - **En cada request** (`conPrincipal`): la sesión trae la identidad, no permisos. Se
//   resuelve el usuario, se asume `broker_app` y se declara el principal local a la
//   transacción. Desde ahí deciden las políticas RLS y `authz.usuario()`, que exige que la
//   persona siga ACTIVE y con rol: una baja corta el acceso en el request siguiente.
//
// Las dos lecturas previas a asumir el rol (credencial e invitación) corren con la
// conexión de la app, que es dueña de las tablas: todavía no hay principal que declarar.
// Son consultas parametrizadas por la identidad que Google acaba de firmar, nada más.

import type {
  CredencialEncontrada,
  DecisionLogin,
  EstadoUsuario,
  Identidad,
  InvitacionEncontrada,
} from '@del-campo/identidad'
import { decidirLogin, normalizarEmail } from '@del-campo/identidad'
import type postgres from 'postgres'

/** CLIENTE: usuario de una empresa en el portal (T-0064). No está en `ROLES`: se invita sólo con su empresa. */
export type Rol = 'ADMINISTRADOR' | 'OPERADOR' | 'REVISOR' | 'CLIENTE'

/** Quién consulta, una vez admitido en la base. Sólo lo construye `conPrincipal`. */
export interface PrincipalBroker {
  readonly usuarioId: string
  readonly rol: Rol
}

type Ejecutor = postgres.Sql | postgres.TransactionSql

/** Una conexión, o una transacción ya abierta: dentro de una, cada operación es un savepoint. */
export type Conexion = postgres.Sql | postgres.TransactionSql

/**
 * Abre una transacción, o un savepoint si ya hay una. Así las operaciones se componen, y
 * las pruebas las corren dentro de una transacción que después revierten (R-19).
 */
export const enTransaccion = <T>(
  conexion: Conexion,
  accion: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> =>
  ('savepoint' in conexion
    ? conexion.savepoint(accion)
    : conexion.begin(accion)) as Promise<T>

const ESTADOS: Readonly<Record<string, EstadoUsuario>> = {
  INVITED: 'INVITADO',
  ACTIVE: 'ACTIVO',
  INACTIVE: 'BAJA',
}

const estadoDe = (status: string): EstadoUsuario => {
  const estado = ESTADOS[status]
  if (estado === undefined) throw new Error(`estado de app_user desconocido: ${status}`)
  return estado
}

// ── Auditoría ─────────────────────────────────────────────────────────────────

export type Origen = 'app' | 'cli' | 'mcp'

/**
 * Un evento estructurado y mínimo: quién, qué, sobre qué y con qué resultado. Sin
 * payloads ni texto libre; la base rechaza cualquier otra cosa (0007).
 */
export interface EventoDeAuditoria {
  readonly actor: string | null
  readonly origen: Origen
  readonly accion: string
  readonly tipoObjeto: string | null
  readonly idObjeto: string | null
  readonly resultado: 'ok' | 'denied' | 'error'
  readonly motivo: string | null
}

export const auditar = async (tx: Ejecutor, evento: EventoDeAuditoria): Promise<void> => {
  await tx`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome, reason_code)
    values (${evento.actor}, ${evento.origen}, ${evento.accion}, ${evento.tipoObjeto},
            ${evento.idObjeto}, ${evento.resultado}, ${evento.motivo})
  `
}

// ── Login ─────────────────────────────────────────────────────────────────────

const buscarCredencial = async (
  tx: Ejecutor,
  identidad: Identidad,
): Promise<CredencialEncontrada | null> => {
  const [fila] = await tx<{ usuarioId: string; status: string }[]>`
    select u.id as "usuarioId", u.status
    from user_credential c join app_user u on u.id = c.user_id
    where c.provider = ${identidad.proveedor} and c.subject = ${identidad.sujeto}
  `
  return fila === undefined ? null : { usuarioId: fila.usuarioId, estadoUsuario: estadoDe(fila.status) }
}

const buscarInvitacion = async (
  tx: Ejecutor,
  email: string,
): Promise<(InvitacionEncontrada & { readonly id: string }) | null> => {
  // `for update`: dos logins simultáneos con la misma invitación no la consumen dos veces.
  const [fila] = await tx<{ id: string; usuarioId: string; email: string; venceEn: Date; status: string }[]>`
    select i.id, i.user_id as "usuarioId", i.email, i.expires_at as "venceEn", u.status
    from user_invitation i join app_user u on u.id = i.user_id
    where i.email = ${email} and i.consumed_at is null
    for update of i
  `
  if (fila === undefined) return null
  return {
    id: fila.id,
    usuarioId: fila.usuarioId,
    email: fila.email,
    venceEn: fila.venceEn.getTime(),
    estadoUsuario: estadoDe(fila.status),
  }
}

/**
 * Decide y aplica el login de una identidad que acaba de volver de Google. Un VINCULA
 * crea la credencial, consume la invitación y activa al usuario en la misma transacción.
 * Todo intento queda auditado, también los rechazados.
 */
export const ingresar = async (
  conexion: Conexion,
  identidad: Identidad,
  ahora: number = Date.now(),
): Promise<DecisionLogin> =>
  enTransaccion(conexion, async (tx) => {
    const credencial = await buscarCredencial(tx, identidad)
    const invitacion =
      credencial === null && identidad.email.trim() !== ''
        ? await buscarInvitacion(tx, normalizarEmail(identidad.email))
        : null
    const decision = decidirLogin(identidad, credencial, invitacion, ahora)

    if (decision.tipo === 'VINCULA' && invitacion !== null) {
      await tx`
        insert into user_credential (user_id, provider, subject)
        values (${decision.usuarioId}, ${identidad.proveedor}, ${identidad.sujeto})
      `
      await tx`update user_invitation set consumed_at = now() where id = ${invitacion.id}`
      await tx`update app_user set status = 'ACTIVE' where id = ${decision.usuarioId} and status = 'INVITED'`
    }

    await auditar(tx, {
      actor: decision.tipo === 'RECHAZA' ? null : decision.usuarioId,
      origen: 'app',
      accion: decision.tipo === 'VINCULA' ? 'acceso.vincular' : 'acceso.ingresar',
      tipoObjeto: decision.tipo === 'RECHAZA' ? null : 'app_user',
      idObjeto: decision.tipo === 'RECHAZA' ? null : decision.usuarioId,
      resultado: decision.tipo === 'RECHAZA' ? 'denied' : 'ok',
      motivo: decision.tipo === 'RECHAZA' ? decision.motivo : null,
    })
    return decision
  })

// ── Cada request ──────────────────────────────────────────────────────────────

export type ResultadoPrincipal<T> =
  | { readonly ok: true; readonly valor: T }
  | { readonly ok: false; readonly motivo: 'SIN_CREDENCIAL' | 'SIN_ACCESO' }

/** El único rol con el que corren las consultas de datos en modo `oidc`. */
export const ROL_RESTRINGIDO = 'broker_app'

/**
 * Falla si la transacción no corre como `broker_app` con un principal declarado. Las
 * consultas de datos del modo `oidc` la llaman antes de leer: una consulta que por error
 * recibiera la conexión de la app, que es dueña de las tablas y por eso no está sujeta a
 * RLS, falla en vez de devolver todo.
 */
export const afirmarRestringida = async (tx: Ejecutor): Promise<void> => {
  const [fila] = await tx<{ rol: string; principal: string | null }[]>`
    select current_user as rol, authz.usuario_declarado()::text as principal
  `
  if (fila?.rol !== ROL_RESTRINGIDO || fila.principal === null) {
    throw new Error('consulta de datos fuera de una transacción restringida (T-0035, D-0022)')
  }
}

/**
 * Corre `accion` como `broker_app`, con el principal declarado local a la transacción.
 * Si la persona no tiene credencial, fue dada de baja o no tiene rol, `accion` no corre.
 *
 * `set local` y `set_config(…, true)` mueren con la transacción: con el pooler en modo
 * transacción, la conexión siguiente no hereda ni el rol ni el principal (D-0022).
 *
 * Dentro de una transacción ya abierta corre en un savepoint, y `set local` vive hasta el
 * final de la transacción de afuera, no del savepoint. Por eso, al terminar sin error, se
 * restauran el rol y el principal que había antes: lo que siga en esa transacción no
 * queda como `broker_app` ni a nombre de esta persona. Si `accion` lanza, el savepoint se
 * revierte y con él el `set local`.
 */
export const conPrincipal = async <T>(
  conexion: Conexion,
  identidad: Identidad,
  accion: (tx: postgres.TransactionSql, principal: PrincipalBroker) => Promise<T>,
): Promise<ResultadoPrincipal<T>> => {
  // Sólo dentro de una transacción ya abierta hay algo que restaurar: en una transacción
  // propia, `set local` muere con el commit. Saltear la lectura y la restauración ahorra
  // tres viajes a la base por consulta, que con la base en otra región son lo que más pesa.
  const anidada = 'savepoint' in conexion
  return enTransaccion(conexion, async (tx): Promise<ResultadoPrincipal<T>> => {
    const previo = anidada
      ? (
          await tx<{ rol: string; principal: string }[]>`
            select current_user as rol, coalesce(current_setting('authz.usuario_id', true), '') as principal
          `
        )[0]
      : undefined
    if (anidada && previo === undefined) throw new Error('sin estado previo de la transacción')

    const correr = async (): Promise<ResultadoPrincipal<T>> => {
      // Un solo viaje: busca la credencial con la conexión de la app y, si la encuentra,
      // asume `broker_app` y declara el principal, ambos locales a la transacción.
      // `set_config('role', …, true)` equivale a `set local role`. La lectura de
      // `user_credential` ya ocurrió con el rol de la conexión cuando el rol cambia.
      const [credencial] = await tx<{ usuarioId: string }[]>`
        select c.user_id as "usuarioId",
               set_config('role', ${ROL_RESTRINGIDO}, true) as rol,
               set_config('authz.usuario_id', c.user_id::text, true) as principal
        from user_credential c
        where c.provider = ${identidad.proveedor} and c.subject = ${identidad.sujeto}
      `
      if (credencial === undefined) return { ok: false, motivo: 'SIN_CREDENCIAL' }

      // Otro viaje: que la persona siga ACTIVE y con rol, y la misma comprobación que
      // `afirmarRestringida` (rol `broker_app` y principal declarado).
      const [fila] = await tx<{ usuarioId: string | null; rol: Rol | null; actual: string; declarado: string | null }[]>`
        select authz.usuario() as "usuarioId", authz.rol() as rol,
               current_user as actual, authz.usuario_declarado()::text as declarado
      `
      if (fila?.usuarioId == null || fila.rol === null) return { ok: false, motivo: 'SIN_ACCESO' }
      if (fila.actual !== ROL_RESTRINGIDO || fila.declarado === null) {
        throw new Error('consulta de datos fuera de una transacción restringida (T-0035, D-0022)')
      }
      return { ok: true, valor: await accion(tx, { usuarioId: fila.usuarioId, rol: fila.rol }) }
    }

    const resultado = await correr()
    if (previo !== undefined) {
      await tx`select set_config('role', ${previo.rol}, true), set_config('authz.usuario_id', ${previo.principal}, true)`
    }
    return resultado
  })
}
