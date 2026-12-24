// Los mails al cliente que salen desde una fila (propuesta «Comunicación con clientes»,
// 10/12/2026): la póliza renovada, desde Renovaciones, y el recordatorio de una cuota, desde
// Pagos. Salen del Gmail de quien toca el botón, a los mails del tomador cargados en su ficha
// (de una empresa, los de la empresa, no los de sus contactos), con un texto que la persona
// revisa antes de enviar. Cada envío queda registrado para mostrar el ícono en la fila, y el
// mail enviado se guarda como hilo en la ficha del cliente, con la etiqueta.

import type { Installment } from '@del-campo/db'
import { getOwnProfile, normalizarTelefono, policyInstallments } from '@del-campo/db'

import type { Ejecutor } from '../acceso/datos.ts'
import { conDatos } from '../acceso/datos.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import { descifrar } from '../correo/cifrado.ts'
import { puedeEtiquetar, usaDrive } from '../correo/config.ts'
import { ADJUNTO_MAXIMO, esDeGoogle, idDeArchivo, type ArchivoDeDrive, type Drive } from '../correo/drive.ts'
import { ErrorDeGoogle, PermisoRevocado, type Gmail } from '../correo/gmail.ts'
import { casillaDeUsuario, estadoDe } from '../correo/recientes.ts'
import { esDireccion, mensajeMime, type Adjunto } from '../correo/redactar.ts'
import { guardarHilo, pedirReconexion, type Casilla, type Dependencias } from '../correo/sincronizar.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import { cierre, PARRAFO_DEL_ADJUNTO, parrafoDelEnlace } from './plantillas.ts'

/** Lo que el envío necesita además del correo: Drive, para adjuntar o compartir la póliza. Sin él, va el enlace. */
export type DependenciasDeEnvio = Dependencias & { readonly drive?: (accessToken: string) => Drive }

export const ASUNTO_MAXIMO = 200
export const CUERPO_MAXIMO = 10_000
/** Los destinatarios de un mismo mail, como mucho. */
export const DESTINATARIOS_MAXIMO = 10

/**
 * Por qué se le escribe al cliente: la póliza renovada, una cuota o, desde Marketing, un
 * momento del cliente (su cumpleaños o la bienvenida, con una de sus pólizas).
 */
export type Motivo =
  | { readonly tipo: 'RENOVACION' }
  | { readonly tipo: 'PAGO'; readonly cuota: number }
  | { readonly tipo: 'CUMPLEANOS' }
  | { readonly tipo: 'BIENVENIDA' }
  | { readonly tipo: 'ANIVERSARIO' }

export type Momento = 'CUMPLEANOS' | 'BIENVENIDA' | 'ANIVERSARIO'

export interface Envio {
  /** `OTRO`: un momento que el equipo marcó a mano, sin enviarlo desde Broker OS. */
  readonly canal: 'EMAIL' | 'WHATSAPP' | 'OTRO'
  readonly motivo: 'RENOVACION' | 'PAGO' | Momento
  readonly cuota: number | null
  readonly para: string
  readonly en: Date
  /** El nombre de quien lo envió. */
  readonly por: string
  /** El mail enviado, guardado en Broker OS. */
  readonly hiloId: string | null
  /** Por WhatsApp: la conversación del mensaje. */
  readonly conversacionId: number | null
  /** Por WhatsApp: el último estado que avisó Meta (`sent`, `delivered`, `read` o `failed`), si avisó. */
  readonly entrega: string | null
  /** Por WhatsApp, si falló: el motivo que dio Meta. */
  readonly errorDeEntrega: string | null
}

/** Un teléfono del tomador, como sale por WhatsApp. */
export interface TelefonoDelCliente {
  /** El número completo, como `wa_id`: `5492615550101`. */
  readonly waId: string
  /** Cómo se le muestra a quien envía: `+54 9 2615550101`. */
  readonly mostrado: string
}

/** Por qué no se puede preparar o enviar el mail. */
export type Impedimento =
  | 'SIN_CONFIGURAR'
  | 'SIN_CONECTAR'
  /** Gmail cortó el permiso, o se conectó antes del permiso para enviar. */
  | 'RECONECTAR'
  | 'INEXISTENTE'
  /** Falta tildar «Información completa» o cargar el enlace de Drive. */
  | 'INCOMPLETA'
  /** La cuota ya está marcada como pagada. */
  | 'PAGADA'

/** La cuota del recordatorio, con lo que el modal tiene que avisar. */
export interface CuotaAvisada {
  readonly numero: number
  readonly total: number
  readonly vencimiento: string
  /** La póliza no tiene las cuotas guardadas: el importe es el premio dividido en cuotas. */
  readonly estimada: boolean
  /** Las otras cuotas impagas que ya vencieron. */
  readonly atrasadas: readonly { readonly numero: number; readonly vencimiento: string }[]
}

/**
 * Si la póliza se puede adjuntar en lugar del enlace (D-0092). El modal ofrece el interruptor
 * y, al tocarlo, cambia `parrafoDelEnlace` por `parrafoDelAdjunto` en el texto.
 */
export type AdjuntoOfrecido =
  | {
      readonly disponible: true
      readonly nombre: string
      readonly tamano: number
      readonly parrafoDelEnlace: string
      readonly parrafoDelAdjunto: string
    }
  /**
   * `RECONECTAR`: la casilla se conectó sin el permiso de Drive. `NO_ES_ARCHIVO`: el enlace es
   * una carpeta o un documento de Google. `SIN_ACCESO`: tu cuenta no lo ve en Drive.
   * `GRANDE`: pasa el tope de Gmail.
   */
  | { readonly disponible: false; readonly motivo: 'RECONECTAR' | 'NO_ES_ARCHIVO' | 'SIN_ACCESO' | 'GRANDE' }

/**
 * Si la póliza se puede compartir en Drive con los destinatarios o con cualquiera que tenga el
 * enlace (D-0092). `NO_PUEDE_COMPARTIR`:
 * Drive no le deja a tu cuenta compartirla (no sos editor, o el Workspace no lo permite).
 */
export type CompartirOfrecido =
  | { readonly disponible: true }
  | { readonly disponible: false; readonly motivo: 'RECONECTAR' | 'NO_ES_ARCHIVO' | 'SIN_ACCESO' | 'NO_PUEDE_COMPARTIR' }

export type MailAlCliente =
  | { readonly estado: Impedimento }
  | {
      readonly estado: 'LISTO'
      readonly poliza: { readonly id: string; readonly numero: string; readonly compania: string; readonly enlace: string | null }
      /** Sólo en el recordatorio de pago. */
      readonly cuota: CuotaAvisada | null
      readonly cliente: { readonly id: string; readonly nombre: string }
      /** Los mails del tomador, el principal primero; vacío si no tiene ninguno cargado. */
      readonly destinatarios: readonly string[]
      /** Cuántos mails cargados se dejaron afuera porque no son una dirección válida. */
      readonly descartados: number
      /** Las direcciones desde las que puede salir: el Gmail de quien envía y sus alias. La primera es la predeterminada. */
      readonly de: readonly Remitente[]
      readonly asunto: string
      /** El texto para la primera dirección: si tiene firma de Gmail, termina en «Saludos,» y la firma va abajo. */
      readonly cuerpo: string
      /** Lo que cierra el texto en lugar de la firma de Gmail: el nombre de quien envía y «Del Campo Broker». */
      readonly cierre: string
      /** Lo que ya se envió por el mismo motivo (de un pago, por la misma cuota). */
      readonly envios: readonly Envio[]
      /** Sólo en la renovación: si la póliza se puede adjuntar. */
      readonly adjunto: AdjuntoOfrecido | null
      /** Sólo en la renovación: si la póliza se puede compartir en Drive con el destinatario. */
      readonly compartir: CompartirOfrecido | null
    }

/** Una dirección de Gmail desde la que sale el mail, con su firma en HTML; `null` si no tiene o no se pudo leer. */
export interface Remitente {
  readonly direccion: string
  /** El nombre que Gmail pone en «De»; vacío si es el de quien envía. */
  readonly nombre: string
  readonly firma: string | null
}

export type ResultadoDeEnvio =
  | { readonly estado: 'ENVIADO'; readonly hiloId: string | null }
  /**
   * `ERROR`: Google lo rechazó y no salió. `INCIERTO`: se cortó la respuesta y puede haber
   * salido; antes de reintentar hay que mirar los Enviados. `REMITENTE`: la dirección elegida
   * en «De» ya no está entre las del Gmail de quien envía.
   */
  | { readonly estado: Impedimento | 'DESTINATARIO' | 'TEXTO' | 'ERROR' | 'INCIERTO' | 'REMITENTE' }
  /**
   * `ADJUNTO`: se pidió adjuntar la póliza y no se pudo bajar de Drive. `COMPARTIR`: se pidió
   * compartirla y Drive no lo aceptó, por ejemplo porque el mail no es una cuenta de Google.
   * En los dos casos el mail no salió.
   */
  | { readonly estado: 'ADJUNTO' | 'COMPARTIR' }

export interface PolizaDelEnvio {
  readonly id: string
  readonly numero: string
  readonly compania: string
  readonly completa: boolean
  readonly enlace: string | null
  readonly clienteId: string
  readonly cliente: string | null
  readonly nombreDePila: string | null
  readonly riesgo: string | null
  readonly inicio: string
  readonly fin: string
  readonly formaDePago: string | null
  readonly moneda: string | null
  /** El inicio de vigencia más viejo de las pólizas del tomador: desde cuándo es cliente. */
  readonly clienteDesde: string
}

/** Lo que se lee de la póliza para escribirle al cliente. */
export interface Leido {
  readonly userId: string
  readonly poliza: PolizaDelEnvio
  readonly destinatarios: readonly string[]
  readonly descartados: number
  /** Los teléfonos del tomador para WhatsApp, y cuántos cargados no son un número argentino completo. */
  readonly telefonos: readonly TelefonoDelCliente[]
  readonly telefonosDescartados: number
  readonly perfil: Awaited<ReturnType<typeof getOwnProfile>>
  readonly envios: readonly Envio[]
  /** Sólo para un pago: las cuotas de la póliza y si están guardadas o son las propuestas. */
  readonly cuotas: { readonly lista: readonly Installment[]; readonly guardadas: boolean } | null
}

type FilaDeEnvio = Omit<Envio, 'conversacionId'> & { readonly polizaId: string; readonly conversacionId: string | null }

const envios = async (tx: Ejecutor, ids: readonly string[]): Promise<(Envio & { readonly polizaId: string })[]> =>
  (
    await tx<FilaDeEnvio[]>`
      with envio as (
        select d.policy_id as "polizaId", d.channel as canal, d.reason as motivo, d.installment_number as cuota,
               d.recipient as para, d.sent_at as en, authz.nombre_integrante(d.sent_by_user_id) as por, t.id as "hiloId",
               m.wa_id, s.status as entrega, s.error_title as "errorDeEntrega", d.id
        from communication.policy_delivery d
        left join communication.email_thread t on t.id = d.email_thread_id and t.removed_at is null
        left join communication.message m on m.id = d.whatsapp_message_id
        left join communication.outbound_status s on s.wamid = m.wamid
        where d.policy_id = any(${[...ids]}::uuid[])
      ),
      -- La conversación es la del participante: su id es el menor de sus mensajes. Una vez por teléfono.
      conversacion as (
        select x.wa_id, min(x.id) as id from (
          select wa_id, id from communication.message where wa_id in (select wa_id from envio)
          union all
          select wa_id, id from communication.unsupported_message where wa_id in (select wa_id from envio)
        ) x
        group by x.wa_id
      )
      select e."polizaId", e.canal, e.motivo, e.cuota, e.para, e.en, e.por, e."hiloId", c.id as "conversacionId", e.entrega,
             e."errorDeEntrega"
      from envio e
      left join conversacion c on c.wa_id = e.wa_id
      order by e.en desc, e.id`
  ).map((f) => ({ ...f, conversacionId: f.conversacionId === null ? null : Number(f.conversacionId) }))

/**
 * Los teléfonos de la ficha como salen por WhatsApp: un número argentino completo, con el 9
 * de celular. Sin característica, o con más de un número en el campo, no se ofrece.
 */
const telefonosDeWhatsapp = (valores: readonly string[]): { telefonos: TelefonoDelCliente[]; descartados: number } => {
  const telefonos: TelefonoDelCliente[] = []
  let descartados = 0
  for (const valor of valores) {
    const t = normalizarTelefono(valor, true)
    if (t.kind !== 'ok') descartados += 1
    else if (!telefonos.some((o) => o.waId === t.normalized))
      telefonos.push({ waId: t.normalized, mostrado: `+54 9 ${t.normalized.slice(-10)}` })
  }
  return { telefonos, descartados }
}

/** Un saludo de cumpleaños o aniversario cuenta para el de este año: el del año pasado no se muestra. */
const DIAS_DE_UN_SALUDO = 30

const delMotivo = (motivo: Motivo) => (e: Envio) =>
  motivo.tipo === 'PAGO'
    ? e.motivo === 'PAGO' && e.cuota === motivo.cuota
    : motivo.tipo === 'CUMPLEANOS' || motivo.tipo === 'ANIVERSARIO'
      ? e.motivo === motivo.tipo && Date.now() - e.en.getTime() < DIAS_DE_UN_SALUDO * 86_400_000
      : e.motivo === motivo.tipo

/**
 * En una sola transacción, con lo que la persona puede ver: quién es, la póliza, su
 * tomador, sus mails y lo que ya se le envió. `null` si no es del equipo o la póliza no está.
 */
export const leerPoliza = (conexion: Conexion, principal: Principal, polizaId: string, motivo: Motivo): Promise<Leido | null> =>
  conDatos(conexion, principal, async (tx) => {
    const [yo] = await tx<{ id: string | null; equipo: boolean }[]>`select authz.usuario() as id, authz.es_admin() as equipo`
    const userId = yo?.equipo === true ? yo.id : null
    if (userId === null) return null
    const [poliza] = await tx<PolizaDelEnvio[]>`
      select p.id, p.policy_number as numero, i.canonical_name as compania, p.complete as completa,
             nullif(btrim(p.drive_url), '') as enlace, v.holder_party_id as "clienteId",
             coalesce(nullif(concat_ws(' ', pp.first_name, pp.last_name), ''), op.trade_name, op.legal_name, pa.display_name_cache)
               as cliente,
             pp.first_name as "nombreDePila", v.product_reference as riesgo,
             to_char(v.term_start_date, 'YYYY-MM-DD') as inicio, to_char(v.term_end_date, 'YYYY-MM-DD') as fin,
             v.payment_method as "formaDePago", v.currency as moneda,
             (select to_char(min(x.term_start_date), 'YYYY-MM-DD') from public.policy_version x
              where x.holder_party_id = v.holder_party_id) as "clienteDesde"
      from public.policy p
      join public.insurer i on i.id = p.insurer_id
      join lateral (
        select * from public.policy_version pv
        where pv.policy_id = p.id and pv.effective_to is null
        order by pv.version_number desc limit 1
      ) v on true
      left join public.party pa on pa.id = v.holder_party_id
      left join public.person_profile pp on pp.party_id = v.holder_party_id
      left join public.organization_profile op on op.party_id = v.holder_party_id
      where p.id = ${polizaId}`
    if (poliza === undefined) return null
    // El principal primero; el mismo mail cargado dos veces, una sola vez.
    const mails = await tx<{ direccion: string }[]>`
      select direccion from (
        select distinct on (lower(btrim(value))) lower(btrim(value)) as direccion, is_primary, created_at
        from public.contact_point
        where party_id = ${poliza.clienteId} and channel = 'EMAIL' and status = 'ACTIVE'
          and (valid_to is null or valid_to > now())
        order by lower(btrim(value)), is_primary desc, created_at
      ) m
      order by is_primary desc, created_at, direccion`
    // Lo importado de Zoho puede traer dos mails en un campo o texto suelto: no se ofrece.
    const destinatarios = mails.map((m) => m.direccion).filter(esDireccion)
    // El principal primero (el marcado en la ficha o, si no hay, el primero cargado), como en la ficha.
    const telefonos = await tx<{ valor: string }[]>`
      select value as valor from public.contact_point
      where party_id = ${poliza.clienteId} and channel in ('WHATSAPP', 'PHONE') and status = 'ACTIVE'
        and (valid_to is null or valid_to > now())
      order by is_primary desc, created_at, value collate "C", id`
    const deWhatsapp = telefonosDeWhatsapp(telefonos.map((t) => t.valor))
    const cuotas = motivo.tipo === 'PAGO' ? await policyInstallments(tx, poliza.id) : null
    return {
      userId,
      poliza,
      destinatarios,
      descartados: mails.length - destinatarios.length,
      telefonos: deWhatsapp.telefonos,
      telefonosDescartados: deWhatsapp.descartados,
      perfil: await getOwnProfile(tx),
      envios: (await envios(tx, [poliza.id])).map(({ polizaId: _, ...e }) => e).filter(delMotivo(motivo)),
      cuotas: cuotas === null ? null : { lista: cuotas.installments, guardadas: cuotas.saved },
    }
  })

/** Los envíos de cada póliza, del más nuevo al más viejo. */
export const enviosDePolizasCon = async (
  conexion: Conexion,
  principal: Principal,
  polizas: readonly string[],
): Promise<ReadonlyMap<string, readonly Envio[]>> => {
  const ids = polizas.filter(esUuid)
  if (ids.length === 0) return new Map()
  const filas = await conDatos(conexion, principal, (tx) => envios(tx, ids))
  const porPoliza = new Map<string, Envio[]>()
  for (const { polizaId, ...envio } of filas) porPoliza.set(polizaId, [...(porPoliza.get(polizaId) ?? []), envio])
  return porPoliza
}

/** Nombre y apellido de quien envía, para la firma; vacío si no lo cargó. */
export const firmaDe = (perfil: Leido['perfil']): string => (perfil?.hasDisplayName === true ? perfil.name.trim() : '')

/** El texto precargado del motivo, o por qué no se puede enviar. */
export type Redaccion =
  | { readonly estado: Impedimento }
  | { readonly asunto: string; readonly cuerpo: string; readonly cuota: CuotaAvisada | null }

export const motivoDe = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : 'error')

/**
 * Las direcciones del Gmail de la casilla, la predeterminada primero, cada una con su firma;
 * `null` si no se pudieron leer.
 */
export const remitentesDe = async (gmail: Gmail): Promise<readonly Remitente[] | null> => {
  try {
    const alias = await gmail.alias()
    return [...alias.filter((a) => a.predeterminado), ...alias.filter((a) => !a.predeterminado)].map((a) => {
      const firma = a.firma.trim()
      return { direccion: a.direccion, nombre: a.nombre.trim(), firma: firma === '' ? null : firma }
    })
  } catch (error) {
    console.error(`[envios] no se leyeron los alias de Gmail: ${motivoDe(error)}`)
    return null
  }
}

/** Sin los alias, el mail sale de la casilla y sin firma: el texto lleva el nombre. */
export const soloLaCasilla = (direccion: string): readonly Remitente[] => [{ direccion, nombre: '', firma: null }]

export const mismaDireccion = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

type MotivoDeDrive = 'RECONECTAR' | 'NO_ES_ARCHIVO' | 'SIN_ACCESO'

/** La póliza en Drive, vista con la cuenta de quien envía, o por qué no. Lo mejor posible: un error es `SIN_ACCESO`. */
const polizaEnDrive = async (
  deps: DependenciasDeEnvio,
  token: string,
  scopes: readonly string[],
  enlace: string,
): Promise<{ readonly id: string; readonly drive: Drive; readonly archivo: ArchivoDeDrive } | MotivoDeDrive> => {
  if (!usaDrive(scopes) || deps.drive === undefined) return 'RECONECTAR'
  const id = idDeArchivo(enlace)
  if (id === null) return 'NO_ES_ARCHIVO'
  const drive = deps.drive(token)
  try {
    const archivo = await drive.archivo(id)
    return archivo.tipo === 'application/vnd.google-apps.folder' ? 'NO_ES_ARCHIVO' : { id, drive, archivo }
  } catch (error) {
    console.error(`[envios] no se leyó la póliza en Drive: ${motivoDe(error)}`)
    return 'SIN_ACCESO'
  }
}

/** Un documento de Google no tiene archivo propio: se manda el enlace (Emiliano, 12/12/2026). */
const motivoParaNoAdjuntar = (archivo: ArchivoDeDrive): 'NO_ES_ARCHIVO' | 'GRANDE' | null =>
  archivo.tamano === null || esDeGoogle(archivo.tipo) ? 'NO_ES_ARCHIVO' : archivo.tamano > ADJUNTO_MAXIMO ? 'GRANDE' : null

/**
 * Lo que muestra el modal: destinatarios, las direcciones de quien envía con su firma de
 * Gmail, el texto precargado y los envíos anteriores. `redactar` recibe lo que va después
 * de «Saludos,»: el nombre de quien envía o, si la dirección predeterminada tiene firma, `null`.
 */
export const prepararMailCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  polizaId: string,
  motivo: Motivo,
  redactar: (leido: Leido, firma: string | null) => Redaccion,
): Promise<MailAlCliente> => {
  if (!esUuid(polizaId)) return { estado: 'INEXISTENTE' }
  const leido = await leerPoliza(deps.sql, principal, polizaId, motivo)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const conNombre = redactar(leido, firmaDe(leido.perfil))
  if ('estado' in conNombre) return conNombre
  const casilla = await casillaDeUsuario(deps.sql, leido.userId)
  const estado = estadoDe(casilla)
  if (casilla === null || estado !== null) return { estado: estado ?? 'SIN_CONECTAR' }
  if (casilla.refreshToken === null || !puedeEtiquetar(casilla.scopes)) return { estado: 'RECONECTAR' }

  let de: readonly Remitente[] | null = null
  let token: string | null = null
  try {
    token = await deps.tokenDeAcceso(descifrar(casilla.refreshToken, deps.clave))
    de = await remitentesDe(deps.gmail(token))
  } catch (error) {
    // Sin token no se leen los alias; el envío lo vuelve a intentar y, si hace falta, pide reconectar.
    console.error(`[envios] no se pidió el token para los alias: ${motivoDe(error)}`)
  }
  if (de === null || de.length === 0) de = soloLaCasilla(casilla.emailAddress)
  const conFirma = (de[0]?.firma ?? null) === null ? conNombre : redactar(leido, null)
  if ('estado' in conFirma) return conFirma

  const { poliza } = leido
  let adjunto: AdjuntoOfrecido | null = null
  let compartir: CompartirOfrecido | null = null
  if (motivo.tipo === 'RENOVACION' && poliza.enlace !== null) {
    const enDrive = token === null ? 'SIN_ACCESO' : await polizaEnDrive(deps, token, casilla.scopes, poliza.enlace)
    if (typeof enDrive === 'string') {
      adjunto = { disponible: false, motivo: enDrive }
      compartir = { disponible: false, motivo: enDrive }
    } else {
      const { archivo } = enDrive
      const noAdjuntar = motivoParaNoAdjuntar(archivo)
      adjunto =
        noAdjuntar !== null || archivo.tamano === null
          ? { disponible: false, motivo: noAdjuntar ?? 'NO_ES_ARCHIVO' }
          : {
              disponible: true,
              nombre: archivo.nombre,
              tamano: archivo.tamano,
              parrafoDelEnlace: parrafoDelEnlace(poliza.enlace),
              parrafoDelAdjunto: PARRAFO_DEL_ADJUNTO,
            }
      compartir = archivo.puedeCompartir ? { disponible: true } : { disponible: false, motivo: 'NO_PUEDE_COMPARTIR' }
    }
  }
  return {
    estado: 'LISTO',
    poliza: { id: poliza.id, numero: poliza.numero, compania: poliza.compania, enlace: poliza.enlace },
    cuota: conFirma.cuota,
    cliente: { id: poliza.clienteId, nombre: poliza.cliente ?? 'Cliente' },
    destinatarios: leido.destinatarios,
    descartados: leido.descartados,
    de,
    asunto: conFirma.asunto,
    cuerpo: conFirma.cuerpo,
    cierre: cierre(firmaDe(leido.perfil)).join('\n'),
    envios: leido.envios,
    adjunto,
    compartir,
  }
}

export interface PedidoDeEnvio {
  readonly polizaId: string
  /** Uno o varios destinatarios: los mails del tomador u otros que escribió quien envía. */
  readonly para: string | readonly string[]
  readonly asunto: string
  readonly cuerpo: string
  /** La dirección de Gmail desde la que sale, una de las de `MailAlCliente.de`; sin ella, la predeterminada. */
  readonly de?: string
  /** El texto se preparó para llevar abajo la firma de Gmail de esa dirección. */
  readonly conFirma?: boolean
  /** Adjuntar la póliza de Drive (sólo en la renovación). */
  readonly adjuntar?: boolean
  /** Compartir la póliza en Drive con los destinatarios, como lector (sólo en la renovación). */
  readonly compartir?: boolean
  /** Compartir la póliza en Drive con cualquiera que tenga el enlace, como lector (sólo en la renovación). */
  readonly publico?: boolean
}

/** Los destinatarios limpios y sin repetir, o `null` si falta uno, sobra o alguno no es una dirección. */
export const destinatariosDe = (para: string | readonly string[]): string[] | null => {
  const lista = [...new Set((typeof para === 'string' ? [para] : para).map((d) => d.trim().toLowerCase()).filter((d) => d !== ''))]
  return lista.length === 0 || lista.length > DESTINATARIOS_MAXIMO || !lista.every(esDireccion) ? null : lista
}

/** Comparte la póliza con cada mail y, si se pide, con cualquiera que tenga el enlace. */
const compartirEn = async (drive: Drive, id: string, con: readonly string[], publico: boolean): Promise<void> => {
  for (const email of con) await drive.compartir(id, email)
  if (publico) await drive.compartirConEnlace(id)
}

/** El token y los permisos de la casilla de Gmail de quien envía, para usar su Drive; `null` si no hay una que sirva. */
const accesoDeLaCasilla = async (
  deps: DependenciasDeEnvio,
  userId: string,
): Promise<{ readonly token: string; readonly scopes: readonly string[] } | null> => {
  const casilla = await casillaDeUsuario(deps.sql, userId)
  if (casilla === null || estadoDe(casilla) !== null || casilla.refreshToken === null) return null
  try {
    return { token: await deps.tokenDeAcceso(descifrar(casilla.refreshToken, deps.clave)), scopes: casilla.scopes }
  } catch (error) {
    console.error(`[envios] no se pidió el token para Drive: ${motivoDe(error)}`)
    return null
  }
}

/** Si quien envía puede compartir la póliza desde su Drive (para el envío por WhatsApp). */
export const compartirOfrecido = async (deps: DependenciasDeEnvio, userId: string, enlace: string): Promise<CompartirOfrecido> => {
  const acceso = await accesoDeLaCasilla(deps, userId)
  if (acceso === null) return { disponible: false, motivo: 'RECONECTAR' }
  const enDrive = await polizaEnDrive(deps, acceso.token, acceso.scopes, enlace)
  if (typeof enDrive === 'string') return { disponible: false, motivo: enDrive }
  return enDrive.archivo.puedeCompartir ? { disponible: true } : { disponible: false, motivo: 'NO_PUEDE_COMPARTIR' }
}

/** Comparte la póliza desde el Drive de quien envía; `false` si no se pudo. */
export const compartirPoliza = async (
  deps: DependenciasDeEnvio,
  userId: string,
  enlace: string,
  con: readonly string[],
  publico: boolean,
): Promise<boolean> => {
  const acceso = await accesoDeLaCasilla(deps, userId)
  if (acceso === null) return false
  const enDrive = await polizaEnDrive(deps, acceso.token, acceso.scopes, enlace)
  if (typeof enDrive === 'string') return false
  try {
    await compartirEn(enDrive.drive, enDrive.id, con, publico)
    return true
  } catch (error) {
    console.error(`[envios] Drive no compartió la póliza: ${motivoDe(error)}`)
    return false
  }
}

/**
 * Le pone la etiqueta al hilo enviado y lo guarda en la ficha del tomador; devuelve el hilo.
 * Lo mejor posible: el mail ya salió. La etiqueta va primero, así, si guardar falla, la
 * próxima copia de la casilla lo trae igual.
 */
export const guardarEnviado = async (
  deps: Dependencias,
  gmail: Gmail,
  casilla: Casilla,
  gmailThreadId: string,
  clienteId: string,
  /** La gestión o el siniestro al que va el hilo, si sale desde su ficha. */
  gestionId: string | null = null,
): Promise<string | null> => {
  await gmail.etiquetarHilo(gmailThreadId, [casilla.labelId], []).catch((error: unknown) => {
    console.error(`[envios] no se puso la etiqueta: ${motivoDe(error)}`)
  })
  await guardarHilo(deps, casilla, await gmail.hilo(gmailThreadId), true)
  const [fuente] = await deps.sql<{ hilo: string }[]>`
    select email_thread_id as hilo from communication.email_thread_source
    where mailbox_id = ${casilla.id} and gmail_thread_id = ${gmailThreadId}`
  if (fuente === undefined) return null
  // El hilo es nuevo y va a la ficha del tomador, vinculado por quien lo envió, aunque sus
  // direcciones lleven a otro cliente (el mail de una persona lleva a su empresa) o a ninguno.
  await deps.sql`
    update communication.email_thread
    set party_id = ${clienteId}, linked_at = now(), linked_by_user_id = ${casilla.userId},
        service_case_id = coalesce(${gestionId}::uuid, service_case_id)
    where id = ${fuente.hilo}
      and (party_id is distinct from ${clienteId} or linked_by_user_id is null or ${gestionId}::uuid is not null)`
  return fuente.hilo
}

/**
 * Envía el mail desde el Gmail de quien está en sesión y registra el envío. `impedimento`
 * dice si el motivo todavía vale (la póliza sigue completa, la cuota sigue impaga).
 */
export const enviarMailCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  pedido: PedidoDeEnvio,
  motivo: Motivo,
  impedimento: (leido: Leido) => Impedimento | null,
): Promise<ResultadoDeEnvio> => {
  if (!esUuid(pedido.polizaId)) return { estado: 'INEXISTENTE' }
  const asunto = pedido.asunto.trim()
  const cuerpo = pedido.cuerpo.replace(/\r\n/g, '\n').trim()
  if (asunto === '' || asunto.length > ASUNTO_MAXIMO || /[\r\n]/.test(asunto) || cuerpo === '' || cuerpo.length > CUERPO_MAXIMO)
    return { estado: 'TEXTO' }

  const leido = await leerPoliza(deps.sql, principal, pedido.polizaId, motivo)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const impedido = impedimento(leido)
  if (impedido !== null) return { estado: impedido }
  const { poliza, perfil } = leido
  // Por defecto van los mails del tomador, pero quien envía puede sacar o agregar otros.
  const para = destinatariosDe(pedido.para)
  if (para === null) return { estado: 'DESTINATARIO' }

  const casilla = await casillaDeUsuario(deps.sql, leido.userId)
  const estado = estadoDe(casilla)
  if (casilla === null || estado !== null) return { estado: estado ?? 'SIN_CONECTAR' }
  const { refreshToken } = casilla
  if (refreshToken === null || !puedeEtiquetar(casilla.scopes)) return { estado: 'RECONECTAR' }

  const fallaDeGmail = async (error: unknown, enviando: boolean): Promise<ResultadoDeEnvio> => {
    if (error instanceof PermisoRevocado) {
      await pedirReconexion(deps.sql, casilla.id)
      return { estado: 'RECONECTAR' }
    }
    // Sólo el tipo y el mensaje propio: nunca direcciones ni contenido.
    console.error(`[envios] el mail no salió o no se confirmó: ${motivoDe(error)}`)
    // Una respuesta 4xx de Google dice que no lo aceptó. Sin respuesta o con un 5xx, puede
    // haber salido: se avisa en lugar de invitar a reintentar, para no mandarlo dos veces.
    const rechazado = error instanceof ErrorDeGoogle && error.status >= 400 && error.status < 500
    return { estado: !enviando || rechazado ? 'ERROR' : 'INCIERTO' }
  }

  let gmail: Gmail
  let token: string
  try {
    token = await deps.tokenDeAcceso(descifrar(refreshToken, deps.clave))
    gmail = deps.gmail(token)
  } catch (error) {
    return fallaDeGmail(error, false)
  }

  // La dirección y su firma se leen de nuevo de Gmail: del navegador sólo llega cuál se eligió.
  // Si no se pueden leer, sale de la casilla sin firma; desde un alias, no sale.
  const leidos = await remitentesDe(gmail)
  const remitentes = leidos === null || leidos.length === 0 ? soloLaCasilla(casilla.emailAddress) : leidos
  const elegido = pedido.de?.trim() ?? ''
  const remitente = elegido === '' ? remitentes[0] : remitentes.find((r) => mismaDireccion(r.direccion, elegido))
  if (remitente === undefined) return { estado: leidos === null ? 'ERROR' : 'REMITENTE' }

  // Drive, con la cuenta de quien envía y antes del mail: si no se puede bajar o compartir la
  // póliza, no sale nada, porque el texto ya dice que va adjunta o que el enlace abre.
  let adjuntos: Adjunto[] = []
  const publico = pedido.publico === true
  const conDrive = motivo.tipo === 'RENOVACION' && (pedido.adjuntar === true || pedido.compartir === true || publico)
  if (conDrive) {
    const enDrive = poliza.enlace === null ? 'SIN_ACCESO' : await polizaEnDrive(deps, token, casilla.scopes, poliza.enlace)
    if (pedido.adjuntar === true) {
      if (typeof enDrive === 'string' || motivoParaNoAdjuntar(enDrive.archivo) !== null) return { estado: 'ADJUNTO' }
      try {
        const contenido = await enDrive.drive.contenido(enDrive.id)
        if (contenido.length > ADJUNTO_MAXIMO) return { estado: 'ADJUNTO' }
        adjuntos = [{ nombre: enDrive.archivo.nombre, tipo: enDrive.archivo.tipo, contenido }]
      } catch (error) {
        console.error(`[envios] no se bajó la póliza de Drive: ${motivoDe(error)}`)
        return { estado: 'ADJUNTO' }
      }
    }
    if (pedido.compartir === true || publico) {
      if (typeof enDrive === 'string') return { estado: 'COMPARTIR' }
      try {
        await compartirEn(enDrive.drive, enDrive.id, pedido.compartir === true ? para : [], publico)
      } catch (error) {
        console.error(`[envios] Drive no compartió la póliza: ${motivoDe(error)}`)
        return { estado: 'COMPARTIR' }
      }
    }
  }

  // Si la firma ya no está, el texto cierra con el nombre, como cuando no hay firma.
  const firma = pedido.conFirma === true ? remitente.firma : null
  const texto = pedido.conFirma === true && firma === null ? [cuerpo, ...cierre(firmaDe(perfil))].join('\n') : cuerpo
  const nombre = remitente.nombre || firmaDe(perfil) || 'Del Campo Broker'
  let raw: string
  try {
    raw = mensajeMime({ de: { nombre, direccion: remitente.direccion }, para, asunto, cuerpo: texto, firma, adjuntos })
  } catch {
    return { estado: 'DESTINATARIO' }
  }
  let enviado: { readonly id: string; readonly threadId: string }
  try {
    enviado = await gmail.enviar(raw)
  } catch (error) {
    return fallaDeGmail(error, true)
  }

  // El mail ya salió: desde acá nada devuelve error, para que nadie lo envíe dos veces.
  let envioId: string | null = null
  try {
    const [fila] = await deps.sql<{ id: string }[]>`
      insert into communication.policy_delivery (policy_id, reason, installment_number, channel, recipient, sent_by_user_id)
      values (${poliza.id}, ${motivo.tipo}, ${motivo.tipo === 'PAGO' ? motivo.cuota : null}, 'EMAIL', ${para.join(', ')}, ${casilla.userId})
      returning id`
    envioId = fila?.id ?? null
  } catch (error) {
    console.error(`[envios] el mail salió pero no se registró: ${motivoDe(error)}`)
  }
  const hiloId = await guardarEnviado(deps, gmail, { ...casilla, refreshToken }, enviado.threadId, poliza.clienteId).catch(
    (error: unknown) => {
      console.error(`[envios] el mail salió pero no se guardó en la ficha: ${motivoDe(error)}`)
      return null
    },
  )
  if (envioId !== null && hiloId !== null) {
    await deps.sql`update communication.policy_delivery set email_thread_id = ${hiloId} where id = ${envioId}`.catch(
      (error: unknown) => {
        console.error(`[envios] no se vinculó el hilo al envío: ${motivoDe(error)}`)
      },
    )
  }
  return { estado: 'ENVIADO', hiloId }
}
