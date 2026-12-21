// La póliza renovada y el recordatorio de pago por WhatsApp, desde la fila (propuesta
// «Comunicación con clientes»; plantillas aprobadas por Meta el 12/12/2026). Salen siempre
// con la plantilla aprobada, con la ventana de 24 h abierta o cerrada, al teléfono de la ficha
// del tomador (de una empresa, el de la empresa). Quien envía revisa la vista previa y puede
// cambiar el saludo y, en el recordatorio, el importe. El mensaje queda en la conversación,
// a nombre de quien tocó el botón, y el envío se registra para mostrarlo en la fila.

import { todayInMendoza } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import { sendTemplate, type Phase, type ReplyResult } from '../comunicacion/application/reply.ts'
import { MAX_VARIABLE, limpiarVariable, partesDe, problemaDePlantilla, type NombreDePlantilla, type Parte } from '../comunicacion/domain/plantillas.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import { envioConfigurado, type EnvioConfigurado } from '../comunicacion/seccion.ts'
import { sql } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import { dependenciasDeDrive } from '../correo/entrada.ts'
import type { CompartirOfrecido, CuotaAvisada, DependenciasDeEnvio, Envio, Impedimento, Leido, Momento, Motivo, TelefonoDelCliente } from './mail.ts'
import { compartirOfrecido, compartirPoliza, firmaDe, leerPoliza } from './mail.ts'
import { cuotaDelAviso, esCuota } from './pago.ts'
import { aniosComoCliente } from '../marketing/reglas.ts'
import { diaYMes, fechaCorta, importeEnTexto, saludoDe, textoDeAnios } from './plantillas.ts'

/** Una variable de la plantilla, con su valor precargado. Las editables las puede cambiar quien envía. */
export interface VariableDePlantilla {
  readonly numero: number
  readonly etiqueta: string
  readonly valor: string
  readonly editable: boolean
}

export type WhatsappAlCliente =
  | { readonly estado: Impedimento }
  | {
      readonly estado: 'LISTO'
      readonly poliza: { readonly id: string; readonly numero: string; readonly compania: string; readonly enlace: string | null }
      /** Sólo en el recordatorio de pago. */
      readonly cuota: CuotaAvisada | null
      readonly cliente: { readonly id: string; readonly nombre: string }
      /** Los teléfonos del tomador; vacío si no tiene ninguno que sirva. */
      readonly telefonos: readonly TelefonoDelCliente[]
      /** Cuántos teléfonos cargados no son un número argentino completo. */
      readonly descartados: number
      /** El texto aprobado, en partes, para la vista previa. */
      readonly partes: readonly Parte[]
      readonly variables: readonly VariableDePlantilla[]
      /** Lo que ya se envió por el mismo motivo (de un pago, por la misma cuota), por cualquier canal. */
      readonly envios: readonly Envio[]
      /**
       * Sólo en la renovación: si se puede compartir la póliza en Drive, desde la cuenta de
       * quien envía, con el mail principal del asegurado (`null` si no tiene) o con cualquiera
       * que tenga el enlace.
       */
      readonly compartir: { readonly mail: string | null; readonly ofrecido: CompartirOfrecido } | null
      /**
       * Sólo en el recordatorio de pago: la plantilla con el link de pago, para cambiar a ella
       * desde el modal. Lleva una variable más, el link, que escribe quien envía.
       */
      readonly conLink: { readonly partes: readonly Parte[]; readonly variable: VariableDePlantilla } | null
    }

export interface PedidoDeWhatsapp {
  readonly polizaId: string
  /** El teléfono elegido, como `wa_id`. */
  readonly para: string
  /** La clave de idempotencia del modal: el mismo pedido no sale dos veces. */
  readonly clave: string
  /** Lo escrito en las variables editables, por número. */
  readonly valores: Readonly<Record<number, string>>
  /** Compartir la póliza en Drive con el mail principal del asegurado (sólo en la renovación). */
  readonly compartir?: boolean
  /** Compartir la póliza en Drive con cualquiera que tenga el enlace (sólo en la renovación). */
  readonly publico?: boolean
  /** Sólo en el recordatorio de pago: con la plantilla que lleva el link de pago. */
  readonly conLink?: boolean
}

export type ResultadoDeWhatsapp =
  | { readonly estado: 'ENVIADO' }
  /** Meta no lo aceptó y no salió: su motivo, sin datos del cliente. */
  | { readonly estado: 'RECHAZADO'; readonly detalle: string }
  /**
   * `INCIERTO`: no se sabe si salió; queda en la conversación como intento sin confirmar.
   * `EN_CURSO`: el mismo pedido se está enviando. `REPETIDO`: el mismo pedido con otro texto.
   */
  | { readonly estado: Impedimento | 'DESTINATARIO' | 'TEXTO' | 'INCIERTO' | 'EN_CURSO' | 'REPETIDO' }
  /** Con la plantilla del link de pago, el link no es una dirección web completa: no salió. */
  | { readonly estado: 'LINK' }
  /** Se pidió compartir la póliza en Drive y no se pudo: el mensaje no salió. */
  | { readonly estado: 'COMPARTIR' }

/** La plantilla y sus variables para el motivo, o por qué no se puede enviar. */
type Redaccion = { readonly estado: Impedimento } | { readonly plantilla: NombreDePlantilla; readonly variables: VariableDePlantilla[]; readonly cuota: CuotaAvisada | null }

const variable = (numero: number, etiqueta: string, valor: string, editable = false): VariableDePlantilla => {
  const limpio = limpiarVariable(valor)
  // Meta no acepta una variable vacía, y una larga de más no pasa: quien envía la completa o la acorta.
  return { numero, etiqueta, valor: limpio, editable: editable || limpio === '' || Array.from(limpio).length > MAX_VARIABLE }
}

const redactarRenovacion = (leido: Leido): Redaccion => {
  const { poliza } = leido
  if (!poliza.completa || poliza.enlace === null) return { estado: 'INCOMPLETA' }
  return {
    plantilla: 'poliza_renovada',
    cuota: null,
    variables: [
      variable(1, 'Saludo', saludoDe(poliza.nombreDePila, poliza.cliente), true),
      variable(2, 'Riesgo', (poliza.riesgo ?? '').toLocaleLowerCase('es')),
      variable(3, 'Compañía', poliza.compania),
      variable(4, 'Póliza', poliza.numero),
      variable(5, 'Desde', fechaCorta(poliza.inicio)),
      variable(6, 'Hasta', fechaCorta(poliza.fin)),
      variable(7, 'Enlace', poliza.enlace),
      variable(8, 'Quién envía', firmaDe(leido.perfil)),
    ],
  }
}

/** El saludo de cumpleaños o la bienvenida (vista Marketing): sin venta. */
const redactarMomento =
  (momento: Momento) =>
  (leido: Leido): Redaccion => {
    const { poliza } = leido
    const saludo = variable(1, 'Saludo', saludoDe(poliza.nombreDePila, poliza.cliente), true)
    const quien = firmaDe(leido.perfil)
    if (momento === 'CUMPLEANOS') return { plantilla: 'cumpleanos_cliente', cuota: null, variables: [saludo, variable(2, 'Quién envía', quien)] }
    if (momento === 'ANIVERSARIO')
      return {
        plantilla: 'aniversario_cliente',
        cuota: null,
        variables: [
          saludo,
          variable(2, 'Años', textoDeAnios(aniosComoCliente(poliza.clienteDesde, todayInMendoza())), true),
          variable(3, 'Quién envía', quien),
        ],
      }
    return {
      plantilla: 'bienvenida_cliente',
      cuota: null,
      variables: [
        saludo,
        variable(2, 'Riesgo', (poliza.riesgo ?? '').toLocaleLowerCase('es')),
        variable(3, 'Compañía', poliza.compania),
        variable(4, 'Póliza', poliza.numero),
        variable(5, 'Quién envía', quien),
      ],
    }
  }

/** Un link de pago como lo escribe quien envía: una dirección web completa, sin espacios. */
export const esLinkDePago = (valor: string): boolean => /^https?:\/\/[^\s/$.?#][^\s]*$/i.test(valor)

const LINK_DE_PAGO = 9

const redactarPago =
  (numero: number, hoy: string, conLink = false) =>
  (leido: Leido): Redaccion => {
    const { poliza } = leido
    const aviso = cuotaDelAviso(leido, numero, hoy)
    if ('estado' in aviso) return aviso
    const { cuota, avisada } = aviso
    return {
      plantilla: conLink ? 'recordatorio_de_pago_link' : 'recordatorio_de_pago',
      cuota: avisada,
      variables: [
        variable(1, 'Saludo', saludoDe(poliza.nombreDePila, poliza.cliente), true),
        variable(2, 'Riesgo', poliza.riesgo ?? ''),
        variable(3, 'Póliza', poliza.numero),
        variable(4, 'Compañía', poliza.compania),
        variable(5, 'Cuota', String(cuota.number)),
        variable(6, 'Cuotas', String(avisada.total)),
        variable(7, 'Vencimiento', diaYMes(cuota.dueDate)),
        variable(8, 'Importe', importeEnTexto(cuota.amount, poliza.moneda) ?? '', true),
        ...(conLink ? [variable(LINK_DE_PAGO, 'Link de pago', '', true)] : []),
      ],
    }
  }

const prepararCon = async (
  conexion: Conexion,
  principal: Principal,
  envio: EnvioConfigurado | null,
  polizaId: string,
  motivo: Motivo,
  redactar: (leido: Leido) => Redaccion,
  drive: DependenciasDeEnvio | null = null,
): Promise<WhatsappAlCliente> => {
  if (envio === null) return { estado: 'SIN_CONFIGURAR' }
  if (!esUuid(polizaId)) return { estado: 'INEXISTENTE' }
  const leido = await leerPoliza(conexion, principal, polizaId, motivo)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const redaccion = redactar(leido)
  if ('estado' in redaccion) return redaccion
  const { poliza } = leido
  const compartir =
    motivo.tipo !== 'RENOVACION' || poliza.enlace === null
      ? null
      : {
          mail: leido.destinatarios[0] ?? null,
          ofrecido: drive === null ? ({ disponible: false, motivo: 'RECONECTAR' } as const) : await compartirOfrecido(drive, leido.userId, poliza.enlace),
        }
  return {
    estado: 'LISTO',
    poliza: { id: poliza.id, numero: poliza.numero, compania: poliza.compania, enlace: poliza.enlace },
    cuota: redaccion.cuota,
    cliente: { id: poliza.clienteId, nombre: poliza.cliente ?? 'Cliente' },
    telefonos: leido.telefonos,
    descartados: leido.telefonosDescartados,
    partes: partesDe(redaccion.plantilla),
    variables: redaccion.variables,
    envios: leido.envios,
    compartir,
    conLink: motivo.tipo === 'PAGO' ? { partes: partesDe('recordatorio_de_pago_link'), variable: variable(LINK_DE_PAGO, 'Link de pago', '', true) } : null,
  }
}

const resultadoDe = (r: ReplyResult): ResultadoDeWhatsapp => {
  switch (r.kind) {
    case 'sent':
      return { estado: 'ENVIADO' }
    case 'rejected':
      return { estado: 'RECHAZADO', detalle: r.title }
    case 'unconfirmed':
      return { estado: 'INCIERTO' }
    case 'in-progress':
      return { estado: 'EN_CURSO' }
    case 'key-reused':
      return { estado: 'REPETIDO' }
    case 'invalid':
      return { estado: 'TEXTO' }
    case 'not-found':
    case 'no-phone':
    case 'window-closed':
      return { estado: 'DESTINATARIO' }
  }
}

const enviarCon = async (
  conexion: Conexion,
  principal: Principal,
  envio: EnvioConfigurado | null,
  pedido: PedidoDeWhatsapp,
  motivo: Motivo,
  redactar: (leido: Leido) => Redaccion,
  drive: DependenciasDeEnvio | null = null,
): Promise<ResultadoDeWhatsapp> => {
  if (envio === null) return { estado: 'SIN_CONFIGURAR' }
  if (!esUuid(pedido.polizaId)) return { estado: 'INEXISTENTE' }
  const leido = await leerPoliza(conexion, principal, pedido.polizaId, motivo)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const redaccion = redactar(leido)
  if ('estado' in redaccion) return redaccion
  if (!leido.telefonos.some((t) => t.waId === pedido.para)) return { estado: 'DESTINATARIO' }

  // Del navegador sólo se toma lo editable; lo demás sale de la póliza, leída de nuevo.
  const valores = redaccion.variables.map((v) => (v.editable ? limpiarVariable(pedido.valores[v.numero] ?? '') : v.valor))
  if (problemaDePlantilla(redaccion.plantilla, valores) !== null) return { estado: 'TEXTO' }
  if (redaccion.plantilla === 'recordatorio_de_pago_link' && !esLinkDePago(valores[LINK_DE_PAGO - 1] ?? '')) return { estado: 'LINK' }

  // Drive antes que el mensaje: si no se pudo compartir, no sale, porque el enlace no abriría.
  const conMail = pedido.compartir === true
  const publico = pedido.publico === true
  if (motivo.tipo === 'RENOVACION' && (conMail || publico)) {
    const mail = leido.destinatarios[0]
    const { enlace } = leido.poliza
    if (drive === null || enlace === null || (conMail && mail === undefined)) return { estado: 'COMPARTIR' }
    if (!(await compartirPoliza(drive, leido.userId, enlace, conMail && mail !== undefined ? [mail] : [], publico))) return { estado: 'COMPARTIR' }
  }

  const phase: Phase = (op) => conDatos(conexion, principal, op)
  const resultado = await sendTemplate(
    {
      sql: conexion,
      phase,
      author: leido.userId,
      sendTemplate: envio.sendTemplate,
      phoneNumberId: envio.phoneNumberId,
      log: (linea) => {
        console.info(`[envios] whatsapp: ${linea}`)
      },
    },
    { idempotencyKey: pedido.clave, waId: pedido.para, template: redaccion.plantilla, values: valores },
  )
  if (resultado.kind !== 'sent') return resultadoDe(resultado)

  // El mensaje ya salió: desde acá nada devuelve error, para que nadie lo envíe dos veces. El
  // mismo pedido repetido devuelve el mismo mensaje, que se registra una sola vez.
  try {
    await conexion`
      insert into communication.policy_delivery
        (policy_id, reason, installment_number, channel, recipient, sent_by_user_id, whatsapp_message_id)
      select ${leido.poliza.id}, ${motivo.tipo}, ${motivo.tipo === 'PAGO' ? motivo.cuota : null}, 'WHATSAPP', '+' || m.wa_id,
             ${leido.userId}, m.id
      from communication.message m where m.id = ${resultado.messageId}
      on conflict (whatsapp_message_id) where whatsapp_message_id is not null do nothing`
  } catch (error) {
    console.error(`[envios] el WhatsApp salió pero no se registró: ${error instanceof Error ? error.name : 'error'}`)
  }
  return { estado: 'ENVIADO' }
}

const RENOVACION: Motivo = { tipo: 'RENOVACION' }

/** Lo que muestra el modal de la póliza renovada: teléfonos, la vista previa y los envíos anteriores. */
export const prepararWhatsappDeRenovacionCon = (
  conexion: Conexion,
  principal: Principal,
  envio: EnvioConfigurado | null,
  polizaId: string,
  drive: DependenciasDeEnvio | null = null,
): Promise<WhatsappAlCliente> => prepararCon(conexion, principal, envio, polizaId, RENOVACION, redactarRenovacion, drive)

export const enviarWhatsappDeRenovacionCon = (
  conexion: Conexion,
  principal: Principal,
  envio: EnvioConfigurado | null,
  pedido: PedidoDeWhatsapp,
  drive: DependenciasDeEnvio | null = null,
): Promise<ResultadoDeWhatsapp> => enviarCon(conexion, principal, envio, pedido, RENOVACION, redactarRenovacion, drive)

/** Lo que muestra el modal del recordatorio de una cuota impaga. */
export const prepararWhatsappDePagoCon = (
  conexion: Conexion,
  principal: Principal,
  envio: EnvioConfigurado | null,
  polizaId: string,
  numero: number,
  hoy: string = todayInMendoza(),
): Promise<WhatsappAlCliente> => {
  if (!esCuota(numero)) return Promise.resolve({ estado: 'INEXISTENTE' })
  return prepararCon(conexion, principal, envio, polizaId, { tipo: 'PAGO', cuota: numero }, redactarPago(numero, hoy))
}

export const enviarWhatsappDePagoCon = (
  conexion: Conexion,
  principal: Principal,
  envio: EnvioConfigurado | null,
  pedido: PedidoDeWhatsapp & { readonly cuota: number },
  hoy: string = todayInMendoza(),
): Promise<ResultadoDeWhatsapp> => {
  if (!esCuota(pedido.cuota)) return Promise.resolve({ estado: 'INEXISTENTE' })
  return enviarCon(conexion, principal, envio, pedido, { tipo: 'PAGO', cuota: pedido.cuota }, redactarPago(pedido.cuota, hoy, pedido.conLink === true))
}

export const prepararWhatsappDeRenovacion = (principal: Principal, polizaId: string): Promise<WhatsappAlCliente> =>
  prepararWhatsappDeRenovacionCon(sql(), principal, envioConfigurado(), polizaId, dependenciasDeDrive())

export const enviarWhatsappDeRenovacion = (principal: Principal, pedido: PedidoDeWhatsapp): Promise<ResultadoDeWhatsapp> =>
  enviarWhatsappDeRenovacionCon(sql(), principal, envioConfigurado(), pedido, dependenciasDeDrive())

export const prepararWhatsappDePago = (principal: Principal, polizaId: string, numero: number): Promise<WhatsappAlCliente> =>
  prepararWhatsappDePagoCon(sql(), principal, envioConfigurado(), polizaId, numero)

export const enviarWhatsappDePago = (principal: Principal, pedido: PedidoDeWhatsapp & { readonly cuota: number }): Promise<ResultadoDeWhatsapp> =>
  enviarWhatsappDePagoCon(sql(), principal, envioConfigurado(), pedido)

/** Lo que muestra el modal de un momento del cliente: teléfonos, la vista previa y lo ya enviado. */
export const prepararWhatsappDeMomentoCon = (
  conexion: Conexion,
  principal: Principal,
  envio: EnvioConfigurado | null,
  polizaId: string,
  momento: Momento,
): Promise<WhatsappAlCliente> => prepararCon(conexion, principal, envio, polizaId, { tipo: momento }, redactarMomento(momento))

export const enviarWhatsappDeMomentoCon = (
  conexion: Conexion,
  principal: Principal,
  envio: EnvioConfigurado | null,
  pedido: PedidoDeWhatsapp,
  momento: Momento,
): Promise<ResultadoDeWhatsapp> =>
  enviarCon(conexion, principal, envio, { ...pedido, compartir: false, publico: false, conLink: false }, { tipo: momento }, redactarMomento(momento))

export const prepararWhatsappDeMomento = (principal: Principal, polizaId: string, momento: Momento): Promise<WhatsappAlCliente> =>
  prepararWhatsappDeMomentoCon(sql(), principal, envioConfigurado(), polizaId, momento)

export const enviarWhatsappDeMomento = (principal: Principal, pedido: PedidoDeWhatsapp, momento: Momento): Promise<ResultadoDeWhatsapp> =>
  enviarWhatsappDeMomentoCon(sql(), principal, envioConfigurado(), pedido, momento)
