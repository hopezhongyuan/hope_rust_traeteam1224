import { createContext, useCallback, useLayoutEffect, useMemo, useRef } from 'react';

/**
 * Dialog 与 Drawer 共享的焦点圈定与返回（04 规范 §8.1 L232 / B-6 / M-1 / M-2）：
 * - Trigger 登记 triggerRef；无 Trigger 外部受控打开时记录打开前外部 origin；
 * - 打开默认聚焦 body 内首个可用 input/select/textarea，否则聚焦标题（tabIndex=-1）；
 * - 关闭优先回焦 trigger，其次回退 origin；尊重调用方 onOpenAutoFocus / onCloseAutoFocus 与 preventDefault；
 * - origin 记录只排除本实例自己的面板内部（panelRef.contains(active)），
 *   允许外层 Dialog 或外层 Drawer 内的普通按钮作为二级弹窗的 origin。
 */
export interface MutableElementRef<T extends HTMLElement = HTMLElement> {
  current: T | null;
}

export interface OverlayFocusContextValue {
  originRef: MutableElementRef;
  triggerRef: MutableElementRef;
  panelRef: MutableElementRef;
}

export const OverlayFocusContext = createContext<OverlayFocusContextValue>({
  originRef: { current: null },
  triggerRef: { current: null },
  panelRef: { current: null },
});

const FORM_CONTROL_SELECTOR =
  'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])';

export interface OverlayFocusRootOptions {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
}

export function useOverlayFocusRoot({ open, defaultOpen, onOpenChange }: OverlayFocusRootOptions) {
  const originRef = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const openStateRef = useRef(Boolean(open ?? defaultOpen ?? false));
  const prevOpenRef = useRef(Boolean(open ?? defaultOpen ?? false));

  const recordOrigin = useCallback(() => {
    if (typeof document === 'undefined') return;
    const active = document.activeElement;
    if (
      !(active instanceof HTMLElement) ||
      active === document.body ||
      active === document.documentElement ||
      !active.isConnected
    ) {
      return;
    }
    const ownPanel = panelRef.current;
    if (ownPanel && ownPanel.contains(active)) return;
    originRef.current = active;
  }, []);

  // 父级 useLayoutEffect 早于子级 FocusScope 被动 effect 执行，打开提交时 document.activeElement 仍是打开前焦点。
  useLayoutEffect(() => {
    const currentOpen = open !== undefined ? open : openStateRef.current;
    if (!currentOpen || !prevOpenRef.current) {
      recordOrigin();
    }
    prevOpenRef.current = currentOpen;
    openStateRef.current = currentOpen;
  });

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) recordOrigin();
      openStateRef.current = nextOpen;
      prevOpenRef.current = nextOpen;
      onOpenChange?.(nextOpen);
    },
    [onOpenChange, recordOrigin],
  );

  const contextValue = useMemo<OverlayFocusContextValue>(
    () => ({ originRef, triggerRef, panelRef }),
    [],
  );

  return { contextValue, handleOpenChange };
}

export function applyOverlayOpenAutoFocus(
  event: Event,
  panel: HTMLElement | null,
  userHandler?: ((event: Event) => void) | undefined,
): void {
  userHandler?.(event);
  if (event.defaultPrevented || !panel) return;

  const body =
    panel.querySelector<HTMLElement>('[data-overlay-body]') ??
    panel.querySelector<HTMLElement>('[data-slot="dialog-body"]') ??
    panel;
  const formControl = body.querySelector<HTMLElement>(FORM_CONTROL_SELECTOR);
  if (formControl) {
    event.preventDefault();
    formControl.focus();
    return;
  }

  const title =
    panel.querySelector<HTMLElement>('[data-overlay-title]') ??
    panel.querySelector<HTMLElement>('[data-slot="dialog-title"]');
  if (title) {
    event.preventDefault();
    title.focus();
  }
}

export function applyOverlayCloseAutoFocus(
  event: Event,
  focusContext: OverlayFocusContextValue,
  userHandler?: ((event: Event) => void) | undefined,
): void {
  userHandler?.(event);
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
}
