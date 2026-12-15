import { useEffect, useMemo, useRef, useState } from 'react'
import { getAttachment } from '@/lib/gmail/api'
import { cleanEmailHtml, frameDocument, textToHtml, type ParsedMessage } from '@/lib/gmail/mime'
import { cn } from '@/lib/format'

/**
 * Cuerpo de un correo en un iframe aislado: sin scripts ni formularios (sandbox sin allow-scripts),
 * los enlaces abren en otra pestaña y la altura se ajusta al contenido.
 */
export function MailFrame({ msg, className, bare }: { msg: ParsedMessage; className?: string; /** Sin borde, como el cuerpo de un correo en Gmail. */ bare?: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(120)
  const [cids, setCids] = useState<Record<string, string>>({})
  const [showQuoted, setShowQuoted] = useState(false)

  // Imágenes en línea (cid:) → data URI
  useEffect(() => {
    if (!msg.html) return
    const inline = msg.attachments.filter((a) => a.contentId && msg.html!.includes(`cid:${a.contentId}`))
    if (!inline.length) return
    let alive = true
    Promise.all(
      inline.map(async (a) => {
        const data = a.data ?? (a.attachmentId ? await getAttachment(msg.id, a.attachmentId).catch(() => '') : '')
        return [a.contentId!, data ? `data:${a.mimeType};base64,${data.replace(/-/g, '+').replace(/_/g, '/')}` : ''] as const
      }),
    ).then((pairs) => alive && setCids(Object.fromEntries(pairs.filter(([, v]) => v))))
    return () => {
      alive = false
    }
  }, [msg])

  const { doc, hasQuote } = useMemo(() => {
    const body = msg.html ? cleanEmailHtml(msg.html, cids) : `<div style="white-space:normal">${textToHtml(msg.text ?? '')}</div>`
    const hasQuote = /class="[^"]*gmail_quote|type="cite"|id="divRplyFwdMsg"|id="appendonsend"/i.test(body)
    const hide = hasQuote && !showQuoted ? '<style>.gmail_quote,blockquote[type=cite],#divRplyFwdMsg,#divRplyFwdMsg~*,#appendonsend~*{display:none!important}</style>' : ''
    return { doc: frameDocument(hide + body), hasQuote }
  }, [msg, cids, showQuoted])

  useEffect(() => {
    const f = ref.current
    if (!f) return
    let ro: ResizeObserver | null = null
    const timers: number[] = []
    const measure = () => {
      const d = f.contentDocument
      if (!d?.documentElement) return
      setHeight(Math.min(Math.max(d.documentElement.scrollHeight, d.body?.scrollHeight ?? 0, 40), 20000))
    }
    const onLoad = () => {
      measure()
      const d = f.contentDocument
      if (d?.body && 'ResizeObserver' in window) {
        ro = new ResizeObserver(measure)
        ro.observe(d.body)
      }
      d?.querySelectorAll('img').forEach((img) => img.addEventListener('load', measure))
      timers.push(window.setTimeout(measure, 300), window.setTimeout(measure, 1200), window.setTimeout(measure, 3000))
    }
    f.addEventListener('load', onLoad)
    if (f.contentDocument?.readyState === 'complete' && f.contentDocument.body?.childElementCount) onLoad()
    return () => {
      f.removeEventListener('load', onLoad)
      ro?.disconnect()
      timers.forEach(clearTimeout)
    }
  }, [doc])

  return (
    <div className={className}>
      <div className={bare ? 'overflow-hidden rounded-lg bg-white' : 'overflow-hidden rounded-tile border border-border-soft bg-white'}>
        <iframe
          ref={ref}
          title={msg.subject || 'Correo'}
          srcDoc={doc}
          sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          className="block w-full border-0"
          style={{ height }}
        />
      </div>
      {hasQuote &&
        (bare ? (
          <button
            onClick={() => setShowQuoted((v) => !v)}
            className="mt-2 inline-flex h-3.5 w-6 items-center justify-center rounded-full bg-[var(--gm-quote)] text-[10px] leading-none tracking-[-1px] text-[var(--gm-text-2)] hover:brightness-95"
            aria-label={showQuoted ? 'Ocultar texto citado' : 'Mostrar texto citado'}
            title={showQuoted ? 'Ocultar texto citado' : 'Mostrar contenido recortado'}
          >
            •••
          </button>
        ) : (
          <button onClick={() => setShowQuoted((v) => !v)} className={cn('mt-1.5 rounded-full bg-raised px-2.5 py-0.5 text-[12px] text-muted hover:text-text')} title={showQuoted ? 'Ocultar texto citado' : 'Mostrar texto citado'}>
            {showQuoted ? 'Ocultar texto citado' : '··· Mostrar texto citado'}
          </button>
        ))}
    </div>
  )
}
