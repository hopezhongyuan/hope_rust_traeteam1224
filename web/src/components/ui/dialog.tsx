import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Children,
  forwardRef,
  isValidElement,
  type ComponentProps,
  type ReactNode,
} from 'react';

import { Icon } from '@/components/ui/icon';
import { resolveLabels, type LabelSurface, type PrimitiveLabels } from '@/components/ui/labels';
import { cn } from '@/lib/utils';

/**
 * Dialog（04 规范 §8 / M7 / M8）：非破坏性中短表单。
 * 固定 DialogHeader / DialogFooter + min-h-0 flex-1 overflow-y-auto 的 DialogBody 滚动槽（对齐 Drawer）；
 * 关闭钮 DOM 位于滚动内容之前；窄屏 footer 用 flex-col 使视觉顺序与 Tab/DOM 顺序一致。
 */
const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;
const DialogPortal = DialogPrimitive.Portal;

const DialogOverlay = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn('anim-overlay fixed inset-0 z-dialog-backdrop bg-overlay', className)}
    {...props}
  />
));
DialogOverlay.displayName = 'DialogOverlay';

const DialogBody = ({ className, ...props }: ComponentProps<'div'>) => (
  <div className={cn('min-h-0 flex-1 overflow-y-auto p-6', className)} {...props} />
);
DialogBody.displayName = 'DialogBody';

const DialogHeader = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    className={cn('flex shrink-0 flex-col gap-1 border-b border-line p-6 pr-16', className)}
    {...props}
  />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    className={cn(
      'flex shrink-0 flex-col gap-2 border-t border-line bg-surface p-4 sm:flex-row sm:justify-end',
      className,
    )}
    {...props}
  />
);
DialogFooter.displayName = 'DialogFooter';

export interface DialogContentProps extends ComponentProps<typeof DialogPrimitive.Content> {
  /** 覆盖右上角关闭按钮 aria-label（默认按 surface 取 buyer Close / supplier 关闭）。 */
  closeLabel?: string;
  surface?: LabelSurface;
  labels?: Partial<PrimitiveLabels>;
}

function arrangeDialogSlots(children: ReactNode): ReactNode {
  const items = Children.toArray(children);
  // 显式传了 DialogBody 时尊重调用方槽位顺序；未传时自动把非 header/footer 子节点收进 DialogBody 滚动槽。
  const hasExplicitBody = items.some(
    (child) => isValidElement(child) && child.type === DialogBody,
  );
  if (hasExplicitBody) return children;

  const headers: ReactNode[] = [];
  const footers: ReactNode[] = [];
  const bodyNodes: ReactNode[] = [];
  for (const child of items) {
    if (isValidElement(child) && child.type === DialogHeader) headers.push(child);
    else if (isValidElement(child) && child.type === DialogFooter) footers.push(child);
    else bodyNodes.push(child);
  }

  return (
    <>
      {headers}
      {bodyNodes.length > 0 ? <DialogBody>{bodyNodes}</DialogBody> : null}
      {footers}
    </>
  );
}

const DialogContent = forwardRef<HTMLDivElement, DialogContentProps>(
  ({ className, children, closeLabel, surface = 'buyer', labels, ...props }, ref) => {
    const ariaClose = closeLabel ?? resolveLabels(surface, labels).close;
    return (
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={ref}
          className={cn(
            'pointer-events-none fixed inset-0 z-dialog flex items-center justify-center p-4 outline-none',
            className,
          )}
          {...props}
        >
          <div className="anim-pop pointer-events-auto relative flex max-h-[min(85dvh,calc(100dvh-32px))] w-full max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-overlay border border-line bg-surface shadow-dialog sm:w-layout-dialog">
            <DialogPrimitive.Close
              aria-label={ariaClose}
              className="absolute right-4 top-4 z-sticky flex size-9 items-center justify-center rounded-control text-muted transition-colors duration-feedback hover:bg-fill hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus max-compact:size-11"
            >
              <Icon name="close" size="md" />
            </DialogPrimitive.Close>
            {arrangeDialogSlots(children)}
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    );
  },
);
DialogContent.displayName = 'DialogContent';

const DialogTitle = forwardRef<
  HTMLHeadingElement,
  ComponentProps<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('type-section text-ink', className)}
    {...props}
  />
));
DialogTitle.displayName = 'DialogTitle';

const DialogDescription = forwardRef<
  HTMLParagraphElement,
  ComponentProps<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('type-body-dense text-muted', className)}
    {...props}
  />
));
DialogDescription.displayName = 'DialogDescription';

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
