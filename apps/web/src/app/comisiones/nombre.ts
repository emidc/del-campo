import type { CommissionAccount } from '@del-campo/api'

export const nombreDeCuenta = (c: Pick<CommissionAccount, 'company' | 'holder'>): string => (c.holder === null ? c.company : `${c.company} · ${c.holder}`)
