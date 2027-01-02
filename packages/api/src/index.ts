// Superficie pública de `@del-campo/api`. `apps/web` importa sólo de acá: R-25 le
// prohíbe alcanzar `@del-campo/db`, y esa frontera es la razón de existir del paquete.

export { denialStatus, evaluateAdmission } from './session/admission.ts'
export type {
  AdmissionConfig,
  AdmissionDenial,
  AdmissionOutcome,
  IdentityClaims,
  Principal,
  SessionState,
} from './session/admission.ts'

export {
  GOOGLE_ISSUER,
  GOOGLE_REDIRECT_PATH,
  GOOGLE_SCOPES,
  admissionConfig,
  assertAuthConfigured,
  oidcConfig,
  redirectUri,
  sessionConfig,
} from './session/config.ts'
export type { OidcConfig, SessionConfig } from './session/config.ts'

export { admitCookie, admitRequest, readCookie } from './session/guard.ts'
export type { GuardConfig } from './session/guard.ts'

export {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  clearedSessionCookie,
  principalOf,
  readSession,
  sealSession,
  sessionCookie,
} from './session/session.ts'
export type { CookieAttributes } from './session/session.ts'

export {
  HANDSHAKE_COOKIE,
  HANDSHAKE_TTL_SECONDS,
  readHandshake,
  sealHandshake,
} from './session/handshake.ts'

export { deniedResponse, guarded, jsonResponse } from './http.ts'

export { buildAuthorizationRequest, claimsFromCallback } from './session/oidc.ts'
export type { AuthorizationHandshake, AuthorizationRequest } from './session/oidc.ts'

export { batchLabel, latestBatch } from './vs01/batch.ts'
export type { BatchStamp } from './vs01/batch.ts'

export { TOPE_DE_CLIENTES, clientes, party, policy, search, searchOrSimilar } from './vs01/queries.ts'
export type { LinkLevel } from '@del-campo/db'
export type {
  DocumentTally,
  PolicyCandidate,
  PolicyDetail,
  PolicyDocumentAccess,
  PolicySearchCriteria,
  PolicyView,
  SearchOrSimilarOutcome,
  SearchOutcome,
} from './vs01/queries.ts'
export type { PartyOverview } from '@del-campo/db'

// T-0035: acceso individual de Broker OS. Toda consulta de VS01 pasa por `conDatos`, como
// `broker_app`; desde la fase 5 no hay otro modo.
export { modoAcceso } from './acceso/modo.ts'
export type { ModoAcceso } from './acceso/modo.ts'
export { conPrincipal, ingresar } from './acceso/base.ts'
export { AccesoDenegado, conDatos } from './acceso/datos.ts'
export { admitirLogin } from './acceso/login.ts'
export type { ResultadoLogin } from './acceso/login.ts'
export type { PrincipalBroker, ResultadoPrincipal, Rol } from './acceso/base.ts'

// T-0045: gestiones manuales.
export {
  CLAIM_STAGES,
  ESTADOS_DE_GESTION,
  ETAPAS_DE_SINIESTRO,
  SERVICE_CASE_KINDS,
  SERVICE_CASE_STATUSES,
  TIPOS_DE_GESTION,
  agregarRequisito,
  anotarGestion,
  renombrarGestion,
  asignarGestion,
  cambiarEstadoGestion,
  cambiarVencimientoGestion,
  crearGestion,
  esEstadoDeGestion,
  esEtapaDeSiniestro,
  esTipoDeGestion,
  carpetaDeGestion,
  gestion,
  gestiones,
  guardarCarpetaDeGestion,
  integrantesAsignables,
  marcarRequisito,
  moverEtapaSiniestro,
  tomarGestion,
  ESTADOS_DE_PROPUESTA,
  QUOTE_CURRENCIES,
  companiasActivas,
  deshacerEleccion,
  elegirPropuesta,
  esMonedaDeCotizacion,
  formatQuotePremium,
  noCotiza,
  pedirCotizacion,
  registrarCotizacion,
} from './gestiones/casos.ts'
export { leerPrima } from './gestiones/prima.ts'
export type {
  ClaimStage,
  InsurerOption,
  NewServiceCase,
  QuoteCurrency,
  QuoteOption,
  QuoteOptionStatus,
  QuoteProgress,
  ServiceCaseDetail,
  ServiceCaseEvent,
  ServiceCaseFilter,
  ServiceCaseKind,
  ServiceCaseRequirement,
  ServiceCaseStatus,
  ServiceCaseSummary,
  TeamMember,
  Workload,
} from './gestiones/casos.ts'

// T-0048: renovaciones.
export {
  ESTADOS_DE_RENOVACION,
  ETAPAS_DE_RENOVACION,
  RENEWAL_STAGES,
  comentarRenovacion,
  comentarRenovacionCon,
  marcarRequisitoDeRenovacion,
  renovaciones,
} from './renovaciones/renovaciones.ts'
export type { RenewalFilter, RenewalItem, RenewalMode, RenewalStage, RenewalState, ResultadoDeComentario } from './renovaciones/renovaciones.ts'

// Gestión de caución (0075).
export { ETAPAS_DE_CAUCION, LARGOS_DE_GARANTIA, datosDeGarantia, guardarDatosDeGarantia, marcarRequisitoDeCaucion, pasarCaucionABaja } from './cauciones/cauciones.ts'
export {
  CONTROL_DE_CAUCION,
  NOMBRES_DE_MAIL_APARTE_DE_CAUCION,
  esDestinatarioDeCaucion,
  esMailAparteDeCaucion,
  mailAparteDeCaucion,
  proximoPasoDeCaucion,
} from './cauciones/proximo-paso.ts'
export type { MailAparteDeCaucion } from './cauciones/proximo-paso.ts'
export type { MailDePasoDeCaucion } from './envios/paso-de-caucion.ts'
export { SURETY_REQUIREMENTS, SURETY_STAGES } from '@del-campo/db'
export type { SuretyRequest, SuretyStage } from '@del-campo/db'

// Gestión de endoso en tres pasos (0080).
export { LARGO_DE_SOLICITUD, PASOS_DE_ENDOSO, guardarNumeroDeSolicitud, marcarPasoDeEndoso, numeroDeSolicitud } from './endosos/endosos.ts'
export { esMailDeEndoso, pasoDeEndoso, queSePidio } from './endosos/proximo-paso.ts'
export type { MailDeEndoso } from './endosos/proximo-paso.ts'
export type { MailDeEndosoPreparado, ResultadoDeMailDeEndoso } from './envios/paso-de-endoso.ts'
export { ENDORSEMENT_STAGES } from '@del-campo/db'

// T-0052: tareas.
export {
  ESTADOS_DE_TAREA,
  PRIORIDADES_DE_TAREA,
  SEGUIMIENTOS_DE_TAREA,
  TASK_FOLLOW_UPS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  cambiarEstadoTarea,
  cambiarGestionTarea,
  cambiarPrioridadTarea,
  cambiarSeguimientoTarea,
  cambiarVencimientoTarea,
  renombrarTarea,
  comentarTarea,
  asignacionesDeGestion,
  asignacionesPropias,
  contarAsignacion,
  hacerAsignacion,
  quitarAsignacion,
  reabrirAsignacion,
  sumarClienteATarea,
  crearTarea,
  eliminarTarea,
  conteoDeTareas,
  esEstadoDeTarea,
  esPrioridadDeTarea,
  esSeguimientoDeTarea,
  integrantesDelEquipo,
  asignarParte,
  marcarTareaDeLaSemana,
  pasarTarea,
  polizasParaTarea,
  responsablesPosibles,
  tarea,
  tareaDeLimpiezaSemanal,
  tareas,
} from './tareas/tareas.ts'
export type {
  AssignmentOrigin,
  NewTask,
  TaskAction,
  TaskAssignment,
  TaskCounts,
  TaskPolicyOption,
  TaskDetail,
  TaskEvent,
  TaskFilter,
  TaskFollowUp,
  TaskPriority,
  TaskStatus,
  TaskSummary,
  TeamMemberProfile,
} from './tareas/tareas.ts'

// T-0049: inicio con indicadores.
export { inicio, resumirInicio } from './inicio/indicadores.ts'
export type { CargaDeIntegrante, DatosDeInicio, Indicador, Inicio } from './inicio/indicadores.ts'

// T-0053: interlocutores del siniestro.
export {
  CLAIM_CONTACT_ROLES,
  ROLES_DE_INTERLOCUTOR,
  cambiarInterlocutor,
  candidatosAInterlocutor,
  esRolDeInterlocutor,
  interlocutores,
  registrarContacto,
  sumarInterlocutor,
} from './gestiones/interlocutores.ts'
export type { ClaimContact, ClaimContactCandidate, ClaimContactRole, NewClaimContact } from './gestiones/interlocutores.ts'

// Siniestros como sección propia (0053).
export {
  CLAIM_EVENT_TYPES,
  TIPOS_DE_SINIESTRO,
  carpetaDeSiniestro,
  cerrarSiniestro,
  claimTitle,
  denunciarSiniestro,
  esTipoDeSiniestro,
  guardarDatosDeSiniestro,
  guardarJuicio,
  marcarNoAplica,
  resumenDeSiniestralidad,
  riesgosDeSiniestro,
  siniestralidad,
  siniestro,
  siniestros,
} from './siniestros/siniestros.ts'
export type {
  ClaimCurrency,
  ClaimData,
  ClaimDetail,
  ClaimEventType,
  ClaimFilter,
  ClaimLitigation,
  ClaimPage,
  ClaimRecord,
  ClaimScope,
  ClaimSummary,
  NewClaim,
} from './siniestros/siniestros.ts'
export {
  DESTINATARIOS_DE_SINIESTRO,
  NOMBRES_DE_DESTINATARIO,
  NOMBRES_DE_MAIL_APARTE,
  esDestinatarioDeSiniestro,
  esMailAparte,
  mailsAparte,
  proximoPaso,
} from './siniestros/proximo-paso.ts'
export type { DestinatarioDeSiniestro, MailAparte, ProximoPaso } from './siniestros/proximo-paso.ts'
export {
  NOMBRES_DE_MAIL_APARTE_DE_RENOVACION,
  esDestinatarioDeRenovacion,
  esMailAparteDeRenovacion,
  mailsAparteDeRenovacion,
  proximoPasoDeRenovacion,
} from './renovaciones/proximo-paso.ts'
export { RENEWAL_CHECK_REQUIREMENT } from '@del-campo/db'
export { RECLAMO_EN_LA_HISTORIA, controlDePoliza } from './renovaciones/control.ts'
export type { Comparacion, ControlDePoliza, DatoControlado } from './renovaciones/control.ts'
export { autosParaLlamar } from './renovaciones/para-llamar.ts'
export type { LlamadoPorAumento, MotivoDeLlamado } from './renovaciones/para-llamar.ts'
export type { MailAparteDeRenovacion, PasoDeRenovacion } from './renovaciones/proximo-paso.ts'
export type { MailDePasoDeRenovacion, ResultadoDeMailDeRenovacion } from './envios/paso-de-renovacion.ts'
export type { MailDeSiniestro, OpcionDeDestinatario, ResultadoDeMailDeSiniestro } from './envios/siniestro.ts'

// C4-03b: los riesgos de una empresa, leídos de Risk OS con el token entre contextos (D-0071).
export { leerCuerpo, riesgosDeEmpresa } from './riesgos/cliente.ts'
export type { DepsRiesgos, ResultadoRiesgos, RiesgoEnFicha, RiesgosVinculados } from './riesgos/cliente.ts'

// T-0062: servidor MCP y token personal.
export {
  autorizarAgente,
  generarTokenMcp,
  mcpBrokerOs,
  mcpBrokerOsLectura,
  mcpBrokerOsOauth,
  quitarTokenMcp,
  tokenMcpDesde,
} from './mcp/http.ts'
export {
  RUTA_MCP_LECTURA,
  canjear,
  credencialesManuales,
  metadatosDelRecurso,
  metadatosDelServidor,
  rechazar,
  registrarCliente,
  validarAutorizacion,
} from './mcp/oauth.ts'
export type { Autorizacion, PedidoDeAutorizacion } from './mcp/oauth.ts'

// T-0060: usuarios del equipo desde la app.
export { cambiarEmailDelEquipo, darDeBajaDelEquipo, equipo, invitarAlEquipo } from './acceso/usuarios.ts'
export { MAX_PHOTO_BYTES, PHOTO_TYPES, editarPerfil, fotoDeIntegrante, miPerfil } from './acceso/perfiles.ts'
export type { MemberPhoto, OwnProfile } from './acceso/perfiles.ts'
export type { Equipo, UsuarioDelEquipo } from './acceso/usuarios.ts'

// T-0064: portal de empresa.
export {
  COLUMNAS_DEL_PORTAL,
  accesosDeEmpresa,
  accesosDeEmpresaCon,
  comentarEnPortal,
  comentarEnPortalCon,
  invitarAlPortal,
  invitarAlPortalCon,
  panelDeEmpresa,
  panelDeEmpresaCon,
  paraLaEmpresa,
  quitarDelPortal,
  quitarDelPortalCon,
  rolDeCon,
  rolPropio,
} from './portal/portal.ts'
export type { AccesosDeEmpresa, ClientCompany, PanelDeEmpresa, PortalUser } from './portal/portal.ts'

// T-0066: Comunicación como sección. Las entradas sin sesión: el webhook de WhatsApp y
// las tareas programadas.
export { tareaDeReproceso, tareaDeRetencion, whatsappWebhook } from './comunicacion/entrada.ts'
export {
  MAX_REPLY_LENGTH,
  MENSAJE_DE_RESPUESTA,
  avisosPendientes,
  conversacion,
  conversaciones,
  conversacionesDeCliente,
  crearProspectoDeConversacion,
  enviarSeguimiento,
  esResultadoDeRespuesta,
  responderConversacion,
  vincularConversacion,
} from './comunicacion/seccion.ts'
export type {
  ClienteDeConversacion,
  Conversacion,
  ConversacionResumen,
  Conversaciones,
  ConversationMessages,
  DeliveryHealth,
  ProspectoDeConversacion,
  ResultadoDeProspecto,
  ResultadoDeRespuesta,
  ResultadoDeVinculo,
  Seguimiento,
  ThreadItem,
} from './comunicacion/seccion.ts'
export { CORREOS_MAXIMOS as CORREOS_EN_LA_FICHA, DIAS_DE_COMUNICACION, comunicacionDeCliente } from './comunicacion/ficha.ts'
export type { ComunicacionDeCliente, ConversacionDeCliente, CorreoEnLaFicha, EntradaDeComunicacion, TemaElegido } from './comunicacion/ficha.ts'

// T-0068: teléfonos y mails del cliente.
export {
  CANALES_DE_CONTACTO,
  MENSAJE_DE_CONTACTO,
  agregarContacto,
  contactosDeCliente,
  corregirContacto,
  esCanalDeContacto,
  esResultadoDeContacto,
  marcarPrincipal as marcarContactoPrincipal,
  quitarContacto,
} from './clientes/contactos.ts'
export type { CanalDeContacto, ContactChannel, ContactPoint, ResultadoDeContacto } from './clientes/contactos.ts'

// Automotores de un cliente y de sus pólizas (0035).
export {
  MENSAJE_DE_AUTOMOTOR,
  agregarAutomotor,
  automotoresDeCliente,
  automotoresDePoliza,
  corregirAutomotor,
  nuevoAutomotorEnPoliza,
  quitarAutomotor,
  quitarAutomotorDePoliza,
  riskTypeHasVehicles,
  sumarAutomotorAPoliza,
} from './clientes/automotores.ts'
export type { AutomotoresDePoliza, DatosDeAutomotor, ResultadoDeAutomotor, Vehicle } from './clientes/automotores.ts'

// Dirección del cliente y ubicaciones de la empresa (0057).
export {
  MENSAJE_DE_UBICACION,
  agregarUbicacion,
  corregirUbicacion,
  editarDireccion,
  formatAddress,
  quitarUbicacion,
  ubicacionesDeCliente,
} from './clientes/direccion.ts'
export type { Address, AddressInput, AddressResult, ClientLocation, ResultadoDeUbicacion } from './clientes/direccion.ts'

// Notas de una parte (0032).
export { MENSAJE_DE_NOTA, agregarNota, archivarNota, editarNota, eliminarNota, notasDeCliente } from './clientes/notas.ts'
export type { PartyNote, ResultadoDeNota } from './clientes/notas.ts'

// Comentarios del equipo en una póliza (0062, 0063).
export {
  MENSAJE_DE_COMENTARIO_DE_POLIZA,
  borrarComentarioDePoliza,
  comentarPoliza,
  comentariosDePoliza,
  editarComentarioDePoliza,
} from './polizas/comentarios.ts'
export type { PolicyComment, ResultadoDeComentarioDePoliza } from './polizas/comentarios.ts'

export type { PolicyDocument } from '@del-campo/db'

// Qué agente cargó la póliza (0064) o creó la tarea (0071).
export { cargaDeAgente, origenDeTarea } from './polizas/carga-de-agente.ts'
export type { AgentOrigin, PolicyAgentLoad } from './polizas/carga-de-agente.ts'

// Los avisos de las pólizas que carga Dot (0070): a Victoria; Emiliano ve las últimas.
export { TIPO_DE_CARGA, avisosDeCargas, cargasSinLeer, marcarCargaLeida } from './polizas/avisos-de-cargas.ts'
export type { AgentLoadNotice, AvisosDeCargas } from './polizas/avisos-de-cargas.ts'

// Accesos de los productores a los portales de las compañías (0056).
export {
  MENSAJE_DE_ACCESO,
  MENSAJE_SIN_CONTRASENA,
  accesosDeCompania,
  eliminarAcceso,
  guardarAcceso,
  portalesConClave,
  revelarContrasena,
} from './clientes/portales.ts'
export type { AccesosDeCompania, DatosDeAcceso, PortalAccess, ResultadoDeAcceso, Revelacion } from './clientes/portales.ts'
// Gestores de cada compañía (0067).
export { MENSAJE_DE_GESTOR, eliminarGestor, gestoresDeCompania, gestoresDelSiniestro, guardarGestor } from './clientes/gestores.ts'
export type { DatosDeGestor, GestoresDeCompania, HandlersOfClaim, InsurerHandler, InsurerHandlerSuggestion, ResultadoDeGestor } from './clientes/gestores.ts'

// Medios de pago de los clientes (0057).
export {
  CARD_BRAND_LABELS,
  CARD_BRANDS,
  MENSAJE_DE_MEDIO_DE_PAGO,
  MENSAJE_SIN_NUMERO,
  eliminarMedioDePago,
  guardarMedioDePago,
  mediosDePago,
  mediosDePagoConClave,
  revelarNumero,
  SUGGESTED_BANKS,
} from './clientes/medios-de-pago.ts'
export type { CardBrand, DatosDeMedioDePago, NumeroRevelado, PaymentMethod, PaymentMethodKind, ResultadoDeMedioDePago } from './clientes/medios-de-pago.ts'

// Pólizas y contactos editables desde la app (0023).
export {
  BLOQUEOS,
  ENDORSEMENT_KINDS,
  POLICY_FIELDS,
  anularPoliza,
  cancelOption,
  describirBloqueos,
  editarCampoDePoliza,
  editarEndoso,
  editarPoliza,
  effectiveStatus,
  eliminarPoliza,
  enVigencia,
  esUuid,
  estadoDeRenovacion,
  isPolicyField,
  pagoDeEndoso,
  refacturar,
  renovarPoliza,
  siguienteEndoso,
  tareaDeVencimiento,
  todayInMendoza,
} from './polizas/edicion.ts'
export type {
  DeleteBlocker,
  EditResult,
  RenewalOutcome,
  EndorsementEdit,
  PolicyEdit,
  PolicyField,
  PolicyTerms,
  RebillingInput,
  RebillingResult,
  RenewResult,
  RenewalInput,
} from './polizas/edicion.ts'
export {
  ACTIVITY_MAX,
  DESCRIPTION_MAX,
  PERSON_NAME_MAX,
  RATINGS,
  asociarEmpresa,
  asociarPersona,
  bloqueosDeContacto,
  buscarEmpresas,
  buscarPersonas,
  editarActividad,
  editarCalificacion,
  editarCarpeta,
  editarCuil,
  editarCuit,
  editarDescripcion,
  editarDni,
  editarNacimiento,
  editarNombre,
  editarRazonSocial,
  editarResponsableDeMensajes,
  eliminarContacto,
  quitarDeEmpresa,
  responsableDeMensajes,
} from './clientes/edicion.ts'
export type { OrganizationOption, PartyEditResult, PersonOption } from './clientes/edicion.ts'
export {
  ORIGENES_DE_PROSPECTO,
  PROSPECT_ORIGINS,
  TOPE_DE_PROSPECTOS,
  convertirEnCliente,
  crearProspecto,
  editarOrigen,
  estadoDeProspecto,
  isProspectOrigin,
  prospectos,
} from './clientes/prospectos.ts'
export type { ConvertResult, NewProspect, ProspectList, ProspectOrigin, ProspectStatus } from './clientes/prospectos.ts'
export {
  CATEGORIAS_DE_PROVEEDOR,
  MANUAL_PROVIDER_CATEGORIES,
  PROVIDER_CATEGORIES,
  TOPE_DE_PROVEEDORES,
  cambiarCategoriaDeProveedor,
  crearProveedor,
  estadoDeProveedor,
  isProviderCategory,
  proveedores,
} from './clientes/proveedores.ts'
export type { NewProvider, NewProviderResult, ProviderCategory, ProviderList, ProviderListItem, ProviderStatus } from './clientes/proveedores.ts'

// T-0061: la sección Riesgos de la ficha de empresa, desde la base de Broker OS.
export {
  MENSAJE_DE_ITEM,
  carteraDeRiesgos,
  carteraDeRiesgosCon,
  comentarItemDeRiesgo,
  crearItemDeRiesgo,
  darDeBajaItemDeRiesgo,
  editarCampoDeRiesgo,
  esListaDeRiesgos,
  historialDeRiesgos,
  listasDeRiesgos,
} from './riesgos/seccion.ts'
export type { PortfolioRiskItem, ResultadoDeItem, RiesgosDeEmpresa, RiskItem, RiskItemFields, RiskList, RiskVersion } from './riesgos/seccion.ts'
export { MAX_FIELD_LENGTH, RISK_LISTS, RISK_LIST_COLUMNS, RISK_LIST_PREFIX } from '@del-campo/db'
export type { Conclusion, CurrentFact, Finding, Location, RiskListColumn, Survey } from '@del-campo/db'

// Cuotas de las pólizas en efectivo y pantalla Pagos.
export {
  DEFAULT_PAY_DAY,
  MAX_INSTALLMENTS,
  MAX_PAY_DAY,
  MENSAJE_DE_CUOTAS,
  completarCuotas,
  cuotasDePoliza,
  cuotasDelMes,
  editarCuotas,
  marcarCuota,
  marcarPagadaCompleta,
  pagaEnEfectivo,
  pagosDelMes,
  splitAmount,
  tieneCuotas,
} from './polizas/cuotas.ts'
export type { CuotasDePoliza, DatosDeCuotas, Installment, Pago, ResultadoDeCuotas } from './polizas/cuotas.ts'

// T-0073 — Correos del equipo guardados en Broker OS.
export {
  agendarEnCalendar,
  buscarCorreosParaGestion,
  conectarCorreo,
  copiarCorreoAlUsar,
  desconectarCorreo,
  enviarMailDeMomento,
  enviarMailDeEndoso,
  enviarMailDePago,
  enviarMailDePasoDeCaucion,
  enviarMailDePasoDeRenovacion,
  enviarMailDeRenovacion,
  enviarMailDeSiniestro,
  enviosDePolizas,
  estadoEnCalendar,
  moverEnCalendar,
  guardarCorreoReciente,
  miCasilla,
  misCorreosRecientes,
  prepararMailDeMomento,
  prepararMailDeEndoso,
  prepararMailDePago,
  prepararMailDePasoDeCaucion,
  prepararMailDePasoDeRenovacion,
  prepararReclamoDePoliza,
  prepararMailDeRenovacion,
  prepararMailDeSiniestro,
  enviarMailDeOportunidad,
  prepararMailDeOportunidad,
  quitarDeCalendar,
  quitarHilo,
  tareaDeCorreo,
  vincularCorreoAGestion,
  volverDeGoogle,
} from './correo/entrada.ts'
export type { CorreoParaVincular, EstadoDeGmail, ResultadoDeBusqueda, ResultadoDeVincular } from './correo/buscador.ts'
export { BUSQUEDA_MAXIMA as BUSQUEDA_DE_CORREO_MAXIMA, RECIENTES as CORREOS_RECIENTES } from './correo/recientes.ts'
export type { CorreoReciente, Recientes, ResultadoDeGuardar as ResultadoDeGuardarCorreo } from './correo/recientes.ts'
export {
  MENSAJE_DE_HILO,
  TITULO_MAXIMO as TITULO_DE_HILO_MAXIMO,
  agruparHilo,
  correosDeGestion,
  correosPorVincular,
  enlaceAGmail,
  hiloDeCorreo,
  renombrarHilo,
  sugerirGestion,
  temasDeCliente,
  vincularHilo,
} from './correo/temas.ts'
export type { AdjuntoDeCorreo, CorreoDeTema, HiloDeCorreo, HiloPorVincular, ResultadoDeHilo, TemaDeCorreo } from './correo/temas.ts'
export { CORREO_REDIRECT_PATH, ETIQUETA as ETIQUETA_DE_CORREO } from './correo/config.ts'
export type { MiCasilla } from './correo/conexion.ts'
export {
  AVISOS_DE_AGENDA,
  ETIQUETAS_DE_AVISO,
  esperaPronunciamiento,
  plazoSugerido,
} from './agenda/agendar.ts'
export type { AvisoDeAgenda, EstadoEnCalendar, FalloDeAgenda, PedidoDeAgenda, QueSeAgenda, ResultadoDeAgenda, ResultadoDeQuitar } from './agenda/agendar.ts'
export { ASUNTO_MAXIMO as ASUNTO_DE_ENVIO_MAXIMO, CUERPO_MAXIMO as CUERPO_DE_ENVIO_MAXIMO } from './envios/mail.ts'
export type { AdjuntoOfrecido, CompartirOfrecido, CuotaAvisada, Envio, MailAlCliente, Momento, PedidoDeEnvio, ResultadoDeEnvio, TelefonoDelCliente } from './envios/mail.ts'
export { esMomento } from './envios/momentos.ts'
export {
  enviarWhatsappDeMomento,
  enviarWhatsappDePago,
  enviarWhatsappDeRenovacion,
  prepararWhatsappDeMomento,
  prepararWhatsappDePago,
  prepararWhatsappDeRenovacion,
} from './envios/whatsapp.ts'
export type { PedidoDeWhatsapp, ResultadoDeWhatsapp, VariableDePlantilla, WhatsappAlCliente } from './envios/whatsapp.ts'
export type { Parte as ParteDePlantilla } from './comunicacion/domain/plantillas.ts'

// Calendario interno del equipo.
export {
  borrarEventoDelEquipo,
  calendario,
  crearEventoDelEquipo,
  editarEventoDelEquipo,
  eventoDelEquipo,
  misProximosEventos,
} from './calendario/calendario.ts'
export type { MesDelCalendario } from './calendario/calendario.ts'
export { TEAM_EVENT_KINDS, TIPOS_DE_EVENTO, esTipoDeEvento } from '@del-campo/db'
export type { TeamEvent, TeamEventGuest, TeamEventInput, TeamEventKind } from '@del-campo/db'

// Vista Marketing (0060).
export {
  guardarPermiso,
  guardarUmbral,
  marcarMomento,
  marketing,
  noContactar,
  seguirOportunidad,
} from './marketing/marketing.ts'
export type { Marketing, PedidoDeOportunidad, ResultadoDeMarketing } from './marketing/marketing.ts'
export {
  DIAS_DE_BIENVENIDA,
  DIAS_DE_CONVERSION,
  DIAS_DE_SINIESTRO,
  DIAS_ENTRE_OFERTAS,
  NOMBRES_DE_OPORTUNIDAD,
  umbralSemestral,
  ventanaDeCumpleanos,
} from './marketing/reglas.ts'
export type { Aniversario, Bienvenida, Cumpleanos, EnRiesgo, EstadoDeOportunidad, Oportunidad, Resultados, Senal, Tasa } from './marketing/reglas.ts'
export type { ConsentChannel, OpportunityKind, OpportunityStatus } from '@del-campo/db'

// Gestión comercial (0073).
export {
  anotarContacto,
  anotarMensaje,
  cambiarPropuesta,
  crearOportunidad,
  guardarRevisionComercial,
  lunesDe,
  marcarRequisitoComercial,
  oportunidad,
  oportunidades,
  pausarOportunidad,
  perderOportunidad,
  reabrirOportunidad,
  responderPropuesta,
  retomarOportunidad,
  revisionComercial,
} from './comercial/comercial.ts'
export {
  SIN_RESPUESTA_MAXIMO,
  antesDelVencimiento,
  cotizacionVencida,
  diaMes,
  esPlantillaComercial,
  pasoSugerido,
  plantillaComercial,
  proximoContactoTras,
  proximoPasoComercial,
  sinRespuesta,
  sumarDias,
  tareasSugeridas,
  whatsappComercial,
} from './comercial/proximo-paso.ts'
export type { PasoComercial, PlantillaComercial, WhatsappComercial } from './comercial/proximo-paso.ts'
export type { MailDeOportunidad, ResultadoDeMailDeOportunidad } from './envios/comercial.ts'
export {
  COMMERCIAL_ANSWERED,
  COMMERCIAL_AUTOMATIC,
  COMMERCIAL_CHANNELS,
  COMMERCIAL_COVERAGES,
  COMMERCIAL_ORIGINS,
  COMMERCIAL_REQUIREMENTS,
  COMMERCIAL_STAGES,
  COMMERCIAL_STAGE_LABELS,
  commercialStage,
} from '@del-campo/db'
export type { CommercialChannel, CommercialOrigin, CommercialRequirement, CommercialStage, Opportunity, OpportunityDetail, OpportunityEvent } from '@del-campo/db'

// Comisiones de las compañías (0078): sólo para quien las ve.
export {
  MENSAJE_DE_COMISION,
  cargarInflacion,
  conceptosImportados,
  controlDeComisiones,
  eliminarComision,
  guardarComision,
  guardarCuenta,
  historiaDeComisiones,
  importarCobros,
  mesDeComisiones,
  unirCuentas,
  veComisiones,
} from './comisiones/comisiones.ts'
export type {
  CobroDelMes,
  CobroParaImportar,
  ControlConCuentas,
  CuentaDeConcepto,
  DatosDeComision,
  DatosDeCuenta,
  MesDeComisiones,
  ResultadoDeComision,
  ResultadoDeImportacion,
} from './comisiones/comisiones.ts'
export { DIAS_PARA_RECLAMAR, sumarMeses } from './comisiones/estado.ts'
export type { ControlDeComisiones, Falta, FilaDeComision, Pendiente } from './comisiones/estado.ts'
export type { AnioDeComisiones, GrupoDeComisiones, HistoriaDeComisiones } from './comisiones/historia.ts'
export type { Commission, CommissionAccount } from '@del-campo/db'
