// Los momentos del cliente por mail, desde Marketing (21/12/2026): el saludo de cumpleaños,
// el aniversario como cliente y la bienvenida de un cliente nuevo. Salen como la póliza renovada (`mail.ts`), con una de
// las pólizas del cliente para saber a quién escribirle, y quedan registrados igual.

import { todayInMendoza } from '@del-campo/db'

import { aniosComoCliente } from '../marketing/reglas.ts'
import type { Principal } from '../session/admission.ts'
import type { DependenciasDeEnvio, MailAlCliente, Momento, PedidoDeEnvio, ResultadoDeEnvio } from './mail.ts'
import { enviarMailCon, prepararMailCon } from './mail.ts'
import { mailDeAniversario, mailDeBienvenida, mailDeCumpleanos, saludoDe } from './plantillas.ts'

export const esMomento = (valor: string): valor is Momento => valor === 'CUMPLEANOS' || valor === 'BIENVENIDA' || valor === 'ANIVERSARIO'

/** Lo que muestra el modal: destinatarios, el texto precargado y lo que ya se envió. */
export const prepararMailDeMomentoCon = (
  deps: DependenciasDeEnvio,
  principal: Principal,
  polizaId: string,
  momento: Momento,
): Promise<MailAlCliente> =>
  prepararMailCon(deps, principal, polizaId, { tipo: momento }, ({ poliza }, firma) => {
    const saludo = saludoDe(poliza.nombreDePila, poliza.cliente)
    const texto =
      momento === 'CUMPLEANOS'
        ? mailDeCumpleanos({ saludo, firma })
        : momento === 'ANIVERSARIO'
          ? mailDeAniversario({ saludo, anios: aniosComoCliente(poliza.clienteDesde, todayInMendoza()), firma })
          : mailDeBienvenida({ saludo, riesgo: poliza.riesgo, compania: poliza.compania, numero: poliza.numero, firma })
    return { ...texto, cuota: null }
  })

/** Envía el momento desde el Gmail de quien está en sesión y registra el envío. */
export const enviarMailDeMomentoCon = (
  deps: DependenciasDeEnvio,
  principal: Principal,
  pedido: PedidoDeEnvio,
  momento: Momento,
): Promise<ResultadoDeEnvio> => enviarMailCon(deps, principal, { ...pedido, adjuntar: false, compartir: false, publico: false }, { tipo: momento }, () => null)
