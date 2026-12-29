// Las altas de póliza que un agente puede hacer desde el PDF que emitió la compañía: dar de
// alta al tomador si no existe, crear una póliza nueva, renovar una póliza, registrar una refacturación u otro endoso y sumarle los automotores. Son las mismas altas de
// la app (Renovaciones y la ficha de la póliza), con las mismas validaciones: corren por
// `conDatos`, como `broker_app` y a nombre de quien conectó el agente.

import type { CurrentTerms, Difference, ExistingEndorsement, ExistingPolicy, PartyEditResult, RequestedRenewalMode, VehicleData, VehicleOwner } from '@del-campo/db'
import {
  addPolicyComment,
  addVehicle,
  cleanPolicyComment,
  convertProspect,
  createProspect,
  currentTerms,
  ENDORSEMENT_KINDS,
  findAgentComment,
  findEndorsementByNumber,
  findEndorsementsByDocument,
  findPolicyByNumber,
  listSimilarPolicyNumbers,
  findVehicles,
  linkVehicle,
  listActiveInsurers,
  normalizeChassis,
  normalizePlate,
  POLICY_STATUS,
  policyDifferences,
  policyHolder,
  termDifferences,
  todayInMendoza,
  updateOrganizationCuit,
  updatePersonBirthDate,
  updatePersonCuil,
  updatePersonDni,
  updateVehicle,
} from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import type { Ejecutor } from '../acceso/datos.ts'
import { conDatos } from '../acceso/datos.ts'
import type { DatosDeAutomotor } from '../clientes/automotores.ts'
import { MENSAJE_DE_AUTOMOTOR, limpiar } from '../clientes/automotores.ts'
import { sql } from '../db.ts'
import type { Dimension } from './estadisticas-polizas.ts'
import { DIMENSIONES, estadisticasDePolizasCon } from './estadisticas-polizas.ts'
import type { PolicyTerms } from '../polizas/edicion.ts'
import { crearPolizaCon, refacturarCon, renovarPolizaCon, siguienteEndosoCon } from '../polizas/edicion.ts'
import type { Args } from './argumentos.ts'
import { texto } from './argumentos.ts'
import type { Advertencia, ContextoDeEscritura, Hecho } from './registro.ts'
import { escritura } from './registro.ts'
import type { Herramienta } from './servidor.ts'
import { ErrorDeHerramienta } from './servidor.ts'

export type ContextoPolizas = ContextoDeEscritura

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const conexion = (c: ContextoPolizas): Conexion => c.conexion ?? sql()

const id = (a: Args, campo: string): string => {
  const valor = texto(a, campo)
  if (!UUID.test(valor)) throw new ErrorDeHerramienta(`Falta "${campo}" o no es un id válido.`)
  return valor
}

/** La modalidad que mandó el agente, o `null` si no la mandó. */
const modalidadPedida = (a: Args): RequestedRenewalMode | null => {
  const valor = texto(a, 'renovacion').toUpperCase()
  if (valor === '') return null
  if (valor !== 'MANUAL' && valor !== 'AUTOMATIC' && valor !== 'SIN_CONFIRMAR')
    throw new ErrorDeHerramienta('"renovacion" es MANUAL, AUTOMATIC o SIN_CONFIRMAR.')
  return valor
}

const AVISO_SIN_CONFIRMAR = 'Modalidad de renovación sin confirmar: cargada como MANUAL'

const avisos = (a: Args, guardada: string | null): readonly Advertencia[] =>
  modalidadPedida(a) === 'SIN_CONFIRMAR' && guardada === 'MANUAL' ? [{ codigo: 'RENEWAL_MODE_UNCONFIRMED', detalle: AVISO_SIN_CONFIRMAR }] : []

/** Lo que se guarda sin confirmar es MANUAL, con un comentario para que el equipo lo revise. */
const modalidadConfirmable = (pedida: RequestedRenewalMode): 'MANUAL' | 'AUTOMATIC' => (pedida === 'AUTOMATIC' ? 'AUTOMATIC' : 'MANUAL')

/** Se cargó, pero hay otra de la compañía que termina igual: puede ser la misma con un prefijo. */
const avisoDeParecidas = async (c: ContextoPolizas, a: Args): Promise<Advertencia[]> => {
  const parecidas = await conDatos(conexion(c), c.principal, (tx) => listSimilarPolicyNumbers(tx, id(a, 'compania_id'), texto(a, 'numero')))
  if (parecidas.length === 0) return []
  const cuales = parecidas.map((p) => `${p.policyNumber} (poliza_id ${p.id})`).join(', ')
  return [{ codigo: 'SIMILAR_NUMBER', detalle: `La compañía tiene pólizas con un número parecido: ${cuales}. Revisar que no sea la misma.` }]
}

/** Ya estaba con el número escrito de otra forma: el guardado no se cambia. */
const avisoDeNumero = (a: Args, existente: ExistingPolicy): Advertencia[] =>
  existente.policyNumber === texto(a, 'numero')
    ? []
    : [{ codigo: 'NUMBER_WRITTEN_DIFFERENTLY', detalle: `En Broker OS figura con el número ${existente.policyNumber}.` }]

const polizaCargada = async (c: ContextoPolizas, a: Args, polizaId: string, guardada: 'MANUAL' | 'AUTOMATIC'): Promise<Hecho> => {
  const pedida = modalidadPedida(a)
  const comentario =
    pedida === 'SIN_CONFIRMAR' ? { comentarioId: await conDatos(conexion(c), c.principal, (tx) => addPolicyComment(tx, polizaId, AVISO_SIN_CONFIRMAR)) } : {}
  return {
    respuesta: { poliza_id: polizaId },
    resultado: 'CREATED',
    polizaId,
    ...comentario,
    renovacion: { pedida, guardada },
    advertencias: [...avisos(a, guardada), ...(await avisoDeParecidas(c, a))],
  }
}

const terminos = (a: Args, renovacion: string): PolicyTerms => ({
  termStartDate: texto(a, 'inicio_vigencia'),
  termEndDate: texto(a, 'fin_vigencia'),
  premium: texto(a, 'prima'),
  totalPremium: texto(a, 'premio'),
  sumInsured: texto(a, 'suma_asegurada'),
  currency: texto(a, 'moneda'),
  producer: texto(a, 'productor'),
  riskType: texto(a, 'tipo_riesgo'),
  paymentMethod: texto(a, 'forma_pago'),
  renewalMode: renovacion,
  driveUrl: texto(a, 'drive_url'),
})

/** Lo que se compara con lo guardado: una modalidad que el agente no mandó o no confirmó no cuenta como diferencia. */
const pedidos = (a: Args): PolicyTerms => {
  const pedida = modalidadPedida(a)
  return terminos(a, pedida === null || pedida === 'SIN_CONFIRMAR' ? '' : pedida)
}

/** Los datos opcionales que el agente no mandó y la póliza sí tiene. */
const omitidos = (a: Args, vigentes: CurrentTerms | null): readonly { campo: string; valor: string }[] =>
  [
    { campo: 'productor', valor: vigentes?.producer },
    { campo: 'suma_asegurada', valor: vigentes?.sumInsured },
    { campo: 'forma_pago', valor: vigentes?.paymentMethod },
  ].flatMap(({ campo, valor }) => (texto(a, campo) === '' && valor !== null && valor !== undefined && valor !== '' ? [{ campo, valor }] : []))

/** Renovar no hereda estos datos: avisa cuáles tenía la anterior y quedaron vacíos en la nueva. */
const avisoDeOmitidos = (a: Args, anterior: CurrentTerms | null): Advertencia[] => {
  const faltan = omitidos(a, anterior)
  if (faltan.length === 0) return []
  const detalle = `Quedaron vacíos y la póliza anterior los tenía: ${faltan.map((f) => `${f.campo} (${f.valor})`).join(', ')}.`
  return [{ codigo: 'FIELDS_LEFT_EMPTY', detalle }]
}

const mismaMoneda = (a: Args, vigentes: CurrentTerms | null): boolean => texto(a, 'moneda').toUpperCase() === (vigentes?.currency ?? '').trim().toUpperCase()

const SIN_CAMBIOS = 'Ya existe con otros datos. No se cambió nada: revisar las diferencias con una persona del equipo.'

const YA_NO_RIGE: Readonly<Record<string, string>> = {
  [POLICY_STATUS.anulada]: 'La póliza ya estaba cargada, pero hoy está anulada.',
  [POLICY_STATUS.noSeRenueva]: 'La póliza ya estaba cargada, pero hoy está marcada como que no se renueva.',
}

const avisoDeEstado = (existente: ExistingPolicy): Advertencia[] => {
  const detalle = YA_NO_RIGE[existente.status ?? '']
  return detalle === undefined ? [] : [{ codigo: 'POLICY_NOT_ACTIVE', detalle }]
}

/** Repetir un alta: si lo guardado coincide con lo pedido, es la misma; si no, un conflicto. */
const polizaRepetida = (a: Args, existente: ExistingPolicy, diferencias: readonly Difference[]): Hecho => {
  const comun = { polizaId: existente.policyId, renovacion: { pedida: modalidadPedida(a), guardada: existente.renewalMode } }
  return diferencias.length === 0
    ? {
        ...comun,
        respuesta: { poliza_id: existente.policyId },
        resultado: 'EXISTING',
        advertencias: [...avisoDeNumero(a, existente), ...avisoDeEstado(existente), ...avisos(a, existente.renewalMode)],
      }
    : {
        ...comun,
        respuesta: { poliza_id: existente.policyId, mensaje: SIN_CAMBIOS },
        resultado: 'CONFLICT',
        advertencias: [...avisoDeNumero(a, existente), ...avisoDeEstado(existente)],
        diferencias,
      }
}

const endosoRepetido = (poliza: string, existente: ExistingEndorsement, a: Args, tipo = 'REFACTURACION'): Hecho => {
  const diferencias: Difference[] = [
    ...(existente.kind === tipo ? [] : [{ field: 'tipo_endoso', existing: existente.kind, requested: tipo }]),
    ...(existente.effectiveFrom === texto(a, 'desde') ? [] : [{ field: 'desde', existing: existente.effectiveFrom, requested: texto(a, 'desde') }]),
    ...termDifferences(existente, pedidos(a)),
  ]
  const respuesta = { poliza_id: poliza, numero_endoso: existente.number === null ? null : Number(existente.number) }
  const comun = { polizaId: poliza, renovacion: { pedida: modalidadPedida(a), guardada: existente.renewalMode } }
  return diferencias.length === 0
    ? { ...comun, respuesta, resultado: 'EXISTING' }
    : { ...comun, respuesta: { ...respuesta, mensaje: SIN_CAMBIOS }, resultado: 'CONFLICT', diferencias }
}

const PROPIEDADES_DEL_ALTA = {
  inicio_vigencia: { type: 'string', description: 'AAAA-MM-DD' },
  fin_vigencia: { type: 'string', description: 'AAAA-MM-DD, posterior al inicio' },
  prima: { type: 'string', description: 'Importe de la prima, por ejemplo 243731.03' },
  premio: { type: 'string', description: 'Importe del premio total, con impuestos' },
  suma_asegurada: { type: 'string', description: 'Suma asegurada total. Vacío si la póliza no la informa' },
  moneda: { type: 'string', description: 'ARS o USD' },
  productor: { type: 'string', description: 'Quién del equipo lleva la póliza, como figura en Broker OS' },
  tipo_riesgo: { type: 'string', description: 'Ramo como lo usa Broker OS: Automotor, Flota automotor, Combinado familiar...' },
  forma_pago: { type: 'string', description: 'Debito, Tarjeta de Credito, CBU Bancario, Efectivo...' },
  drive_url: { type: 'string', description: 'URL del PDF en Drive: https://drive.google.com/file/d/…' },
} as const

const RENOVACION = {
  type: 'string',
  enum: ['MANUAL', 'AUTOMATIC', 'SIN_CONFIRMAR'],
} as const

const REPETIBLE =
  'Se puede reintentar: "resultado" es CREATED si la cargó, EXISTING si ya estaba con los mismos datos o CONFLICT si ' +
  'está con otros (no cambia nada y trae "diferencias"). '

const CAMPOS_DEL_ALTA = ['inicio_vigencia', 'fin_vigencia', 'prima', 'premio', 'moneda', 'tipo_riesgo', 'drive_url'] as const

const listarCompanias: Herramienta<ContextoPolizas> = {
  name: 'listar_companias',
  description: 'Lista las compañías activas con su id, para crear_poliza y renovar_poliza.',
  soloLectura: true,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  ejecutar: async (c) => ({ companias: await conDatos(conexion(c), c.principal, (tx) => listActiveInsurers(tx)) }),
}

const renovarPoliza = escritura<ContextoPolizas>({
  name: 'renovar_poliza',
  description:
    'Carga la póliza nueva que renueva a otra, como Renovar en la app: queda Vigente, con el mismo tomador, ' +
    'vinculada a la anterior, y la anterior pasa a Renovada. compania_id es la de la nueva póliza (la de la anterior ' +
    'si no cambió; si no, de listar_companias). productor, suma_asegurada y forma_pago no se heredan: si faltan, quedan ' +
    'vacíos y lo avisa en "advertencias". ' +
    REPETIBLE +
    'No se deshace desde acá: llamarla sólo con los datos que la persona aprobó.',
  inputSchema: {
    type: 'object',
    properties: {
      poliza_anterior_id: { type: 'string', description: 'Id de la póliza que se renueva' },
      numero: { type: 'string', description: 'Número de la póliza nueva, tal como figura en el PDF' },
      compania_id: { type: 'string' },
      ...PROPIEDADES_DEL_ALTA,
      renovacion: { ...RENOVACION, description: 'Si no se manda, hereda la de la póliza anterior. SIN_CONFIRMAR se carga como MANUAL y deja un comentario' },
    },
    required: ['poliza_anterior_id', 'numero', 'compania_id', ...CAMPOS_DEL_ALTA],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const previa = id(a, 'poliza_anterior_id')
    const pedida = modalidadPedida(a)
    const anteriores = await conDatos(conexion(c), c.principal, (tx) => currentTerms(tx, previa))
    const modalidad = pedida === null ? (anteriores?.renewalMode ?? 'MANUAL') : modalidadConfirmable(pedida)
    const r = await renovarPolizaCon(conexion(c), c.principal, {
      ...terminos(a, modalidad),
      previousPolicyId: previa,
      policyNumber: texto(a, 'numero'),
      insurerId: id(a, 'compania_id'),
    })
    if (r.kind === 'invalid') {
      const existente = r.repeated === true ? await conDatos(conexion(c), c.principal, (tx) => findPolicyByNumber(tx, id(a, 'compania_id'), texto(a, 'numero'))) : null
      if (existente === null) throw new ErrorDeHerramienta(r.message)
      const anterior = previa.toLowerCase()
      return polizaRepetida(a, existente, [
        ...(existente.renewedFromPolicyId === anterior ? [] : [{ field: 'poliza_anterior_id', existing: existente.renewedFromPolicyId, requested: anterior }]),
        ...policyDifferences(existente, pedidos(a)),
      ])
    }
    if (r.kind === 'not_found') throw new ErrorDeHerramienta('No existe la póliza a renovar.')
    const hecho = await polizaCargada(c, a, r.policyId, modalidad)
    return { ...hecho, advertencias: [...(hecho.advertencias ?? []), ...avisoDeOmitidos(a, anteriores)] }
  },
})

/** El cliente se crea como en la app: alta de prospecto y conversión, que exige CUIT o DNI sin repetir. */
class Rechazo extends Error {}

const crearCliente = escritura<ContextoPolizas>({
  name: 'crear_cliente',
  description:
    'Da de alta al tomador de una póliza nueva cuando no está en Broker OS (buscarlo antes por CUIT o DNI con ' +
    'buscar_clientes). Empresa con razón social y CUIT; persona con nombre, apellido y DNI. Si ya hay un cliente con ' +
    'ese CUIT o DNI no crea nada y devuelve su id. Llamarla sólo con los datos que la persona aprobó.',
  inputSchema: {
    type: 'object',
    properties: {
      tipo: { type: 'string', enum: ['empresa', 'persona'] },
      razon_social: { type: 'string', description: 'Empresa' },
      nombre: { type: 'string', description: 'Persona' },
      apellido: { type: 'string', description: 'Persona' },
      cuit: { type: 'string', description: 'Empresa' },
      dni: { type: 'string', description: 'Persona' },
      email: { type: 'string' },
      telefono: { type: 'string', description: 'Con característica, por ejemplo 261 555 0101' },
    },
    required: ['tipo'],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const tipo = texto(a, 'tipo').toLowerCase()
    if (tipo !== 'empresa' && tipo !== 'persona') throw new ErrorDeHerramienta('"tipo" es empresa o persona.')
    const empresa = tipo === 'empresa'
    const identificador = texto(a, empresa ? 'cuit' : 'dni')
    if (identificador === '') throw new ErrorDeHerramienta(empresa ? 'Falta "cuit".' : 'Falta "dni".')
    try {
      return await conDatos(conexion(c), c.principal, async (tx): Promise<Hecho> => {
        const alta = await createProspect(tx, {
          kind: empresa ? 'ORGANIZATION' : 'PERSON',
          origin: 'MANUAL',
          name: texto(a, empresa ? 'razon_social' : 'nombre'),
          lastName: empresa ? '' : texto(a, 'apellido'),
          identifier: identificador,
          phone: texto(a, 'telefono'),
          email: texto(a, 'email'),
          driveFolderUrl: '',
        })
        if (alta.kind === 'invalid') throw new Rechazo(alta.message)
        const r = await convertProspect(tx, alta.partyId)
        if (r.kind === 'duplicate')
          throw new Rechazo(`Ya existe ${r.displayName} con ${r.field} ${r.value} (cliente_id ${r.partyId}). Usar ese cliente.`)
        if (r.kind !== 'ok') throw new Rechazo('No se pudo dar de alta al cliente.')
        return { respuesta: { cliente_id: alta.partyId }, resultado: 'CREATED', clienteId: alta.partyId }
      })
    } catch (error) {
      if (error instanceof Rechazo) throw new ErrorDeHerramienta(error.message)
      throw error
    }
  },
})

const soloDigitos = (valor: string): string => valor.replace(/[\s.-]/g, '')

interface Perfil {
  readonly kind: 'PERSON' | 'ORGANIZATION'
  readonly dni: string | null
  readonly cuil: string | null
  readonly nacimiento: string | null
  readonly cuit: string | null
}

const actualizarCliente = escritura<ContextoPolizas>({
  name: 'actualizar_cliente',
  description:
    'Completa datos que le faltan a un cliente que ya existe, para no crear un duplicado: DNI, CUIL y fecha de ' +
    'nacimiento de una persona; CUIT de una empresa. Sólo llena campos vacíos: si el cliente ya tiene otro valor, no lo ' +
    'cambia (eso se corrige en la app). Rechaza un DNI, CUIL o CUIT que ya tiene otro cliente. Llamarla sólo después de ' +
    'que la persona aprobó el dato.',
  inputSchema: {
    type: 'object',
    properties: {
      cliente_id: { type: 'string' },
      dni: { type: 'string', description: 'Persona' },
      cuil: { type: 'string', description: 'Persona, 11 dígitos' },
      fecha_nacimiento: { type: 'string', description: 'Persona, AAAA-MM-DD' },
      cuit: { type: 'string', description: 'Empresa, 11 dígitos' },
    },
    required: ['cliente_id'],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const cliente = id(a, 'cliente_id')
    const pedido = {
      dni: soloDigitos(texto(a, 'dni')),
      cuil: soloDigitos(texto(a, 'cuil')),
      nacimiento: texto(a, 'fecha_nacimiento'),
      cuit: soloDigitos(texto(a, 'cuit')),
    }
    if (Object.values(pedido).every((v) => v === '')) throw new ErrorDeHerramienta('No hay ningún dato para completar.')
    try {
      return await conDatos(conexion(c), c.principal, async (tx): Promise<Hecho> => {
        const [perfil] = await tx<Perfil[]>`
          select p.kind, pp.dni, pp.cuil, pp.birth_date::text as nacimiento, o.cuit
          from party p
          left join person_profile pp on pp.party_id = p.id
          left join organization_profile o on o.party_id = p.id
          where p.id = ${cliente} and p.status = 'ACTIVE'`
        if (perfil === undefined) throw new Rechazo('No existe un cliente con ese id.')
        const esPersona = perfil.kind === 'PERSON'
        if (esPersona && pedido.cuit !== '') throw new Rechazo('El cliente es una persona: va DNI o CUIL, no CUIT.')
        if (!esPersona && (pedido.dni !== '' || pedido.cuil !== '' || pedido.nacimiento !== ''))
          throw new Rechazo('El cliente es una empresa: sólo se completa el CUIT.')

        const completados: string[] = []
        const sinCambios: string[] = []
        const completar = async (
          campo: string,
          nuevo: string,
          actual: string | null,
          enOtro: () => Promise<readonly { id: string; nombre: string | null }[]>,
          guardar: () => Promise<PartyEditResult>,
        ): Promise<void> => {
          if (nuevo === '') return
          if (actual !== null && actual !== '') {
            if (soloDigitos(actual) === soloDigitos(nuevo)) sinCambios.push(campo)
            else throw new Rechazo(`El cliente ya tiene ${campo} ${actual}. No se cambia desde acá: se corrige en la app.`)
            return
          }
          const [otro] = await enOtro()
          if (otro !== undefined) throw new Rechazo(`El ${campo} ${nuevo} ya es de ${otro.nombre ?? 'otro cliente'} (cliente_id ${otro.id}).`)
          const r = await guardar()
          if (r.kind === 'invalid') throw new Rechazo(r.message)
          if (r.kind === 'not_found') throw new Rechazo('No existe un cliente con ese id.')
          completados.push(campo)
        }
        await completar(
          'DNI',
          pedido.dni,
          perfil.dni,
          () => tx<{ id: string; nombre: string | null }[]>`select party_id as id, (select display_name_cache from party where id = party_id) as nombre from person_profile where dni = ${pedido.dni} and party_id <> ${cliente}`,
          () => updatePersonDni(tx, cliente, pedido.dni),
        )
        await completar(
          'CUIL',
          pedido.cuil,
          perfil.cuil,
          () => tx<{ id: string; nombre: string | null }[]>`select party_id as id, (select display_name_cache from party where id = party_id) as nombre from person_profile where cuil = ${pedido.cuil} and party_id <> ${cliente}`,
          () => updatePersonCuil(tx, cliente, pedido.cuil),
        )
        await completar(
          'fecha de nacimiento',
          pedido.nacimiento,
          perfil.nacimiento,
          () => Promise.resolve([]),
          () => updatePersonBirthDate(tx, cliente, pedido.nacimiento, todayInMendoza()),
        )
        await completar(
          'CUIT',
          pedido.cuit,
          perfil.cuit,
          () => tx<{ id: string; nombre: string | null }[]>`select party_id as id, (select display_name_cache from party where id = party_id) as nombre from organization_profile where cuit = ${pedido.cuit} and party_id <> ${cliente}`,
          () => updateOrganizationCuit(tx, cliente, pedido.cuit),
        )
        return {
          respuesta: { cliente_id: cliente, completados, sin_cambios: sinCambios },
          resultado: completados.length > 0 ? 'CREATED' : 'EXISTING',
          clienteId: cliente,
        }
      })
    } catch (error) {
      if (error instanceof Rechazo) throw new ErrorDeHerramienta(error.message)
      throw error
    }
  },
})

const crearPoliza = escritura<ContextoPolizas>({
  name: 'crear_poliza',
  description:
    'Carga una póliza que no renueva a ninguna (cliente nuevo o riesgo nuevo): queda Vigente con el tomador ' +
    'cliente_id. Si la póliza renueva a otra del mismo tomador, usar renovar_poliza. ' +
    REPETIBLE +
    'No se deshace desde acá: ' +
    'llamarla sólo con los datos que la persona aprobó.',
  inputSchema: {
    type: 'object',
    properties: {
      cliente_id: { type: 'string', description: 'Id del tomador, de buscar_clientes' },
      numero: { type: 'string', description: 'Número de la póliza, tal como figura en el PDF' },
      compania_id: { type: 'string', description: 'De listar_companias' },
      ...PROPIEDADES_DEL_ALTA,
      renovacion: { ...RENOVACION, description: 'SIN_CONFIRMAR si el documento no lo dice: se carga como MANUAL y deja un comentario' },
    },
    required: ['cliente_id', 'numero', 'compania_id', 'renovacion', ...CAMPOS_DEL_ALTA],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const pedida = modalidadPedida(a)
    if (pedida === null) throw new ErrorDeHerramienta('Falta "renovacion": MANUAL, AUTOMATIC o, si el documento no lo dice, SIN_CONFIRMAR.')
    const modalidad = modalidadConfirmable(pedida)
    const r = await crearPolizaCon(conexion(c), c.principal, {
      ...terminos(a, modalidad),
      holderPartyId: id(a, 'cliente_id'),
      policyNumber: texto(a, 'numero'),
      insurerId: id(a, 'compania_id'),
    })
    if (r.kind === 'invalid') {
      const existente = r.repeated === true ? await conDatos(conexion(c), c.principal, (tx) => findPolicyByNumber(tx, id(a, 'compania_id'), texto(a, 'numero'))) : null
      if (existente === null) throw new ErrorDeHerramienta(r.message)
      const tomador = id(a, 'cliente_id').toLowerCase()
      return polizaRepetida(a, existente, [
        ...(existente.holderPartyId === tomador ? [] : [{ field: 'cliente_id', existing: existente.holderPartyId, requested: tomador }]),
        ...policyDifferences(existente, pedidos(a)),
      ])
    }
    if (r.kind === 'not_found') throw new ErrorDeHerramienta('No existe un cliente activo con ese id.')
    return { ...(await polizaCargada(c, a, r.policyId, modalidad)), clienteId: id(a, 'cliente_id') }
  },
})

const registrarRefacturacion = escritura<ContextoPolizas>({
  name: 'registrar_refacturacion',
  description:
    'Registra un endoso de refacturación en una póliza, como en la app: crea una versión nueva que rige desde ' +
    '"desde" y cierra la anterior ese día. Mandar numero_endoso si figura en el documento; sin número usa el siguiente libre. ' +
    'productor, suma_asegurada y forma_pago conservan los vigentes si no se mandan. Para otro tipo de endoso, registrar_endoso. ' +
    REPETIBLE +
    'Llamarla sólo con los datos ' +
    'que la persona aprobó.',
  inputSchema: {
    type: 'object',
    properties: {
      poliza_id: { type: 'string' },
      desde: { type: 'string', description: 'AAAA-MM-DD, desde cuándo rige el endoso' },
      numero_endoso: { type: 'integer', minimum: 1 },
      ...PROPIEDADES_DEL_ALTA,
      renovacion: { type: 'string', enum: ['MANUAL', 'AUTOMATIC'], description: 'Sólo si el endoso la cambia. Si no se manda, conserva la vigente' },
    },
    required: ['poliza_id', 'desde', ...CAMPOS_DEL_ALTA],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const poliza = id(a, 'poliza_id')
    const pedido = a.numero_endoso
    const pedida = modalidadPedida(a)
    if (pedida === 'SIN_CONFIRMAR') throw new ErrorDeHerramienta('En una refacturación, si el documento no dice la modalidad, no mandar "renovacion": se conserva la vigente.')
    if (pedido !== undefined && pedido !== null && (typeof pedido !== 'number' || !Number.isInteger(pedido) || pedido < 1))
      throw new ErrorDeHerramienta('"numero_endoso" es un entero mayor que cero.')
    if (typeof pedido !== 'number') {
      // Sin número, un reintento tomaría el siguiente libre: primero se busca el mismo documento.
      if (texto(a, 'drive_url') === '') throw new ErrorDeHerramienta('Falta "drive_url": sin número de endoso, el documento es lo que evita cargarlo dos veces.')
      const iguales = await conDatos(conexion(c), c.principal, (tx) => findEndorsementsByDocument(tx, poliza, texto(a, 'desde'), texto(a, 'drive_url')))
      const [igual] = iguales
      if (igual !== undefined && iguales.length === 1) return endosoRepetido(poliza, igual, a)
      if (igual !== undefined)
        return {
          respuesta: { poliza_id: poliza, mensaje: 'Hay más de un endoso con esa fecha y ese documento. No se cargó nada: revisarlo con una persona del equipo.' },
          resultado: 'CONFLICT',
          polizaId: poliza,
          diferencias: [{ field: 'numero_endoso', existing: iguales.map((e) => e.number ?? 'sin número').join(', '), requested: null }],
        }
    }
    const numero = typeof pedido === 'number' ? pedido : await siguienteEndosoCon(conexion(c), c.principal, poliza)
    const vigentes = await conDatos(conexion(c), c.principal, (tx) => currentTerms(tx, poliza))
    const modalidad = pedida ?? vigentes?.renewalMode ?? 'MANUAL'
    const pedidas = terminos(a, modalidad)
    // La suma vigente está en su moneda: si el endoso la cambia, no se arrastra.
    const conservaSuma = pedidas.sumInsured === '' && mismaMoneda(a, vigentes)
    const condiciones: PolicyTerms = {
      ...pedidas,
      producer: pedidas.producer || (vigentes?.producer ?? ''),
      sumInsured: conservaSuma ? (vigentes?.sumInsured ?? '') : pedidas.sumInsured,
      paymentMethod: pedidas.paymentMethod || (vigentes?.paymentMethod ?? ''),
    }
    const r = await refacturarCon(conexion(c), c.principal, { ...condiciones, policyId: poliza, effectiveFrom: texto(a, 'desde'), endorsementNumber: numero })
    if (r.kind === 'invalid') throw new ErrorDeHerramienta(r.message)
    if (r.kind === 'not_found') throw new ErrorDeHerramienta('No existe una póliza con ese id.')
    if (r.kind === 'taken') {
      const existente = await conDatos(conexion(c), c.principal, (tx) => findEndorsementByNumber(tx, poliza, numero))
      if (existente === null) throw new ErrorDeHerramienta(`El endoso ${String(numero)} ya está en la póliza. El próximo libre es el ${String(r.next)}.`)
      return endosoRepetido(poliza, existente, a)
    }
    return {
      respuesta: { poliza_id: poliza, numero_endoso: r.endorsementNumber },
      resultado: 'CREATED',
      polizaId: poliza,
      renovacion: { pedida, guardada: modalidad },
      advertencias:
        pedidas.sumInsured === '' && !conservaSuma && (vigentes?.sumInsured ?? null) !== null
          ? [{ codigo: 'SUM_INSURED_NOT_KEPT', detalle: `Cambió la moneda y no vino la suma asegurada: quedó vacía (era ${vigentes?.currency ?? 'sin moneda'} ${vigentes?.sumInsured ?? ''}).` }]
          : [],
    }
  },
})

const TIPOS_DE_ENDOSO: readonly string[] = ENDORSEMENT_KINDS.map((k) => k.code).filter((k) => k !== 'REFACTURACION')

const registrarEndoso = escritura<ContextoPolizas>({
  name: 'registrar_endoso',
  description:
    'Registra en una póliza un endoso que no es una refacturación, como en la app: crea una versión nueva que rige desde "desde" y ' +
    'cierra la anterior ese día. Lo que no se manda queda como en la versión vigente: mandar sólo lo que el endoso cambia. ' +
    'prima, premio y suma_asegurada son los totales de la póliza después del endoso, nunca la diferencia que cobra o ' +
    'devuelve: si el documento sólo trae la diferencia, no mandarlos y dejarla en un comentario. "desde" tiene que ser posterior al ' +
    'inicio de la versión vigente: los endosos se cargan en orden de fecha. No cambia los automotores: una unidad incluida se suma ' +
    'con sumar_automotores; una excluida la quita una persona en la app. No sirve para anular. ' +
    REPETIBLE +
    'Llamarla sólo con los datos que la persona aprobó.',
  inputSchema: {
    type: 'object',
    properties: {
      poliza_id: { type: 'string' },
      tipo: { type: 'string', enum: TIPOS_DE_ENDOSO },
      numero_endoso: { type: 'integer', minimum: 1, description: 'El que figura en el documento' },
      desde: { type: 'string', description: 'AAAA-MM-DD, desde cuándo rige el endoso' },
      ...PROPIEDADES_DEL_ALTA,
      prima: { type: 'string', description: 'Prima total de la póliza después del endoso, sólo si el documento la informa' },
      premio: { type: 'string', description: 'Premio total de la póliza después del endoso, sólo si el documento lo informa' },
      suma_asegurada: { type: 'string', description: 'Suma asegurada total después del endoso, sólo si cambia' },
      renovacion: { type: 'string', enum: ['MANUAL', 'AUTOMATIC'], description: 'Sólo si el endoso la cambia' },
    },
    required: ['poliza_id', 'tipo', 'numero_endoso', 'desde', 'drive_url'],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const poliza = id(a, 'poliza_id')
    const tipo = texto(a, 'tipo').toUpperCase()
    if (!TIPOS_DE_ENDOSO.includes(tipo)) throw new ErrorDeHerramienta(`"tipo" es uno de: ${TIPOS_DE_ENDOSO.join(', ')}. Una refacturación va con registrar_refacturacion.`)
    const numero = a.numero_endoso
    if (typeof numero !== 'number' || !Number.isInteger(numero) || numero < 1) throw new ErrorDeHerramienta('"numero_endoso" es un entero mayor que cero.')
    if (texto(a, 'drive_url') === '') throw new ErrorDeHerramienta('Falta "drive_url": el PDF del endoso.')
    const pedida = modalidadPedida(a)
    if (pedida === 'SIN_CONFIRMAR') throw new ErrorDeHerramienta('En un endoso, si el documento no dice la modalidad, no mandar "renovacion": se conserva la vigente.')
    // Con la póliza bloqueada, dos endosos a la vez no parten de las mismas condiciones.
    const { existente, vigentes } = await conDatos(conexion(c), c.principal, async (tx) => {
      await tx`select 1 from policy where id = ${poliza} for update`
      return { existente: await findEndorsementByNumber(tx, poliza, numero), vigentes: await currentTerms(tx, poliza) }
    })
    if (existente !== null) return endosoRepetido(poliza, existente, a, tipo)
    if (vigentes === null) throw new ErrorDeHerramienta('No existe una póliza con ese id o no tiene una versión abierta.')
    const modalidad = pedida ?? vigentes.renewalMode
    const pedidas = terminos(a, modalidad)
    const arrastrados = [
      ...(pedidas.premium === '' && vigentes.premium !== null ? ['prima'] : []),
      ...(pedidas.totalPremium === '' && vigentes.totalPremium !== null ? ['premio'] : []),
      ...(pedidas.sumInsured === '' && vigentes.sumInsured !== null ? ['suma_asegurada'] : []),
    ]
    if (pedidas.currency !== '' && !mismaMoneda(a, vigentes) && arrastrados.length > 0)
      throw new ErrorDeHerramienta(`El endoso cambia la moneda (era ${vigentes.currency ?? 'sin cargar'}): mandar también ${arrastrados.join(', ')} en la moneda nueva.`)
    const condiciones: PolicyTerms = {
      termStartDate: pedidas.termStartDate || vigentes.termStartDate,
      termEndDate: pedidas.termEndDate || vigentes.termEndDate,
      premium: pedidas.premium || (vigentes.premium ?? ''),
      totalPremium: pedidas.totalPremium || (vigentes.totalPremium ?? ''),
      sumInsured: pedidas.sumInsured || (vigentes.sumInsured ?? ''),
      currency: pedidas.currency || (vigentes.currency ?? ''),
      producer: pedidas.producer || (vigentes.producer ?? ''),
      riskType: pedidas.riskType || (vigentes.riskType ?? ''),
      paymentMethod: pedidas.paymentMethod || (vigentes.paymentMethod ?? ''),
      renewalMode: modalidad,
      driveUrl: texto(a, 'drive_url'),
    }
    const r = await refacturarCon(conexion(c), c.principal, { ...condiciones, policyId: poliza, effectiveFrom: texto(a, 'desde'), endorsementNumber: numero, kind: tipo })
    if (r.kind === 'invalid') throw new ErrorDeHerramienta(r.message)
    if (r.kind !== 'ok') throw new ErrorDeHerramienta('No se pudo registrar el endoso.')
    return {
      respuesta: { poliza_id: poliza, numero_endoso: r.endorsementNumber, tipo },
      resultado: 'CREATED',
      polizaId: poliza,
      renovacion: { pedida, guardada: modalidad },
      advertencias:
        arrastrados.length === 0
          ? []
          : [{ codigo: 'AMOUNTS_KEPT', detalle: `Quedaron como en la versión anterior porque no se mandaron: ${arrastrados.join(', ')}.` }],
    }
  },
})

const automotor = (valor: unknown): DatosDeAutomotor => {
  if (typeof valor !== 'object' || valor === null) throw new ErrorDeHerramienta('Cada automotor va con patente o chasis, marca, modelo y año.')
  const a = valor as Args
  return {
    patente: texto(a, 'patente'),
    chasis: texto(a, 'chasis'),
    motor: texto(a, 'motor'),
    marca: texto(a, 'marca'),
    modelo: texto(a, 'modelo'),
    anio: texto(a, 'anio'),
  }
}

const titularidad = ({ vehicle, ownerName, policies }: VehicleOwner) => ({
  automotor_id: vehicle.id,
  patente: vehicle.plate,
  chasis: vehicle.chassis,
  motor: vehicle.engine,
  marca: vehicle.brand,
  modelo: vehicle.model,
  anio: vehicle.year,
  titular: { cliente_id: vehicle.partyId, nombre: ownerName },
  polizas: policies.map((p) => ({ poliza_id: p.policyId, numero: p.policyNumber, compania: p.insurer })),
})

const buscarAutomotor: Herramienta<ContextoPolizas> = {
  name: 'buscar_automotor',
  description:
    'Busca un automotor en todo Broker OS por patente o por chasis, uno de los dos (ninguno se repite). Devuelve el automotor, su titular ' +
    '(el cliente al que pertenece) y las pólizas en las que está. Usarla antes de cargar una póliza de automotor para ver si ya ' +
    'existe y de quién es. Un 0 km puede estar cargado sólo con el chasis: si la patente no aparece, buscarlo por chasis.',
  soloLectura: true,
  inputSchema: {
    type: 'object',
    properties: {
      patente: { type: 'string', description: 'Con o sin espacios ni guiones' },
      chasis: { type: 'string', description: 'Con o sin espacios ni guiones' },
    },
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const pedido = { patente: texto(a, 'patente'), chasis: texto(a, 'chasis') }
    if ((pedido.patente === '') === (pedido.chasis === '')) throw new ErrorDeHerramienta('Buscar por "patente" o por "chasis", uno de los dos.')
    const plate = pedido.patente === '' ? null : normalizePlate(pedido.patente)
    const chassis = normalizeChassis(pedido.chasis) ?? null
    if (plate === null && chassis === null) throw new ErrorDeHerramienta('La patente y el chasis van con letras y números, por ejemplo AB123CD.')
    const [encontrado] = await conDatos(conexion(c), c.principal, (tx) => findVehicles(tx, { plate, chassis }))
    if (encontrado !== undefined) return { encontrado: true, ...titularidad(encontrado) }
    return plate === null ? { chasis: chassis, encontrado: false } : { patente: plate, encontrado: false }
  },
}

const DATOS_QUE_SE_COMPLETAN = [
  ['plate', 'patente'],
  ['chassis', 'chasis'],
  ['engine', 'motor'],
] as const

/**
 * Suma un automotor a la póliza, en una transacción. Si ya está cargado, por patente o por
 * chasis, le completa los números que le falten; si alguno contradice lo guardado, no cambia nada.
 */
const sumarAutomotor = async (tx: Ejecutor, poliza: string, tomador: string, datos: VehicleData) => {
  const [encontrado, otro] = await findVehicles(tx, datos)
  if (encontrado === undefined) {
    const alta = await addVehicle(tx, tomador, datos)
    if (alta.kind !== 'ok') return { estado: 'error', detalle: MENSAJE_DE_AUTOMOTOR.repetido }
    await linkVehicle(tx, poliza, tomador, alta.id)
    return { estado: 'creado' }
  }
  if (otro !== undefined) return { estado: 'error', detalle: 'La patente es de un automotor y el chasis de otro. No se cambió nada.' }
  const { vehicle } = encontrado
  const enLaPoliza = encontrado.policies.some((p) => p.policyId === poliza)
  if (!enLaPoliza && vehicle.partyId !== tomador) return { estado: 'conflicto_titularidad', ...titularidad(encontrado) }
  const distinto = DATOS_QUE_SE_COMPLETAN.find(([k]) => datos[k] !== null && vehicle[k] !== null && datos[k] !== vehicle[k])
  if (distinto !== undefined)
    return { estado: 'error', detalle: `Ese automotor ya está cargado con otro dato en "${distinto[1]}": ${vehicle[distinto[0]] ?? ''}. No se cambió nada.` }
  const completado = DATOS_QUE_SE_COMPLETAN.filter(([k]) => datos[k] !== null && vehicle[k] === null).map(([, nombre]) => nombre)
  if (completado.length > 0)
    await updateVehicle(tx, vehicle.partyId, vehicle.id, {
      ...vehicle,
      plate: vehicle.plate ?? datos.plate,
      chassis: vehicle.chassis ?? datos.chassis,
      engine: vehicle.engine ?? datos.engine,
    })
  if (!enLaPoliza) await linkVehicle(tx, poliza, tomador, vehicle.id)
  return { estado: enLaPoliza ? 'ya_vinculado' : 'vinculado', ...(completado.length === 0 ? {} : { completado }) }
}

const sumarAutomotores = escritura<ContextoPolizas>({
  name: 'sumar_automotores',
  description:
    'Suma automotores a una póliza. Cada uno va con patente o chasis, al menos uno de los dos: un 0 km sin patente se carga con el chasis, ' +
    'sin inventar una patente. Mandar también chasis y motor cuando el documento los trae. Por cada uno devuelve un estado: "creado" (no existía: se cargó en el tomador y ' +
    'se vinculó), "vinculado" (ya era del tomador y se vinculó), "ya_vinculado" (ya estaba en la póliza), ' +
    '"conflicto_titularidad" (es de otro cliente: no se vinculó; trae el titular y sus pólizas) o ' +
    '"error" (no se guardó; trae el motivo). Si ya estaba cargado y le faltaba la patente, el chasis o el motor, lo completa en el mismo ' +
    'automotor y lo dice en "completado": cuando llega la patente de un 0 km, volver a llamar con el chasis y la patente. ' +
    'Nunca reemplaza un dato ya cargado. Si alguno no se sumó, también lo dice en "advertencias". Se puede volver a llamar sin duplicar nada.',
  inputSchema: {
    type: 'object',
    properties: {
      poliza_id: { type: 'string' },
      automotores: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            patente: { type: 'string', description: 'Omitirla si todavía no tiene; en ese caso va el chasis' },
            chasis: { type: 'string', description: 'Obligatorio si no hay patente' },
            motor: { type: 'string', description: 'Número de motor, si figura' },
            marca: { type: 'string' },
            modelo: { type: 'string' },
            anio: { type: 'string', description: 'Cuatro cifras' },
          },
          required: ['marca', 'modelo', 'anio'],
          additionalProperties: false,
        },
      },
    },
    required: ['poliza_id', 'automotores'],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const poliza = id(a, 'poliza_id')
    if (!Array.isArray(a.automotores) || a.automotores.length === 0) throw new ErrorDeHerramienta('Falta "automotores".')
    const pedidos = a.automotores.map(automotor)
    const tomador = await conDatos(conexion(c), c.principal, (tx) => policyHolder(tx, poliza))
    if (tomador === null) throw new ErrorDeHerramienta(MENSAJE_DE_AUTOMOTOR.sin_tomador)
    const resultados = []
    for (const pedido of pedidos) {
      const datos = limpiar(pedido)
      const patente = datos === null ? pedido.patente || null : datos.plate
      const chasis = datos === null ? pedido.chasis || null : datos.chassis
      const r =
        datos === null
          ? { estado: 'error', detalle: MENSAJE_DE_AUTOMOTOR.invalido }
          : await conDatos(conexion(c), c.principal, (tx) => sumarAutomotor(tx, poliza, tomador, datos))
      resultados.push({ patente, ...(chasis === null ? {} : { chasis }), ...r })
    }
    const cambio = resultados.some((r) => r.estado === 'creado' || r.estado === 'vinculado' || 'completado' in r)
    const sinSumar = resultados.filter((r) => r.estado === 'conflicto_titularidad' || r.estado === 'error').map((r) => r.patente ?? r.chasis ?? 'sin patente ni chasis')
    return {
      respuesta: { resultados },
      resultado: cambio ? 'CREATED' : resultados.every((r) => r.estado === 'ya_vinculado') ? 'EXISTING' : 'CONFLICT',
      polizaId: poliza,
      advertencias: sinSumar.length === 0 ? [] : [{ codigo: 'VEHICLES_NOT_ADDED', detalle: `No se sumaron a la póliza: ${sinSumar.join(', ')}. El motivo está en "resultados".` }],
    }
  },
})

const esDimension = (v: unknown): v is Dimension => typeof v === 'string' && (DIMENSIONES as readonly string[]).includes(v)

const estadisticasPolizas: Herramienta<ContextoPolizas> = {
  name: 'estadisticas_polizas',
  description:
    'Cuenta las pólizas de la cartera agrupadas por una o más dimensiones, con cantidad y porcentaje: tipo_riesgo, ' +
    'compania, renovacion (MANUAL o AUTOMATIC), forma_pago, productor, duracion (de la vigencia), estado (el que muestra ' +
    'la app hoy) y origen (Zoho = importadas; Broker OS = cargadas en la app o por un agente). Cada póliza cuenta una vez, ' +
    'por su versión actual. Sirve para fundar una inferencia en lo que hace la cartera: por ejemplo, agrupar por ' +
    'renovacion con filtros tipo_riesgo y compania, y origen Zoho para no contar cargas propias.',
  soloLectura: true,
  inputSchema: {
    type: 'object',
    properties: {
      agrupar_por: { type: 'array', items: { type: 'string', enum: [...DIMENSIONES] }, minItems: 1, maxItems: 3 },
      filtros: {
        type: 'object',
        description: 'Valor exacto por dimensión (sin distinguir mayúsculas ni acentos), por ejemplo {"tipo_riesgo": "Automotor", "origen": "Zoho"}',
        properties: Object.fromEntries(DIMENSIONES.map((d) => [d, { type: 'string' }])),
        additionalProperties: false,
      },
    },
    required: ['agrupar_por'],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const agrupar = a.agrupar_por
    if (!Array.isArray(agrupar) || agrupar.length === 0 || agrupar.length > 3 || !agrupar.every(esDimension))
      throw new ErrorDeHerramienta(`"agrupar_por" lleva de 1 a 3 de: ${DIMENSIONES.join(', ')}.`)
    const crudos = a.filtros ?? {}
    if (typeof crudos !== 'object' || Array.isArray(crudos)) throw new ErrorDeHerramienta('"filtros" tiene que ser un objeto.')
    const filtros: Partial<Record<Dimension, string>> = {}
    for (const [d, v] of Object.entries(crudos)) {
      if (!esDimension(d) || typeof v !== 'string') throw new ErrorDeHerramienta(`Filtro inválido: ${d}.`)
      filtros[d] = v.trim()
    }
    return estadisticasDePolizasCon(conexion(c), c.principal, agrupar, filtros)
  },
}

const comentarPoliza = escritura<ContextoPolizas>({
  name: 'comentar_poliza',
  description:
    'Agrega un comentario del equipo a la ficha de una póliza, firmado con el usuario que conectó el agente y la fecha ' +
    'de hoy. Para dejar los pendientes administrativos que se detectaron al cargarla (inspecciones, datos a verificar, ' +
    'superposiciones). No repite un comentario idéntico que ya dejaste en esa póliza. Hasta 5.000 caracteres. Llamarla sólo con el texto que la persona aprobó.',
  inputSchema: {
    type: 'object',
    properties: { poliza_id: { type: 'string' }, texto: { type: 'string' } },
    required: ['poliza_id', 'texto'],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const poliza = id(a, 'poliza_id')
    const limpio = cleanPolicyComment(texto(a, 'texto'))
    if (limpio === null) throw new ErrorDeHerramienta('El comentario va con texto, hasta 5.000 caracteres.')
    try {
      return await conDatos(conexion(c), c.principal, async (tx): Promise<Hecho> => {
        const [existe] = await tx`select 1 from policy where id = ${poliza}`
        if (existe === undefined) throw new Rechazo('No existe una póliza con ese id.')
        const repetido = await findAgentComment(tx, poliza, limpio)
        if (repetido !== null) return { respuesta: { comentario_id: repetido }, resultado: 'EXISTING', polizaId: poliza, comentarioId: repetido }
        const comentario = await addPolicyComment(tx, poliza, limpio)
        return { respuesta: { comentario_id: comentario }, resultado: 'CREATED', polizaId: poliza, comentarioId: comentario }
      })
    } catch (error) {
      if (error instanceof Rechazo) throw new ErrorDeHerramienta(error.message)
      if ((error as { code?: unknown }).code === '42501') throw new ErrorDeHerramienta('Tu usuario no puede comentar pólizas.')
      throw error
    }
  },
})

export const HERRAMIENTAS_POLIZAS: readonly Herramienta<ContextoPolizas>[] = [
  listarCompanias,
  crearCliente,
  actualizarCliente,
  crearPoliza,
  renovarPoliza,
  registrarRefacturacion,
  registrarEndoso,
  buscarAutomotor,
  sumarAutomotores,
  comentarPoliza,
  estadisticasPolizas,
]
