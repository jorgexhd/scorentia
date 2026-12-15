import { useState } from 'react'
import { Check, Copy, ExternalLink, Mail, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useGmailConnect } from '@/hooks/useGmail'
import type { GmailStatus } from '@/lib/gmail/api'
import { Button, IconTile } from '@/components/ui'

function CopyLine({ value }: { value: string }) {
  const [ok, setOk] = useState(false)
  return (
    <span className="mt-1 flex items-center gap-2 rounded-md border border-border-soft bg-raised py-1 pl-2.5 pr-1">
      <code className="mono min-w-0 flex-1 truncate text-[12px]">{value}</code>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Copiar"
        onClick={() =>
          navigator.clipboard.writeText(value).then(
            () => {
              setOk(true)
              setTimeout(() => setOk(false), 1500)
            },
            () => toast.error('No se ha podido copiar'),
          )
        }
      >
        {ok ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </Button>
    </span>
  )
}

const A = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-accent hover:underline">
    {children}
    <ExternalLink className="size-3" />
  </a>
)

/** Pasos para crear el acceso de Google (una sola vez, gratis). */
export function GmailSetupSteps() {
  const redirect = `${window.location.origin}/api/google`
  return (
    <ol className="space-y-3 text-[13px] leading-relaxed text-muted [counter-reset:step]">
      {[
        <>
          Entra en <A href="https://console.cloud.google.com/projectcreate">Google Cloud</A> con tu cuenta de Gmail y crea un proyecto (por ejemplo, «scorentia»). Es gratis.
        </>,
        <>
          Activa la <A href="https://console.cloud.google.com/apis/library/gmail.googleapis.com">API de Gmail</A> en ese proyecto (botón «Habilitar»).
        </>,
        <>
          Abre <A href="https://console.cloud.google.com/auth/overview">Google Auth Platform</A> → «Empezar»: nombre «scorentia.», tu correo de asistencia y público <b className="text-text">Externo</b>. Después, en «Público», añade tu Gmail como <b className="text-text">usuario de prueba</b>.
        </>,
        <>
          En <A href="https://console.cloud.google.com/auth/clients">Clientes</A> → «Crear cliente» → tipo <b className="text-text">Aplicación web</b>. En «URIs de redirección autorizados» pega esta dirección:
          <CopyLine value={redirect} />
        </>,
        <>
          Copia el <b className="text-text">ID de cliente</b> y el <b className="text-text">secreto</b>. En Vercel → tu proyecto → Settings → Environment Variables, añade <code className="mono text-[12px] text-text">GOOGLE_CLIENT_ID</code> y <code className="mono text-[12px] text-text">GOOGLE_CLIENT_SECRET</code>, y vuelve a desplegar (Deployments → Redeploy).
        </>,
        <>
          Vuelve aquí y pulsa «Conectar Gmail». Google avisará de que la app no está verificada: es la tuya, así que pulsa «Continuar» y deja marcada la casilla de Gmail.
        </>,
      ].map((step, i) => (
        <li key={i} className="flex gap-3">
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-raised text-[11px] font-semibold text-text">{i + 1}</span>
          <span className="min-w-0 flex-1">{step}</span>
        </li>
      ))}
    </ol>
  )
}

/** Lo que hace falta para empezar: configurar en Vercel, o conectar la cuenta. */
export function GmailConnectPanel({ status, compact }: { status: GmailStatus | undefined; compact?: boolean }) {
  const { connect } = useGmailConnect()
  const [busy, setBusy] = useState(false)
  if (!status) return <p className="text-[13px] text-muted">No se ha podido comprobar la conexión con Gmail. Recarga la página para volver a intentarlo.</p>

  if (!status.server)
    return (
      <div className="flex gap-3">
        <IconTile icon={<Mail />} tone="info" />
        <p className="text-[13px] leading-relaxed text-muted">El correo funciona en la versión publicada de la app (Vercel), porque necesita su pequeño servidor para guardar el permiso de Google de forma segura. Ábrela desde allí.</p>
      </div>
    )

  if (!status.configured)
    return (
      <div className="space-y-4">
        <div className="flex gap-3">
          <IconTile icon={<Mail />} tone="info" />
          <div className="min-w-0">
            <p className="font-semibold">Conecta tu Gmail una sola vez</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted">Google pide que cada app tenga su propio acceso. Son unos 10 minutos y no cuesta nada; después solo tendrás que pulsar «Conectar».</p>
          </div>
        </div>
        <GmailSetupSteps />
      </div>
    )

  return (
    <div className={compact ? 'space-y-3' : 'flex flex-col items-center gap-4 py-6 text-center'}>
      {!compact && <IconTile icon={<Mail />} tone="accent" size="lg" />}
      <div>
        <p className="font-semibold">{status.email ? `Vuelve a conectar ${status.email}` : 'Conecta tu cuenta de Gmail'}</p>
        <p className="mt-1 max-w-md text-[13px] leading-relaxed text-muted">
          Verás tu bandeja, podrás contestar y enviar facturas con el PDF adjunto sin salir de la app. Si Google avisa de que la app no está verificada, pulsa «Continuar»: es la tuya.
        </p>
      </div>
      <Button
        variant="primary"
        icon={<Mail className="size-4" />}
        loading={busy}
        onClick={async () => {
          setBusy(true)
          await connect(status.email)
          setBusy(false)
        }}
      >
        Conectar Gmail
      </Button>
      <p className="inline-flex items-center gap-1.5 text-[12px] text-faint">
        <ShieldCheck className="size-3.5" /> El permiso se guarda cifrado y solo lo usa tu app. Puedes quitarlo cuando quieras desde tu cuenta de Google.
      </p>
    </div>
  )
}
