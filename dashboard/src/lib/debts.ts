import { shortDate } from './format'
import type { DebtRecord } from './types'

export function isOpenDebt(d: Pick<DebtRecord, 'status'>): boolean {
  return d.status === 'open' || d.status === 'partial'
}

/** The one status worth showing for a debt; empty when an open one has no due date. */
export function debtStatus(d: Pick<DebtRecord, 'status' | 'due_date'>, today: string): { text: string; urgent: boolean } {
  if (d.status === 'settled') return { text: 'Lunas', urgent: false }
  if (d.status === 'cancelled') return { text: 'Dibatalkan', urgent: false }
  if (!d.due_date) return { text: '', urgent: false }
  return d.due_date < today ? { text: 'Lewat tempo', urgent: true } : { text: `Tempo ${shortDate(d.due_date)}`, urgent: false }
}
