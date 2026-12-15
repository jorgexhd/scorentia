import { Link, useNavigate } from 'react-router'
import { Mail, PenSquare } from 'lucide-react'
import { useGmailReady, useThreadList } from '@/hooks/useGmail'
import { parseAddressList } from '@/lib/gmail/mime'
import type { Contact } from '@/lib/types'
import { Button, Card, CardHeader, Skeleton } from '@/components/ui'
import { useCompose } from './Compose'
import { ThreadRow } from './parts'

/** Búsqueda de Gmail con todo lo que has hablado con un contacto. */
export function contactQuery(c: Contact) {
  const emails = parseAddressList(c.email ?? '').map((a) => a.email)
  return emails.length ? `{${emails.flatMap((e) => [`from:${e}`, `to:${e}`, `cc:${e}`]).join(' ')}}` : ''
}

/** Últimos correos con el contacto, en su ficha. */
export function ContactMail({ c }: { c: Contact }) {
  const { ready, status } = useGmailReady()
  const nav = useNavigate()
  const compose = useCompose()
  const q = contactQuery(c)
  const list = useThreadList({ label: null, q, enabled: ready && !!q, max: 6 })
  if (!q || !status?.configured) return null
  const threads = (list.data?.pages[0]?.threads ?? []).filter((t) => !t.labelIds.includes('TRASH') && !t.labelIds.includes('SPAM'))

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Correos"
        subtitle={ready ? 'Lo último que os habéis escrito' : undefined}
        action={
          ready && (
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" icon={<PenSquare className="size-4" />} onClick={() => compose({ to: parseAddressList(c.email).slice(0, 1).map((a) => ({ name: a.name || c.contact_person || c.name, email: a.email })) })}>
                Escribir
              </Button>
              <Button size="sm" variant="ghost" onClick={() => nav(`/correo?q=${encodeURIComponent(q)}`)}>
                Ver todos
              </Button>
            </div>
          )
        }
      />
      {!ready ? (
        <div className="flex items-center gap-3 px-4 pb-4 text-[13px] text-muted">
          <Mail className="size-4 text-faint" />
          <span>
            <Link to="/correo" className="font-medium text-accent hover:underline">
              Conecta tu Gmail
            </Link>{' '}
            para ver aquí los correos con {c.name}.
          </span>
        </div>
      ) : list.isLoading ? (
        <div className="space-y-2 px-4 pb-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : list.isError ? (
        <p className="px-4 pb-4 text-[13px] text-muted">{list.error instanceof Error ? list.error.message : 'No se ha podido cargar el correo.'}</p>
      ) : threads.length ? (
        <div className="border-t border-border-soft">
          {threads.map((t) => (
            <ThreadRow key={t.id} t={t} me={status?.email} compact onOpen={() => nav(`/correo?q=${encodeURIComponent(q)}&t=${t.id}`)} />
          ))}
        </div>
      ) : (
        <p className="px-4 pb-4 text-[13px] text-faint">No hay correos con {c.email}.</p>
      )}
    </Card>
  )
}
