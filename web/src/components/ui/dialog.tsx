import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Children,
  Fragment,
  cloneElement,
  forwardRef,
  isValidElement,
  useContext,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react';

import { Icon } from '@/components/ui/icon';
import { resolveLabels, type LabelSurface, type PrimitiveLabels } from '@/components/ui/labels';
import {
  OverlayFocusContext,
  applyOverlayCloseAutoFocus,
  applyOverlayOpenAutoFocus,
  useOverlayFocusRoot,
} from '@/lib/use-overlay-focus';
import { cn } from '@/lib/utils';

/**
 * Dialog（04 规范 §8 / M7 / M8 / B-5 / B-6）：非破坏性中短表单。
 * 固定 DialogHeader / DialogFooter + min-h-0 flex-1 overflow-y-auto 的 DialogBody 滚动槽（唯一滚动区）；
 * 支持 <form> 直包 DialogContent（form 直挂面板 flex 子项，内部自动整理头/滚动体/脚，不套第二个 p-6 滚动 div）；
 * 关闭钮 DOM 位于滚动内容之前；窄屏 footer 用 flex-col 使视觉顺序与 Tab/DOM 顺序一致；
 * B-6 默认初始焦点：内容区第一个非关闭钮表单控件，无表单控件则聚焦标题（tabIndex=-1）；
 * 打开前记录 activeElement，关闭时 Radix 无有效 trigger 目标则回退聚焦该元素。
 */
function Dialog({
  onOpenChange,
  children,
  ...rootProps
}: ComponentProps<typeof DialogPrimitive.Root>) {
  const { contextValue, handleOpenChange } = useOverlayFocusRoot({
    open: rootProps.open,
    defaultOpen: rootProps.defaultOpen,
    onOpenChange,
  });

  return (
    <OverlayFocusContext.Provider value={contextValue}>
      <DialogPrimitive.Root {...rootProps} onOpenChange={handleOpenChange}>
        {children}
      </DialogPrimitive.Root>
    </OverlayFocusContext.Provider>
  );
}
Dialog.displayName = 'Dialog';

const DialogTrigger = forwardRef<
  HTMLButtonElement,
  ComponentProps<typeof DialogPrimitive.Trigger>
>(({ ...props }, ref) => {
  const { triggerRef } = useContext(OverlayFocusContext);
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

/**
 * DialogBody（B-5 / B-6 滚动槽位约束）：本组件必须是 `<form>` 或 `DialogContent` 的直接 JSX 子节点（可经 Fragment）。
 * 不要把 DialogHeader / DialogBody / DialogFooter 封装进自定义子组件再传给 DialogContent ——
 * arrangeDialogSlots 只在直接 JSX 子节点（含 Fragment 展开）层级识别槽位，封装进自定义子组件会导致识别不到 DialogBody、
 * 进而把子组件整体当作正文卷进自动生成的滚动区（头脚随之滚走）。外层 DialogContent 亦同此约束。
 */
const DialogBody = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-slot="dialog-body"
    data-overlay-body=""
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

/**
 * DialogContent（B-5 槽位约束）：DialogHeader / DialogBody / DialogFooter 必须是 `<form>` 或 `DialogContent` 的
 * 直接 JSX 子节点（可经 Fragment），不要封装进自定义子组件。否则 arrangeDialogSlots 无法识别 header/footer/body，
 * 头脚会被卷进自动生成的滚动区而随正文一起滚动，破坏固定头脚与唯一滚动区约束。
 */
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
    const focusContext = useContext(OverlayFocusContext);
    const { panelRef } = focusContext;

    return (
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={ref}
          onOpenAutoFocus={(event) => {
            applyOverlayOpenAutoFocus(event, panelRef.current, onOpenAutoFocus);
          }}
          onCloseAutoFocus={(event) => {
            applyOverlayCloseAutoFocus(event, focusContext, onCloseAutoFocus);
          }}
          className={cn(
            'anim-pop pointer-events-none fixed inset-0 z-dialog flex items-center justify-center p-4 outline-none',
            className,
          )}
          {...props}
        >
          <div
            ref={(node) => {
              panelRef.current = node;
            }}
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
    data-overlay-title=""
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
