/** La fecha de hoy en Mendoza, `YYYY-MM-DD`. */
export const hoyEnMendoza = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Mendoza' })
