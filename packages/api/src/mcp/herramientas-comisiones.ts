// Las comisiones de las compañías para un agente: leer lo cargado y registrar lo que dice un
// correo o una orden de pago. Con el usuario que lo conectó: si esa persona no ve las
// comisiones, el agente tampoco. Qué correos leer y cuándo lo dice la skill.

import type { Commission, CommissionAccount, CommissionData, Difference } from '@del-campo/db'
import { findCommission, listCommissionAccounts, listCommissions, saveCommission, saveCommissionAccount, seesCommissions } from '@del-campo/db'

import type { Ejecutor } from '../acceso/datos.ts'
import { conDatos } from '../acceso/datos.ts'
import { limpiarComision, limpiarCuenta, MENSAJE_DE_COMISION } from '../comisiones/comisiones.ts'
import { queFalta } from '../comisiones/estado.ts'
import { sql } from '../db.ts'
import { todayInMendoza } from '../polizas/edicion.ts'
import type { Args } from './argumentos.ts'
import { texto } from './argumentos.ts'
import type { ContextoDeEscritura } from './registro.ts'
import { escritura } from './registro.ts'
import type { Herramienta } from './servidor.ts'
import { ErrorDeHerramienta } from './servidor.ts'

const MES = /^\d{4}-(0[1-9]|1[0-2])$/

const exigirAcceso = async (tx: Ejecutor): Promise<void> => {
  if (!(await seesCommissions(tx))) throw new ErrorDeHerramienta('La persona que conectó este agente no ve las comisiones.')
}

const mesPedido = (a: Args): string => {
  const mes = texto(a, 'mes')
  if (!MES.test(mes)) throw new ErrorDeHerramienta('"mes" tiene que ser AAAA-MM.')
  return mes
}

const cuentaEnRespuesta = (c: CommissionAccount) => ({
  compania: c.company,
  titular: c.holder,
  como_se_factura: c.billingNote,
  dia_limite_para_facturar: c.billByDay,
  liquida_todos_los_meses: c.monthly,
})

const enRespuesta = (c: CommissionData, cuenta: CommissionAccount) => ({
  compania: cuenta.company,
  titular: cuenta.holder,
  mes: c.period.slice(0, 7),
  detalle: c.reference,
  liquidada: c.settledOn,
  importe_liquidado: c.settledAmount,
  lleva_factura: c.invoiceNeeded,
  facturada: c.invoicedOn,
  numero_factura: c.invoiceNumber,
  cobrada: c.collectedOn,
  importe_cobrado: c.collectedAmount,
  nota: c.note,
})

const leerComisiones: Herramienta<ContextoDeEscritura> = {
  name: 'leer_comisiones',
  description:
    'Lee las comisiones que pagan las compañías en un mes: qué se liquidó, se facturó y se cobró, y qué falta en cada una ' +
    '(FACTURAR, COBRO, RECLAMAR o NADA). "cuentas" son las compañías cargadas con el titular a nombre de quien se factura: usar ' +
    'esos nombres en registrar_comision. Los importes son en pesos. Sólo para quien ve las comisiones.',
  soloLectura: true,
  inputSchema: {
    type: 'object',
    properties: { mes: { type: 'string', description: 'El mes al que corresponden, AAAA-MM' } },
    required: ['mes'],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const mes = mesPedido(a)
    return conDatos(c.conexion ?? sql(), c.principal, async (tx) => {
      await exigirAcceso(tx)
      const cuentas = await listCommissionAccounts(tx)
      const porId = new Map(cuentas.map((x) => [x.id, x]))
      const hoy = todayInMendoza()
      return {
        cuentas: cuentas.map(cuentaEnRespuesta),
        comisiones: (await listCommissions(tx)).flatMap((x) => {
          const cuenta = porId.get(x.accountId)
          return cuenta === undefined || !x.period.startsWith(mes) ? [] : [{ ...enRespuesta(x, cuenta), falta: queFalta(x, hoy) }]
        }),
      }
    })
  },
}

const CAMPOS = [
  ['settledOn', 'liquidada'],
  ['settledAmount', 'importe_liquidado'],
  ['invoicedOn', 'facturada'],
  ['invoiceNumber', 'numero_factura'],
  ['collectedOn', 'cobrada'],
  ['collectedAmount', 'importe_cobrado'],
] as const

const igual = (campo: (typeof CAMPOS)[number][0], a: string, b: string): boolean =>
  campo === 'settledAmount' || campo === 'collectedAmount' ? Number(a) === Number(b) : a === b

/** Completa lo que falta de lo guardado. Lo que ya está y difiere no se pisa: es un conflicto. */
const completar = (guardada: Commission, pedida: CommissionData): { readonly datos: CommissionData; readonly completo: boolean; readonly diferencias: Difference[] } => {
  const datos: Record<string, unknown> = { ...guardada }
  const diferencias: Difference[] = []
  let completo = false
  for (const [campo, nombre] of CAMPOS) {
    const [antes, ahora] = [guardada[campo], pedida[campo]]
    if (ahora === null) continue
    if (antes === null) {
      datos[campo] = ahora
      completo = true
    } else if (!igual(campo, antes, ahora)) diferencias.push({ field: nombre, existing: antes, requested: ahora })
  }
  if (guardada.note === null && pedida.note !== null) datos.note = pedida.note
  return { datos: datos as unknown as CommissionData, completo, diferencias }
}

const registrarComision = escritura<ContextoDeEscritura>({
  name: 'registrar_comision',
  description:
    'Registra lo que informa una compañía sobre una comisión: la liquidación, la factura emitida o el pago. Mandar sólo los datos ' +
    'que trae el correo. Para la misma compañía, titular, mes y detalle completa lo que faltaba, así la liquidación y el pago ' +
    'pueden llegar en correos distintos: CREATED si guardó algo y EXISTING si ya estaba todo. Si un dato guardado es otro, no lo ' +
    'pisa ni guarda nada: devuelve CONFLICT con las diferencias, para que lo resuelva una persona. Antes, leer_comisiones del mes. ' +
    'compania y titular, como figuran en "cuentas"; si no hay ninguna que corresponda, repetir con cuenta_nueva en true. Los ' +
    'importes son en pesos: importe_liquidado es el total que hay que facturar e importe_cobrado, el neto depositado.',
  inputSchema: {
    type: 'object',
    properties: {
      compania: { type: 'string', description: 'De "cuentas" en leer_comisiones' },
      titular: { type: 'string', description: 'A nombre de quién se factura. Vacío si la cuenta no tiene titular' },
      mes: { type: 'string', description: 'El mes al que corresponde la comisión, AAAA-MM. No es el mes en que se paga' },
      detalle: { type: 'string', description: 'Sólo si hay más de una en el mes, siempre escrito igual: 1ª quincena, 2ª quincena' },
      liquidada: { type: 'string', description: 'Fecha de la liquidación, AAAA-MM-DD' },
      importe_liquidado: { type: 'string', description: 'Total a facturar, por ejemplo 383468.24' },
      facturada: { type: 'string', description: 'Fecha de la factura, AAAA-MM-DD' },
      numero_factura: { type: 'string' },
      cobrada: { type: 'string', description: 'Fecha del pago, AAAA-MM-DD' },
      importe_cobrado: { type: 'string', description: 'Neto depositado, después de las retenciones' },
      nota: { type: 'string', description: 'El asunto y la fecha del correo, y lo que haya que revisar. Hasta 1000 caracteres' },
      cuenta_nueva: { type: 'boolean', description: 'Sólo si la compañía y el titular no están en "cuentas"' },
    },
    required: ['compania', 'mes'],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const mes = mesPedido(a)
    const pedidaDeCuenta = limpiarCuenta({ compania: texto(a, 'compania'), titular: texto(a, 'titular'), comoSeFactura: '', diaLimite: '', mensual: false })
    if (typeof pedidaDeCuenta === 'string') throw new ErrorDeHerramienta(MENSAJE_DE_COMISION[pedidaDeCuenta])

    return conDatos(c.conexion ?? sql(), c.principal, async (tx) => {
      await exigirAcceso(tx)
      const clave = (x: { readonly company: string; readonly holder: string | null }): string => JSON.stringify([x.company.toLowerCase(), (x.holder ?? '').toLowerCase()])
      const cuentas = await listCommissionAccounts(tx)
      const existente = cuentas.find((x) => clave(x) === clave(pedidaDeCuenta))
      if (existente === undefined && a.cuenta_nueva !== true)
        throw new ErrorDeHerramienta(
          'No hay una cuenta con esa compañía y ese titular. No se guardó nada. Usar una de las cargadas o, si de verdad es otra, repetir con ' +
            `cuenta_nueva en true. Cargadas: ${cuentas.map((x) => (x.holder === null ? x.company : `${x.company} (${x.holder})`)).join('; ') || 'ninguna'}.`,
        )

      // Se valida antes de crear la cuenta; el id se completa después.
      const limpia = limpiarComision({
        cuenta: existente?.id ?? '00000000-0000-0000-0000-000000000000',
        mes,
        detalle: texto(a, 'detalle'),
        liquidada: texto(a, 'liquidada'),
        importeLiquidado: texto(a, 'importe_liquidado'),
        llevaFactura: true,
        facturada: texto(a, 'facturada'),
        factura: texto(a, 'numero_factura'),
        cobrada: texto(a, 'cobrada'),
        importeCobrado: texto(a, 'importe_cobrado'),
        nota: texto(a, 'nota'),
      })
      if (typeof limpia === 'string') throw new ErrorDeHerramienta(`${MENSAJE_DE_COMISION[limpia]} No se guardó nada.`)

      const cuentaId = existente?.id ?? (await saveCommissionAccount(tx, null, pedidaDeCuenta)).id
      if (cuentaId === null) throw new Error('la cuenta de comisiones no se pudo guardar')
      const cuenta: CommissionAccount = existente ?? { id: cuentaId, ...pedidaDeCuenta }
      const pedida: CommissionData = { ...limpia, accountId: cuentaId }

      const guardada = await findCommission(tx, cuentaId, pedida.period, pedida.reference)
      if (guardada === null) {
        await exigirGuardado(saveCommission(tx, null, pedida, 'AGENTE'))
        return { resultado: 'CREATED', respuesta: enRespuesta(pedida, cuenta) }
      }
      const { datos, completo, diferencias } = completar(guardada, pedida)
      if (diferencias.length > 0)
        return {
          resultado: 'CONFLICT',
          diferencias,
          respuesta: { ...enRespuesta(guardada, cuenta), mensaje: 'Ya hay datos distintos guardados. No se cambió nada: lo tiene que revisar una persona.' },
        }
      if (!completo) return { resultado: 'EXISTING', respuesta: enRespuesta(guardada, cuenta) }
      await exigirGuardado(saveCommission(tx, guardada.id, datos, 'AGENTE'))
      return { resultado: 'CREATED', respuesta: enRespuesta(datos, cuenta) }
    })
  },
})

const exigirGuardado = async (guardado: Promise<string>): Promise<void> => {
  const r = await guardado
  if (r !== 'guardado') throw new Error(`la comisión no se pudo guardar: ${r}`)
}

export const HERRAMIENTAS_COMISIONES: readonly Herramienta<ContextoDeEscritura>[] = [leerComisiones, registrarComision]
