// Leer y escribir correos de la API de Gmail (formato MIME). Funciones puras, sin red.

export interface GmailHeader {
  name: string
  value: string
}
export interface GmailPart {
  partId?: string
  mimeType?: string
  filename?: string
  headers?: GmailHeader[]
  body?: { attachmentId?: string; size?: number; data?: string }
  parts?: GmailPart[]
}
export interface GmailMessage {
  id: string
  threadId: string
  labelIds?: string[]
  snippet?: string
  internalDate?: string
  historyId?: string
  sizeEstimate?: number
  payload?: GmailPart
}
export interface GmailThread {
  id: string
  snippet?: string
  historyId?: string
  messages?: GmailMessage[]
}

export interface Address {
  name: string
  email: string
}

export interface Attachment {
  filename: string
  mimeType: string
  size: number
  attachmentId?: string
  /** base64url cuando Gmail lo manda dentro del mensaje (adjuntos pequeños). */
  data?: string
  contentId?: string
  inline: boolean
}

export interface ParsedMessage {
  id: string
  threadId: string
  labelIds: string[]
  snippet: string
  date: number
  subject: string
  from: Address | null
  to: Address[]
  cc: Address[]
  bcc: Address[]
  replyTo: Address[]
  messageId: string
  references: string
  html: string | null
  text: string | null
  attachments: Attachment[]
  unread: boolean
  starred: boolean
  draft: boolean
}

/* ───────────── Base64 y texto ───────────── */

export function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '')
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : ''
  const bin = atob(b64 + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function bytesToB64(bytes: Uint8Array): string {
  let bin = ''
  const CH = 0x8000
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode(...bytes.subarray(i, i + CH))
  return btoa(bin)
}

const utf8 = (s: string) => new TextEncoder().encode(s)

export function decodeText(bytes: Uint8Array, charset = 'utf-8'): string {
  try {
    return new TextDecoder(charset.toLowerCase().replace(/^"|"$/g, '') || 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

/** Palabras codificadas RFC 2047 (=?UTF-8?B?…?=) en cabeceras. */
export function decodeMimeWords(s: string): string {
  if (!s.includes('=?')) return s
  return s
    .replace(/(=\?[^?]+\?[bBqQ]\?[^?]*\?=)\s+(?==\?)/g, '$1')
    .replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_, cs: string, enc: string, data: string) => {
      try {
        if (enc.toUpperCase() === 'B') return decodeText(b64urlToBytes(data.replace(/\+/g, '-').replace(/\//g, '_')), cs)
        const bytes: number[] = []
        const q = data.replace(/_/g, ' ')
        for (let i = 0; i < q.length; i++) {
          if (q[i] === '=' && /^[0-9a-f]{2}$/i.test(q.slice(i + 1, i + 3))) {
            bytes.push(parseInt(q.slice(i + 1, i + 3), 16))
            i += 2
          } else bytes.push(q.charCodeAt(i))
        }
        return decodeText(new Uint8Array(bytes), cs)
      } catch {
        return data
      }
    })
}

/* ───────────── Direcciones ───────────── */

/** «Ana Pérez <ana@x.com>, "Díaz, Luis" <luis@y.es>, otro@z.com» → lista de direcciones. */
export function parseAddressList(raw: string | undefined | null): Address[] {
  if (!raw) return []
  const out: Address[] = []
  let cur = ''
  let quoted = false
  let angle = 0
  const flush = () => {
    const a = parseAddress(cur)
    if (a) out.push(a)
    cur = ''
  }
  for (const ch of decodeMimeWords(raw)) {
    if (ch === '"') quoted = !quoted
    else if (!quoted && ch === '<') angle++
    else if (!quoted && ch === '>') angle = Math.max(0, angle - 1)
    if ((ch === ',' || ch === ';') && !quoted && !angle) flush()
    else cur += ch
  }
  flush()
  return out
}

function parseAddress(s: string): Address | null {
  const t = s.trim().replace(/^[^:<"]*:\s*/, (m) => (m.includes('@') ? m : '')) // grupos «Equipo: a@b»
  if (!t) return null
  const m = t.match(/^(.*?)<([^>]+)>\s*$/)
  if (m) return { name: m[1].trim().replace(/^"|"$/g, '').replace(/\\"/g, '"').trim(), email: m[2].trim() }
  const email = t.replace(/^"|"$/g, '').trim()
  return email.includes('@') ? { name: '', email } : null
}

export function displayName(a: Address | null | undefined): string {
  if (!a) return ''
  return a.name || a.email.split('@')[0]
}

/* ───────────── Leer mensajes ───────────── */

const hdr = (headers: GmailHeader[] | undefined, name: string) => headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''

export function headerOf(m: GmailMessage, name: string) {
  return decodeMimeWords(hdr(m.payload?.headers, name))
}

function charsetOf(part: GmailPart) {
  return /charset="?([^";\s]+)"?/i.exec(hdr(part.headers, 'Content-Type'))?.[1] ?? 'utf-8'
}

function partFilename(part: GmailPart) {
  if (part.filename) return decodeMimeWords(part.filename)
  const cd = hdr(part.headers, 'Content-Disposition') + ';' + hdr(part.headers, 'Content-Type')
  const m = /(?:file)?name\*?="?([^";]+)"?/i.exec(cd)
  if (!m) return ''
  const v = m[1]
  if (/^utf-8''/i.test(v)) {
    try {
      return decodeURIComponent(v.replace(/^utf-8''/i, ''))
    } catch {
      return v
    }
  }
  return decodeMimeWords(v)
}

export function parseMessage(m: GmailMessage): ParsedMessage {
  let html: string | null = null
  let text: string | null = null
  const attachments: Attachment[] = []

  const walk = (p: GmailPart | undefined) => {
    if (!p) return
    const type = (p.mimeType ?? '').toLowerCase()
    if (p.parts?.length && type.startsWith('multipart/')) {
      p.parts.forEach(walk)
      return
    }
    const disp = hdr(p.headers, 'Content-Disposition').toLowerCase()
    const filename = partFilename(p)
    const contentId = hdr(p.headers, 'Content-ID').replace(/^<|>$/g, '')
    const isAttachment = disp.startsWith('attachment') || (!!filename && !type.startsWith('text/')) || (!!p.body?.attachmentId && !type.startsWith('text/')) || type === 'message/rfc822'
    if (!isAttachment && (type === 'text/html' || type === 'text/plain') && p.body?.data) {
      const content = decodeText(b64urlToBytes(p.body.data), charsetOf(p))
      if (type === 'text/html') html = html === null ? content : html + content
      else text = text === null ? content : text + '\n' + content
      return
    }
    if (isAttachment || p.body?.attachmentId) {
      attachments.push({
        filename: filename || (type === 'message/rfc822' ? 'mensaje.eml' : `adjunto.${type.split('/')[1] ?? 'bin'}`),
        mimeType: type || 'application/octet-stream',
        size: Number(p.body?.size ?? 0),
        attachmentId: p.body?.attachmentId,
        data: p.body?.data,
        contentId: contentId || undefined,
        inline: !!contentId && type.startsWith('image/') && !disp.startsWith('attachment'),
      })
    }
  }
  walk(m.payload)

  const labels = m.labelIds ?? []
  return {
    id: m.id,
    threadId: m.threadId,
    labelIds: labels,
    snippet: decodeEntities(m.snippet ?? ''),
    date: Number(m.internalDate ?? 0) || Date.parse(headerOf(m, 'Date')) || 0,
    subject: headerOf(m, 'Subject'),
    from: parseAddressList(hdr(m.payload?.headers, 'From'))[0] ?? null,
    to: parseAddressList(hdr(m.payload?.headers, 'To')),
    cc: parseAddressList(hdr(m.payload?.headers, 'Cc')),
    bcc: parseAddressList(hdr(m.payload?.headers, 'Bcc')),
    replyTo: parseAddressList(hdr(m.payload?.headers, 'Reply-To')),
    messageId: hdr(m.payload?.headers, 'Message-ID') || hdr(m.payload?.headers, 'Message-Id'),
    references: hdr(m.payload?.headers, 'References'),
    html,
    text,
    attachments,
    unread: labels.includes('UNREAD'),
    starred: labels.includes('STARRED'),
    draft: labels.includes('DRAFT'),
  }
}

/** Los «snippet» de Gmail vienen con entidades HTML (&#39;, &amp;…). */
export function decodeEntities(s: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) ? String.fromCodePoint(n) : m
    }
    return named[e.toLowerCase()] ?? m
  })
}

/* ───────────── Mostrar HTML de forma segura ───────────── */

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Texto plano → HTML con saltos de línea y enlaces. */
export function textToHtml(text: string): string {
  return escapeHtml(text)
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="$1">$1</a>')
    .replace(/\r?\n/g, '<br>')
}

/** Quita lo peligroso o inútil del HTML de un correo (los scripts tampoco se ejecutarían: el marco va aislado). */
export function cleanEmailHtml(html: string, cids: Record<string, string> = {}): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script, base, iframe, frame, frameset, object, embed, applet, meta, link:not([rel~="stylesheet"])').forEach((n) => n.remove())
  doc.querySelectorAll('*').forEach((el) => {
    for (const a of [...el.attributes]) {
      const name = a.name.toLowerCase()
      if (name.startsWith('on')) el.removeAttribute(a.name)
      else if ((name === 'href' || name === 'src' || name === 'action' || name === 'background') && /^\s*(javascript|vbscript|data:text\/html)/i.test(a.value)) el.removeAttribute(a.name)
    }
  })
  doc.querySelectorAll('img[src^="cid:"]').forEach((img) => {
    const id = img.getAttribute('src')!.slice(4)
    // Mientras se descarga la imagen en línea, un hueco transparente (cid: no es una URL que el navegador cargue)
    img.setAttribute('src', cids[id] ?? 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')
  })
  doc.querySelectorAll('a[href]').forEach((a) => {
    a.setAttribute('target', '_blank')
    a.setAttribute('rel', 'noopener noreferrer')
  })
  const styles = [...doc.head.querySelectorAll('style, link[rel~="stylesheet"]')].map((s) => s.outerHTML).join('')
  return styles + doc.body.innerHTML
}

/** Documento completo para el iframe aislado (sin scripts, enlaces en pestaña nueva). */
export function frameDocument(bodyHtml: string): string {
  const csp = "default-src 'none'; img-src https: http: data: blob:; style-src 'unsafe-inline' https: http:; font-src https: http: data:; media-src https: data:"
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>
html,body{margin:0;padding:0;background:#fff;color:#18181b}
body{font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;padding:16px 18px;overflow-wrap:anywhere}
img{max-width:100%;height:auto}
table{max-width:100%}
pre{white-space:pre-wrap}
blockquote{margin:8px 0 8px 4px;padding-left:12px;border-left:3px solid #e4e4e7;color:#52525b}
a{color:#2563eb}
</style></head><body>${bodyHtml}</body></html>`
}

/* ───────────── Escribir mensajes ───────────── */

export interface OutAttachment {
  filename: string
  mimeType: string
  data: Uint8Array
}

export interface OutMessage {
  from?: string
  to: Address[]
  cc?: Address[]
  bcc?: Address[]
  subject: string
  text: string
  html: string
  inReplyTo?: string
  references?: string
  attachments?: OutAttachment[]
}

const needsEncoding = (s: string) => /[^\x20-\x7e]/.test(s)

/** Cabecera con caracteres no ASCII → palabras codificadas RFC 2047 (trozos cortos). */
export function encodeHeader(s: string): string {
  if (!needsEncoding(s)) return s
  const words: string[] = []
  let chunk = ''
  for (const ch of s) {
    if (utf8(chunk + ch).length > 42) {
      words.push(chunk)
      chunk = ''
    }
    chunk += ch
  }
  if (chunk) words.push(chunk)
  return words.map((w) => `=?UTF-8?B?${bytesToB64(utf8(w))}?=`).join('\r\n ')
}

export function formatAddress(a: Address): string {
  if (!a.name) return a.email
  if (needsEncoding(a.name)) return `${encodeHeader(a.name)} <${a.email}>`
  return /[(),.:;<>@[\]\\"]/.test(a.name) ? `"${a.name.replace(/(["\\])/g, '\\$1')}" <${a.email}>` : `${a.name} <${a.email}>`
}

const wrap76 = (b64: string) => b64.replace(/.{1,76}/g, (l) => l + '\r\n').trimEnd()

const boundary = (tag: string) => `=_${tag}_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`

function asciiFallback(name: string) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
}

/** Mensaje RFC 822 listo para enviar con la API de Gmail. */
export function buildMime(m: OutMessage): string {
  const lines: string[] = []
  if (m.from) lines.push(`From: ${m.from}`)
  lines.push(`To: ${m.to.map(formatAddress).join(', ')}`)
  if (m.cc?.length) lines.push(`Cc: ${m.cc.map(formatAddress).join(', ')}`)
  if (m.bcc?.length) lines.push(`Bcc: ${m.bcc.map(formatAddress).join(', ')}`)
  lines.push(`Subject: ${encodeHeader(m.subject)}`)
  if (m.inReplyTo) lines.push(`In-Reply-To: ${m.inReplyTo}`)
  if (m.references) lines.push(`References: ${m.references}`)
  lines.push('MIME-Version: 1.0')

  const alt = boundary('alt')
  const altBody = [
    `--${alt}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(bytesToB64(utf8(m.text))),
    `--${alt}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(bytesToB64(utf8(m.html))),
    `--${alt}--`,
  ]

  if (!m.attachments?.length) {
    lines.push(`Content-Type: multipart/alternative; boundary="${alt}"`, '', ...altBody)
    return lines.join('\r\n') + '\r\n'
  }

  const mixed = boundary('mix')
  lines.push(`Content-Type: multipart/mixed; boundary="${mixed}"`, '', `--${mixed}`, `Content-Type: multipart/alternative; boundary="${alt}"`, '', ...altBody)
  for (const a of m.attachments) {
    const ascii = asciiFallback(a.filename)
    const star = needsEncoding(a.filename) ? `; filename*=UTF-8''${encodeURIComponent(a.filename)}` : ''
    lines.push(
      `--${mixed}`,
      `Content-Type: ${a.mimeType || 'application/octet-stream'}; name="${needsEncoding(a.filename) ? encodeHeader(a.filename).replace(/\r\n /g, ' ') : ascii}"`,
      `Content-Disposition: attachment; filename="${ascii}"${star}`,
      'Content-Transfer-Encoding: base64',
      '',
      wrap76(bytesToB64(a.data)),
    )
  }
  lines.push(`--${mixed}--`)
  return lines.join('\r\n') + '\r\n'
}

/* ───────────── Responder y reenviar ───────────── */

export function replySubject(subject: string, kind: 'reply' | 'forward'): string {
  const s = subject.trim()
  if (kind === 'reply') return /^(re|aw|sv|rv)\s*:/i.test(s) ? s : `Re: ${s}`
  return /^(fwd?|rv|tr)\s*:/i.test(s) ? s : `Fwd: ${s}`
}

const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Destinatarios de «Responder» / «Responder a todos» sin incluirte a ti. */
export function replyRecipients(msg: ParsedMessage, me: string, all: boolean): { to: Address[]; cc: Address[] } {
  const fromMe = !!msg.from && sameEmail(msg.from.email, me)
  const primary = fromMe ? msg.to : msg.replyTo.length ? msg.replyTo : msg.from ? [msg.from] : []
  if (!all) return { to: primary, cc: [] }
  const seen = new Set([me.toLowerCase(), ...primary.map((a) => a.email.toLowerCase())])
  const cc: Address[] = []
  for (const a of [...(fromMe ? [] : msg.to), ...msg.cc]) {
    const k = a.email.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    cc.push(a)
  }
  return { to: primary, cc }
}

/** Cabecera de la cita: «El 12 dic 2026, 10:30, Ana <ana@x.com> escribió:». */
export function quoteIntro(msg: ParsedMessage, lang: 'es' | 'en' = 'es'): string {
  const d = new Date(msg.date)
  const who = msg.from ? formatAddressPlain(msg.from) : ''
  if (lang === 'en') return `On ${d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}, ${who} wrote:`
  return `El ${d.toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}, ${who} escribió:`
}

function formatAddressPlain(a: Address) {
  return a.name ? `${a.name} <${a.email}>` : a.email
}

/** Bloque de cita para respuestas (texto y HTML). */
export function quoteBlock(msg: ParsedMessage, kind: 'reply' | 'forward'): { text: string; html: string } {
  const original = msg.text ?? htmlToText(msg.html ?? '')
  const originalHtml = msg.html ?? textToHtml(msg.text ?? '')
  if (kind === 'forward') {
    const head = [
      '---------- Mensaje reenviado ----------',
      `De: ${msg.from ? formatAddressPlain(msg.from) : ''}`,
      `Fecha: ${new Date(msg.date).toLocaleString('es-ES', { dateStyle: 'full', timeStyle: 'short' })}`,
      `Asunto: ${msg.subject}`,
      `Para: ${msg.to.map(formatAddressPlain).join(', ')}`,
    ]
    return {
      text: `${head.join('\n')}\n\n${original}`,
      html: `<div>${head.map(escapeHtml).join('<br>')}<br><br>${originalHtml}</div>`,
    }
  }
  const intro = quoteIntro(msg)
  return {
    text: `${intro}\n${original
      .split('\n')
      .map((l) => `> ${l}`)
      .join('\n')}`,
    html: `<div>${escapeHtml(intro)}<br><blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${originalHtml}</blockquote></div>`,
  }
}

/** Texto aproximado a partir de HTML (para la parte de texto de las respuestas). */
export function htmlToText(html: string): string {
  if (!html) return ''
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]+>/g, '')
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|h\d|li)>/gi, '$&\n'), 'text/html')
  doc.querySelectorAll('style, script, head').forEach((n) => n.remove())
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}
