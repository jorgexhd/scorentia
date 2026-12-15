import { describe, expect, it } from 'vitest'
import { b64urlToBytes, buildMime, bytesToB64, decodeEntities, decodeMimeWords, decodeText, encodeHeader, formatAddress, parseAddressList, parseMessage, replyRecipients, replySubject, textToHtml, type GmailMessage } from './mime'

const b64url = (s: string) => bytesToB64(new TextEncoder().encode(s)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

describe('direcciones', () => {
  it('separa listas con comas dentro de comillas', () => {
    expect(parseAddressList('Ana Pérez <ana@ejemplo.com>, "Díaz, Luis" <luis@ejemplo.es>, otro@ejemplo.org')).toEqual([
      { name: 'Ana Pérez', email: 'ana@ejemplo.com' },
      { name: 'Díaz, Luis', email: 'luis@ejemplo.es' },
      { name: '', email: 'otro@ejemplo.org' },
    ])
  })
  it('decodifica nombres RFC 2047', () => {
    expect(decodeMimeWords('=?UTF-8?B?w5FhbmTDug==?= <n@x.com>')).toBe('Ñandú <n@x.com>')
    expect(decodeMimeWords('=?ISO-8859-1?Q?Jos=E9_Mar=EDa?=')).toBe('José María')
  })
  it('codifica nombres con acentos y comillas', () => {
    expect(formatAddress({ name: 'Música, S.L.', email: 'a@b.es' })).toMatch(/^=\?UTF-8\?B\?.+\?= <a@b\.es>$/)
    expect(formatAddress({ name: 'Acme, Inc', email: 'a@b.com' })).toBe('"Acme, Inc" <a@b.com>')
    expect(formatAddress({ name: '', email: 'a@b.com' })).toBe('a@b.com')
  })
})

describe('leer mensajes', () => {
  const msg: GmailMessage = {
    id: 'm1',
    threadId: 't1',
    labelIds: ['INBOX', 'UNREAD'],
    snippet: 'Hola &amp; adiós',
    internalDate: '1765800000000',
    payload: {
      mimeType: 'multipart/mixed',
      headers: [
        { name: 'From', value: 'Editora <hola@editora.test>' },
        { name: 'To', value: 'yo@ejemplo.test' },
        { name: 'Subject', value: 'Liquidación Q3' },
        { name: 'Message-ID', value: '<abc@editora.test>' },
      ],
      parts: [
        {
          mimeType: 'multipart/alternative',
          parts: [
            { mimeType: 'text/plain', headers: [{ name: 'Content-Type', value: 'text/plain; charset="UTF-8"' }], body: { data: b64url('Adjunto la liquidación.') } },
            { mimeType: 'text/html', headers: [{ name: 'Content-Type', value: 'text/html; charset=UTF-8' }], body: { data: b64url('<p>Adjunto la <b>liquidación</b>.</p><img src="cid:logo1">') } },
          ],
        },
        { partId: '2', mimeType: 'application/pdf', filename: 'liquidación.pdf', headers: [{ name: 'Content-Disposition', value: 'attachment; filename="liquidacion.pdf"' }], body: { attachmentId: 'att1', size: 1234 } },
        { partId: '3', mimeType: 'image/png', filename: 'logo.png', headers: [{ name: 'Content-ID', value: '<logo1>' }, { name: 'Content-Disposition', value: 'inline' }], body: { attachmentId: 'att2', size: 50 } },
      ],
    },
  }
  it('saca cuerpo, adjuntos e imágenes en línea', () => {
    const p = parseMessage(msg)
    expect(p.subject).toBe('Liquidación Q3')
    expect(p.from).toEqual({ name: 'Editora', email: 'hola@editora.test' })
    expect(p.text).toBe('Adjunto la liquidación.')
    expect(p.html).toContain('<b>liquidación</b>')
    expect(p.unread).toBe(true)
    expect(p.snippet).toBe('Hola & adiós')
    expect(p.attachments.map((a) => [a.filename, a.inline])).toEqual([
      ['liquidación.pdf', false],
      ['logo.png', true],
    ])
  })
  it('respeta el juego de caracteres', () => {
    const latin1 = new Uint8Array([0x63, 0x61, 0x6e, 0x63, 0x69, 0xf3, 0x6e])
    expect(decodeText(latin1, 'iso-8859-1')).toBe('canción')
    expect(decodeEntities('&#39;hola&#x21;')).toBe("'hola!")
  })
})

describe('escribir mensajes', () => {
  it('monta un MIME con texto, HTML y adjunto', () => {
    const raw = buildMime({
      to: [{ name: 'Cliente', email: 'c@cliente.test' }],
      cc: [{ name: '', email: 'cc@cliente.test' }],
      subject: 'Factura nº 12 — canción',
      text: 'Hola,\nadjunto la factura.',
      html: '<p>Hola</p>',
      inReplyTo: '<abc@x>',
      references: '<abc@x>',
      attachments: [{ filename: 'Factura ñ.pdf', mimeType: 'application/pdf', data: new Uint8Array([37, 80, 68, 70]) }],
    })
    expect(raw).toContain('To: Cliente <c@cliente.test>')
    expect(raw).toContain('Cc: cc@cliente.test')
    expect(raw).toMatch(/Subject: =\?UTF-8\?B\?/)
    expect(raw).toContain('In-Reply-To: <abc@x>')
    expect(raw).toContain('Content-Type: multipart/mixed;')
    expect(raw).toContain("filename*=UTF-8''Factura%20%C3%B1.pdf")
    expect(raw).toContain('JVBERg==')
    const subject = /Subject: ((?:.+\r\n )*.+)\r\n/.exec(raw)![1]
    expect(decodeMimeWords(subject.replace(/\r\n /g, ' '))).toBe('Factura nº 12 — canción')
    const textB64 = raw.split('charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('\r\n--')[0]
    expect(new TextDecoder().decode(b64urlToBytes(textB64.replace(/\r\n/g, '')))).toBe('Hola,\nadjunto la factura.')
  })
  it('sin adjuntos usa multipart/alternative y CRLF', () => {
    const raw = buildMime({ to: [{ name: '', email: 'a@b.test' }], subject: 'Hola', text: 'x', html: 'x' })
    expect(raw).toContain('Content-Type: multipart/alternative;')
    expect(raw).not.toMatch(/[^\r]\n/)
    expect(encodeHeader('Hola')).toBe('Hola')
  })
  it('asuntos y destinatarios de respuesta', () => {
    expect(replySubject('Hola', 'reply')).toBe('Re: Hola')
    expect(replySubject('RE: Hola', 'reply')).toBe('RE: Hola')
    expect(replySubject('Hola', 'forward')).toBe('Fwd: Hola')
    const m = parseMessage({
      id: 'x',
      threadId: 't',
      payload: { headers: [{ name: 'From', value: 'Ana <ana@a.test>' }, { name: 'To', value: 'yo@me.test, Luis <luis@b.test>' }, { name: 'Cc', value: 'Eva <eva@c.test>, ana@a.test' }] },
    })
    expect(replyRecipients(m, 'yo@me.test', false)).toEqual({ to: [{ name: 'Ana', email: 'ana@a.test' }], cc: [] })
    const all = replyRecipients(m, 'YO@me.test', true)
    expect(all.cc.map((a) => a.email)).toEqual(['luis@b.test', 'eva@c.test'])
    expect(textToHtml('ver https://x.test/a.\nadiós <3')).toBe('ver <a href="https://x.test/a">https://x.test/a</a>.<br>adiós &lt;3')
  })
})
