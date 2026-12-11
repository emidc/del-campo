// La póliza renovada por mail, desde Renovaciones (propuesta «Comunicación con clientes»,
// 10/12/2026). Se envía con «Información completa» tildada y el enlace de Drive cargado; lo
// común a todos los mails al cliente está en `mail.ts`.

import type { Conexion } from '../comunicacion/persistence/database.ts'
import type { Dependencias } from '../correo/sincronizar.ts'
import type { Principal } from '../session/admission.ts'
import type { Leido, MailAlCliente, Motivo, PedidoDeEnvio, ResultadoDeEnvio } from './mail.ts'
import { enviarMailCon, firmaDe, prepararMailCon } from './mail.ts'
import { mailDePolizaRenovada, saludoDe } from './plantillas.ts'

const RENOVACION: Motivo = { tipo: 'RENOVACION' }

const incompleta = ({ poliza }: Leido) => (!poliza.completa || poliza.enlace === null ? 'INCOMPLETA' : null)

/** Lo que muestra el modal: destinatarios, el texto precargado y los envíos anteriores. */
export const prepararMailDeRenovacionCon = (conexion: Conexion, principal: Principal, polizaId: string): Promise<MailAlCliente> =>
  prepararMailCon(conexion, principal, polizaId, RENOVACION, (leido) => {
    const { poliza } = leido
    if (!poliza.completa || poliza.enlace === null) return { estado: 'INCOMPLETA' }
    const texto = mailDePolizaRenovada({
      saludo: saludoDe(poliza.nombreDePila, poliza.cliente),
      riesgo: poliza.riesgo,
      compania: poliza.compania,
      numero: poliza.numero,
      inicio: poliza.inicio,
      fin: poliza.fin,
      formaDePago: poliza.formaDePago,
      enlace: poliza.enlace,
      firma: firmaDe(leido.perfil),
    })
    return { ...texto, cuota: null }
  })

/** Envía la póliza renovada desde el Gmail de quien está en sesión y registra el envío. */
export const enviarMailDeRenovacionCon = (deps: Dependencias, principal: Principal, pedido: PedidoDeEnvio): Promise<ResultadoDeEnvio> =>
  enviarMailCon(deps, principal, pedido, RENOVACION, incompleta)
