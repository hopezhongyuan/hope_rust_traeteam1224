import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog';
import type { VariantProps } from 'class-variance-authority';
import { forwardRef, type ComponentProps, type ReactNode, useRef } from 'react';

import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * AlertDialog（04 规范 §8.1 / M6）：后果动作确认（锁定/注销/暂停/删除/重放/放弃修改）。
 * 与 Dialog 的差异：默认初始焦点在“取消”、可叠在 Drawer/Dialog 之上（z 60/61）、
 * 确认按钮文案必须是具体动作而非“确定”；不可逆动作用 destructive 变体。
 * 按钮统一走 buttonVariants（支持 size 含 risk 档），内容卡 max-h 受限且 body 内部滚动。
 */
const AlertDialog = AlertDialogPrimitive.Root;
const AlertDialogTrigger = AlertDialogPrimitive.Trigger;
const AlertDialogPortal = AlertDialogPrimitive.Portal;

type ButtonVariantProps = VariantProps<typeof buttonVariants>;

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
          // B-8：先调用调用方回调（不吞回调），回调 preventDefault 时放弃默认聚焦 Cancel。
          onOpenAutoFocus?.(event);
          if (event.defaultPrevented) return;
          const cancel = wrapperRef.current?.querySelector<HTMLElement>('[data-alert-dialog-cancel]');
          if (cancel) {
            event.preventDefault();
            cancel.focus();
          }
        }}
        className={cn(
          'anim-pop pointer-events-none fixed inset-0 z-alert flex items-center justify-center p-4 outline-none',
          className,
        )}
        {...props}
      >
        <div
          ref={wrapperRef}
          className="pointer-events-auto flex max-h-[min(85dvh,calc(100dvh-32px))] w-[480px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-overlay border border-line bg-surface shadow-dialog"
        >
          <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">{children}</div>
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

type AlertDialogButtonBaseProps = Omit<ComponentProps<typeof AlertDialogPrimitive.Cancel>, 'children'>;

export interface AlertDialogCancelProps extends AlertDialogButtonBaseProps {
  size?: ButtonVariantProps['size'];
  variant?: ButtonVariantProps['variant'];
  children?: ReactNode;
}

const AlertDialogCancel = forwardRef<HTMLButtonElement, AlertDialogCancelProps>(
  ({ className, size = 'risk', variant = 'secondary', ...props }, ref) => (
    <AlertDialogPrimitive.Cancel
      ref={ref}
      data-alert-dialog-cancel=""
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  ),
);
AlertDialogCancel.displayName = 'AlertDialogCancel';

export interface AlertDialogActionProps
  extends Omit<ComponentProps<typeof AlertDialogPrimitive.Action>, 'children'> {
  /** 不可逆动作（注销、硬删地址）传 destructive；可逆动作默认 primary。 */
  variant?: 'primary' | 'destructive';
  size?: ButtonVariantProps['size'];
  children?: ReactNode;
}

const AlertDialogAction = forwardRef<HTMLButtonElement, AlertDialogActionProps>(
  ({ className, variant = 'primary', size = 'risk', ...props }, ref) => (
    <AlertDialogPrimitive.Action
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  ),
);
AlertDialogAction.displayName = 'AlertDialogAction';

/** 标准三段结构：标题 + 描述 + 底部按钮行（取消在左，窄屏 flex-col 纵排与 Tab 顺序一致）。 */
export function AlertDialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end [&>*]:w-full sm:[&>*]:w-auto',
        className,
      )}
      {...props}
    />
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
