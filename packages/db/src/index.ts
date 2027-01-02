export { archivosDeMigracion, pendientes, parsearNombre } from './migraciones.ts'
export type { Migracion } from './migraciones.ts'
export { getPartyOverview, getPolicyDetail, listClients, searchPolicies } from './policy-query.ts'
export type {
  ClientList,
  ClientSummary,
  CurrentPolicyVersion,
  EndorsementSummary,
  ExternalDocumentReferenceSummary,
  HolderSummary,
  InsurerSummary,
  PartyMembershipSummary,
  PartyOverview,
  PartyPolicy,
  PolicyCandidate,
  PolicyDetail,
  PolicySearchCriteria,
  PolicySearchResult,
  PolicyVersionHistoryEntry,
} from './policy-query.ts'
export type { PolicyDocument, PolicyDocumentSource, PolicyDocumentType } from './policy-documents.ts'

// T-0017. La vinculación documental ya existía en el paquete pero no en su superficie
// pública: T-0018 la consume desde `packages/api`, que no puede alcanzar rutas internas.
// Se exporta lo que ya estaba escrito; no se redefine ninguna consulta (D-0058).
export {
  countDocumentLinkingCategories,
  getDocumentAccessForPolicies,
} from './document-linking/query.ts'
export type {
  ClientFolderAccess,
  DocumentAccess,
  DocumentLinkingCounts,
  LinkLevel,
  PendingDocumentInfo,
  PolicyDocumentAccess,
} from './document-linking/query.ts'

// T-0045: gestiones manuales.
export {
  CLAIM_STAGES,
  CLAIM_STAGE_LABELS,
  RENEWAL_STAGES,
  SURETY_STAGES,
  SERVICE_CASE_KINDS,
  addClaimRequirement,
  moveClaimStage,
  setClaimRequirementDone,
  SERVICE_CASE_STATUSES,
  addServiceCaseNote,
  renameServiceCase,
  setServiceCaseDueDate,
  assignServiceCase,
  changeServiceCaseStatus,
  createServiceCase,
  getServiceCase,
  getWorkload,
  listAssignableMembers,
  listServiceCases,
  takeServiceCase,
  QUOTE_CURRENCIES,
  QUOTE_OPTION_STATUSES,
  chooseQuoteOption,
  declineQuoteOption,
  formatQuotePremium,
  listActiveInsurers,
  recordQuoteAnswer,
  requestQuoteOption,
  unchooseQuoteOption,
} from './service-case.ts'
export type {
  ClaimStage,
  RenewalStage,
  SuretyStage,
  InsurerOption,
  NewServiceCase,
  QuoteAnswer,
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
} from './service-case.ts'
// T-0052: tareas.
export {
  PRIORIDADES_DE_TAREA,
  SEGUIMIENTOS_DE_TAREA,
  TASK_FOLLOW_UPS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  assignTask,
  changeTaskStatus,
  clearDoneWeeklyTasks,
  commentTask,
  completeTaskAction,
  createTask,
  deleteTask,
  countTasks,
  listPartyPolicyOptions,
  getTask,
  createAssignment,
  listServiceCaseActions,
  removeTaskAction,
  reopenTaskAction,
  listTaskAssignees,
  listTaskAssignments,
  listTasks,
  listTeamMembers,
  renameTask,
  setTaskActionOutcome,
  setTaskDueDate,
  setTaskFollowUp,
  setTaskParty,
  setTaskPriority,
  setTaskServiceCase,
  setTaskWeekly,
} from './task.ts'
export { MAX_PHOTO_BYTES, PHOTO_TYPES, getMemberPhoto, getOwnProfile, updateProfile } from './profile.ts'
export type { MemberPhoto, OwnProfile, PhotoType } from './profile.ts'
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
} from './task.ts'
export { cleanRenewalComment, listRenewals, saveRenewalComment } from './renewal.ts'
export { RENEWAL_CHECK_REQUIREMENT, RENEWAL_ORDER_REQUIREMENT, RENEWAL_STAGE_LABELS, recordPolicyClaim, setRenewalRequirement } from './renewal-case.ts'
export type { RenewalFilter, RenewalItem, RenewalMode, RenewalState, SuccessorPolicy } from './renewal.ts'
export {
  DEFAULT_PAY_DAY,
  MAX_INSTALLMENTS,
  MAX_PAY_DAY,
  amountsFor,
  buildPlan,
  dayOfMonthAfter,
  defaultPlan,
  editInstallmentPlan,
  hasInstallments,
  listCashPolicies,
  listInstallments,
  markPaidUntil,
  missingInstallments,
  addMissingInstallments,
  recalculateUntouchedPlans,
  normalizeText,
  paysInCash,
  roundedAmounts,
  monthsCovered,
  policyInstallments,
  saveInstallmentPlan,
  setInstallmentPaid,
  setInstallmentsPaidFrom,
  splitAmount,
} from './installment.ts'
export type { AmountMode, EditPlanResult, Installment, InstallmentInput, PaymentTiming, PlanEdit } from './installment.ts'
export {
  CLAIM_CONTACT_ROLES,
  CLAIM_CONTACT_ROLE_LABELS,
  addClaimContact,
  listClaimContactCandidates,
  listClaimContacts,
  recordClaimContact,
  updateClaimContact,
} from './claim-contact.ts'
export type { ClaimContact, ClaimContactCandidate, ClaimContactRole, NewClaimContact } from './claim-contact.ts'
// Proveedores (0054).
export {
  MANUAL_PROVIDER_CATEGORIES,
  PROVIDER_CATEGORIES,
  PROVIDER_CATEGORY_LABELS,
  createProvider,
  getProviderStatus,
  isProviderCategory,
  listProviders,
  updateProviderCategory,
} from './provider.ts'
export type { NewProvider, NewProviderResult, ProviderCategory, ProviderList, ProviderListItem, ProviderStatus } from './provider.ts'
// Accesos de los productores a los portales de las compañías (0056).
export {
  addPortalAccess,
  cleanPortalAccess,
  cleanPortalUrl,
  deletePortalAccess,
  listPortalAccesses,
  listPortalProducers,
  revealPortalPassword,
  updatePortalAccess,
} from './portal-access.ts'
export type { CleanPortalAccessResult, PortalAccess, PortalAccessData, PortalAccessInput, PortalAccessProblem } from './portal-access.ts'
// Gestores de cada compañía (0067).
export {
  FREE_MAIL_DOMAINS,
  addInsurerHandler,
  cleanInsurerHandler,
  deleteInsurerHandler,
  listHandlersOfClaim,
  listInsurerHandlers,
  mergeHandlerSuggestions,
  nameFromAddress,
  splitContact,
  suggestInsurerHandlers,
  updateInsurerHandler,
} from './insurer-handler.ts'
export type {
  CleanInsurerHandlerResult,
  HandlerFromClaimContact,
  HandlerFromEmail,
  HandlersOfClaim,
  InsurerHandler,
  InsurerHandlerData,
  InsurerHandlerInput,
  InsurerHandlerProblem,
  InsurerHandlerSuggestion,
  SaveInsurerHandlerResult,
} from './insurer-handler.ts'

// Medios de pago de los clientes (0057).
export {
  addPaymentMethod,
  bankFromCbu,
  CARD_BRAND_LABELS,
  CARD_BRANDS,
  cardBrandFromNumber,
  cleanPaymentMethod,
  deletePaymentMethod,
  getPaymentMethodKind,
  isCardBrand,
  isValidCbu,
  listPaymentMethods,
  parseCardExpiry,
  partyIsVisible,
  passesLuhn,
  revealPaymentMethodNumber,
  SUGGESTED_BANKS,
  updatePaymentMethod,
} from './payment-method.ts'
export type {
  CardBrand,
  CleanPaymentMethodResult,
  PaymentMethod,
  PaymentMethodData,
  PaymentMethodInput,
  PaymentMethodKind,
  PaymentMethodProblem,
} from './payment-method.ts'
// Siniestros como sección propia (0053).
export {
  CLAIM_EVENT_TYPES,
  CLAIM_EVENT_TYPE_LABELS,
  DOCUMENTATION_DELIVERED_REQUIREMENT,
  INSURER_RESPONSE_REQUIREMENT,
  claimTitle,
  cleanClaimDriveFolder,
  closeClaim,
  createClaim,
  getClaim,
  getClaimRecord,
  isClaimEventType,
  listClaimRisks,
  listClaims,
  setClaimLitigation,
  setClaimRequirementNotApplicable,
  updateClaim,
} from './claim.ts'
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
} from './claim.ts'
export {
  BROKER_OS_SOURCE,
  CONTACT_CHANNELS,
  addContactPoint,
  cleanContact,
  deleteContactPoint,
  endContactPoint,
  listContactPoints,
  setPrimaryContactPoint,
} from './contact-point.ts'
export type { AddContactResult, CleanContact, ContactChannel, ContactPoint } from './contact-point.ts'
export { normalizarTelefono } from './import/contactos-zoho.ts'
// Medios de pago de Zoho (Contactos y Cuentas) → party_payment_method, para su CLI en packages/api.
export {
  aplicarMediosDePagoZoho,
  CAMPOS_MEDIO_DE_PAGO,
  columnasDeMediosDePago,
  marcaDeZoho,
  mediosExistentes,
  planificarMediosDePagoZoho,
  unNumeroCifrado,
  vencimientoDeZoho,
} from './import/medios-de-pago-zoho.ts'
export type { AltaDeMedio, CampoDeMedio, EntidadZoho, FilaDeMedios, MotivoParaRevisar, ParaRevisar, PlanDeMedios } from './import/medios-de-pago-zoho.ts'
export { leerCsv } from './import/csv.ts'
export { vinculosDeClientes } from './import/completar-desde-zoho.ts'
export type { Telefono } from './import/contactos-zoho.ts'

// Notas de una parte (0032).
export { addPartyNote, cleanNote, deletePartyNote, listPartyNotes, setPartyNoteArchived, updatePartyNote } from './party-note.ts'
export type { NoteText, PartyNote } from './party-note.ts'

// Comentarios del equipo en una póliza (0062).
export { addPolicyComment, cleanPolicyComment, deletePolicyComment, listPolicyComments, updatePolicyComment } from './policy-comment.ts'
export type { PolicyComment } from './policy-comment.ts'

export { listSimilarPolicyNumbers } from './policy-number.ts'

// Cuando un agente repite un alta que ya se hizo.
export { findEndorsementByNumber, findEndorsementsByDocument, findPolicyByNumber, policyDifferences, termDifferences } from './policy-repeat.ts'
export type { Difference, ExistingEndorsement, ExistingPolicy } from './policy-repeat.ts'

// Lo que carga un agente por el MCP (0064).
export { findAgentComment, getPolicyAgentLoad, getTaskAgentOrigin, recordAgentOperation } from './agent-operation.ts'
export type { AgentConnection, AgentDeclaration, AgentOperation, AgentOrigin, AgentOutcome, PolicyAgentLoad, RequestedRenewalMode } from './agent-operation.ts'
// Las tareas que crea un agente, una por hallazgo (0071).
export { claimTaskFinding, cleanTaskKey, listTaskBackgrounds } from './agent-task.ts'
export type { TaskBackground, TaskFinding, TaskForFinding } from './agent-task.ts'
// Qué clientes, pólizas y tareas cambiaron (0085).
export { isKnownPosition, isLogFromHere, lastPosition, listChanges, positionBefore } from './record-change.ts'
export type { ChangeEntry, ChangePage, ChangePosition, ChangedRecordType, DelayedChanges } from './record-change.ts'
// Los avisos de lo que cargó Dot, con su lectura (0070).
export { countUnreadAgentLoads, listAgentLoadNotices, markAgentLoadRead } from './agent-load-notice.ts'
export type { AgentLoadNotice, LoadTool } from './agent-load-notice.ts'
export { driveFileId } from './zoho-links/drive-url.ts'

// Pólizas y contactos editables desde la app (0023).
export {
  POLICY_FIELDS,
  ENDORSEMENT_KINDS,
  POLICY_STATUS,
  currentTerms,
  cancelOption,
  cleanDriveFileUrl,
  deletePolicy,
  effectiveStatus,
  inForce,
  expirePolicies,
  isDate,
  isPolicyField,
  nextEndorsementNumber,
  parseAmount,
  findWronglyExpired,
  reactivateWronglyExpired,
  registerRebilling,
  renewPolicy,
  createPolicy,
  setEndorsementPayment,
  setPolicyCancelled,
  setRenewalOutcome,
  statusFromZoho,
  todayInMendoza,
  updateEndorsement,
  updatePolicy,
  updatePolicyField,
} from './policy-edit.ts'
export type {
  CurrentTerms,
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
  NewPolicyInput,
  RenewalInput,
} from './policy-edit.ts'
export {
  ACTIVITY_MAX,
  DESCRIPTION_MAX,
  PERSON_NAME_MAX,
  RATINGS,
  contactBlockers,
  deleteContact,
  getMessageOwner,
  isRating,
  linkOrganization,
  searchOrganizations,
  searchPersons,
  unlinkOrganization,
  updateDriveFolder,
  updateMessageOwner,
  updateOrganizationCuit,
  updateOrganizationActivity,
  updateOrganizationName,
  updatePartyDescription,
  updatePartyRating,
  updatePersonBirthDate,
  updatePersonCuil,
  updatePersonDni,
  updatePersonName,
} from './party-edit.ts'
export type { OrganizationOption, PartyEditResult, PersonOption, Rating } from './party-edit.ts'
export { formatCuit, formatDni, properName, sentenceCase, sentenceCaseByLine, vehicleModel } from './text-format.ts'

// Prospectos (0025).
export {
  PROSPECT_ORIGINS,
  convertProspect,
  createProspect,
  getProspectStatus,
  isProspectOrigin,
  listProspects,
  updateProspectOrigin,
} from './prospect.ts'
export type {
  ConvertResult,
  NewProspect,
  NewProspectResult,
  ProspectList,
  ProspectListItem,
  ProspectOrigin,
  ProspectStatus,
} from './prospect.ts'
export { loadCoverages } from './coverage-load.ts'
export type { CoverageLoad, CoverageVoid, CoverageVoidPlan, CoverageRequest, CoverageRowDifference, CoverageRowPlan, CoverageRowStatus } from './coverage-load.ts'
export {
  canReadRisks,
  confirmCoverage,
  coverageHistory,
  coveragesAt,
  createLocation,
  listConclusions,
  listCurrentFacts,
  listLocations,
  listSurveys,
  portfolioWithCondition,
  readCoverages,
  recordConclusion,
  recordCoverage,
  recordFact,
  recordSurvey,
  registerLocation,
  reviewConclusion,
  tallyFindings,
} from './riesgos.ts'
export type {
  Conclusion,
  ConclusionLevel,
  Coverage,
  CoverageKind,
  CurrentFact,
  FactSource,
  FactStatus,
  Finding,
  FindingAspect,
  FindingPriority,
  FindingResult,
  FindingTally,
  Location,
  NewConclusion,
  NewCoverage,
  NewEvidence,
  NewFact,
  NewFinding,
  NewLocation,
  NewSurvey,
  PortfolioMatch,
  Survey,
} from './riesgos.ts'

// T-0061: listas de riesgos de cada empresa (0030, 0040).
export {
  MAX_FIELD_LENGTH,
  RISK_LISTS,
  RISK_LIST_COLUMNS,
  RISK_LIST_PREFIX,
  cleanRiskItemCode,
  checkRiskItemFields,
  esFecha,
  riskColumnRule,
  riskScore,
  commentRiskItem,
  createRiskItem,
  getRiskItemFieldsForUpdate,
  listRiskHistory,
  listRiskItems,
  listRiskPortfolio,
  retireRiskItem,
  updateRiskItem,
} from './listas-de-riesgos.ts'
// T-0064: portal de empresa.
export { getClientCompany, listPortalUsers } from './portal.ts'
export type { ClientCompany, PortalUser } from './portal.ts'
export type { NewRiskItem, PortfolioRiskItem, RiskFieldsCheck, RiskItem, RiskItemComment, RiskItemFields, RiskItemWrite, RiskList, RiskListColumn, RiskVersion } from './listas-de-riesgos.ts'

// Automotores de un cliente y de sus pólizas (0035).
export {
  addVehicle,
  cleanVehicle,
  deleteVehicle,
  findVehicles,
  linkVehicle,
  listPolicyVehicles,
  listVehicles,
  normalizeChassis,
  normalizePlate,
  policyHolder,
  riskTypeHasVehicles,
  unlinkVehicle,
  updateVehicle,
} from './vehicle.ts'
export type { Vehicle, VehicleData, VehicleOwner, VehicleResult } from './vehicle.ts'
export {
  TEAM_EVENT_KINDS,
  TIPOS_DE_EVENTO,
  createTeamEvent,
  deleteTeamEvent,
  esTipoDeEvento,
  getTeamEvent,
  listMyUpcomingTeamEvents,
  listTeamEvents,
  problemaDeEvento,
  updateTeamEvent,
} from './team-event.ts'
export type { TeamEvent, TeamEventGuest, TeamEventInput, TeamEventKind } from './team-event.ts'
export {
  addClientLocation,
  cleanAddress,
  deleteClientLocation,
  formatAddress,
  listClientLocations,
  updateClientLocation,
  updatePartyAddress,
} from './address.ts'
export type { Address, AddressInput, AddressResult, ClientLocation, LocationResult } from './address.ts'

// Vista Marketing (0060).
export {
  CONSENT_CHANNELS,
  LOST_DAYS,
  OPPORTUNITY_KINDS,
  OPPORTUNITY_STATUSES,
  lastOtherOffer,
  markMoment,
  marketingSnapshot,
  renewalCallSignals,
  saveConsent,
  saveDoNotContact,
  saveOpportunity,
  saveStrongIncrease,
} from './marketing.ts'
export type {
  ConsentChannel,
  ConsentInput,
  LostPolicy,
  MarketingClient,
  MarketingOpportunity,
  MarketingPolicy,
  MarketingSnapshot,
  OpenClaim,
  OpportunityInput,
  OpportunityKind,
  OpportunityStatus,
  RenewalPremium,
  RenewalTally,
  UntransferredItem,
} from './marketing.ts'
export { policiesToCheck } from './renewal-check.ts'
export type { CheckedPolicy } from './renewal-check.ts'

// Gestión comercial (0073).
export {
  ART,
  COMMERCIAL_ANSWERED,
  COMMERCIAL_AUTOMATIC,
  COMMERCIAL_COVERAGES,
  COMMERCIAL_ORIGINS,
  COMMERCIAL_REQUIREMENTS,
  COMMERCIAL_STAGES,
  COMMERCIAL_STAGE_LABELS,
  COMMERCIAL_CHANNELS,
  answerProposal,
  commercialRequirementsFor,
  commercialStage,
  createOpportunity,
  getCommercialReview,
  getOpportunity,
  listInsurerMails,
  listOpportunities,
  loseOpportunity,
  pauseOpportunity,
  recordCommercialContact,
  recordCommercialMessage,
  reopenOpportunity,
  resumeOpportunity,
  saveCommercialReview,
  setCommercialRequirement,
  updateProposal,
} from './commercial.ts'
export type {
  CommercialOrigin,
  CommercialRequirement,
  CommercialReview,
  CommercialStage,
  CommercialChannel,
  NewContact,
  NewOpportunity,
  Opportunity,
  OpportunityDetail,
  OpportunityEvent,
  SentMessage,
  StageChange,
} from './commercial.ts'

// Gestión de caución (0075).
export { getCaseFolder, saveCaseFolder } from './case-folder.ts'
export {
  SURETY_REQUIREMENTS,
  SURETY_STAGE_LABELS,
  getSuretyRequest,
  isSuretyRequestComplete,
  saveSuretyRequest,
  sendSuretyPolicyBack,
  setSuretyRequirement,
  skipToSuretyRelease,
} from './surety-case.ts'
export type { SuretyRequest } from './surety-case.ts'

// Gestión de endoso en tres pasos (0080).
export {
  ENDORSEMENT_STAGES,
  ENDORSEMENT_STAGE_LABELS,
  getRequestNumber,
  saveRequestNumber,
  sendEndorsementBack,
  setEndorsementRequirement,
} from './endorsement-case.ts'
export type { EndorsementStage } from './endorsement-case.ts'

// Comisiones de las compañías (0078).
export {
  addMonthlyInflation,
  deleteCommission,
  findCommission,
  importCollections,
  listCollections,
  listCommissionAccounts,
  listCommissions,
  listImportedConcepts,
  listMonthlyCollections,
  listPriceIndex,
  mergeCommissionAccounts,
  saveCommission,
  saveCommissionAccount,
  seesCommissions,
} from './commission.ts'
export type {
  Commission,
  CommissionAccount,
  Collection,
  CommissionAccountData,
  CommissionData,
  CommissionSource,
  ImportedCollection,
  MonthlyCollection,
  PriceIndex,
} from './commission.ts'
