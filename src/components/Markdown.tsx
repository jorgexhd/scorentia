import type { ReactNode } from 'react'

/**
 * Markdown mínimo y seguro (sin HTML): títulos, listas, negrita, cursiva, tachado, código, separadores y enlaces.
 * Suficiente para las respuestas del asesor y los briefs que vienen de Trello.
 * Con `breaks`, los saltos de línea dentro de un párrafo se respetan (texto pegado tal cual).
 */
export function Markdown({ text, breaks, className }: { text: string; breaks?: boolean; className?: string }) {
  const lines = text.replace(/\r/g, '').split('\n')
  const blocks: ReactNode[] = []
  let list: { ordered: boolean; start: number; items: string[] } | null = null
  let para: string[] = []
  const flushPara = () => {
    if (para.length)
      blocks.push(<p key={blocks.length}>{breaks ? para.flatMap((l, i) => (i ? [<br key={`b${i}`} />, ...inline(l)] : inline(l))) : inline(para.join(' '))}</p>)
    para = []
  }
  const flushList = () => {
    if (!list) return
    const items = list.items.map((it, i) => <li key={i}>{inline(it)}</li>)
    blocks.push(
      list.ordered ? (
        <ol key={blocks.length} start={list.start === 1 ? undefined : list.start}>
          {items}
        </ol>
      ) : (
        <ul key={blocks.length}>{items}</ul>
      ),
    )
    list = null
  }
  for (const raw of lines) {
    const line = raw.trimEnd()
    const h = line.match(/^(#{1,6})\s+(.*)$/)
    const hr = /^\s*([-*_])(\s*\1){2,}\s*$/.test(line)
    const ul = line.match(/^\s*[-*•]\s+(.*)$/)
    const ol = line.match(/^\s*(\d+)[.)]\s+(.*)$/)
    if (!line.trim()) {
      flushPara()
      flushList()
    } else if (hr) {
      flushPara()
      flushList()
      blocks.push(<hr key={blocks.length} />)
    } else if (h) {
      flushPara()
      flushList()
      const level = h[1].length
      blocks.push(level <= 2 ? <h3 key={blocks.length}>{inline(h[2])}</h3> : <h4 key={blocks.length}>{inline(h[2])}</h4>)
    } else if (ul || ol) {
      flushPara()
      const ordered = !!ol
      if (!list || list.ordered !== ordered) {
        flushList()
        list = { ordered, start: ol ? Number(ol[1]) : 1, items: [] }
      }
      list.items.push(ul ? ul[1] : ol![2])
    } else if (list && /^\s{2,}/.test(raw)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`
    } else {
      flushList()
      para.push(line.trim())
    }
  }
  flushPara()
  flushList()
  return <div className={className ? `md ${className}` : 'md'}>{blocks}</div>
}

function inline(raw: string): ReactNode[] {
  const out: ReactNode[] = []
  const text = raw.replace(/\\([-#.!()[\]+>|*_~`])/g, '$1') // escapes de Trello: \- \# \_ \*
  const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|~~([^~]+)~~|(https?:\/\/[^\s)>\]]+))/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[2]) out.push(<strong key={out.length}>{m[2]}</strong>)
    else if (m[3]) out.push(<em key={out.length}>{m[3]}</em>)
    else if (m[4]) out.push(<code key={out.length}>{m[4]}</code>)
    else if (m[5])
      out.push(
        <a key={out.length} href={m[6]} target="_blank" rel="noreferrer noopener">
          {m[5]}
        </a>,
      )
    else if (m[7]) out.push(<s key={out.length}>{m[7]}</s>)
    else if (m[8])
      out.push(
        <a key={out.length} href={m[8]} target="_blank" rel="noreferrer noopener">
          {m[8]}
        </a>,
      )
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
