import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import {
  AlertTriangle,
  Banknote,
  BookOpen,
  BriefcaseBusiness,
  Sparkles,
  TrendingUp,
  Calendar,
  ChevronDown,
  Contact,
  FileSignature,
  FileText,
  FolderOpen,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu as MenuIcon,
  Monitor,
  Moon,
  Plus,
  Receipt,
  Scale,
  Search,
  Settings,
  Sun,
  Wallet,
  X,
} from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useGmailReady, useInboxUnread } from '@/hooks/useGmail'
import { useDataUpgrades, useSchemaOutdated } from '@/hooks/useUpgrades'
import { useTheme, type ThemePref } from '@/hooks/useTheme'
import { cn } from '@/lib/format'
import { Button, Kbd } from '@/components/ui'
import { Menu } from '@/components/ui/overlay'
import { Logo } from './Logo'
import { CommandPalette } from './CommandPalette'

const NAV: { group: string; items: { to: string; label: string; icon: ReactNode; end?: boolean }[] }[] = [
  {
    group: 'General',
    items: [
      { to: '/', label: 'Dashboard', icon: <LayoutDashboard />, end: true },
      { to: '/proyectos', label: 'Proyectos', icon: <FolderKanban /> },
      { to: '/calendario', label: 'Calendario', icon: <Calendar /> },
      { to: '/correo', label: 'Correo', icon: <Mail /> },
    ],
  },
  {
    group: 'Finanzas',
    items: [
      { to: '/facturas', label: 'Ingresos y facturas', icon: <Banknote /> },
      { to: '/presupuestos', label: 'Presupuestos', icon: <FileSignature /> },
      { to: '/gastos', label: 'Gastos', icon: <Receipt /> },
      { to: '/tesoreria', label: 'Tesorería', icon: <Wallet /> },
    ],
  },
  {
    group: 'Fiscalidad',
    items: [
      { to: '/prevision', label: 'Previsión', icon: <TrendingUp /> },
      { to: '/impuestos', label: 'Impuestos', icon: <Landmark /> },
      { to: '/nominas', label: 'Nóminas', icon: <BriefcaseBusiness /> },
      { to: '/asesor', label: 'Asesor IA', icon: <Sparkles /> },
      { to: '/contabilidad', label: 'Contabilidad', icon: <Scale /> },
    ],
  },
  {
    group: 'Gestión',
    items: [
      { to: '/contactos', label: 'Contactos', icon: <Contact /> },
      { to: '/archivos', label: 'Archivos', icon: <FolderOpen /> },
    ],
  },
]

function NavItem({ to, label, icon, end, onClick, badge }: { to: string; label: string; icon: ReactNode; end?: boolean; onClick?: () => void; badge?: number }) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      className={({ isActive }) =>
        cn(
          'group relative flex items-center gap-2.5 h-8 px-2.5 rounded-[10px] text-[13px] transition-colors duration-150 [&_svg]:size-4 [&_svg]:shrink-0',
          isActive ? 'bg-raised text-text font-semibold' : 'text-muted hover:text-text hover:bg-hover',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute -left-3 top-1.5 bottom-1.5 w-[3px] rounded-r bg-accent" />}
          <span className={cn(isActive ? 'text-accent' : 'text-faint group-hover:text-muted')}>{icon}</span>
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {!!badge && <span className="rounded-full bg-accent px-1.5 text-[11px] font-semibold leading-[18px] text-white tabular" aria-label={`${badge} sin leer`}>{badge > 99 ? '99+' : badge}</span>}
        </>
      )}
    </NavLink>
  )
}

const THEME_OPTS: { value: ThemePref; label: string; icon: ReactNode }[] = [
  { value: 'light', label: 'Claro', icon: <Sun /> },
  { value: 'dark', label: 'Oscuro', icon: <Moon /> },
  { value: 'auto', label: 'Automático', icon: <Monitor /> },
]

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { pref, setPref } = useTheme()
  const { mode, email, signOut } = useAuth()
  const gmail = useGmailReady()
  const unread = useInboxUnread(gmail.ready)
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center px-4 shrink-0">
        <NavLink to="/" onClick={onNavigate} aria-label="scorentia. — inicio">
          <Logo />
        </NavLink>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pt-2 pb-4 space-y-5" aria-label="Navegación principal">
        {NAV.map((g) => (
          <div key={g.group}>
            <div className="eyebrow px-2.5 mb-1.5">{g.group}</div>
            <div className="space-y-0.5">
              {g.items.map((it) => (
                <NavItem key={it.to} {...it} onClick={onNavigate} badge={it.to === '/correo' ? unread.data : undefined} />
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t border-border-soft p-3 space-y-1 shrink-0">
        <NavItem to="/ajustes" label="Ajustes" icon={<Settings />} onClick={onNavigate} />
        <div className="flex items-center gap-1 px-1 pt-1">
          <div className="inline-flex rounded-md bg-raised p-0.5" role="radiogroup" aria-label="Tema">
            {THEME_OPTS.map((o) => (
              <button
                key={o.value}
                role="radio"
                aria-checked={pref === o.value}
                title={o.label}
                aria-label={o.label}
                onClick={() => setPref(o.value)}
                className={cn('flex h-6 w-7 items-center justify-center rounded [&_svg]:size-3.5 transition-colors', pref === o.value ? 'bg-panel text-text shadow-sm' : 'text-faint hover:text-text')}
              >
                {o.icon}
              </button>
            ))}
          </div>
          <div className="flex-1" />
          {mode === 'supabase' && (
            <Button variant="ghost" size="icon-sm" title={`Cerrar sesión (${email})`} aria-label="Cerrar sesión" onClick={signOut}>
              <LogOut className="size-3.5" />
            </Button>
          )}
        </div>
        {mode === 'local' && (
          <p className="px-2 pt-1 text-[11px] leading-snug text-faint">
            Modo local · los datos se guardan solo en este navegador.
          </p>
        )}
      </div>
    </div>
  )
}

export function QuickAdd({ compact }: { compact?: boolean }) {
  const nav = useNavigate()
  return (
    <Menu
      trigger={
        <Button variant="primary" size={compact ? 'icon' : 'md'} icon={<Plus className="size-4" />} aria-label="Nuevo">
          {!compact && (
            <>
              Nuevo <ChevronDown className="size-3.5 -mr-1 opacity-70" />
            </>
          )}
        </Button>
      }
      items={[
        { label: 'Proyecto', icon: <FolderKanban />, onSelect: () => nav('/proyectos?nuevo=1') },
        { label: 'Factura', icon: <FileText />, onSelect: () => nav('/ventas/nuevo?tipo=invoice') },
        { label: 'Presupuesto', icon: <FileSignature />, onSelect: () => nav('/ventas/nuevo?tipo=quote') },
        { label: 'Gasto', icon: <Receipt />, onSelect: () => nav('/gastos?nuevo=1') },
        { separator: true, label: '' },
        { label: 'Contacto', icon: <Contact />, onSelect: () => nav('/contactos?nuevo=1') },
        { label: 'Movimiento de tesorería', icon: <BookOpen />, onSelect: () => nav('/tesoreria?nuevo=1') },
      ]}
    />
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const loc = useLocation()
  useDataUpgrades()
  const outdated = useSchemaOutdated()

  useEffect(() => setMobileOpen(false), [loc.pathname])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="min-h-dvh bg-canvas">
      {/* Sidebar escritorio */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[var(--sidebar)] border-r border-border-soft bg-panel lg:block">
        <Sidebar />
      </aside>
      {/* Sidebar móvil */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-[var(--overlay)] anim-fade" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[min(280px,85vw)] bg-panel border-r border-border anim-slide" style={{ animationName: 'none' }}>
            <button className="absolute right-3 top-4 text-muted" onClick={() => setMobileOpen(false)} aria-label="Cerrar menú">
              <X className="size-5" />
            </button>
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-[var(--sidebar)]">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border-soft bg-canvas/85 px-4 backdrop-blur-md md:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Abrir menú">
            <MenuIcon className="size-5" />
          </Button>
          <span className="lg:hidden">
            <Logo compact />
          </span>
          <button
            onClick={() => setPaletteOpen(true)}
            className="flex h-9 min-w-0 flex-1 max-w-md items-center gap-2 rounded-btn border border-border-soft bg-panel px-3 text-faint transition-colors hover:border-border hover:text-muted"
          >
            <Search className="size-4" />
            <span className="min-w-0 flex-1 truncate text-left text-[13px]"><span className="sm:hidden">Buscar…</span><span className="hidden sm:inline">Buscar proyectos, cues, facturas, contactos…</span></span>
            <span className="hidden sm:flex gap-1">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>
          <div className="hidden flex-1 sm:block" />
          <span className="hidden sm:block">
            <QuickAdd />
          </span>
          <span className="sm:hidden">
            <QuickAdd compact />
          </span>
        </header>
        <main className="w-full min-w-0 px-4 py-6 md:px-8 md:py-8">
          {outdated && (
            <div className="mb-5 flex gap-3 rounded-tile bg-warning-soft px-4 py-3 text-[13px] text-warning" role="status">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                <b className="font-semibold">Falta un paso en Supabase.</b> Para guardar contratos, placements, enlaces de escucha y formularios 1042-S, abre Supabase → SQL Editor, pega el archivo <code className="mono">supabase/schema.sql</code> actual y pulsa Run. No borra nada.
              </span>
            </div>
          )}
          {children}
        </main>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  )
}
