import { Fragment, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { ChevronRight, Download, Scale } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import { useFinance } from '@/hooks/useDomain'
import { PeriodPicker, usePeriod } from '@/hooks/usePeriod'
import { accountName, journal, profitAndLoss, trialBalance, type JEntry } from '@/lib/accounting'
import { downloadCsv } from '@/lib/csv'
import { cn, fmtShort, money, num, round2 } from '@/lib/format'
import { accumulatedAmortization, amortizationIn, ASSET_TYPES, docTotals, expenseTotals, incomeDocsIn, expensesIn } from '@/lib/tax'
import { DOC_TYPE } from '@/lib/labels'
import type { Account } from '@/lib/types'
import { Button, Card, CardHeader, EmptyState, PageHeader, PageSkeleton, SearchInput, Table, Tabs } from '@/components/ui'

type Tab = 'income' | 'expenses' | 'assets' | 'journal' | 'ledger' | 'pyg'

function code(c: string, accounts: Account[]) {
  if (!c.startsWith('572.')) return c
  const i = accounts.findIndex((a) => a.id === c.slice(4))
  return `572.${String(i + 1).padStart(2, '0')}`
}

export default function Accounting() {
  const nav = useNavigate()
  const { ctx, loading } = useFinance()
  const { rows: accounts } = useRows('accounts')
  const { range, label } = usePeriod()
  const [tab, setTab] = useState<Tab>('income')
  const [q, setQ] = useState('')
  const [openAcc, setOpenAcc] = useState<string | null>(null)
  const contactById = useMemo(() => new Map(ctx.contacts.map((c) => [c.id, c])), [ctx.contacts])
  const catName = useMemo(() => new Map([...ctx.settings.expense_categories, ...ctx.settings.income_categories].map((c) => [c.id, c.name])), [ctx.settings])

  const entries = useMemo(() => journal(ctx, range), [ctx, range])
  const balance = useMemo(() => trialBalance(entries), [entries])
  const pyg = useMemo(() => profitAndLoss(entries), [entries])

  const incomeRows = useMemo(
    () =>
      incomeDocsIn(ctx, range)
        .map((d) => ({ d, t: docTotals(d), c: d.contact_id ? contactById.get(d.contact_id) : undefined }))
        .sort((a, b) => a.d.issue_date.localeCompare(b.d.issue_date) || (a.d.code ?? '').localeCompare(b.d.code ?? '')),
    [ctx, range, contactById],
  )
  const expenseRows = useMemo(
    () =>
      expensesIn(ctx, range)
        .map((e) => ({ e, t: expenseTotals(e), c: e.contact_id ? contactById.get(e.contact_id) : undefined }))
        .sort((a, b) => a.e.date.localeCompare(b.e.date)),
    [ctx, range, contactById],
  )
  const assets = useMemo(
    () =>
      ctx.expenses
        .filter((e) => e.is_asset && !e.template_id && !(e.recurrence?.active) && e.date <= range[1])
        .map((e) => {
          const t = expenseTotals(e)
          const cost = round2(t.baseEur + (e.vat_deductible ? 0 : t.vatEur + t.ispVatEur))
          const period = amortizationIn(e, range)
          const acc = accumulatedAmortization(e, range[1])
          const rate = Number(e.asset_rate ?? ASSET_TYPES[e.asset_type ?? 'other'].rate)
          return { e, cost, rate, period, acc, net: round2(cost * (Number(e.deductible_pct ?? 100) / 100) - acc) }
        })
        .sort((a, b) => a.e.date.localeCompare(b.e.date)),
    [ctx, range],
  )

  if (loading) return <PageSkeleton />
  const ql = q.toLowerCase()

  const exportCurrent = () => {
    if (tab === 'income')
      downloadCsv(
        `libro-ingresos-${label}.csv`,
        ['Fecha expedición', 'Serie-Número', 'Tipo', 'NIF destinatario', 'Nombre destinatario', 'País', 'Concepto', 'Base imponible', 'Tipo IVA', 'Cuota IVA', 'Tipo IRPF', 'Retención IRPF', 'Total', 'Moneda', 'Base EUR', 'Régimen'],
        incomeRows.map(({ d, t, c }) => [
          d.issue_date,
          d.code ?? '',
          DOC_TYPE[d.doc_type].label,
          c?.tax_id ?? c?.vat_number ?? '',
          c?.legal_name || c?.name || '',
          c?.country ?? '',
          d.lines.map((l) => l.concept).join(' / '),
          t.base,
          t.byVat.map((g) => g.rate).join('/'),
          t.vat,
          t.irpfRate,
          t.irpf,
          t.total,
          d.currency,
          t.baseEur,
          d.tax_regime,
        ]),
      )
    else if (tab === 'expenses')
      downloadCsv(
        `libro-gastos-${label}.csv`,
        ['Fecha', 'Nº factura', 'NIF proveedor', 'Proveedor', 'Concepto', 'Categoría', 'Base imponible', 'Tipo IVA', 'Cuota IVA', 'IVA deducible', 'Tipo IRPF', 'Retención', 'Total', 'Gasto deducible IRPF', 'Régimen', 'Inversión'],
        expenseRows.map(({ e, t, c }) => [e.date, e.number ?? '', c?.tax_id ?? c?.vat_number ?? '', c?.legal_name || c?.name || '', e.concept, catName.get(e.category) ?? e.category, t.baseEur, e.vat_rate, t.vatEur + t.ispVatEur, t.deductibleVatEur, e.irpf_rate, t.irpfEur, t.totalEur, t.irpfExpenseEur, e.tax_regime, e.is_asset ? 'Sí' : 'No']),
      )
    else if (tab === 'assets')
      downloadCsv(
        `bienes-inversion-${label}.csv`,
        ['Fecha alta', 'Descripción', 'Tipo', 'Coste', '% anual', 'Amortización periodo', 'Amortización acumulada', 'Valor neto'],
        assets.map((a) => [a.e.date, a.e.concept, ASSET_TYPES[a.e.asset_type ?? 'other'].label, a.cost, a.rate, a.period, a.acc, a.net]),
      )
    else if (tab === 'journal')
      downloadCsv(
        `libro-diario-${label}.csv`,
        ['Asiento', 'Fecha', 'Concepto', 'Referencia', 'Cuenta', 'Nombre cuenta', 'Debe', 'Haber'],
        entries.flatMap((e, i) => e.lines.map((l) => [i + 1, e.date, e.concept, e.ref, code(l.account, accounts), accountName(l.account, accounts), l.debit || '', l.credit || ''])),
      )
    else if (tab === 'ledger')
      downloadCsv(
        `sumas-y-saldos-${label}.csv`,
        ['Cuenta', 'Nombre', 'Debe', 'Haber', 'Saldo deudor', 'Saldo acreedor'],
        balance.map((r) => [code(r.account, accounts), accountName(r.account, accounts), r.debit, r.credit, r.balance > 0 ? r.balance : '', r.balance < 0 ? -r.balance : '']),
      )
    else
      downloadCsv(
        `perdidas-ganancias-${label}.csv`,
        ['Grupo', 'Cuenta', 'Nombre', 'Importe'],
        [...pyg.income.map((r) => ['Ingresos', r.account, accountName(r.account), r.amount]), ...pyg.expense.map((r) => ['Gastos', r.account, accountName(r.account), r.amount]), ['Resultado', '', '', pyg.result]],
      )
  }

  const totals = {
    debit: round2(entries.reduce((s, e) => s + e.lines.reduce((x, l) => x + l.debit, 0), 0)),
    credit: round2(entries.reduce((s, e) => s + e.lines.reduce((x, l) => x + l.credit, 0), 0)),
  }

  return (
    <div>
      <PageHeader icon={<Scale />} tone="neutral"
        title="Contabilidad"
        subtitle="Libros registro obligatorios y contabilidad según el Plan General Contable, generados automáticamente"
        actions={
          <>
            <PeriodPicker />
            <Button icon={<Download className="size-4" />} onClick={exportCurrent}>
              Exportar CSV
            </Button>
          </>
        }
      />

      <Tabs
        className="mb-5"
        value={tab}
        onChange={(t) => {
          setTab(t)
          setQ('')
        }}
        tabs={[
          { value: 'income', label: 'Libro de ingresos', count: incomeRows.length },
          { value: 'expenses', label: 'Libro de gastos', count: expenseRows.length },
          { value: 'assets', label: 'Bienes de inversión', count: assets.length },
          { value: 'journal', label: 'Libro diario', count: entries.length },
          { value: 'ledger', label: 'Sumas y saldos' },
          { value: 'pyg', label: 'Pérdidas y ganancias' },
        ]}
      />

      {tab === 'income' && (
        <Card className="overflow-hidden">
          {incomeRows.length ? (
            <Table compact>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Número</th>
                  <th>Cliente</th>
                  <th>NIF</th>
                  <th className="num">Base</th>
                  <th className="num">IVA</th>
                  <th className="num">IRPF</th>
                  <th className="num">Total</th>
                  <th className="num">Base EUR</th>
                </tr>
              </thead>
              <tbody>
                {incomeRows.map(({ d, t, c }) => (
                  <tr key={d.id} className="cursor-pointer" onClick={() => nav(d.doc_type === 'royalty' ? `/facturas?ver=${d.id}` : `/ventas/${d.id}`)}>
                    <td className="whitespace-nowrap text-muted">{fmtShort(d.issue_date)}</td>
                    <td className="mono text-[12px]">{d.code ?? '—'}</td>
                    <td className="max-w-56 truncate">{c?.legal_name || c?.name || '—'}</td>
                    <td className="mono text-[12px] text-muted">{c?.tax_id || c?.vat_number || '—'}</td>
                    <td className="num">{money(t.base, d.currency)}</td>
                    <td className="num text-muted">{t.vat ? money(t.vat, d.currency) : '—'}</td>
                    <td className="num text-muted">{t.irpf ? `−${money(t.irpf, d.currency)}` : '—'}</td>
                    <td className="num font-medium">{money(t.total, d.currency)}</td>
                    <td className="num text-muted">{d.currency !== 'EUR' ? money(t.baseEur) : ''}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>Total (EUR)</td>
                  <td className="num">{money(incomeRows.reduce((s, x) => s + x.t.baseEur, 0))}</td>
                  <td className="num">{money(incomeRows.reduce((s, x) => s + x.t.vatEur, 0))}</td>
                  <td className="num">−{money(incomeRows.reduce((s, x) => s + x.t.irpfEur, 0))}</td>
                  <td className="num">{money(incomeRows.reduce((s, x) => s + x.t.totalEur, 0))}</td>
                  <td />
                </tr>
              </tfoot>
            </Table>
          ) : (
            <EmptyState title="Sin ingresos en este periodo" description="Las facturas emitidas y las liquidaciones de royalties aparecerán aquí." />
          )}
        </Card>
      )}

      {tab === 'expenses' && (
        <Card className="overflow-hidden">
          {expenseRows.length ? (
            <Table compact>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Nº factura</th>
                  <th>Proveedor</th>
                  <th>Categoría</th>
                  <th className="num">Base</th>
                  <th className="num">IVA deducible</th>
                  <th className="num">IRPF</th>
                  <th className="num">Total</th>
                  <th className="num">Gasto deducible</th>
                </tr>
              </thead>
              <tbody>
                {expenseRows.map(({ e, t, c }) => (
                  <tr key={e.id} className="cursor-pointer" onClick={() => nav(`/gastos?ver=${e.id}`)}>
                    <td className="whitespace-nowrap text-muted">{fmtShort(e.date)}</td>
                    <td className="mono text-[12px]">{e.number ?? '—'}</td>
                    <td className="max-w-56 truncate">{c?.legal_name || c?.name || e.concept || '—'}</td>
                    <td className="text-muted">{catName.get(e.category) ?? e.category}</td>
                    <td className="num">{money(t.baseEur)}</td>
                    <td className="num text-muted">{t.deductibleVatEur ? money(t.deductibleVatEur) : '—'}</td>
                    <td className="num text-muted">{t.irpfEur ? `−${money(t.irpfEur)}` : '—'}</td>
                    <td className="num font-medium">{money(t.totalEur)}</td>
                    <td className="num text-muted">{e.is_asset ? 'Amortiza' : money(t.irpfExpenseEur)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>Total</td>
                  <td className="num">{money(expenseRows.reduce((s, x) => s + x.t.baseEur, 0))}</td>
                  <td className="num">{money(expenseRows.reduce((s, x) => s + x.t.deductibleVatEur, 0))}</td>
                  <td className="num">−{money(expenseRows.reduce((s, x) => s + x.t.irpfEur, 0))}</td>
                  <td className="num">{money(expenseRows.reduce((s, x) => s + x.t.totalEur, 0))}</td>
                  <td className="num">{money(expenseRows.reduce((s, x) => s + (x.e.is_asset ? 0 : x.t.irpfExpenseEur), 0))}</td>
                </tr>
              </tfoot>
            </Table>
          ) : (
            <EmptyState title="Sin gastos en este periodo" />
          )}
        </Card>
      )}

      {tab === 'assets' && (
        <Card className="overflow-hidden">
          <CardHeader title="Libro registro de bienes de inversión" subtitle="Amortización lineal según la tabla simplificada (estimación directa simplificada)" />
          {assets.length ? (
            <Table compact>
              <thead>
                <tr>
                  <th>Alta</th>
                  <th>Bien</th>
                  <th>Tipo</th>
                  <th className="num">Coste</th>
                  <th className="num">% anual</th>
                  <th className="num">Amort. periodo</th>
                  <th className="num">Acumulada</th>
                  <th className="num">Valor neto</th>
                </tr>
              </thead>
              <tbody>
                {assets.map((a) => (
                  <tr key={a.e.id} className="cursor-pointer" onClick={() => nav(`/gastos?ver=${a.e.id}`)}>
                    <td className="whitespace-nowrap text-muted">{fmtShort(a.e.date)}</td>
                    <td className="max-w-64 truncate">{a.e.concept}</td>
                    <td className="text-muted">{ASSET_TYPES[a.e.asset_type ?? 'other'].label}</td>
                    <td className="num">{money(a.cost)}</td>
                    <td className="num text-muted">{num(a.rate, 0)} %</td>
                    <td className="num">{money(a.period)}</td>
                    <td className="num text-muted">{money(a.acc)}</td>
                    <td className="num font-medium">{money(Math.max(0, a.net))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Total</td>
                  <td className="num">{money(assets.reduce((s, a) => s + a.cost, 0))}</td>
                  <td />
                  <td className="num">{money(assets.reduce((s, a) => s + a.period, 0))}</td>
                  <td className="num">{money(assets.reduce((s, a) => s + a.acc, 0))}</td>
                  <td className="num">{money(assets.reduce((s, a) => s + Math.max(0, a.net), 0))}</td>
                </tr>
              </tfoot>
            </Table>
          ) : (
            <EmptyState title="Sin bienes de inversión" description="Al registrar un gasto (ordenador, interfaz, monitores, plugins…) marca «Bien de inversión» y scorentia. calculará su amortización." />
          )}
        </Card>
      )}

      {tab === 'journal' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="text-[13px] text-muted">
              Debe <span className="amount text-text">{money(totals.debit)}</span> · Haber <span className="amount text-text">{money(totals.credit)}</span>
              {Math.abs(totals.debit - totals.credit) > 0.02 && <span className="ml-2 text-danger">Descuadre de {money(totals.debit - totals.credit)}</span>}
            </div>
            <SearchInput value={q} onChange={setQ} placeholder="Buscar asiento o cuenta…" className="w-64" />
          </div>
          {entries.length ? (
            <Table compact>
              <thead>
                <tr>
                  <th className="w-12">Nº</th>
                  <th className="w-24">Fecha</th>
                  <th className="w-24">Cuenta</th>
                  <th>Concepto</th>
                  <th className="num">Debe</th>
                  <th className="num">Haber</th>
                </tr>
              </thead>
              <tbody>
                {entries
                  .map((e, i) => ({ e, n: i + 1 }))
                  .filter(({ e }) => !ql || `${e.concept} ${e.ref} ${e.lines.map((l) => `${code(l.account, accounts)} ${accountName(l.account, accounts)}`).join(' ')}`.toLowerCase().includes(ql))
                  .slice(0, 400)
                  .map(({ e, n }) => (
                    <JournalEntry key={e.id} e={e} n={n} accounts={accounts} />
                  ))}
              </tbody>
            </Table>
          ) : (
            <EmptyState title="Sin asientos en este periodo" />
          )}
        </Card>
      )}

      {tab === 'ledger' && (
        <Card className="overflow-hidden">
          {balance.length ? (
            <Table compact>
              <thead>
                <tr>
                  <th className="w-8" />
                  <th className="w-24">Cuenta</th>
                  <th>Nombre</th>
                  <th className="num">Debe</th>
                  <th className="num">Haber</th>
                  <th className="num">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {balance.map((r) => {
                  const open = openAcc === r.account
                  const moves = open ? entries.flatMap((e) => e.lines.filter((l) => l.account === r.account).map((l) => ({ e, l }))) : []
                  let running = 0
                  return (
                    <Fragment key={r.account}>
                      <tr className="cursor-pointer" onClick={() => setOpenAcc(open ? null : r.account)}>
                        <td>
                          <ChevronRight className={cn('size-3.5 text-faint transition-transform', open && 'rotate-90')} />
                        </td>
                        <td className="mono text-[12px]">{code(r.account, accounts)}</td>
                        <td>{accountName(r.account, accounts)}</td>
                        <td className="num">{money(r.debit)}</td>
                        <td className="num">{money(r.credit)}</td>
                        <td className={cn('num font-medium', r.balance < 0 && 'text-muted')}>
                          {money(Math.abs(r.balance))} <span className="text-[11px] text-faint">{r.balance > 0 ? 'D' : r.balance < 0 ? 'H' : ''}</span>
                        </td>
                      </tr>
                      {moves.map(({ e, l }, i) => {
                        running = round2(running + l.debit - l.credit)
                        return (
                          <tr key={`${e.id}-${i}`} className="bg-raised/40 text-[12px]">
                            <td />
                            <td className="text-muted">{fmtShort(e.date)}</td>
                            <td className="truncate text-muted">
                              {e.concept} <span className="mono text-faint">{e.ref}</span>
                            </td>
                            <td className="num text-muted">{l.debit ? money(l.debit) : ''}</td>
                            <td className="num text-muted">{l.credit ? money(l.credit) : ''}</td>
                            <td className="num text-muted">{money(running)}</td>
                          </tr>
                        )
                      })}
                    </Fragment>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td />
                  <td colSpan={2}>Total</td>
                  <td className="num">{money(totals.debit)}</td>
                  <td className="num">{money(totals.credit)}</td>
                  <td />
                </tr>
              </tfoot>
            </Table>
          ) : (
            <EmptyState title="Sin movimientos contables" />
          )}
        </Card>
      )}

      {tab === 'pyg' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Card className="overflow-hidden">
            <CardHeader title="Cuenta de pérdidas y ganancias" subtitle={label} />
            <div className="border-t border-border-soft">
              <PygGroup title="Ingresos de explotación" rows={pyg.income} total={pyg.totalIncome} />
              <PygGroup title="Gastos de explotación" rows={pyg.expense} total={pyg.totalExpense} negative />
              <div className="flex items-center justify-between bg-raised/60 px-4 py-3">
                <span className="text-[14px] font-semibold">Resultado del periodo</span>
                <span className={cn('amount text-[18px] font-semibold', pyg.result < 0 ? 'text-danger' : 'text-success')}>{money(pyg.result)}</span>
              </div>
            </div>
          </Card>
          <Card>
            <CardHeader title="Composición" />
            <div className="space-y-3 px-4 pb-5">
              {[...pyg.expense]
                .sort((a, b) => b.amount - a.amount)
                .map((r) => {
                  const share = pyg.totalExpense ? r.amount / pyg.totalExpense : 0
                  return (
                    <div key={r.account}>
                      <div className="flex justify-between text-[12px]">
                        <span className="text-muted">
                          <span className="mono text-faint">{r.account}</span> {accountName(r.account)}
                        </span>
                        <span className="amount">{money(r.amount)}</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-raised">
                        <div className="h-full rounded-full bg-accent/70" style={{ width: `${share * 100}%` }} />
                      </div>
                    </div>
                  )
                })}
              {pyg.totalIncome > 0 && (
                <p className="pt-2 text-[12px] text-faint">
                  Margen: <span className="amount text-text">{num((pyg.result / pyg.totalIncome) * 100, 1)} %</span> de los ingresos.
                </p>
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}

function JournalEntry({ e, n, accounts }: { e: JEntry; n: number; accounts: Account[] }) {
  return (
    <>
      {e.lines.map((l, i) => (
        <tr key={i} className={cn(i === 0 && 'border-t-2 border-border-soft')}>
          <td className="mono text-[12px] text-faint">{i === 0 ? n : ''}</td>
          <td className="text-muted whitespace-nowrap">{i === 0 ? fmtShort(e.date) : ''}</td>
          <td className={cn('mono text-[12px]', l.credit && 'pl-6')}>{code(l.account, accounts)}</td>
          <td className="max-w-96 truncate">
            <span className={cn(l.credit ? 'pl-4 text-muted' : '')}>{accountName(l.account, accounts)}</span>
            {i === 0 && (
              <span className="ml-2 text-[12px] text-faint">
                · {e.concept} {e.ref && !e.concept.includes(e.ref) && <span className="mono">{e.ref}</span>}
              </span>
            )}
          </td>
          <td className="num">{l.debit ? num(l.debit) : ''}</td>
          <td className="num">{l.credit ? num(l.credit) : ''}</td>
        </tr>
      ))}
    </>
  )
}

function PygGroup({ title, rows, total, negative }: { title: string; rows: { account: string; amount: number }[]; total: number; negative?: boolean }) {
  return (
    <div className="border-b border-border-soft py-2">
      <div className="px-4 py-1.5 text-[11px] font-medium uppercase tracking-wide text-faint">{title}</div>
      {rows.map((r) => (
        <div key={r.account} className="flex items-center justify-between px-4 py-1.5 text-[13px]">
          <span>
            <span className="mono mr-2 text-[12px] text-faint">{r.account}</span>
            {accountName(r.account)}
          </span>
          <span className="amount">{negative ? `−${num(r.amount)}` : num(r.amount)}</span>
        </div>
      ))}
      {!rows.length && <div className="px-4 py-1.5 text-[13px] text-faint">—</div>}
      <div className="flex items-center justify-between px-4 py-1.5 text-[13px] font-semibold">
        <span>Total</span>
        <span className="amount">{money(negative ? -total : total)}</span>
      </div>
    </div>
  )
}
