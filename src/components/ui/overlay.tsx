import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { Dialog, DropdownMenu, Popover } from 'radix-ui'
import { X } from 'lucide-react'
import { cn } from '@/lib/format'
import { Button } from './index'

/* ───────────── Modal (decisiones breves) ───────────── */

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
}) {
  const w = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size]
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--overlay)] backdrop-blur-[3px] anim-fade" />
        <Dialog.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 w-[calc(100vw-24px)] max-h-[calc(100dvh-32px)] flex flex-col bg-panel border border-border rounded-modal shadow-[var(--shadow)] anim-pop focus:outline-none',
            w,
          )}
          style={{ transform: 'translate(-50%, -50%)' }}
          aria-describedby={description ? undefined : undefined}
        >
          <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3">
            <div>
              <Dialog.Title className="text-[17px] font-semibold">{title}</Dialog.Title>
              {description ? <Dialog.Description className="mt-1 text-muted text-[13px]">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{typeof title === 'string' ? title : 'Diálogo'}</Dialog.Description>}
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Cerrar">
                <X className="size-4" />
              </Button>
            </Dialog.Close>
          </div>
          {children && <div className="px-5 pb-5 overflow-y-auto">{children}</div>}
          {footer && <div className="flex flex-wrap justify-end gap-2 px-5 py-4 border-t border-border-soft">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/* ───────────── Drawer (inspeccionar / editar sin perder contexto) ───────────── */

export function Drawer({
  open,
  onOpenChange,
  title,
  subtitle,
  actions,
  children,
  footer,
  width = 'max-w-xl',
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
  footer?: ReactNode
  width?: string
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[var(--overlay)] backdrop-blur-[3px] anim-fade" />
        <Dialog.Content className={cn('fixed right-0 top-0 bottom-0 z-40 w-full flex flex-col bg-panel border-l border-border shadow-[var(--shadow)] anim-slide focus:outline-none', width)}>
          <div className="flex items-start justify-between gap-3 px-5 h-auto min-h-14 py-3 border-b border-border-soft">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-[16px] font-semibold truncate">{title}</Dialog.Title>
              <Dialog.Description asChild>
                <div className="text-[12px] text-faint mt-0.5">{subtitle ?? ''}</div>
              </Dialog.Description>
            </div>
            <div className="flex items-center gap-1">
              {actions}
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Cerrar">
                  <X className="size-4" />
                </Button>
              </Dialog.Close>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
          {footer && <div className="flex justify-end gap-2 px-5 py-3 border-t border-border-soft">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/* ───────────── Confirmación de acciones delicadas ───────────── */

interface ConfirmOpts {
  title: string
  description?: ReactNode
  confirmLabel?: string
  danger?: boolean
}
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null)
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), [])
  const close = (v: boolean) => {
    state?.resolve(v)
    setState(null)
  }
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onOpenChange={(o) => !o && close(false)}
        title={state?.title ?? ''}
        description={state?.description}
        size="sm"
        footer={
          <>
            <Button onClick={() => close(false)}>Cancelar</Button>
            <Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>
              {state?.confirmLabel ?? 'Confirmar'}
            </Button>
          </>
        }
      />
    </ConfirmCtx.Provider>
  )
}

export function useConfirm() {
  return useContext(ConfirmCtx)
}

/* ───────────── Menú contextual ───────────── */

export interface MenuItem {
  label: ReactNode
  icon?: ReactNode
  onSelect?: () => void
  danger?: boolean
  disabled?: boolean
  separator?: boolean
}

export function Menu({ trigger, items, align = 'end' }: { trigger: ReactNode; items: MenuItem[]; align?: 'start' | 'end' | 'center' }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align={align} sideOffset={6} className="z-50 min-w-48 rounded-panel border border-border-soft bg-panel p-1.5 shadow-[var(--shadow)] anim-menu">
          {items.map((it, i) =>
            it.separator ? (
              <DropdownMenu.Separator key={i} className="my-1 h-px bg-border-soft" />
            ) : (
              <DropdownMenu.Item
                key={i}
                disabled={it.disabled}
                onSelect={it.onSelect}
                className={cn(
                  'flex items-center gap-2 h-8 px-2.5 rounded-[10px] text-[13px] cursor-pointer outline-none data-[highlighted]:bg-hover data-[disabled]:opacity-40',
                  it.danger && 'text-danger',
                )}
              >
                {it.icon && <span className="text-faint [&>svg]:size-4">{it.icon}</span>}
                {it.label}
              </DropdownMenu.Item>
            ),
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

export function Pop({ trigger, children, align = 'start', className }: { trigger: ReactNode; children: ReactNode; align?: 'start' | 'end' | 'center'; className?: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align={align} sideOffset={6} className={cn('z-50 rounded-panel border border-border-soft bg-panel p-3 shadow-[var(--shadow)] anim-menu', className)}>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
