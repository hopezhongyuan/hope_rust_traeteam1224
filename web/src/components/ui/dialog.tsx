import * as DialogPrimitive from '@radix-ui/react-dialog';
import { forwardRef, type ComponentProps } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * Dialog（04 规范 §8）：非破坏性中短表单。宽度 480 受视口限制，内容长时内部滚动；
 * 进出场用 global.css 集中 data-state 动画（不引用 tailwindcss-animate 家族类），
 * 层级 z-dialog(51)/遮罩 z-dialog-backdrop(50)，圆角 overlay(20)、阴影 dialog。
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

const DialogContent = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => (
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
        <div className="min-h-0 flex-1 overflow-y-auto p-6">{children}</div>
        <DialogPrimitive.Close
          aria-label="关闭"
          className="absolute right-4 top-4 flex size-9 items-center justify-center rounded-control text-muted transition-colors duration-feedback hover:bg-fill hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <Icon name="close" size="md" />
        </DialogPrimitive.Close>
      </div>
    </DialogPrimitive.Content>
  </DialogPortal>
));
DialogContent.displayName = 'DialogContent';

const DialogHeader = ({ className, ...props }: ComponentProps<'div'>) => (
  <div className={cn('mb-4 flex flex-col gap-1.5 pr-10', className)} {...props} />
);

const DialogFooter = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    className={cn('mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
    {...props}
  />
);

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
