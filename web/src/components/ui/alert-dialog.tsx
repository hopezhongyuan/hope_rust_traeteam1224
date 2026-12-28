import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog';
import { forwardRef, type ComponentProps, type ReactNode, useRef } from 'react';

import { cn } from '@/lib/utils';

/**
 * AlertDialog（04 规范 §8.1）：后果动作确认（锁定/注销/暂停/删除/重放/放弃修改）。
 * 与 Dialog 的差异：默认初始焦点在“取消”、可叠在 Drawer/Dialog 之上（z 60/61）、
 * 确认按钮文案必须是具体动作而非“确定”；不可逆动作用 destructive 变体。
 */
const AlertDialog = AlertDialogPrimitive.Root;
const AlertDialogTrigger = AlertDialogPrimitive.Trigger;
const AlertDialogPortal = AlertDialogPrimitive.Portal;

const AlertDialogOverlay = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof AlertDialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Overlay
    ref={ref}
    className={cn('anim-overlay fixed inset-0 z-alert-backdrop bg-overlay', className)}
    {...props}
  />
));
AlertDialogOverlay.displayName = 'AlertDialogOverlay';

const AlertDialogContent = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof AlertDialogPrimitive.Content>
>(({ className, children, onOpenAutoFocus, ...props }, ref) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        ref={ref}
        onOpenAutoFocus={(event) => {
          // 默认初始焦点放在“取消”按钮，避免误触危险确认键（页面可传自己的 onOpenAutoFocus 覆盖）。
          if (onOpenAutoFocus) return;
          const cancel = wrapperRef.current?.querySelector<HTMLElement>('[data-alert-dialog-cancel]');
          if (cancel) {
            event.preventDefault();
            cancel.focus();
          }
        }}
        className={cn(
          'pointer-events-none fixed inset-0 z-alert flex items-center justify-center p-4 outline-none',
          className,
        )}
        {...props}
      >
        <div
          ref={wrapperRef}
          className="anim-pop pointer-events-auto w-[480px] max-w-[calc(100vw-32px)] rounded-overlay border border-line bg-surface p-6 shadow-dialog"
        >
          {children}
        </div>
      </AlertDialogPrimitive.Content>
    </AlertDialogPortal>
  );
});
AlertDialogContent.displayName = 'AlertDialogContent';

const AlertDialogTitle = forwardRef<
  HTMLHeadingElement,
  ComponentProps<typeof AlertDialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Title
    ref={ref}
    className={cn('type-section text-ink', className)}
    {...props}
  />
));
AlertDialogTitle.displayName = 'AlertDialogTitle';

const AlertDialogDescription = forwardRef<
  HTMLParagraphElement,
  ComponentProps<typeof AlertDialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Description
    ref={ref}
    className={cn('mt-2 type-body-dense text-muted', className)}
    {...props}
  />
));
AlertDialogDescription.displayName = 'AlertDialogDescription';

const AlertDialogCancel = forwardRef<
  HTMLButtonElement,
  ComponentProps<typeof AlertDialogPrimitive.Cancel>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Cancel
    ref={ref}
    data-alert-dialog-cancel=""
    className={cn(
      'inline-flex h-control-backend items-center justify-center gap-2 whitespace-nowrap rounded-control border border-control bg-surface px-4 type-button text-ink transition-colors duration-feedback hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text',
      className,
    )}
    {...props}
  />
));
AlertDialogCancel.displayName = 'AlertDialogCancel';

interface AlertDialogActionProps extends ComponentProps<typeof AlertDialogPrimitive.Action> {  /** 不可逆动作（注销、硬删地址）传 destructive；可逆动作默认 primary。 */
  variant?: 'primary' | 'destructive';
}

const AlertDialogAction = forwardRef<HTMLButtonElement, AlertDialogActionProps>(
  ({ className, variant = 'primary', ...props }, ref) => (
    <AlertDialogPrimitive.Action
      ref={ref}
      className={cn(
        'inline-flex h-control-backend items-center justify-center gap-2 whitespace-nowrap rounded-control px-4 type-button transition-colors duration-feedback focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text',
        variant === 'destructive'
          ? 'bg-danger text-on-primary hover:ring-2 hover:ring-inset hover:ring-danger'
          : 'bg-primary text-primary-foreground hover:bg-primary-hover',
        className,
      )}
      {...props}
    />
  ),
);
AlertDialogAction.displayName = 'AlertDialogAction';

/** 标准三段结构：标题 + 描述 + 底部按钮行（取消在左，窄屏纵排全宽）。 */
export function AlertDialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div className={cn('mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...props} />
  );
}

export function AlertDialogBody({ className, children, ...props }: ComponentProps<'div'> & { children: ReactNode }) {
  return (
    <div className={cn('flex flex-col gap-4', className)} {...props}>
      {children}
    </div>
  );
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
};
