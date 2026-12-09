import { useState, type FormEvent } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { Button, Input } from '@/components/ui'
import { PulseMark, Wordmark } from '@/components/layout/Logo'

export default function Login() {
  const { signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await signIn(email, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se ha podido iniciar sesión')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center bg-canvas px-4 overflow-hidden">
      <Waveform />
      <div className="relative w-full max-w-sm">
        <div className="mb-10 text-center">
          <div className="mx-auto mb-6 flex size-12 items-center justify-center rounded-xl border border-border-soft bg-panel">
            <PulseMark className="size-7" />
          </div>
          <Wordmark className="text-[44px]" />
          <div className="mx-auto mt-3 h-[3px] w-12 rounded-full bg-accent" />
          <p className="mt-5 text-muted">El negocio detrás de la música.</p>
        </div>
        <form onSubmit={submit} className="card p-6 space-y-4">
          <Input label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          <Input label="Contraseña" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
          <Button type="submit" variant="primary" className="w-full justify-center" loading={loading}>
            Entrar
          </Button>
        </form>
      </div>
    </div>
  )
}

function Waveform() {
  const bars = Array.from({ length: 72 }, (_, i) => {
    const x = i / 71
    const env = Math.exp(-Math.pow((x - 0.45) * 3.2, 2))
    const h = 6 + env * 70 * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.7)))
    return { h, gold: x > 0.36 && x < 0.56 }
  })
  return (
    <svg className="pointer-events-none absolute bottom-[8vh] left-0 right-0 mx-auto h-40 w-[min(1100px,100%)] opacity-50" viewBox="0 0 720 160" preserveAspectRatio="none" aria-hidden>
      {bars.map((b, i) => (
        <line key={i} x1={i * 10 + 5} x2={i * 10 + 5} y1={80 - b.h / 2} y2={80 + b.h / 2} strokeWidth="1.6" strokeLinecap="round" className={b.gold ? 'stroke-accent' : 'stroke-border'} />
      ))}
    </svg>
  )
}
