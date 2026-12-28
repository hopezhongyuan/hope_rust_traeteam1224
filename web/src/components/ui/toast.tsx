import * as ToastPrimitive from '@radix-ui/react-toast';
import { cva, type VariantProps } from 'class-variance-authority';
import {
  forwardRef,
  useCallback,
  useEffect,
  useState,
  type CSSProperties,
  type ComponentProps,
} from 'react';

import { Icon, type IconName } from '@/components/ui/icon';
import {
  resolveLabels,
  type LabelSurface,
  type PrimitiveLabels,
} from '@/components/ui/labels';
import { cn } from '@/lib/utils';

/**
 * Toast（04 规范 §7.2 / B-1 / B-2 / B-3 / B-4，Hope 裁决替代 M3 折叠汇总路线）：
 * - open 条数硬约束 <=3，不做折叠汇总卡：新消息入队后 open >3 时优先挤掉最旧的非 action/非 danger 项；
 *   全部为非 action/非 danger 以外的保护项（带 action 或 danger）时，按「非 danger 的 action 项 → 非 action 的 danger 项 → 带 action 的 danger 项」
 *   顺序挤最旧兜底，保证同屏 open 恒 <=3。
 * - 被淘汰/关闭的项只把 open 置 false 并在短暂退出窗口后从 store 清除；Toaster 渲染 store 返回的 items（含刚置 open=false 的项），
 *   open 交给 Radix Root 驱动 data-state="closed"（.anim-toast 退出 toast-out 纯 opacity 140ms，进入 toast-in 200ms）。
 * - 相同文案 + 相同 options.dedupeKey（对象 key）去重；每条保留项各挂自己的 duration（不设 duration=Infinity）。
 * - 标题与正文 break-words + [overflow-wrap:anywhere]，文字容器 pr-10 max-compact:pr-12 避让右上角关闭钮（H5 44px）。
 * - 播报前缀经 ToastProvider label 本地化（labels.toastLabel：buyer Notification / supplier、admin 通知）。
 */
const toastVariants = cva(
  'anim-toast pointer-events-auto relative flex w-full items-start gap-3 rounded-panel border border-line bg-surface p-4 shadow-popover',
  {
    variants: {
      variant: {
        default: '',
        success: '',
        info: '',
        warning: '',
        danger: '',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

const TOAST_ICON: Record<NonNullable<VariantProps<typeof toastVariants>['variant']>, IconName> = {
  default: 'info',
  success: 'check-circle',
  info: 'info',
  warning: 'alert-triangle',
  danger: 'alert-circle',
};

const TOAST_ICON_CLASS: Record<NonNullable<VariantProps<typeof toastVariants>['variant']>, string> = {
  default: 'text-muted',
  success: 'text-success',
  info: 'text-focus',
  warning: 'text-warning',
  danger: 'text-danger',
};

/** 默认时长（04 规范 §7.2）：success 4s / info 5s / warning 6s / danger 8s。 */
const TOAST_DURATION_MS: Record<NonNullable<VariantProps<typeof toastVariants>['variant']>, number> = {
  default: 5000,
  success: 4000,
  info: 5000,
  warning: 6000,
  danger: 8000,
};

const MAX_OPEN_TOASTS = 3;
/** 退出动画 140ms 播完后兜底清理 store 的时长（ms），Radix Presence 正常会在 animationend 先卸载 DOM。 */
const TOAST_EXIT_CLEANUP_MS = 180;

export interface ToastActionOptions {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: VariantProps<typeof toastVariants>['variant'];
  action?: ToastActionOptions;
  durationMs?: number;
  /** 对象 key：与文案共同参与去重（同文案同 dedupeKey 不重复堆叠，不同对象 key 各自展示）。 */
  dedupeKey?: string;
}

export interface ToastItem extends ToastOptions {
  id: string;
  key: string;
  open: boolean;
}

type Listener = (toasts: ToastItem[]) => void;

let toastCounter = 0;
let toasts: ToastItem[] = [];
const listeners = new Set<Listener>();
const removalTimers = new Map<string, number>();

function emit() {
  for (const listener of listeners) listener([...toasts]);
}

function scheduleRemoval(ids: readonly string[]): void {
  for (const id of ids) {
    const existingTimer = removalTimers.get(id);
    if (existingTimer !== undefined) window.clearTimeout(existingTimer);
    const timer = window.setTimeout(() => {
      removalTimers.delete(id);
      toasts = toasts.filter((item) => item.id !== id);
      emit();
    }, TOAST_EXIT_CLEANUP_MS);
    removalTimers.set(id, timer);
  }
}

/** 淘汰优先级数值越小越先被淘汰；同优先级保持入队顺序（最旧优先）。 */
function evictionRank(item: ToastItem): number {
  if (!item.action && item.variant !== 'danger') return 0;
  if (item.variant !== 'danger') return 1;
  return item.action ? 3 : 2;
}

function selectEvictionIds(openItems: readonly ToastItem[]): string[] {
  if (openItems.length <= MAX_OPEN_TOASTS) return [];
  const overflowCount = openItems.length - MAX_OPEN_TOASTS;
  return openItems
    .map((item, index) => ({ item, index }))
    .sort((a, b) => evictionRank(a.item) - evictionRank(b.item) || a.index - b.index)
    .slice(0, overflowCount)
    .map(({ item }) => item.id);
}

/** 模块级 toast 总线：非组件代码（如请求封装）也能触发统一展示。 */
export function toast(options: ToastOptions): void {
  const key = `${options.variant ?? 'default'}|${options.title}|${options.description ?? ''}|${options.dedupeKey ?? ''}`;
  if (toasts.some((item) => item.key === key && item.open)) return;
  toastCounter += 1;
  const item: ToastItem = { ...options, id: `toast-${toastCounter}`, key, open: true };
  const next = [...toasts, item];
  const evictIds = selectEvictionIds(next.filter((existing) => existing.open));
  toasts =
    evictIds.length > 0
      ? next.map((existing) =>
          evictIds.includes(existing.id) ? { ...existing, open: false } : existing,
        )
      : next;
  emit();
  if (evictIds.length > 0) scheduleRemoval(evictIds);
}

export function dismissToast(id: string): void {
  const target = toasts.find((item) => item.id === id);
  if (!target) return;
  if (target.open) {
    toasts = toasts.map((item) => (item.id === id ? { ...item, open: false } : item));
    emit();
  }
  scheduleRemoval([id]);
}

/** 仅测试使用：清空模块级栈与待清理计时器，避免用例间状态泄漏。 */
export function resetToasts(): void {
  for (const timer of removalTimers.values()) window.clearTimeout(timer);
  removalTimers.clear();
  toasts = [];
  emit();
}

export function useToasts(): ToastItem[] {
  const [items, setItems] = useState<ToastItem[]>(toasts);
  useEffect(() => {
    listeners.add(setItems);
    return () => {
      listeners.delete(setItems);
    };
  }, []);
  return items;
}

const ToastProvider = ToastPrimitive.Provider;

const TOAST_VIEWPORT_CLASSES =
  'fixed bottom-[calc(24px_+_var(--toast-bottom-offset,0px))] right-6 z-toast flex max-h-dvh w-[360px] max-w-[calc(100vw-32px)] flex-col-reverse gap-2 outline-none max-compact:-translate-x-1/2 max-compact:bottom-[calc(16px_+_env(safe-area-inset-bottom)_+_var(--toast-compact-bottom-offset,0px))] max-compact:left-1/2 max-compact:right-auto';

const ToastViewport = forwardRef<
  HTMLOListElement,
  ComponentProps<typeof ToastPrimitive.Viewport>
>(({ className, style, ...props }, ref) => (
  <ToastPrimitive.Viewport
    ref={ref}
    className={cn(TOAST_VIEWPORT_CLASSES, className)}
    style={style}
    {...props}
  />
));
ToastViewport.displayName = 'ToastViewport';

const Toast = forwardRef<
  HTMLLIElement,
  ComponentProps<typeof ToastPrimitive.Root> & { item: ToastItem }
>(({ className, item, open, onOpenChange, duration, ...props }, ref) => (
  <ToastPrimitive.Root
    ref={ref}
    data-slot="toast"
    open={open ?? item.open}
    onOpenChange={(nextOpen) => {
      onOpenChange?.(nextOpen);
      if (!nextOpen) dismissToast(item.id);
    }}
    duration={duration ?? item.durationMs ?? TOAST_DURATION_MS[item.variant ?? 'default']}
    className={cn(toastVariants({ variant: item.variant }), className)}
    {...props}
  />
));
Toast.displayName = 'Toast';

const ToastTitle = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof ToastPrimitive.Title>
>(({ className, ...props }, ref) => (
  <ToastPrimitive.Title
    ref={ref}
    className={cn('type-button break-words text-ink [overflow-wrap:anywhere]', className)}
    {...props}
  />
));
ToastTitle.displayName = 'ToastTitle';

const ToastDescription = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof ToastPrimitive.Description>
>(({ className, ...props }, ref) => (
  <ToastPrimitive.Description
    ref={ref}
    className={cn(
      'type-body-dense break-words font-normal text-muted [overflow-wrap:anywhere]',
      className,
    )}
    {...props}
  />
));
ToastDescription.displayName = 'ToastDescription';

function ToastAction({ item, touch = true }: { item: ToastItem; touch?: boolean }) {
  if (!item.action) return null;
  return (
    <ToastPrimitive.Action
      altText={item.action.label}
      onClick={item.action.onClick}
      className={cn(
        'mt-1 inline-flex h-control-backend shrink-0 items-center rounded-control border border-control bg-surface px-3 type-button text-ink transition-colors duration-feedback hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
        touch && 'max-compact:min-h-11',
      )}
    >
      {item.action.label}
    </ToastPrimitive.Action>
  );
}

function ToastClose({ closeLabel, className }: { closeLabel?: string; className?: string }) {
  return (
    <ToastPrimitive.Close
      aria-label={closeLabel ?? resolveLabels().closeNotification}
      className={cn(
        'absolute right-2 top-2 flex size-8 max-compact:size-11 items-center justify-center rounded-control text-muted transition-colors duration-feedback hover:bg-fill hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
        className,
      )}
    >
      <Icon name="close" size="sm" />
    </ToastPrimitive.Close>
  );
}

function toCssLength(value: number | string): string {
  return typeof value === 'number' ? `${value}px` : value;
}

export interface ToasterProps {
  surface?: LabelSurface;
  labels?: Partial<PrimitiveLabels>;
  closeLabel?: string;
  /** 桌面底部额外偏移（px 或 CSS 长度），用于避开 z-30 固定底栏。 */
  bottomOffset?: number | string;
  /** 窄屏/移动底栏额外偏移（未传跟随 bottomOffset）；64px 移动导航栏建议传 80px 留出 16px 间距。 */
  compactBottomOffset?: number | string;
}

/** 应用根挂载一次。 */
export function Toaster({
  surface,
  labels,
  closeLabel,
  bottomOffset = 0,
  compactBottomOffset,
}: ToasterProps) {
  const items = useToasts();
  const resolved = resolveLabels(surface, labels);
  const ariaClose = closeLabel ?? resolved.closeNotification;
  const viewportStyle = {
    '--toast-bottom-offset': toCssLength(bottomOffset),
    '--toast-compact-bottom-offset': toCssLength(compactBottomOffset ?? bottomOffset),
  } as CSSProperties;

  return (
    <ToastProvider label={resolved.toastLabel}>
      {items.map((item) => (
        <Toast key={item.id} item={item}>
          <Icon
            name={TOAST_ICON[item.variant ?? 'default']}
            size="md"
            className={cn('shrink-0', TOAST_ICON_CLASS[item.variant ?? 'default'])}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1 pr-10 max-compact:pr-12">
            <ToastTitle>{item.title}</ToastTitle>
            {item.description ? (
              <ToastDescription>{item.description}</ToastDescription>
            ) : null}
            <ToastAction item={item} />
          </div>
          <ToastClose closeLabel={ariaClose} />
        </Toast>
      ))}
      <ToastViewport style={viewportStyle} label={resolved.toastViewportLabel} />
    </ToastProvider>
  );
}

export {
  Toast,
  ToastAction as ToastActionPrimitive,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  toastVariants,
};

/** 便捷封装：展示 ApiError 的统一文案（配合 presentApiError 使用）。 */
export function useToastApiError() {
  return useCallback((title: string, description: string, action?: ToastActionOptions) => {
    const options: ToastOptions = {
      title,
      description,
      variant: 'danger',
      durationMs: 7000,
    };
    if (action) options.action = action;
    toast(options);
  }, []);
}
