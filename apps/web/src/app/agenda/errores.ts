// Lo que se le dice a la persona cuando no se pudo agendar o borrar en Google Calendar.

export const ERRORES_DE_AGENDA: Readonly<Record<string, string>> = {
  SIN_CONFIGURAR: 'Google todavía no está configurado en este entorno.',
  SIN_CONECTAR: 'Conectá tu Gmail en Comunicación para agendar en tu Calendar.',
  RECONECTAR: 'Reconectá tu Gmail en Comunicación y aceptá el permiso de Calendar.',
  INEXISTENTE: 'No se encontró lo que querés agendar.',
  INVALIDO: 'Revisá la fecha y la hora.',
  ERROR: 'Google no respondió. Probá de nuevo en un rato.',
}

export const errorDeAgenda = (estado: string): string => ERRORES_DE_AGENDA[estado] ?? ERRORES_DE_AGENDA.ERROR ?? ''
