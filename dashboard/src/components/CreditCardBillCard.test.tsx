import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, test } from 'vitest'
import { CreditCardBillCard } from './CreditCardBillCard'
import { CardStack } from './CardStack'
import { mockApi } from '@/lib/mock'
import type { CreditCardBills } from '@/lib/types'

let bills: CreditCardBills

beforeAll(async () => {
  bills = await mockApi.getCreditCardBills()
})

describe('CreditCardBillCard', () => {
  test('matches the issuer color and shows unboxed logos without a chip', () => {
    const cards = [{ account_id: 'demo', account_name: 'Demo', card_style: 'auto:bca:visa:on' }]
    const html = renderToStaticMarkup(<CardStack cards={cards} index={0} onSelect={() => {}} />)
    expect(html).toContain('bg-card-bca')
    expect(html).toContain('alt="visa"')
    expect(html).not.toMatch(/<img[^>]*bg-/)
    expect(html).not.toContain('grid-rows-3')
  })
  test('shows styled bank accounts without a credit bill or invented balance', () => {
    const accounts = [{ account_id: 'bank', account_name: 'Debit', account_type: 'bank', card_style: 'sage:bca:gpn:on' }]
    const html = renderToStaticMarkup(<CreditCardBillCard accounts={accounts} bills={{ ...bills, has_cards: false, cards: [] }} />)
    expect(html).toContain('Debit')
    expect(html).not.toContain('Rp0')
    const stack = renderToStaticMarkup(<CardStack cards={accounts} index={0} onSelect={() => {}} />)
    expect(stack).toContain('alt="bca"')
    expect(stack).toContain('alt="gpn"')
    expect(stack).toContain('aria-label="Nirsentuh"')
    expect(stack).not.toContain('Total utang')
    expect(stack).not.toContain('Kartu berikutnya')
  })

  test('omits the stack when there are no active cards', () => {
    const html = renderToStaticMarkup(<CreditCardBillCard bills={{ ...bills, has_cards: false, cards: [] }} />)
    expect(html).toBe('')
  })

  test('shows the name and payment progress for a single card', () => {
    const html = renderToStaticMarkup(<CreditCardBillCard bills={{ ...bills, cards: bills.cards.slice(0, 1) }} />)
    expect(html).toContain('Kartu BCA')
    expect(html).toContain('Tagihan terbayar 27%')
    expect(html).not.toContain('aria-label="Tampilkan')
  })

  test('starts with the first bill and exposes the next card by name', () => {
    const summary = renderToStaticMarkup(<CreditCardBillCard bills={bills} />)
    expect(summary).toContain('Kartu BCA · Jatuh tempo')
    expect(summary).not.toContain('Kartu Harian')
    const html = renderToStaticMarkup(<CardStack cards={bills.cards} index={0} onSelect={() => {}} />)
    expect(html).toContain('aria-label="Tampilkan Kartu Demo"')
    expect(html).toContain('aria-label="Kartu berikutnya"')
    expect(html).toContain('aria-label="Tampilkan Kartu Harian"')
    expect(html).toContain('aria-label="Pilih Kartu BCA" aria-current="true"')
    expect(html).toContain('Total utang')
  })
})
