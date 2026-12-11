// La primera importación sólo trajo las pólizas con Estado VIGENTE o con fin de vigencia
// entre el 01/01 y el 16/09/2026 (D-0031). En Zoho, muchas cauciones quedan con Estado
// Vencida u Otro y el fin de vigencia original, pero siguen vigentes porque se refacturan
// por endoso. Esas pólizas quedaron afuera, y sus refacturaciones también.
//
// Este filtro arma, de un export completo, el lote con las pólizas que no están
// anuladas y cuyo fin de vigencia, contando las refacturaciones, llega a `hoy` o después.
// Lleva sus endosos, los clientes que las tienen y sus automotores. Lo demás del export no
// se toca.

import { CAMPOS_CONTACTO, CAMPOS_CUENTA, CAMPOS_ENDOSO, CAMPOS_POLIZA } from './zoho-fields.ts'
import type { Fila, LoteZoho } from './nuevos-zoho.ts'
import { COLUMNAS_AUTOMOTOR } from './automotores-zoho.ts'

const valor = (fila: Fila, columna: string): string => fila[columna]?.trim() ?? ''

const esRefacturacion = (fila: Fila): boolean => valor(fila, CAMPOS_ENDOSO.tipoEndoso).toLowerCase().startsWith('refacturaci')

/** Fin de vigencia de cada póliza contando sus refacturaciones, por «ID de registro». */
export const finConRefacturaciones = (lote: Pick<LoteZoho, 'polizas' | 'endosos'>): Map<string, string> => {
  const fin = new Map<string, string>()
  for (const p of lote.polizas) fin.set(valor(p, CAMPOS_POLIZA.idDeRegistro), valor(p, CAMPOS_POLIZA.vigenciaFin))
  for (const e of lote.endosos) {
    if (!esRefacturacion(e)) continue
    const poliza = valor(e, CAMPOS_ENDOSO.perteneceAPolizaNId)
    const hasta = valor(e, CAMPOS_ENDOSO.finVigencia)
    if (fin.has(poliza) && /^\d{4}-\d{2}-\d{2}$/.test(hasta) && hasta > (fin.get(poliza) ?? '')) fin.set(poliza, hasta)
  }
  return fin
}

export const vigentesPorRefacturacion = (lote: LoteZoho, hoy: string): LoteZoho => {
  const fin = finConRefacturaciones(lote)
  const polizas = lote.polizas.filter((p) => {
    const id = valor(p, CAMPOS_POLIZA.idDeRegistro)
    const estado = valor(p, CAMPOS_POLIZA.estado).toLowerCase()
    // Las anuladas no se reviven. Las que ya están en Broker OS se reconocen al cargar.
    return id !== '' && estado !== 'anulada' && (fin.get(id) ?? '') >= hoy
  })
  const ids = new Set(polizas.map((p) => valor(p, CAMPOS_POLIZA.idDeRegistro)))
  const cuentas = new Set(polizas.map((p) => valor(p, CAMPOS_POLIZA.cuentaId)))
  const contactos = new Set(polizas.map((p) => valor(p, CAMPOS_POLIZA.contactoId)))
  return {
    cuentas: lote.cuentas.filter((c) => cuentas.has(valor(c, CAMPOS_CUENTA.idDeRegistro))),
    contactos: lote.contactos.filter((c) => contactos.has(valor(c, CAMPOS_CONTACTO.idDeRegistro))),
    polizas,
    endosos: lote.endosos.filter((e) => ids.has(valor(e, CAMPOS_ENDOSO.perteneceAPolizaNId))),
    automotores: lote.automotores.filter((a) => ids.has(valor(a, COLUMNAS_AUTOMOTOR.poliza))),
  }
}
