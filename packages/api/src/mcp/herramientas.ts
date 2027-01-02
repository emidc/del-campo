// T-0062 — Las herramientas que Broker OS le ofrece a un agente. Pocas y con nombre de
// tarea; cada una corre con el usuario dueño del token, por el mismo camino que la app.

import { isDate } from '@del-campo/db'

import { automotoresDePolizaCon } from '../clientes/automotores.ts'
import { buscarEmpresas, buscarPersonas } from '../clientes/edicion.ts'
import { sql } from '../db.ts'
import { cargaDeAgenteCon } from '../polizas/carga-de-agente.ts'
import { comentariosDePolizaCon } from '../polizas/comentarios.ts'
import { effectiveStatus, todayInMendoza } from '../polizas/edicion.ts'
import { datosQueFaltan, enFecha } from '../polizas/en-fecha.ts'
import { party, policyCon, searchOrSimilar } from '../vs01/queries.ts'
import { HERRAMIENTAS_COMISIONES } from './herramientas-comisiones.ts'
import { HERRAMIENTAS_POLIZAS } from './herramientas-polizas.ts'
import { HERRAMIENTAS_RIESGOS } from './herramientas-riesgos.ts'
import { HERRAMIENTAS_TAREAS } from './herramientas-tareas.ts'
import type { ContextoDeEscritura } from './registro.ts'
import type { Herramienta } from './servidor.ts'
import { ErrorDeHerramienta } from './servidor.ts'

export interface ContextoMcp extends ContextoDeEscritura {
  readonly usuarioId: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const hoy = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())

const texto = (argumentos: Readonly<Record<string, unknown>>, campo: string): string | undefined => {
  const valor = argumentos[campo]
  return typeof valor === 'string' && valor.trim() !== '' ? valor.trim().slice(0, 200) : undefined
}

const id = (argumentos: Readonly<Record<string, unknown>>, campo: string): string => {
  const valor = texto(argumentos, campo)
  if (valor === undefined || !UUID.test(valor)) throw new ErrorDeHerramienta(`Falta "${campo}" o no es un id válido.`)
  return valor
}

const buscarClientes: Herramienta<ContextoMcp> = {
  name: 'buscar_clientes',
  description:
    'Busca clientes de Del Campo (empresas o personas) por nombre de empresa, apellido, nombre, CUIT, DNI o número de póliza. ' +
    'Devuelve cada cliente con su id y sus pólizas vigentes encontradas, también los que no tienen pólizas. Usar el id en ' +
    'leer_cliente. El nombre se compara sin ignorar acentos: si no aparece, probar sin acentos o por CUIT. El número de ' +
    'póliza se encuentra con o sin ceros adelante, puntos o guiones, y numero es como está guardado. Si ninguna lo tiene, ' +
    'devuelve las que terminan igual con numero_parecido en true: son candidatas para revisar, no la misma póliza.',
  soloLectura: true,
  inputSchema: {
    type: 'object',
    properties: {
      empresa: { type: 'string', description: 'Nombre o parte del nombre de la empresa' },
      apellido: { type: 'string' },
      nombre: { type: 'string' },
      cuit: { type: 'string' },
      dni: { type: 'string' },
      numero_poliza: { type: 'string' },
    },
    additionalProperties: false,
  },
  ejecutar: async ({ principal }, argumentos) => {
    const criterios = {
      company: texto(argumentos, 'empresa'),
      lastName: texto(argumentos, 'apellido'),
      firstName: texto(argumentos, 'nombre'),
      cuit: texto(argumentos, 'cuit'),
      dni: texto(argumentos, 'dni'),
      policyNumber: texto(argumentos, 'numero_poliza'),
    }
    const usados = Object.fromEntries(Object.entries(criterios).filter(([, valor]) => valor !== undefined))
    if (Object.keys(usados).length === 0) throw new ErrorDeHerramienta('Indicar al menos un dato para buscar.')
    const resultado = await searchOrSimilar(principal, { ...usados, asOf: hoy() })

    const clientes = new Map<string, { id: string; tipo: string; nombre: string; cuit: string | null; dni: string | null; polizas: unknown[] }>()
    for (const candidato of resultado.candidates) {
      const titular = candidato.holder
      if (titular === null) continue
      const cliente = clientes.get(titular.partyId) ?? {
        id: titular.partyId,
        tipo: titular.kind === 'ORGANIZATION' ? 'empresa' : 'persona',
        nombre: titular.displayName,
        cuit: titular.cuit,
        dni: titular.dni,
        polizas: [],
      }
      cliente.polizas.push({
        id: candidato.policyId,
        numero: candidato.policyNumber,
        aseguradora: candidato.insurer.name,
        vigencia_hasta: candidato.currentVersion?.termEndDate ?? null,
        ...(resultado.similarNumbers ? { numero_parecido: true } : {}),
      })
      clientes.set(titular.partyId, cliente)
    }

    // La búsqueda de arriba parte de las pólizas: un cliente sin pólizas cargadas no aparece.
    // Se suman las empresas y personas que coinciden por nombre, CUIT o DNI, sin pólizas.
    const sinPoliza = (id: string, tipo: string, nombre: string, cuit: string | null, dni: string | null) => {
      if (!clientes.has(id)) clientes.set(id, { id, tipo, nombre, cuit, dni, polizas: [] })
    }
    for (const buscado of [criterios.company, criterios.cuit]) {
      if (buscado === undefined) continue
      for (const e of await buscarEmpresas(principal, buscado)) sinPoliza(e.partyId, 'empresa', e.displayName, e.cuit, null)
    }
    for (const buscado of [criterios.lastName, criterios.firstName, criterios.dni]) {
      if (buscado === undefined) continue
      for (const p of await buscarPersonas(principal, buscado)) sinPoliza(p.partyId, 'persona', p.displayName, null, p.dni)
    }
    return { clientes: [...clientes.values()] }
  },
}

const leerCliente: Herramienta<ContextoMcp> = {
  name: 'leer_cliente',
  description:
    'Lee la ficha de un cliente: datos básicos, pólizas a la fecha, organizaciones a las que pertenece y contactos.',
  soloLectura: true,
  inputSchema: {
    type: 'object',
    properties: { cliente_id: { type: 'string', description: 'Id devuelto por buscar_clientes' } },
    required: ['cliente_id'],
    additionalProperties: false,
  },
  ejecutar: async ({ principal }, argumentos) => {
    const fecha = hoy()
    const ficha = await party(principal, id(argumentos, 'cliente_id'), fecha, `${fecha}T12:00:00Z`)
    if (ficha === null) throw new ErrorDeHerramienta('No existe un cliente con ese id.')
    return ficha
  },
}

/** La fecha pedida, o el día de hoy en Mendoza si no se mandó. */
const fechaPedida = (argumentos: Readonly<Record<string, unknown>>): string => {
  const valor = argumentos.fecha
  if (valor === undefined || valor === null || valor === '') return todayInMendoza()
  if (typeof valor !== 'string' || !isDate(valor.trim())) throw new ErrorDeHerramienta('"fecha" tiene que ser AAAA-MM-DD.')
  return valor.trim()
}

const leerPoliza: Herramienta<ContextoMcp> = {
  name: 'leer_poliza',
  description:
    'Lee el detalle de una póliza: aseguradora, titular, vigencia, versiones, endosos, automotores vinculados y comentarios del equipo. ' +
    'Para saber si rige un día, mandar "fecha" y usar en_fecha, no el estado: una póliza RENEWED rige hasta su fin de vigencia y ' +
    'una ACTIVE puede no haber empezado. en_fecha.rige es null si está anulada y la fecha ya pasó, porque la anulación no guarda desde ' +
    'cuándo vale. Si no rige, en_fecha.poliza_que_rige es la anterior o la renovación que rige ese día, o null si no hay ninguna cargada. ' +
    'currentVersion es la versión de esa fecha, con su id; si la póliza todavía no empezó, la primera. ' +
    'carga.faltan son los datos sin cargar y carga.informacion_completa es la marca que tilda el equipo al renovar: en las ' +
    'pólizas importadas suele estar en false. carga.agente es quién la cargó si fue un agente, o null; su renewalModeRequested ' +
    'SIN_CONFIRMAR indica que la modalidad guardada como MANUAL no estaba confirmada al cargarla. ' +
    'documents es la lista única de archivos de la póliza y sus endosos, con su tipo (POLIZA, ENDOSO, CERTIFICADO o CARPETA): ' +
    'el PDF de la póliza está cargado sólo si hay uno de tipo POLIZA. ' +
    'currentVersion.status es el estado guardado; currentVersion.effectiveStatus es el que muestra la app hoy: una ' +
    'póliza ACTIVE cuyo fin de vigencia ya pasó se ve EXPIRED hasta que corre el vencimiento diario. ' +
    'Los documentos, automotores y comentarios son los de hoy, aunque se pida otra fecha.',
  soloLectura: true,
  inputSchema: {
    type: 'object',
    properties: {
      poliza_id: { type: 'string', description: 'Id de la póliza, de buscar_clientes o leer_cliente' },
      fecha: { type: 'string', description: 'El día a consultar, AAAA-MM-DD. Si no se manda, hoy' },
    },
    required: ['poliza_id'],
    additionalProperties: false,
  },
  ejecutar: async ({ principal, conexion }, argumentos) => {
    const polizaId = id(argumentos, 'poliza_id')
    const fecha = fechaPedida(argumentos)
    const base = conexion ?? sql()
    const vista = await policyCon(base, principal, polizaId, fecha)
    if (vista === null) throw new ErrorDeHerramienta('No existe una póliza con ese id.')
    const { detail } = vista
    const automotores = (await automotoresDePolizaCon(base, principal, polizaId)).enLaPoliza.map((v) => ({
      automotor_id: v.id,
      patente: v.plate,
      chasis: v.chassis,
      motor: v.engine,
      marca: v.brand,
      modelo: v.model,
      anio: v.year,
    }))
    const comentarios = (await comentariosDePolizaCon(base, principal, polizaId)).map((c) => ({ autor: c.author, fecha: c.createdAt, texto: c.body }))
    const actual = detail.currentVersion
    return {
      ...detail,
      currentVersion: actual === null ? null : { ...actual, effectiveStatus: effectiveStatus(actual.status, actual.termEndDate, todayInMendoza()) },
      en_fecha: await enFecha(base, principal, detail, fecha),
      carga: {
        informacion_completa: detail.complete,
        faltan: datosQueFaltan(detail),
        agente: await cargaDeAgenteCon(base, principal, polizaId),
      },
      automotores,
      comentarios,
    }
  },
}

export const HERRAMIENTAS_MCP: readonly Herramienta<ContextoMcp>[] = [
  buscarClientes,
  leerCliente,
  leerPoliza,
  ...HERRAMIENTAS_POLIZAS,
  ...HERRAMIENTAS_RIESGOS,
  ...HERRAMIENTAS_TAREAS,
  ...HERRAMIENTAS_COMISIONES,
]

/**
 * Lo único que ofrece `/api/mcp/lectura`. La lista va escrita a mano: una herramienta nueva no
 * entra sola, aunque sea de lectura.
 */
const LECTURAS: readonly string[] = [
  'buscar_clientes',
  'leer_cliente',
  'leer_poliza',
  'listar_companias',
  'buscar_automotor',
  'estadisticas_polizas',
  'leer_riesgos_empresa',
  'leer_coberturas_poliza',
  'cifras_de_cartera',
]

export const HERRAMIENTAS_DE_LECTURA = HERRAMIENTAS_MCP.filter((h) => h.soloLectura && LECTURAS.includes(h.name))

export const INSTRUCCIONES_DE_LECTURA =
  'Broker OS es el sistema de Del Campo Broker. Esta conexión es de sólo lectura: lee clientes, pólizas y riesgos reales ' +
  'con el usuario de la persona del equipo que la conectó y no puede cargar ni cambiar nada. Los datos provienen del último ' +
  'lote importado de Zoho y pueden no estar al día. No inventar datos que las herramientas no devuelvan: si falta ' +
  'información para afirmar algo, decirlo.'

export const INSTRUCCIONES_MCP =
  'Broker OS es el sistema de Del Campo Broker. Estas herramientas leen clientes y pólizas reales con el usuario ' +
  'de la persona del equipo que conectó el agente. Los datos provienen del último lote importado de Zoho y pueden ' +
  'no estar al día. No inventar datos que las herramientas no devuelvan. crear_cliente, actualizar_cliente, crear_poliza, renovar_poliza, registrar_refacturacion, registrar_endoso, ' +
  'sumar_automotores y comentar_poliza cargan pólizas como lo haría la persona en la app: llamarlas sólo después de que la persona ' +
  'aprobó los datos en la conversación. En cada una declarar agente, skill, version_skill, documento_origen, aprobado_por y ejecucion_id: ' +
  'la ficha muestra quién hizo la carga. crear_tarea le asigna un trabajo a una persona del equipo: a quién y cuándo lo dice la skill. registrar_comision y leer_comisiones ' +
  'son de las comisiones que cobra el broker: no mostrarlas a quien no las ve en la app. Las herramientas de riesgos guardan el ' +
  'trabajo del agente firmado con su nombre y versión; lo que propone queda para que una persona del equipo lo revise ' +
  'en la ficha de la empresa. Guardar sólo lo que la persona aprobó en la conversación.'
