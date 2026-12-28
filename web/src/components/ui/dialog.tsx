import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Children,
  Fragment,
  cloneElement,
  createContext,
  forwardRef,
  isValidElement,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react';

import { Icon } from '@/components/ui/icon';
import { resolveLabels, type LabelSurface, type PrimitiveLabels } from '@/components/ui/labels';
import { cn } from '@/lib/utils';

/**
 * Dialog（04 规范 §8 / M7 / M8 / B-5 / B-6）：非破坏性中短表单。
 * 固定 DialogHeader / DialogFooter + min-h-0 flex-1 overflow-y-auto 的 DialogBody 滚动槽（唯一滚动区）；
 * 支持 <form> 直包 DialogContent（form 直挂面板 flex 子项，内部自动整理头/滚动体/脚，不套第二个 p-6 滚动 div）；
 * 关闭钮 DOM 位于滚动内容之前；窄屏 footer 用 flex-col 使视觉顺序与 Tab/DOM 顺序一致；
 * B-6 默认初始焦点：内容区第一个非关闭钮表单控件，无表单控件则聚焦标题（tabIndex=-1）；
 * 打开前记录 activeElement，关闭时 Radix 无有效 trigger 目标则回退聚焦该元素。
 */
interface DialogFocusContextValue {
  originRef: { current: HTMLElement | null };
  triggerRef: { current: HTMLElement | null };
}

const DialogFocusContext = createContext<DialogFocusContextValue>({
  originRef: { current: null },
  triggerRef: { current: null },
});

function Dialog({
  onOpenChange,
  children,
  ...rootProps
}: ComponentProps<typeof DialogPrimitive.Root>) {
  const originRef = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const openStateRef = useRef(Boolean(rootProps.open ?? rootProps.defaultOpen ?? false));
  const prevOpenRef = useRef(Boolean(rootProps.open ?? rootProps.defaultOpen ?? false));

  const recordActiveOutside = () => {
    if (typeof document === 'undefined') return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      active.isConnected &&
      !active.closest('[role="dialog"]')
    ) {
      originRef.current = active;
    }
  };

  // 父级 useLayoutEffect 早于子级 FocusScope 被动 effect 执行，打开提交时 document.activeElement 仍是打开前焦点。
  useLayoutEffect(() => {
    const currentOpen = rootProps.open !== undefined ? rootProps.open : openStateRef.current;
    if (!currentOpen || !prevOpenRef.current) {
      recordActiveOutside();
    }
    prevOpenRef.current = currentOpen;
    openStateRef.current = currentOpen;
  });

  const contextValue = useMemo(() => ({ originRef, triggerRef }), []);

  return (
    <DialogFocusContext.Provider value={contextValue}>
      <DialogPrimitive.Root
        {...rootProps}
        onOpenChange={(nextOpen) => {
          if (nextOpen) recordActiveOutside();
          openStateRef.current = nextOpen;
          prevOpenRef.current = nextOpen;
          onOpenChange?.(nextOpen);
        }}
      >
        {children}
      </DialogPrimitive.Root>
    </DialogFocusContext.Provider>
  );
}
Dialog.displayName = 'Dialog';

const DialogTrigger = forwardRef<
  HTMLButtonElement,
  ComponentProps<typeof DialogPrimitive.Trigger>
>(({ ...props }, ref) => {
  const { triggerRef } = useContext(DialogFocusContext);
  return (
    <DialogPrimitive.Trigger
      ref={(node) => {
        triggerRef.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      }}
      {...props}
    />
  );
});
DialogTrigger.displayName = 'DialogTrigger';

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
  <div
    data-slot="dialog-body"
    className={cn('min-h-0 flex-1 overflow-y-auto p-6', className)}
    {...props}
  />
);
DialogBody.displayName = 'DialogBody';

const DialogHeader = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-slot="dialog-header"
    className={cn('flex shrink-0 flex-col gap-1 border-b border-line p-6 pr-16', className)}
    {...props}
  />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-slot="dialog-footer"
    className={cn(
      'flex shrink-0 flex-col gap-2 border-t border-line bg-surface p-4 sm:flex-row sm:justify-end',
      className,
    )}
    {...props}
  />
);
DialogFooter.displayName = 'DialogFooter';

export interface DialogContentProps extends ComponentProps<typeof DialogPrimitive.Content> {
  /** 覆盖右上角关闭按钮 aria-label（默认按 resolveLabelSurface 取 buyer Close / supplier 关闭）。 */
  closeLabel?: string;
  surface?: LabelSurface;
  labels?: Partial<PrimitiveLabels>;
}

function flattenSlotItems(items: ReactNode[]): ReactNode[] {
  const flat: ReactNode[] = [];
  for (const child of items) {
    if (isValidElement(child) && child.type === Fragment) {
      const fragmentChildren = (child.props as { children?: ReactNode }).children;
      flat.push(...flattenSlotItems(Children.toArray(fragmentChildren)));
    } else {
      flat.push(child);
    }
  }
  return flat;
}

function groupHeaderBodyFooter(rawItems: ReactNode[]): ReactNode {
  const items = flattenSlotItems(rawItems);
  // 显式传了 DialogBody 时尊重调用方槽位顺序；未传时自动把非 header/footer 子节点收进唯一 DialogBody 滚动槽。
  const hasExplicitBody = items.some(
    (child) => isValidElement(child) && child.type === DialogBody,
  );
  if (hasExplicitBody) return items;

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

function isFormElement(child: ReactNode): child is ReactElement<{ children?: ReactNode }> {
  return isValidElement(child) && child.type === 'form';
}

function arrangeDialogSlots(children: ReactNode): ReactNode {
  const items = flattenSlotItems(Children.toArray(children));
  // B-5：<form> 直包时 form 保持为内层面板直接子元素（应用 [&>form] flex 列壳规则），
  // 只在 form 内部整理 header/DialogBody/footer，不在外层再包 p-6 滚动 div。
  if (items.some(isFormElement)) {
    return items.map((child) => {
      if (!isFormElement(child)) return child;
      return cloneElement(
        child,
        {},
        groupHeaderBodyFooter(Children.toArray(child.props.children)),
      );
    });
  }
  return groupHeaderBodyFooter(items);
}

const DialogContent = forwardRef<HTMLDivElement, DialogContentProps>(
  (
    {
      className,
      children,
      closeLabel,
      surface,
      labels,
      onOpenAutoFocus,
      onCloseAutoFocus,
      ...props
    },
    ref,
  ) => {
    const ariaClose = closeLabel ?? resolveLabels(surface, labels).close;
    const panelRef = useRef<HTMLDivElement>(null);
    const focusContext = useContext(DialogFocusContext);

    return (
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={ref}
          onOpenAutoFocus={(event) => {
            onOpenAutoFocus?.(event);
            if (event.defaultPrevented) return;
            const panel = panelRef.current;
            if (!panel) return;
            const body = panel.querySelector<HTMLElement>('[data-slot="dialog-body"]') ?? panel;
            const formControl = body.querySelector<HTMLElement>(
              'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])',
            );
            if (formControl) {
              event.preventDefault();
              formControl.focus();
              return;
            }
            const title = panel.querySelector<HTMLElement>('[data-slot="dialog-title"]');
            if (title) {
              event.preventDefault();
              title.focus();
            }
          }}
          onCloseAutoFocus={(event) => {
            onCloseAutoFocus?.(event);
            if (event.defaultPrevented) return;
            const trigger = focusContext.triggerRef.current;
            const origin = focusContext.originRef.current;
            const target =
              trigger && trigger.isConnected
                ? trigger
                : origin && origin.isConnected
                  ? origin
                  : null;
            if (!target) return;
            event.preventDefault();
            target.focus();
          }}
          className={cn(
            'anim-pop pointer-events-none fixed inset-0 z-dialog flex items-center justify-center p-4 outline-none',
            className,
          )}
          {...props}
        >
          <div
            ref={panelRef}
            className="pointer-events-auto relative flex max-h-[min(85dvh,calc(100dvh-32px))] w-full max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-overlay border border-line bg-surface shadow-dialog sm:w-layout-dialog [&>form]:flex [&>form]:min-h-0 [&>form]:flex-1 [&>form]:flex-col [&>form]:overflow-hidden"
          >
            <DialogPrimitive.Close
              aria-label={ariaClose}
              data-dialog-close=""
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
    data-slot="dialog-title"
    tabIndex={-1}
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
