import { useCallback } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { toast } from 'sonner'
import { connectGmail, disconnectGmail, getLabel, getThread, GmailError, gmailStatus, listLabels, listSendAs, listThreads, modifyThread, trashThread, untrashThread, type ThreadPage, type ThreadSummary } from '@/lib/gmail/api'
import { parseMessage } from '@/lib/gmail/mime'

export const GMAIL_KEY = ['gmail'] as const

export function useGmailStatus() {
  return useQuery({ queryKey: ['gmail', 'status'], queryFn: gmailStatus, staleTime: 5 * 60_000, retry: false, meta: { silent: true } })
}

/** true cuando hay cuenta conectada y se pueden pedir datos. */
export function useGmailReady() {
  const s = useGmailStatus()
  return { ready: !!s.data?.connected, status: s.data, loading: s.isLoading }
}

export function useGmailConnect() {
  const qc = useQueryClient()
  const connect = useCallback(
    async (hint?: string | null) => {
      try {
        await connectGmail(hint)
        await qc.invalidateQueries({ queryKey: GMAIL_KEY })
        toast.success('Gmail conectado')
        return true
      } catch (e) {
        if (e instanceof GmailError && e.code === 'closed') return false
        toast.error('No se ha podido conectar Gmail', { description: e instanceof Error ? e.message : String(e) })
        return false
      }
    },
    [qc],
  )
  const disconnect = useCallback(async () => {
    await disconnectGmail()
    qc.removeQueries({ queryKey: GMAIL_KEY })
    await qc.invalidateQueries({ queryKey: ['gmail', 'status'] })
    toast.success('Gmail desconectado')
  }, [qc])
  return { connect, disconnect }
}

/** Si Google ha retirado el permiso, el estado pasa a «desconectado» para enseñar el botón de reconectar. */
function useOnAuthLost() {
  const qc = useQueryClient()
  return useCallback(
    (e: unknown) => {
      if (e instanceof GmailError && e.code === 'reconnect') qc.invalidateQueries({ queryKey: ['gmail', 'status'] })
    },
    [qc],
  )
}

export function useInboxUnread(enabled: boolean) {
  return useQuery({
    queryKey: ['gmail', 'unread'],
    queryFn: () => getLabel('INBOX').then((l) => l.threadsUnread ?? 0),
    enabled,
    refetchInterval: 90_000,
    refetchOnWindowFocus: true,
    retry: false,
    meta: { silent: true },
  })
}

export function useLabels(enabled: boolean) {
  return useQuery({ queryKey: ['gmail', 'labels'], queryFn: listLabels, enabled, staleTime: 5 * 60_000, meta: { silent: true } })
}

export function useSendAs(enabled: boolean) {
  return useQuery({ queryKey: ['gmail', 'sendas'], queryFn: listSendAs, enabled, staleTime: 30 * 60_000, retry: false, meta: { silent: true } })
}

export function useThreadList(opts: { label: string | null; q: string; enabled: boolean; max?: number }) {
  const lost = useOnAuthLost()
  return useInfiniteQuery({
    queryKey: ['gmail', 'threads', opts.label ?? 'ALL', opts.q, opts.max ?? 30],
    queryFn: ({ pageParam }) =>
      listThreads({ labelIds: opts.label && opts.label !== 'ALL' ? [opts.label] : undefined, q: opts.q || undefined, pageToken: pageParam || undefined, max: opts.max }).catch((e) => {
        lost(e)
        throw e
      }),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextPageToken,
    enabled: opts.enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    meta: { silent: true },
  })
}

export function useThread(id: string | null, enabled: boolean) {
  const lost = useOnAuthLost()
  return useQuery({
    queryKey: ['gmail', 'thread', id],
    queryFn: async () => {
      try {
        const t = await getThread(id!)
        return { id: t.id, historyId: t.historyId ?? '', messages: (t.messages ?? []).map(parseMessage) }
      } catch (e) {
        lost(e)
        throw e
      }
    },
    enabled: enabled && !!id,
    staleTime: 60_000,
    meta: { silent: true },
  })
}

type Lists = InfiniteData<ThreadPage, string>

/** Archivar, leer, destacar, etiquetar o tirar a la papelera: cambia la lista al momento y luego sincroniza. */
export function useThreadActions() {
  const qc = useQueryClient()
  const patch = (ids: string[], fn: (t: ThreadSummary) => ThreadSummary) => {
    qc.setQueriesData<Lists>({ queryKey: ['gmail', 'threads'] }, (old) =>
      old ? { ...old, pages: old.pages.map((p) => ({ ...p, threads: p.threads.map((t) => (ids.includes(t.id) ? fn(t) : t)) })) } : old,
    )
    for (const id of ids)
      qc.setQueryData<{ id: string; historyId: string; messages: ReturnType<typeof parseMessage>[] }>(['gmail', 'thread', id], (old) => {
        if (!old) return old
        const s = fn({ id, labelIds: [...new Set(old.messages.flatMap((m) => m.labelIds))] } as ThreadSummary)
        return { ...old, messages: old.messages.map((m) => ({ ...m, labelIds: s.labelIds, unread: s.labelIds.includes('UNREAD'), starred: s.labelIds.includes('STARRED') })) }
      })
  }
  const settle = () => {
    setTimeout(() => {
      qc.invalidateQueries({ queryKey: ['gmail', 'threads'] })
      qc.invalidateQueries({ queryKey: ['gmail', 'unread'] })
      qc.invalidateQueries({ queryKey: ['gmail', 'labels'] })
    }, 600)
  }
  const fail = (e: unknown) => {
    toast.error('Gmail no ha aceptado el cambio', { description: e instanceof Error ? e.message : String(e) })
    qc.invalidateQueries({ queryKey: ['gmail'] })
  }

  const modify = useMutation({
    mutationFn: ({ ids, add, remove }: { ids: string[]; add: string[]; remove: string[] }) => Promise.all(ids.map((id) => modifyThread(id, add, remove))),
    onMutate: ({ ids, add, remove }) =>
      patch(ids, (t) => {
        const set = new Set(t.labelIds)
        remove.forEach((l) => set.delete(l))
        add.forEach((l) => set.add(l))
        const labelIds = [...set]
        return { ...t, labelIds, unread: set.has('UNREAD'), starred: set.has('STARRED') }
      }),
    onSettled: settle,
    onError: fail,
  })

  const trash = useMutation({
    mutationFn: ({ ids, restore }: { ids: string[]; restore?: boolean }) => Promise.all(ids.map((id) => (restore ? untrashThread(id) : trashThread(id)))),
    onMutate: ({ ids, restore }) =>
      patch(ids, (t) => {
        const set = new Set(t.labelIds)
        if (restore) {
          set.delete('TRASH')
          set.add('INBOX')
        } else {
          set.add('TRASH')
          set.delete('INBOX')
        }
        return { ...t, labelIds: [...set] }
      }),
    onSettled: settle,
    onError: fail,
  })

  return {
    archive: (ids: string[]) => modify.mutate({ ids, add: [], remove: ['INBOX'] }),
    toInbox: (ids: string[]) => modify.mutate({ ids, add: ['INBOX'], remove: ['SPAM', 'TRASH'] }),
    read: (ids: string[], read = true) => modify.mutate(read ? { ids, add: [], remove: ['UNREAD'] } : { ids, add: ['UNREAD'], remove: [] }),
    star: (ids: string[], on: boolean) => modify.mutate(on ? { ids, add: ['STARRED'], remove: [] } : { ids, add: [], remove: ['STARRED'] }),
    label: (ids: string[], label: string, on: boolean) => modify.mutate(on ? { ids, add: [label], remove: [] } : { ids, add: [], remove: [label] }),
    spam: (ids: string[]) => modify.mutate({ ids, add: ['SPAM'], remove: ['INBOX'] }),
    trash: (ids: string[]) => trash.mutate({ ids }),
    restore: (ids: string[]) => trash.mutate({ ids, restore: true }),
  }
}
