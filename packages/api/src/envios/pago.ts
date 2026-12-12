// El recordatorio de una cuota por mail, desde Pagos (propuesta «Comunicación con clientes»,
// 10/12/2026; el texto sale del que usa el equipo, Emiliano, 11/12/2026). Se envía mientras
// la cuota está impaga; lo común a todos los mails al cliente está en `mail.ts`.

import type { Installment } from '@del-campo/db'
import { MAX_INSTALLMENTS, todayInMendoza } from '@del-campo/db'

import type { Dependencias } from '../correo/sincronizar.ts'
import type { Principal } from '../session/admission.ts'
import type { CuotaAvisada, Impedimento, Leido, MailAlCliente, PedidoDeEnvio, ResultadoDeEnvio } from './mail.ts'
import { enviarMailCon, prepararMailCon } from './mail.ts'
import { importeEnTexto, mailDeRecordatorioDePago, saludoDe } from './plantillas.ts'

export const esCuota = (numero: number): boolean => Number.isInteger(numero) && numero >= 1 && numero <= MAX_INSTALLMENTS

export const impedimentoDeCuota =
  (numero: number) =>
  (leido: Leido): Impedimento | null => {
    const cuota = leido.cuotas?.lista.find((c) => c.number === numero)
    if (cuota === undefined) return 'INEXISTENTE'
    return cuota.paid ? 'PAGADA' : null
  }

/** La cuota del recordatorio, si sigue impaga, con lo que el modal tiene que avisar. */
export const cuotaDelAviso = (
  leido: Leido,
  numero: number,
  hoy: string,
): { readonly estado: Impedimento } | { readonly cuota: Installment; readonly avisada: CuotaAvisada } => {
  const cuotas = leido.cuotas?.lista ?? []
  const cuota = cuotas.find((c) => c.number === numero)
  if (cuota === undefined) return { estado: 'INEXISTENTE' }
  if (cuota.paid) return { estado: 'PAGADA' }
  return {
    cuota,
    avisada: {
      numero: cuota.number,
      total: cuotas.length,
      vencimiento: cuota.dueDate,
      estimada: leido.cuotas?.guardadas !== true,
      atrasadas: cuotas
        .filter((c) => c.number !== cuota.number && !c.paid && c.dueDate < hoy)
        .map((c) => ({ numero: c.number, vencimiento: c.dueDate })),
    },
  }
}

/** Lo que muestra el modal: destinatarios, el texto precargado y los recordatorios anteriores de la cuota. */
export const prepararMailDePagoCon = (
  deps: Dependencias,
  principal: Principal,
  polizaId: string,
  numero: number,
  hoy: string = todayInMendoza(),
): Promise<MailAlCliente> => {
  if (!esCuota(numero)) return Promise.resolve({ estado: 'INEXISTENTE' })
  return prepararMailCon(deps, principal, polizaId, { tipo: 'PAGO', cuota: numero }, (leido, firma) => {
    const { poliza } = leido
    const aviso = cuotaDelAviso(leido, numero, hoy)
    if ('estado' in aviso) return aviso
    const { cuota, avisada } = aviso
    const texto = mailDeRecordatorioDePago({
      saludo: saludoDe(poliza.nombreDePila, poliza.cliente),
      riesgo: poliza.riesgo,
      compania: poliza.compania,
      numero: poliza.numero,
      cuota: cuota.number,
      total: avisada.total,
      vencimiento: cuota.dueDate,
      importe: importeEnTexto(cuota.amount, poliza.moneda),
      vencida: cuota.dueDate < hoy,
      firma,
    })
    return { ...texto, cuota: avisada }
  })
}

/** Envía el recordatorio de la cuota desde el Gmail de quien está en sesión y registra el envío. */
export const enviarMailDePagoCon = (
  deps: Dependencias,
  principal: Principal,
  pedido: PedidoDeEnvio & { readonly cuota: number },
): Promise<ResultadoDeEnvio> => {
  if (!esCuota(pedido.cuota)) return Promise.resolve({ estado: 'INEXISTENTE' })
  return enviarMailCon(deps, principal, pedido, { tipo: 'PAGO', cuota: pedido.cuota }, impedimentoDeCuota(pedido.cuota))
}
