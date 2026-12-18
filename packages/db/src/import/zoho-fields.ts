// Encabezados exactos de cada CSV de Zoho, tal cual el manifiesto de T-0004 los observó.
// Un solo lugar documenta el mapeo header→campo: cualquier otro módulo que necesite leer
// una columna del `raw` de staging pasa por acá, nunca por un string repetido a mano.

export const CAMPOS_POLIZA = {
  idDeRegistro: 'ID de registro',
  numeroDePoliza: 'Número de póliza',
  contactoId: 'Contacto.id',
  cuentaId: 'Cuenta.id',
  vigenciaInicio: 'Vigencia Inicio',
  vigenciaFin: 'Vigencia Fin',
  companiaId: 'Compañía.id',
  compania: 'Compañía',
  estado: 'Estado',
  riesgoId: 'Riesgo.id',
  riesgo: 'Riesgo',
  renovadaAPolizaN: 'Renovada a póliza n°',
  renovadaDePolizaN: 'Renovada de póliza n°',
  tipoDeRenovacion: 'Tipo de renovación',
  prima: 'Prima',
  premio: 'Premio',
  moneda: 'Moneda',
  // Encabezados por confirmar contra el export: no figuraban en el manifiesto de T-0004.
  // Si no existen, la columna queda vacía y el script de carga lo informa.
  productor: 'Productor',
  sumaAsegurada: 'Suma asegurada',
  formaDePago: 'Forma de pago',
  // T-0022 / D-0064: enlace de Drive informado por Zoho para el documento de la póliza.
  urlDriveDocPoliza: 'URL drive doc poliza',
} as const

export const CAMPOS_ENDOSO = {
  idDeRegistro: 'ID de registro',
  numeroDeEndoso: 'Número de endoso',
  perteneceAPolizaNId: 'Pertenece a póliza N°.id',
  inicioVigencia: 'Inicio vigencia',
  finVigencia: 'Fin vigencia',
  tipoEndoso: 'Tipo Endoso',
  companiasId: 'Compañías.id',
  nroDeFactura: 'Nro de Factura',
  pago: 'Pago',
} as const

export const CAMPOS_CONTACTO = {
  idDeRegistro: 'ID de registro',
  nombre: 'Nombre',
  apellidos: 'Apellidos',
  nombreDeCuentaId: 'Nombre de Cuenta.id',
  dni: 'DNI',
  cuil: 'CUIL',
  correoElectronico: 'Correo electrónico',
  correoElectronicoSecundario: 'Correo electrónico secundario',
  telefono: 'Teléfono',
  otroTelefono: 'Otro teléfono',
  movil: 'Móvil',
  fechaDeNacimiento: 'Fecha de nacimiento',
  // Dirección del contacto (0057): Estado es la provincia y Ciudad, el distrito.
  domicilio: 'Domicilio para correspondencia',
  ciudad: 'Ciudad para correspondencia',
  estado: 'Estado para correspondencia',
  codigoPostal: 'Código postal para correspondencia',
  // T-0022 / D-0064: enlace de Drive informado por Zoho para la carpeta del cliente.
  driveUrl: 'Drive URL',
} as const

export const CAMPOS_CUENTA = {
  idDeRegistro: 'ID de registro',
  nombreDeCuenta: 'Nombre de Cuenta',
  cuit: 'CUIT',
  telefono: 'Teléfono',
  // Mail de quien atiende los seguros en la empresa. Puede faltar en exports viejos.
  emailEncargado: 'Email encargado',
  // Dirección de la cuenta (0057): la de facturación. Estado es la provincia y Ciudad, el distrito.
  domicilio: 'Domicilio de facturación',
  ciudad: 'Ciudad de facturación',
  estado: 'Estado de facturación',
  codigoPostal: 'Código Postal',
  // T-0022 / D-0064: enlace de Drive informado por Zoho para la carpeta del cliente.
  driveUrl: 'Drive URL',
} as const

/** El pago de un endoso como lo escribe Zoho («Pendiente», «Cancelado») a como lo guarda Broker OS. */
export const pagoDeEndoso = (valor: string | null | undefined): 'PENDIENTE' | 'CANCELADO' | null => {
  const v = (valor ?? '').trim().toLowerCase()
  return v === 'pendiente' ? 'PENDIENTE' : v === 'cancelado' ? 'CANCELADO' : null
}

/** El número de factura de un endoso: sin espacios de más, vacío como `null`, hasta 40 caracteres. */
export const facturaDeEndoso = (valor: string | null | undefined): string | null => {
  const v = (valor ?? '').trim().slice(0, 40).trim()
  return v === '' ? null : v
}
