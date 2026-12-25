import { describe, expect, test } from 'vitest'
import { debtStatus, isOpenDebt } from './debts'

const today = '2026-12-10'

describe('debtStatus', () => {
  test('an open debt shows its due date, and is urgent only after that day', () => {
    expect(debtStatus({ status: 'open', due_date: '2026-12-15' }, today)).toEqual({ text: 'Tempo 15 Des', urgent: false })
    expect(debtStatus({ status: 'partial', due_date: today }, today).urgent).toBe(false)
    expect(debtStatus({ status: 'partial', due_date: '2026-12-09' }, today)).toEqual({ text: 'Lewat tempo', urgent: true })
  })

  test('a closed debt is never overdue', () => {
    expect(debtStatus({ status: 'settled', due_date: '2026-01-01' }, today)).toEqual({ text: 'Lunas', urgent: false })
    expect(debtStatus({ status: 'cancelled', due_date: '2026-01-01' }, today)).toEqual({ text: 'Dibatalkan', urgent: false })
  })

  test('no due date, no status', () => {
    expect(debtStatus({ status: 'open' }, today).text).toBe('')
    expect(debtStatus({ status: 'open', due_date: '' }, today).text).toBe('')
  })
})

test('open and partly paid debts are open', () => {
  expect((['open', 'partial', 'settled', 'cancelled'] as const).map(status => isOpenDebt({ status }))).toEqual([true, true, false, false])
})
