import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import { QueryCache, QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { Toaster, toast } from 'sonner'
import { AuthProvider, useAuth } from '@/hooks/useAuth'
import { useTheme } from '@/hooks/useTheme'
import { AppShell } from '@/components/layout/AppShell'
import { ConfirmProvider } from '@/components/ui/overlay'
import { PageSkeleton } from '@/components/ui'
import { ComposeProvider } from '@/components/mail/Compose'
import { PulseMark } from '@/components/layout/Logo'
import { db, uid } from '@/lib/db'
import { DEFAULT_SETTINGS, defaultWorkflowSeed } from '@/lib/defaults'
import Login from '@/pages/Login'
import { generateRecurring } from '@/lib/recurring'

const Dashboard = lazy(() => import('@/pages/Dashboard'))
const Projects = lazy(() => import('@/pages/Projects'))
const ProjectDetail = lazy(() => import('@/pages/ProjectDetail'))
const CalendarPage = lazy(() => import('@/pages/Calendar'))
const SalesList = lazy(() => import('@/pages/SalesList'))
const SalesEditor = lazy(() => import('@/pages/SalesEditor'))
const Income = lazy(() => import('@/pages/Income'))
const Expenses = lazy(() => import('@/pages/Expenses'))
const Treasury = lazy(() => import('@/pages/Treasury'))
const Taxes = lazy(() => import('@/pages/Taxes'))
const Accounting = lazy(() => import('@/pages/Accounting'))
const Contacts = lazy(() => import('@/pages/Contacts'))
const ContactDetail = lazy(() => import('@/pages/ContactDetail'))
const Files = lazy(() => import('@/pages/Files'))
const SettingsPage = lazy(() => import('@/pages/Settings'))
const Forecast = lazy(() => import('@/pages/Forecast'))
const Payrolls = lazy(() => import('@/pages/Payrolls'))
const Advisor = lazy(() => import('@/pages/Advisor'))
const MailPage = lazy(() => import('@/pages/Mail'))

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
  // Un único aviso aunque fallen varias tablas a la vez (p. ej. base de datos sin actualizar).
  queryCache: new QueryCache({
    // Las consultas de Gmail muestran su propio aviso dentro de la pantalla de correo.
    onError: (e, query) =>
      !query.meta?.silent &&
      toast.error('No se han podido cargar los datos', {
        id: 'load-error',
        description: e instanceof Error ? e.message : String(e),
        duration: 12000,
      }),
  }),
})

/** La antigua página de royalties vive ahora dentro de Ingresos. */
function LegacyIncome() {
  const { search } = useLocation()
  return <Navigate to={`/facturas${search}`} replace />
}

function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas">
      <PulseMark className="size-10" animated />
    </div>
  )
}

/** Crea los ajustes y las plantillas de flujo iniciales la primera vez. */
function Bootstrap({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const qc = useQueryClient()
  const once = useRef(false)
  useEffect(() => {
    if (once.current) return
    once.current = true
    ;(async () => {
      try {
        const [settings, stages] = await Promise.all([db.list('settings'), db.list('stages')])
        if (!settings.length) await db.insert('settings', { data: DEFAULT_SETTINGS })
        if (!stages.length) {
          const seed = defaultWorkflowSeed(uid)
          await db.insertMany('stages', seed.stages)
          await db.insertMany('workflows', seed.workflows)
          await db.insertMany('workflow_statuses', seed.statuses)
        }
        await generateRecurring()
        await qc.invalidateQueries()
      } catch (e) {
        console.error(e)
      } finally {
        setReady(true)
      }
    })()
  }, [qc])
  return ready ? <>{children}</> : <Splash />
}

function Gate() {
  const { ready, session, mode } = useAuth()
  useTheme()
  if (!ready) return <Splash />
  if (mode === 'supabase' && !session) return <Login />
  return (
    <Bootstrap>
      <ComposeProvider>
      <AppShell>
        <Suspense fallback={<PageSkeleton />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/proyectos" element={<Projects />} />
            <Route path="/proyectos/:id" element={<ProjectDetail />} />
            <Route path="/calendario" element={<CalendarPage />} />
            <Route path="/correo" element={<MailPage />} />
            <Route path="/facturas" element={<Income />} />
            <Route path="/presupuestos" element={<SalesList kind="quotes" />} />
            <Route path="/ventas/:id" element={<SalesEditor />} />
            <Route path="/ingresos" element={<LegacyIncome />} />
            <Route path="/gastos" element={<Expenses />} />
            <Route path="/tesoreria" element={<Treasury />} />
            <Route path="/impuestos" element={<Taxes />} />
            <Route path="/prevision" element={<Forecast />} />
            <Route path="/nominas" element={<Payrolls />} />
            <Route path="/asesor" element={<Advisor />} />
            <Route path="/contabilidad" element={<Accounting />} />
            <Route path="/contactos" element={<Contacts />} />
            <Route path="/contactos/:id" element={<ContactDetail />} />
            <Route path="/archivos" element={<Files />} />
            <Route path="/ajustes" element={<SettingsPage />} />
            <Route path="*" element={<Dashboard />} />
          </Routes>
        </Suspense>
      </AppShell>
      </ComposeProvider>
    </Bootstrap>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ConfirmProvider>
          <BrowserRouter>
            <Gate />
          </BrowserRouter>
          <Toaster
            position="bottom-right"
            toastOptions={{
              style: { background: 'var(--panel)', color: 'var(--text)', border: '1px solid var(--border)', fontFamily: 'var(--font-ui)' },
            }}
          />
        </ConfirmProvider>
      </AuthProvider>
    </QueryClientProvider>
  )
}
