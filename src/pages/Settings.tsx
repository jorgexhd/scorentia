import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Building2, Database, FileText, Landmark, LogOut, Mail, Monitor, Moon, Palette, Plus, Sun, Tags, Trash2, Upload, Workflow as WorkflowIcon } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/hooks/useAuth'
import { useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { setThemePref, useTheme, type ThemePref } from '@/hooks/useTheme'
import { db, storagePath, uid } from '@/lib/db'
import { downloadBlob } from '@/lib/csv'
import { COUNTRY_OPTIONS } from '@/lib/countries'
import { DEFAULT_SETTINGS, defaultWorkflowSeed } from '@/lib/defaults'
import { cn, fmtDate, todayISO } from '@/lib/format'
import { REGION_OPTIONS, reducedRetentionUntil } from '@/lib/irpf'
import { applyHome, homePcts } from '@/lib/home'
import { MIGRATION_TABLE_LABEL, parseMigration, planMigration, runMigration, type MigrationPlan, type MigrationProgress, type ParsedMigration } from '@/lib/migration'
import { ALL_TABLES, type Category, type RegionId, type SettingsData, type TableName } from '@/lib/types'
import { Button, Card, CardHeader, Checkbox, Input, Progress, Select, Textarea } from '@/components/ui'
import { Modal, useConfirm } from '@/components/ui/overlay'
import { WorkflowEditor } from '@/components/projects/WorkflowEditor'
import { GmailConnectPanel, GmailSetupSteps } from '@/components/mail/GmailSetup'
import { useGmailConnect, useGmailStatus } from '@/hooks/useGmail'

type Section = 'perfil' | 'facturacion' | 'flujo' | 'categorias' | 'impuestos' | 'correo' | 'apariencia' | 'datos'

const SECTIONS: { id: Section; label: string; icon: typeof Building2 }[] = [
  { id: 'perfil', label: 'Perfil fiscal', icon: Building2 },
  { id: 'facturacion', label: 'Facturación', icon: FileText },
  { id: 'flujo', label: 'Flujo de trabajo', icon: WorkflowIcon },
  { id: 'categorias', label: 'Categorías', icon: Tags },
  { id: 'impuestos', label: 'Impuestos', icon: Landmark },
  { id: 'correo', label: 'Correo (Gmail)', icon: Mail },
  { id: 'apariencia', label: 'Apariencia', icon: Palette },
  { id: 'datos', label: 'Datos y cuenta', icon: Database },
]

/** Orden de inserción respetando claves foráneas. */
const IMPORT_ORDER: TableName[] = ['settings', 'contacts', 'stages', 'workflows', 'workflow_statuses', 'accounts', 'projects', 'items', 'sales_docs', 'expenses', 'payrolls', 'movements', 'files', 'activity']

export default function Settings() {
  const [params, setParams] = useSearchParams()
  const section = (params.get('s') as Section) || 'perfil'
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-[24px] font-semibold tracking-tight">Ajustes</h1>
        <p className="mt-1 text-[13px] text-muted">Tus datos, cómo facturas, tus plantillas de proyecto y tus impuestos</p>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[200px_1fr]">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible" aria-label="Secciones de ajustes">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              onClick={() => setParams({ s: s.id })}
              aria-current={section === s.id ? 'page' : undefined}
              className={cn('flex shrink-0 items-center gap-2.5 rounded-btn px-3 py-2 text-left text-[13px] transition-colors', section === s.id ? 'bg-raised font-medium text-text' : 'text-muted hover:bg-hover hover:text-text')}
            >
              <s.icon className="size-4" /> {s.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 max-w-4xl">
          {section === 'perfil' && <ProfileSection />}
          {section === 'facturacion' && <InvoicingSection />}
          {section === 'flujo' && <WorkflowEditor />}
          {section === 'categorias' && <CategoriesSection />}
          {section === 'impuestos' && <TaxesSection />}
          {section === 'correo' && <MailSection />}
          {section === 'apariencia' && <AppearanceSection />}
          {section === 'datos' && <DataSection />}
        </div>
      </div>
    </div>
  )
}

/** Borrador local de una parte de los ajustes con guardado explícito. */
function useDraft<K extends keyof SettingsData>(key: K) {
  const { settings, save, loading } = useSettings()
  const [draft, setDraft] = useState<SettingsData[K]>(settings[key])
  const [saving, setSaving] = useState(false)
  const source = JSON.stringify(settings[key])
  useEffect(() => setDraft(JSON.parse(source)), [source])
  const dirty = JSON.stringify(draft) !== source
  const commit = async () => {
    setSaving(true)
    try {
      await save({ [key]: draft } as Partial<SettingsData>)
      toast.success('Cambios guardados')
    } finally {
      setSaving(false)
    }
  }
  return { draft, setDraft, dirty, commit, saving, loading, settings, save }
}

function SaveBar({ dirty, saving, onSave, onReset }: { dirty: boolean; saving: boolean; onSave: () => void; onReset: () => void }) {
  return (
    <div className={cn('sticky bottom-4 z-10 mt-5 flex items-center justify-end gap-2 transition-opacity', dirty ? 'opacity-100' : 'pointer-events-none opacity-0')}>
      <div className="flex items-center gap-2 rounded-card border border-border bg-panel px-3 py-2 shadow-[var(--shadow)]">
        <span className="px-1 text-[12px] text-muted">Cambios sin guardar</span>
        <Button size="sm" variant="ghost" onClick={onReset}>
          Descartar
        </Button>
        <Button size="sm" variant="primary" onClick={onSave} loading={saving}>
          Guardar
        </Button>
      </div>
    </div>
  )
}

function Section({ title, subtitle, children, action }: { title: string; subtitle?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <Card className="mb-5">
      <CardHeader title={title} subtitle={subtitle} action={action} />
      <div className="px-4 pb-5">{children}</div>
    </Card>
  )
}

/* ───────────── Perfil ───────────── */

function MailSection() {
  const status = useGmailStatus()
  const { disconnect } = useGmailConnect()
  const confirm = useConfirm()
  const s = status.data
  return (
    <>
      <Section title="Gmail" subtitle="Lee, contesta y envía facturas con el PDF adjunto desde la app">
        {status.isLoading ? (
          <p className="text-[13px] text-faint">Comprobando…</p>
        ) : s?.connected ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px]">
              Conectado como <b className="font-semibold">{s.email ?? 'tu cuenta'}</b>
            </p>
            <Button
              icon={<LogOut className="size-4" />}
              onClick={async () => {
                if (await confirm({ title: '¿Desconectar Gmail?', description: 'La app dejará de ver tu correo hasta que vuelvas a conectarlo. Tu correo no se toca.', confirmLabel: 'Desconectar', danger: true })) disconnect()
              }}
            >
              Desconectar
            </Button>
          </div>
        ) : (
          <GmailConnectPanel status={s} compact />
        )}
      </Section>
      {s?.configured && (
        <Section title="Cómo se configuró" subtitle="Por si tienes que repetirlo en otra cuenta de Google o en otro dominio">
          <GmailSetupSteps />
          <p className="mt-4 text-[12px] leading-relaxed text-faint">
            Si Google te pide reconectar cada semana es porque la app sigue «en prueba». Para evitarlo, en Google Auth Platform → Público pulsa «Publicar app». Para usarla tú no hace falta pasar la verificación de Google; seguirá saliendo el aviso de app no verificada al conectar.
          </p>
        </Section>
      )}
    </>
  )
}

function ProfileSection() {
  const { draft: p, setDraft, dirty, commit, saving, settings, save } = useDraft('profile')
  const goals = useDraft('goals')
  const set = (patch: Partial<SettingsData['profile']>) => setDraft({ ...p, ...patch })
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    if (settings.profile.logo_path) db.storage.url(settings.profile.logo_path).then((u) => alive && setLogoUrl(u), () => setLogoUrl(null))
    else setLogoUrl(null)
    return () => {
      alive = false
    }
  }, [settings.profile.logo_path])

  const uploadLogo = async (f: File) => {
    if (f.size > 2 * 1024 * 1024) return toast.error('El logo debe ocupar menos de 2 MB')
    const path = storagePath('settings', f.name)
    await db.storage.upload(path, f, f.type)
    if (settings.profile.logo_path) await db.storage.remove([settings.profile.logo_path]).catch(() => undefined)
    await save({ profile: { ...settings.profile, ...p, logo_path: path } })
    toast.success('Logo actualizado')
  }

  return (
    <>
      <Section title="Datos fiscales" subtitle="Aparecen en tus facturas y presupuestos">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input label="Nombre artístico o comercial" value={p.name} onChange={(e) => set({ name: e.target.value })} />
          <Input label="Nombre y apellidos (razón social)" value={p.legal_name} onChange={(e) => set({ legal_name: e.target.value })} />
          <Input label="NIF" value={p.tax_id} onChange={(e) => set({ tax_id: e.target.value.toUpperCase() })} className="mono" />
          <Input
            label="NIF-IVA (operador intracomunitario)"
            value={p.vat_number}
            onChange={(e) => set({ vat_number: e.target.value.toUpperCase().replace(/\s/g, '') })}
            placeholder={p.tax_id ? `ES${p.tax_id}` : 'ES12345678Z'}
            className="mono"
            hint="Se imprime en las facturas a clientes de la UE"
          />
          <Input label="Email de facturación" type="email" value={p.email} onChange={(e) => set({ email: e.target.value })} />
          <Input label="Dirección" value={p.address} onChange={(e) => set({ address: e.target.value })} wrapClass="md:col-span-2" />
          <div className="grid grid-cols-3 gap-3 md:col-span-2">
            <Input label="C. P." value={p.postal_code} onChange={(e) => set({ postal_code: e.target.value })} />
            <Input label="Ciudad" value={p.city} onChange={(e) => set({ city: e.target.value })} />
            <Input label="Provincia" value={p.province} onChange={(e) => set({ province: e.target.value })} />
          </div>
          <Select label="País" value={p.country} onChange={(e) => set({ country: e.target.value })} options={COUNTRY_OPTIONS} />
          <Input label="Teléfono" value={p.phone} onChange={(e) => set({ phone: e.target.value })} />
          <Input label="Web" value={p.website} onChange={(e) => set({ website: e.target.value })} />
        </div>
      </Section>

      <Section title="Cobros" subtitle="Datos bancarios que se imprimen en las facturas">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Input label="IBAN" value={p.iban} onChange={(e) => set({ iban: e.target.value.toUpperCase() })} className="mono" wrapClass="md:col-span-2" />
          <Input label="SWIFT / BIC" value={p.swift} onChange={(e) => set({ swift: e.target.value.toUpperCase() })} className="mono" hint="Para clientes internacionales" />
        </div>
      </Section>

      <Section title="Logo" subtitle="PNG o JPG con fondo transparente o blanco. Se usa en el PDF de tus facturas.">
        <div className="flex items-center gap-4">
          <div className="flex h-16 w-40 items-center justify-center overflow-hidden rounded-card border border-border-soft bg-white">
            {logoUrl ? <img src={logoUrl} alt="Logo" className="max-h-14 max-w-36 object-contain" /> : <span className="text-[12px] text-neutral-400">Sin logo</span>}
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => e.target.files?.[0] && uploadLogo(e.target.files[0])} />
          <Button icon={<Upload className="size-4" />} onClick={() => fileRef.current?.click()}>
            {logoUrl ? 'Cambiar' : 'Subir logo'}
          </Button>
          {settings.profile.logo_path && (
            <Button
              variant="ghost"
              onClick={async () => {
                await db.storage.remove([settings.profile.logo_path!]).catch(() => undefined)
                await save({ profile: { ...settings.profile, logo_path: null } })
              }}
            >
              Quitar
            </Button>
          )}
        </div>
      </Section>

      <Section title="Objetivo anual" subtitle="Opcional: verás tu progreso en el inicio">
        <div className="max-w-xs">
          <Input
            label="Facturación objetivo (base, €)"
            type="number"
            min={0}
            step={1000}
            value={goals.draft.yearly_income ?? ''}
            onChange={(e) => goals.setDraft({ yearly_income: e.target.value === '' ? null : Number(e.target.value) })}
            onBlur={() => goals.dirty && goals.commit()}
          />
        </div>
      </Section>

      <SaveBar dirty={dirty} saving={saving} onSave={commit} onReset={() => setDraft(settings.profile)} />
    </>
  )
}

/* ───────────── Facturación ───────────── */

function InvoicingSection() {
  const { draft: v, setDraft, dirty, commit, saving, settings } = useDraft('invoicing')
  const set = (patch: Partial<SettingsData['invoicing']>) => setDraft({ ...v, ...patch })
  return (
    <>
      <Section title="Número de factura" subtitle="Cada factura lleva las iniciales de su pagador">
        <p className="max-w-2xl text-[13px] leading-relaxed text-muted">
          No hay una serie fija: al crear una factura, el número se rellena solo con la pauta que ya usas para ese pagador (iniciales + año + T + trimestre + correlativo, p. ej. <span className="mono text-text">S26T3002</span>). Puedes escribir el que quieras y cambiarlo después; la app solo avisa si se repite.
        </p>
      </Section>
      <Section title="Valores por defecto">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Input label="Vencimiento (días)" type="number" min={0} value={v.default_due_days} onChange={(e) => set({ default_due_days: Number(e.target.value) || 0 })} />
          <Select
            label="Idioma por defecto"
            value={v.default_language}
            onChange={(e) => set({ default_language: e.target.value as 'es' | 'en' })}
            options={[
              { value: 'es', label: 'Español' },
              { value: 'en', label: 'Inglés' },
            ]}
          />
          <div />
          <Textarea label="Notas por defecto" value={v.default_notes} onChange={(e) => set({ default_notes: e.target.value })} wrapClass="md:col-span-3" rows={3} placeholder="p. ej. Forma de pago: transferencia bancaria." />
          <Textarea label="Pie de factura" value={v.footer} onChange={(e) => set({ footer: e.target.value })} wrapClass="md:col-span-3" rows={2} placeholder="Texto legal o de agradecimiento" />
        </div>
      </Section>
      <SaveBar dirty={dirty} saving={saving} onSave={commit} onReset={() => setDraft(settings.invoicing)} />
    </>
  )
}

/* ───────────── Categorías ───────────── */

function CategoryList({ list, onChange, accountHint }: { list: Category[]; onChange: (l: Category[]) => void; accountHint: string }) {
  return (
    <div className="space-y-1.5">
      {list.map((c, i) => (
        <div key={c.id} className="flex items-center gap-2">
          <input value={c.name} onChange={(e) => onChange(list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className="field-input h-9 flex-1" aria-label="Nombre de la categoría" />
          <input value={c.account} onChange={(e) => onChange(list.map((x, j) => (j === i ? { ...x, account: e.target.value.replace(/[^0-9]/g, '').slice(0, 4) } : x)))} className="field-input mono h-9 w-20 text-center" aria-label="Cuenta contable" title={accountHint} />
          <Button variant="ghost" size="icon-sm" aria-label={`Eliminar ${c.name}`} onClick={() => onChange(list.filter((_, j) => j !== i))} disabled={list.length <= 1}>
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      ))}
      <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => onChange([...list, { id: `cat_${uid().slice(0, 8)}`, name: 'Nueva categoría', account: list[0]?.account ?? '629' }])}>
        Añadir
      </Button>
    </div>
  )
}

function CategoriesSection() {
  const inc = useDraft('income_categories')
  const exp = useDraft('expense_categories')
  const types = useDraft('project_types')
  const accounts = useDraft('accounts')
  const dirty = inc.dirty || exp.dirty || types.dirty || accounts.dirty
  const [saving, setSaving] = useState(false)
  const { save } = useSettings()
  return (
    <>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Section title="Categorías de ingresos" subtitle="Nombre y cuenta contable (PGC)">
          <CategoryList list={inc.draft} onChange={inc.setDraft} accountHint="Grupo 7 (705 prestaciones de servicios)" />
        </Section>
        <Section title="Categorías de gastos" subtitle="Nombre y cuenta contable (PGC)">
          <CategoryList list={exp.draft} onChange={exp.setDraft} accountHint="Grupo 6 (621 alquileres, 623 profesionales, 629 otros…)" />
        </Section>
      </div>
      <Section title="Tipos de proyecto" subtitle="Para filtrar y clasificar tus proyectos">
        <Input value={types.draft.join(', ')} onChange={(e) => types.setDraft(e.target.value.split(',').map((t) => t.trim()).filter(Boolean))} hint="Separados por comas" />
      </Section>
      <Section title="Cuentas internas" subtitle="Dónde cobras y pagas (banco, PayPal, Wise…). Solo para ti: no salen en las facturas">
        <Input
          aria-label="Cuentas internas"
          value={accounts.draft.join(', ')}
          onChange={(e) => accounts.setDraft(e.target.value.split(',').map((t) => t.trim()).filter(Boolean))}
          hint="Separadas por comas. Aparecen como desplegable en cada ingreso y gasto"
        />
      </Section>
      <SaveBar
        dirty={dirty}
        saving={saving}
        onSave={async () => {
          setSaving(true)
          await save({ income_categories: inc.draft, expense_categories: exp.draft, project_types: types.draft, accounts: accounts.draft })
          setSaving(false)
          toast.success('Cambios guardados')
        }}
        onReset={() => {
          inc.setDraft(inc.settings.income_categories)
          exp.setDraft(exp.settings.expense_categories)
          types.setDraft(types.settings.project_types)
          accounts.setDraft(accounts.settings.accounts)
        }}
      />
    </>
  )
}

/* ───────────── Impuestos ───────────── */

function TaxesSection() {
  const { draft: t, setDraft, dirty, saving, settings, save } = useDraft('taxes')
  const today = todayISO()
  const reta = useDraft('reta')
  const home = useDraft('home')
  const qc = useQueryClient()
  const { rows: expenses } = useRows('expenses')
  const set = (patch: Partial<SettingsData['taxes']>) => setDraft({ ...t, ...patch })
  const periods = home.draft.periods
  const setPeriod = (i: number, patch: Partial<SettingsData['home']['periods'][number]>) => home.setDraft({ periods: periods.map((p, j) => (j === i ? { ...p, ...patch } : p)) })
  const startYear = t.activity_start ? Number(t.activity_start.slice(0, 4)) : Number(today.slice(0, 4))
  const reductionYears = Array.from({ length: Math.max(1, Number(today.slice(0, 4)) - startYear + 2) }, (_, i) => startYear + i).slice(0, 6)
  const setReta = (patch: Partial<SettingsData['reta']>) => reta.setDraft({ ...reta.draft, ...patch })
  const until = reducedRetentionUntil(t.activity_start)
  const scaleRows = t.region_scale?.length ? t.region_scale : ([[12450, 9.5], [20200, 12], [35200, 15], [60000, 18.5], [null, 22.5]] as [number | null, number][])
  const setRow = (i: number, v: [number | null, number]) => set({ region_scale: scaleRows.map((r, j) => (j === i ? v : r)) })
  const anyDirty = dirty || reta.dirty || home.dirty
  const saveAll = async () => {
    const patch: Partial<SettingsData> = {}
    if (dirty) patch.taxes = t
    if (reta.dirty) patch.reta = reta.draft
    if (home.dirty) patch.home = home.draft
    await save(patch)
    // Recalcula los gastos de la vivienda con el nuevo reparto
    if (home.dirty) {
      let n = 0
      for (const e of expenses) {
        if (!e.meta?.home) continue
        const next = applyHome({ home: home.draft }, e)
        if (next.deductible_pct !== e.deductible_pct || next.meta?.vat_pct !== e.meta?.vat_pct) {
          await db.update('expenses', e.id, { deductible_pct: next.deductible_pct, meta: next.meta })
          n++
        }
      }
      if (n) await qc.invalidateQueries({ queryKey: ['expenses'] })
      toast.success('Cambios guardados', { description: n ? `Recalculados ${n} gastos de la vivienda` : undefined })
    } else toast.success('Cambios guardados')
  }
  return (
    <>
      <Section title="Tu situación" subtitle="Se usa para las retenciones, la previsión de la renta y los avisos">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input
            label="Fecha de alta como autónomo"
            type="date"
            value={t.activity_start ?? ''}
            onChange={(e) => set({ activity_start: e.target.value || null })}
            hint={until ? (today <= until ? `Puedes aplicar el 7 % hasta el ${fmtDate(until)}` : `El 7 % terminó el ${fmtDate(until)}: ahora corresponde el 15 %`) : 'El 7 % se aplica el año de alta y los dos siguientes'}
          />
          <Select
            label="Retención IRPF que te practican clientes españoles"
            value={String(t.irpf_retention)}
            onChange={(e) => set({ irpf_retention: Number(e.target.value) })}
            options={[
              { value: '7', label: '7 % (año de alta y los dos siguientes)' },
              { value: '15', label: '15 % (general)' },
            ]}
          />
          <Select
            label="Comunidad autónoma"
            value={t.region}
            onChange={(e) => set({ region: e.target.value as RegionId })}
            options={REGION_OPTIONS}
            hint="Para el tramo autonómico del IRPF en la previsión de la renta"
          />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Hijos (mínimo familiar)" type="number" min={0} max={10} value={t.descendants} onChange={(e) => set({ descendants: Math.max(0, Number(e.target.value) || 0) })} />
            <Input label="Menores de 3 años" type="number" min={0} max={10} value={t.descendants_under3} onChange={(e) => set({ descendants_under3: Math.max(0, Number(e.target.value) || 0) })} />
          </div>
        </div>
        {t.region === 'custom' && (
          <div className="mt-4 rounded-card border border-border p-3">
            <Input label="Nombre de tu comunidad" value={t.region_note} onChange={(e) => set({ region_note: e.target.value })} placeholder="p. ej. Galicia" wrapClass="max-w-xs mb-3" />
            <p className="mb-2 text-[12px] text-muted">Escala autonómica: hasta qué base liquidable se aplica cada tipo. Deja vacío el «hasta» del último tramo.</p>
            <div className="space-y-2">
              {scaleRows.map(([limit, rate], i) => (
                <div key={i} className="flex items-end gap-2">
                  <div className="w-36">
                    <Input label={i === 0 ? 'Hasta (€)' : undefined} type="number" min={0} value={limit ?? ''} placeholder="sin límite" onChange={(e) => setRow(i, [e.target.value ? Number(e.target.value) : null, rate])} aria-label="Hasta" />
                  </div>
                  <div className="w-28">
                    <Input label={i === 0 ? 'Tipo (%)' : undefined} type="number" min={0} max={40} step={0.01} value={rate} onChange={(e) => setRow(i, [limit, Number(e.target.value) || 0])} aria-label="Tipo" />
                  </div>
                  <Button size="sm" variant="ghost" aria-label="Quitar tramo" onClick={() => set({ region_scale: scaleRows.filter((_, j) => j !== i) })}>
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
              <Button size="sm" variant="ghost" onClick={() => set({ region_scale: [...scaleRows, [null, scaleRows[scaleRows.length - 1]?.[1] ?? 20]] })}>
                <Plus className="size-4" /> Añadir tramo
              </Button>
            </div>
          </div>
        )}
        <p className="mt-3 text-[12px] leading-relaxed text-faint">
          La renta suma dos mitades: la escala estatal (igual en toda España) y la de tu comunidad, que cambia según dónde vivas. Las escalas incluidas son las vigentes en 2025; revísalas cada año.
        </p>
      </Section>

      <Section title="Operaciones con la Unión Europea" subtitle="Compras a proveedores de la UE con IVA 0 % y ventas a clientes de la UE">
        <div className="space-y-3">
          <Checkbox
            checked={t.roi}
            onChange={(v) => set({ roi: v })}
            label="Estoy dado de alta como operador intracomunitario (ROI / VIES)"
            hint="Los proveedores de la UE te facturan sin IVA y tú lo autoliquidas en el 303 (se suma y se resta, sin coste). Se declaran también en el 349."
          />
          <p className="text-[12px] text-faint">Tu NIF-IVA (ES + NIF) se configura en Perfil fiscal y aparece en las facturas a clientes de la UE.</p>
        </div>
      </Section>

      <Section title="Vivienda afecta a la actividad" subtitle="Si trabajas en casa: m² de tu espacio de trabajo respecto al total, por periodos">
        <div className="space-y-2">
          {periods.map((p, i) => {
            const pc = homePcts({ home: { periods: [p] } }, p.from || today, 'supplies')
            return (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <div className="w-40">
                  <Input label={i === 0 ? 'Desde' : undefined} aria-label="Desde" type="date" value={p.from} onChange={(e) => setPeriod(i, { from: e.target.value })} />
                </div>
                <div className="w-28">
                  <Input label={i === 0 ? 'm² de trabajo' : undefined} aria-label="m² de trabajo" type="number" min={0} step={0.5} value={p.work_m2} onChange={(e) => setPeriod(i, { work_m2: Number(e.target.value) || 0 })} />
                </div>
                <div className="w-28">
                  <Input label={i === 0 ? 'm² totales' : undefined} aria-label="m² totales" type="number" min={1} step={0.5} value={p.total_m2} onChange={(e) => setPeriod(i, { total_m2: Number(e.target.value) || 0 })} />
                </div>
                <span className="pb-2 text-[12px] text-muted">{pc ? `Suministros: ${pc.irpf} % IRPF · ${pc.vat} % IVA · alquiler/IBI: ${pc.vat} %` : ''}</span>
                <Button size="sm" variant="ghost" aria-label="Quitar periodo" onClick={() => home.setDraft({ periods: periods.filter((_, j) => j !== i) })}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            )
          })}
          <Button size="sm" variant="ghost" onClick={() => home.setDraft({ periods: [...periods, { from: today, work_m2: periods.at(-1)?.work_m2 ?? 10, total_m2: periods.at(-1)?.total_m2 ?? 90 }] })}>
            <Plus className="size-4" /> Añadir periodo
          </Button>
        </div>
        <p className="mt-3 text-[12px] leading-relaxed text-faint">
          IRPF: los suministros (luz, agua, gas, internet, teléfono) se deducen al 30 % de esa proporción y el alquiler, IBI o comunidad a la proporción completa (art. 30.2.5.ª LIRPF). IVA: se deduce la proporción del espacio afecto (STS 15-7-2025); guarda planos o fotos que lo justifiquen. En cada gasto marca «Gasto de la vivienda» y el % se calcula solo; si cambias estos datos, se recalculan.
        </p>
      </Section>

      <Section title="Cuota de autónomos" subtitle="Para calcular tu tramo, la regularización y la cuota recomendada (en Previsión)">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Input label="Cuota mensual que pagas (€)" type="number" min={0} step={0.01} value={reta.draft.monthly_quota ?? ''} onChange={(e) => setReta({ monthly_quota: e.target.value ? Number(e.target.value) : null })} />
          <Input label="Base de cotización (€/mes)" type="number" min={0} step={0.01} value={reta.draft.base ?? ''} onChange={(e) => setReta({ base: e.target.value ? Number(e.target.value) : null })} hint="Opcional: viene en tu recibo. Si la dejas vacía, se deduce de la cuota" />
          <Input label="Tarifa plana hasta" type="date" value={reta.draft.flat_rate_until ?? ''} onChange={(e) => setReta({ flat_rate_until: e.target.value || null })} hint="Déjalo vacío si no la tienes" />
        </div>
      </Section>

      <Section title="IVA" subtitle="Valor que se aplica por defecto al crear facturas">
        <Select
          label="IVA general"
          value={String(t.vat_default)}
          onChange={(e) => set({ vat_default: Number(e.target.value) })}
          wrapClass="max-w-xs"
          options={[
            { value: '21', label: '21 %' },
            { value: '10', label: '10 %' },
            { value: '0', label: 'Exento (0 %)' },
          ]}
        />
      </Section>

      <Section title="Modelo 130 y reserva por clientes extranjeros" subtitle="Los clientes de EE. UU. y otros países no retienen IRPF: ese impuesto lo adelantas tú cada trimestre.">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input label="Tipo del pago fraccionado (modelo 130)" type="number" min={0} max={50} value={t.model130_rate} onChange={(e) => set({ model130_rate: Number(e.target.value) || 0 })} hint="20 % del rendimiento neto acumulado" />
          <Input
            label="Reserva sugerida en facturas sin retención (%)"
            type="number"
            min={0}
            max={60}
            value={t.foreign_reserve_rate}
            onChange={(e) => set({ foreign_reserve_rate: Number(e.target.value) || 0 })}
            hint="Se muestra en cada factura, en el inicio y en Impuestos"
          />
        </div>
        <p className="mt-3 text-[12px] leading-relaxed text-faint">
          El 20 % es lo que pide el 130. Si además quieres cubrir la diferencia de la renta, en Previsión verás el porcentaje recomendado según tu tipo marginal.
        </p>
      </Section>

      <Section title="Gastos y deducciones (estimación directa simplificada)">
        <div className="space-y-4">
          <Checkbox checked={t.hard_to_justify} onChange={(v) => set({ hard_to_justify: v })} label="Aplicar gastos de difícil justificación" hint="Porcentaje sobre el rendimiento neto positivo, con un máximo anual" />
          {t.hard_to_justify && (
            <div className="grid max-w-md grid-cols-2 gap-3 pl-7">
              <Input label="Porcentaje" type="number" min={0} max={10} value={t.hard_to_justify_rate} onChange={(e) => set({ hard_to_justify_rate: Number(e.target.value) || 0 })} />
              <Input label="Máximo anual (€)" type="number" min={0} value={t.hard_to_justify_cap} onChange={(e) => set({ hard_to_justify_cap: Number(e.target.value) || 0 })} />
            </div>
          )}
          <Checkbox checked={t.art110_deduction} onChange={(v) => set({ art110_deduction: v })} label="Deducción del art. 110.3.c) en el 130" hint="Hasta 100 € por trimestre si tu rendimiento neto del año anterior no superó 12.000 €" />
          <div>
            <div className="text-[13px] font-medium">Reducción del 20 % por inicio de actividad (renta)</div>
            <p className="mb-2 text-[12px] text-faint">Se aplica el primer año con rendimiento positivo y el siguiente (art. 32.3 LIRPF). Marca los años en los que te corresponde.</p>
            <div className="flex flex-wrap gap-4">
              {reductionYears.map((y) => (
                <Checkbox
                  key={y}
                  checked={(t.start_reduction_years ?? []).includes(y)}
                  onChange={(v) => set({ start_reduction_years: v ? [...(t.start_reduction_years ?? []), y].sort() : (t.start_reduction_years ?? []).filter((x) => x !== y) })}
                  label={String(y)}
                />
              ))}
            </div>
          </div>
        </div>
      </Section>
      <SaveBar
        dirty={anyDirty}
        saving={saving || reta.saving}
        onSave={saveAll}
        onReset={() => {
          setDraft(settings.taxes)
          reta.setDraft(settings.reta)
          home.setDraft(settings.home)
        }}
      />
    </>
  )
}

/* ───────────── Apariencia ───────────── */

function AppearanceSection() {
  const { pref } = useTheme()
  const options: { value: ThemePref; label: string; icon: typeof Sun; hint: string }[] = [
    { value: 'light', label: 'Claro', icon: Sun, hint: 'Fondo luminoso' },
    { value: 'dark', label: 'Oscuro', icon: Moon, hint: 'Ideal para el estudio' },
    { value: 'auto', label: 'Automático', icon: Monitor, hint: 'Según tu dispositivo' },
  ]
  return (
    <Section title="Tema" subtitle="Se guarda en este navegador">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Tema">
        {options.map((o) => (
          <button
            key={o.value}
            role="radio"
            aria-checked={pref === o.value}
            onClick={() => setThemePref(o.value)}
            className={cn('flex flex-col items-start gap-2 rounded-card border p-4 text-left transition-colors', pref === o.value ? 'border-accent bg-accent-soft' : 'border-border-soft hover:bg-hover')}
          >
            <o.icon className={cn('size-5', pref === o.value ? 'text-accent' : 'text-muted')} />
            <div>
              <div className="text-[14px] font-medium">{o.label}</div>
              <div className="text-[12px] text-faint">{o.hint}</div>
            </div>
          </button>
        ))}
      </div>
    </Section>
  )
}

/* ───────────── Datos ───────────── */

function MigrationImport() {
  const qc = useQueryClient()
  const { settings } = useSettings()
  const ref = useRef<HTMLInputElement>(null)
  const [loaded, setLoaded] = useState<{ parsed: ParsedMigration; plan: MigrationPlan; name: string } | null>(null)
  const [reading, setReading] = useState(false)
  const [progress, setProgress] = useState<MigrationProgress | null>(null)

  async function pick(file: File) {
    setReading(true)
    try {
      const parsed = parseMigration(new Uint8Array(await file.arrayBuffer()), file.name)
      const plan = await planMigration(parsed, settings)
      setLoaded({ parsed, plan, name: file.name })
    } catch (e) {
      toast.error('No se ha podido leer el paquete', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setReading(false)
      if (ref.current) ref.current.value = ''
    }
  }

  async function go() {
    if (!loaded) return
    setProgress({ step: 'Empezando', done: 0, total: 1 })
    try {
      const r = await runMigration(loaded.parsed, setProgress)
      const n = Object.values(r.inserted).reduce((a, b) => a + (b ?? 0), 0)
      const parts = [`${n} registro${n === 1 ? '' : 's'} nuevo${n === 1 ? '' : 's'}`]
      if (r.replaced) parts.push(`${r.replaced} corregido${r.replaced === 1 ? '' : 's'}`)
      if (r.removed) parts.push(`${r.removed} eliminado${r.removed === 1 ? '' : 's'}`)
      parts.push(`${r.files} archivo${r.files === 1 ? '' : 's'}`)
      const problems = [
        r.failedRows.length ? `${r.failedRows.length} registro${r.failedRows.length === 1 ? '' : 's'} rechazado${r.failedRows.length === 1 ? '' : 's'} (${r.failedRows[0].error})` : '',
        r.failedFiles.length ? `no se han podido subir ${r.failedFiles.length} archivo${r.failedFiles.length === 1 ? '' : 's'}` : '',
      ].filter(Boolean)
      if (r.failedRows.length) console.table(r.failedRows)
      ;(problems.length ? toast.warning : toast.success)(problems.length ? 'Importado con avisos' : 'Datos importados', {
        description: `${parts.join(', ')}.${problems.length ? ` Ojo: ${problems.join('; ')}. Puedes volver a importar el paquete para reintentarlo.` : ''}`,
        duration: problems.length ? 20000 : 10000,
      })
      setLoaded(null)
    } catch (e) {
      console.error(e)
      toast.error('La importación se ha detenido', { description: `${e instanceof Error ? e.message : String(e)}. Puedes volver a importar el mismo paquete: lo ya importado se salta.` })
    } finally {
      setProgress(null)
      await qc.invalidateQueries()
    }
  }

  const plan = loaded?.plan
  const nothing = plan && plan.tables.every((t) => t.fresh === 0 && t.replaced === 0 && t.removed === 0) && plan.files.fresh === 0 && plan.settings.length === 0
  return (
    <Section title="Importar datos de otro programa" subtitle="Paquete .zip preparado con tu contabilidad anterior (Holded, gestoría…) y sus PDF. Se añade a lo que ya tienes; si lo importas dos veces, no se duplica nada.">
      <input ref={ref} type="file" accept=".zip,application/zip,.json,application/json" className="hidden" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
      <Button icon={<Upload className="size-4" />} onClick={() => ref.current?.click()} loading={reading}>
        Importar paquete
      </Button>
      <Modal
        open={!!loaded}
        onOpenChange={(o) => !o && !progress && setLoaded(null)}
        title={loaded?.parsed.pkg.title ?? 'Importar paquete'}
        description={loaded?.name}
        size="md"
        footer={
          <>
            <Button onClick={() => setLoaded(null)} disabled={!!progress}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={go} loading={!!progress} disabled={!!nothing}>
              {nothing ? 'Ya está importado' : 'Importar'}
            </Button>
          </>
        }
      >
        {plan && (
          <div className="space-y-4 text-[13px]">
            {!!loaded?.parsed.pkg.summary?.length && (
              <ul className="list-disc space-y-1 pl-5 text-muted">
                {loaded.parsed.pkg.summary.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            )}
            <table className="w-full">
              <tbody>
                {plan.tables.map((t) => (
                  <tr key={t.table} className="border-b border-border-soft last:border-0">
                    <td className="py-1.5">{MIGRATION_TABLE_LABEL[t.table]}</td>
                    <td className="py-1.5 text-right tabular">
                      <strong>{t.fresh}</strong> nuevos
                      {t.replaced > 0 && (
                        <>
                          {' · '}
                          <strong className="text-accent">{t.replaced}</strong> se corrigen
                        </>
                      )}
                      {t.removed > 0 && (
                        <>
                          {' · '}
                          <strong className="text-danger">{t.removed}</strong> se quitan
                        </>
                      )}
                      {t.total - t.fresh - t.replaced > 0 && <span className="text-faint"> · {t.total - t.fresh - t.replaced} ya estaban</span>}
                    </td>
                  </tr>
                ))}
                {plan.files.total > 0 && (
                  <tr>
                    <td className="py-1.5">Archivos PDF</td>
                    <td className="py-1.5 text-right tabular">
                      <strong>{plan.files.fresh}</strong> nuevos
                      {plan.files.total - plan.files.fresh - plan.files.missing > 0 && <span className="text-faint"> · {plan.files.total - plan.files.fresh - plan.files.missing} ya estaban</span>}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {plan.settings.length > 0 && (
              <div>
                <div className="mb-1 text-[12px] font-medium text-muted">Ajustes que se actualizan</div>
                <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-faint">
                  {plan.settings.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </div>
            )}
            {progress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[12px] text-muted">
                  <span>{progress.step}…</span>
                  <span className="tabular">
                    {progress.done}/{progress.total}
                  </span>
                </div>
                <Progress value={progress.total ? progress.done / progress.total : 0} />
              </div>
            )}
          </div>
        )}
      </Modal>
    </Section>
  )
}

function DataSection() {
  const { mode, email, signOut } = useAuth()
  const qc = useQueryClient()
  const confirm = useConfirm()
  const [busy, setBusy] = useState<string | null>(null)
  const { rows: projects } = useRows('projects')
  const { rows: docs } = useRows('sales_docs')
  const importRef = useRef<HTMLInputElement>(null)
  const hasData = projects.length > 0 || docs.length > 0
  const [wipeText, setWipeText] = useState('')

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    try {
      await fn()
    } catch (e) {
      console.error(e)
      toast.error('Algo ha fallado', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
      await qc.invalidateQueries()
    }
  }

  const exportJson = () =>
    run('export', async () => {
      const tables: Record<string, unknown[]> = {}
      for (const t of ALL_TABLES) tables[t] = await db.list(t)
      // La clave de Gemini no sale en las copias de seguridad
      tables.settings = (tables.settings as { data?: { ai?: object } }[]).map((r) =>
        r.data?.ai ? { ...r, data: { ...r.data, ai: { ...r.data.ai, api_key: '' } } } : r,
      )
      const blob = new Blob([JSON.stringify({ app: 'scorentia', version: 1, exported_at: new Date().toISOString(), tables }, null, 2)], { type: 'application/json' })
      downloadBlob(blob, `scorentia-copia-${todayISO()}.json`)
      toast.success('Copia descargada', { description: 'Incluye todos tus datos (no los archivos de audio ni PDF).' })
    })

  const importJson = (file: File) =>
    run('import', async () => {
      const data = JSON.parse(await file.text())
      if (data?.app !== 'scorentia' || !data.tables) throw new Error('El archivo no es una copia de scorentia.')
      const ok = await confirm({ title: '¿Restaurar esta copia?', description: `Se borrarán tus datos actuales y se sustituirán por los de la copia del ${new Date(data.exported_at).toLocaleDateString('es-ES')}.`, confirmLabel: 'Restaurar', danger: true })
      if (!ok) return
      await db.wipe()
      for (const t of IMPORT_ORDER) {
        const rows = (data.tables[t] ?? []) as Record<string, unknown>[]
        const clean = rows.map(({ user_id: _u, created_at: _c, updated_at: _up, ...r }) => {
          void _u
          void _c
          void _up
          return r
        })
        for (let i = 0; i < clean.length; i += 200) await db.insertMany(t, clean.slice(i, i + 200) as never[])
      }
      toast.success('Copia restaurada')
    })

  const loadDemo = () =>
    run('demo', async () => {
      if (hasData && !(await confirm({ title: '¿Añadir datos de ejemplo?', description: 'Se añadirán a tus datos actuales (clientes, proyectos, facturas y gastos ficticios).', confirmLabel: 'Añadir' }))) return
      const { loadDemoData } = await import('@/lib/demo')
      await loadDemoData()
      toast.success('Datos de ejemplo cargados', { description: 'Explora el inicio, los proyectos y los impuestos.' })
    })

  const wipe = () =>
    run('wipe', async () => {
      const ok = await confirm({ title: '¿Borrar todos los datos?', description: 'Se eliminarán proyectos, contactos, facturas, gastos y movimientos. Esta acción no se puede deshacer.', confirmLabel: 'Borrar todo', danger: true })
      if (!ok) return
      const files = await db.list('files')
      if (files.length) await db.storage.remove(files.map((f) => f.path)).catch(() => undefined)
      await db.wipe()
      await db.insert('settings', { data: DEFAULT_SETTINGS })
      const seed = defaultWorkflowSeed(uid)
      await db.insertMany('stages', seed.stages)
      await db.insertMany('workflows', seed.workflows)
      await db.insertMany('workflow_statuses', seed.statuses)
      setWipeText('')
      toast.success('Datos borrados')
    })

  const counts = useMemo(() => ({ projects: projects.length, docs: docs.length }), [projects, docs])

  return (
    <>
      <Section title="Cuenta">
        {mode === 'supabase' ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-[13px]">
              <div className="text-muted">Sesión iniciada como</div>
              <div className="font-medium">{email}</div>
              <div className="mt-1 text-[12px] text-faint">Datos guardados en tu proyecto de Supabase, con acceso solo para tu usuario.</div>
            </div>
            <Button icon={<LogOut className="size-4" />} onClick={signOut}>
              Cerrar sesión
            </Button>
          </div>
        ) : (
          <div className="rounded-control bg-warning-soft px-3 py-2.5 text-[12px] leading-relaxed text-text">
            <strong>Modo local.</strong> Los datos se guardan solo en este navegador. Para usar scorentia. en varios dispositivos y no perder nada, conecta Supabase (ver README) y restaura aquí una copia.
          </div>
        )}
      </Section>

      <Section title="Copias de seguridad" subtitle="Descarga todos tus datos en un archivo JSON. Hazlo de vez en cuando.">
        <div className="flex flex-wrap gap-2">
          <Button icon={<Database className="size-4" />} onClick={exportJson} loading={busy === 'export'}>
            Descargar copia
          </Button>
          <input ref={importRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
          <Button icon={<Upload className="size-4" />} onClick={() => importRef.current?.click()} loading={busy === 'import'}>
            Restaurar copia
          </Button>
        </div>
      </Section>

      <MigrationImport />

      <Section title="Datos de ejemplo" subtitle="Clientes, proyectos con cues, facturas a EE. UU., UE y España, royalties y gastos ficticios para probar la app.">
        <Button onClick={loadDemo} loading={busy === 'demo'}>
          Cargar datos de ejemplo
        </Button>
        {hasData && (
          <span className="ml-3 text-[12px] text-faint">
            Ya tienes {counts.projects} proyectos y {counts.docs} documentos: se añadirían a los tuyos.
          </span>
        )}
      </Section>

      <Section title="Zona peligrosa">
        <div className="flex flex-wrap items-end gap-3">
          <Input label='Escribe «BORRAR» para confirmar' value={wipeText} onChange={(e) => setWipeText(e.target.value)} wrapClass="w-60" />
          <Button variant="danger" icon={<Trash2 className="size-4" />} disabled={wipeText !== 'BORRAR'} onClick={wipe} loading={busy === 'wipe'}>
            Borrar todos los datos
          </Button>
        </div>
      </Section>

      <p className="text-[12px] text-faint">
        scorentia. v1.0 · {mode === 'supabase' ? 'Supabase' : 'Local (IndexedDB)'}
      </p>
    </>
  )
}
