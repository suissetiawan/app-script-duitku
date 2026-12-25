import { ArrowDownToLine, ArrowRightLeft, ArrowUpFromLine } from 'lucide-react'
import { StatStrip } from '@/components/StatStrip'
import type { Summary } from '@/lib/types'

/** Period totals in one card. The savings rate lives in Laporan. */
export function KpiCards({ summary, loading }: { summary?: Summary; loading: boolean }) {
  return (
    <StatStrip
      label="Ringkasan periode"
      loading={loading}
      items={[
        { label: 'Pemasukan', amount: summary?.total_income ?? 0, Icon: ArrowDownToLine },
        { label: 'Pengeluaran', amount: summary?.total_expense ?? 0, Icon: ArrowUpFromLine },
        { label: 'Selisih', amount: summary?.net_cash_flow ?? 0, Icon: ArrowRightLeft }
      ]}
    />
  )
}
