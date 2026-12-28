import * as ToastPrimitive from '@radix-ui/react-toast';
import { cva, type VariantProps } from 'class-variance-authority';
import {
  createContext,
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ComponentProps,
} from 'react';

import { Icon, type IconName } from '@/components/ui/icon';
import {
  formatLabel,
  resolveLabels,
  type LabelSurface,
  type PrimitiveLabels,
} from '@/components/ui/labels';
import { cn } from '@/lib/utils';

/**
 * Toast（04 规范 §7.2 / M3 / M7）：
 * - 同屏渲染的 open Toast Root 恒 <=3：超过 3 条时前 2 条独立展示（优先带 action 与 danger），
 *   其余折叠进第 3 个位置的汇总卡（不并排渲染第 4 条，全 danger 也折叠）。
 * - 淘汰/收纳保护带 action 的项：带 action 项优先占独立展示位，普通入队绝不因溢出静默删除带 action 项。
 * - 底部偏移 CSS 变量（--toast-bottom-offset / --toast-compact-bottom-offset）避开 z-bottom-bar(30) 固定底栏与移动导航底栏。
 * - 白底不透明 + 发丝边框 + popover 阴影，关闭按钮 H5 >=44px，aria-label 按端可配置。
 */
const toastVariants = cva(
  'anim-pop pointer-events-auto relative flex w-full items-start gap-3 rounded-panel border border-line bg-surface p-4 shadow-popover',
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

const MAX_VISIBLE_TOASTS = 3;
const MAX_STORED_NON_ACTION_TOASTS = 50;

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

function emit() {
  for (const listener of listeners) listener([...toasts]);
}

/**
 * 可见选择：open 条数 <=3 时原样输出；>3 时按 action > danger > 其他 的稳定优先级取前 2 条独立展示，
 * 其余全部放入第 3 个位置的汇总卡 overflow（渲染的 Root 数恒 <=3）。
 */
export function selectVisibleToasts(items: readonly ToastItem[]): {
  individuals: ToastItem[];
  overflow: ToastItem[];
} {
  const active = items.filter((item) => item.open);
  if (active.length <= MAX_VISIBLE_TOASTS) {
    return { individuals: active, overflow: [] };
  }
  const rank = (item: ToastItem) => (item.action ? 0 : item.variant === 'danger' ? 1 : 2);
  const sorted = [...active].sort((a, b) => rank(a) - rank(b));
  return { individuals: sorted.slice(0, 2), overflow: sorted.slice(2) };
}

/** 模块级 toast 总线：非组件代码（如请求封装）也能触发统一展示。 */
export function toast(options: ToastOptions): void {
  const key = `${options.variant ?? 'default'}|${options.title}|${options.description ?? ''}`;
  if (toasts.some((item) => item.key === key && item.open)) return;
  toastCounter += 1;
  const item: ToastItem = { ...options, id: `toast-${toastCounter}`, key, open: true };
  let next = [...toasts, item];
  // 内存保护上限只清理最旧的无 action 普通消息；带 action 的项绝不因入队淘汰丢失。
  const nonActionOpen = next.filter((existing) => existing.open && !existing.action);
  if (nonActionOpen.length > MAX_STORED_NON_ACTION_TOASTS) {
    const evictIds = new Set(
      nonActionOpen
        .slice(0, nonActionOpen.length - MAX_STORED_NON_ACTION_TOASTS)
        .map((existing) => existing.id),
    );
    next = next.filter((existing) => !evictIds.has(existing.id));
  }
  toasts = next;
  emit();
}

export function dismissToast(id: string): void {
  toasts = toasts.map((item) => (item.id === id ? { ...item, open: false } : item));
  emit();
  window.setTimeout(() => {
    toasts = toasts.filter((item) => item.id !== id);
    emit();
  }, 200);
}

function dismissMany(ids: readonly string[]): void {
  const idSet = new Set(ids);
  toasts = toasts.map((item) => (idSet.has(item.id) ? { ...item, open: false } : item));
  emit();
  window.setTimeout(() => {
    toasts = toasts.filter((item) => !idSet.has(item.id));
    emit();
  }, 200);
}

/** 仅测试使用：清空模块级栈，避免用例间状态泄漏。 */
export function resetToasts(): void {
  toasts = [];
  emit();
}

const ToastViewportContext = createContext<{ viewport: string } | null>(null);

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
>(({ className, item, ...props }, ref) => (
  <ToastPrimitive.Root
    ref={ref}
    data-slot="toast"
    open={item.open}
    onOpenChange={(open) => {
      if (!open) dismissToast(item.id);
    }}
    duration={item.durationMs ?? TOAST_DURATION_MS[item.variant ?? 'default']}
    className={cn(toastVariants({ variant: item.variant }), className)}
    {...props}
  />
));
Toast.displayName = 'Toast';

const ToastTitle = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof ToastPrimitive.Title>
>(({ className, ...props }, ref) => (
  <ToastPrimitive.Title ref={ref} className={cn('type-button text-ink', className)} {...props} />
));
ToastTitle.displayName = 'ToastTitle';

const ToastDescription = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof ToastPrimitive.Description>
>(({ className, ...props }, ref) => (
  <ToastPrimitive.Description
    ref={ref}
    className={cn('type-body-dense font-normal text-muted', className)}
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
      aria-label={closeLabel ?? resolveLabels('buyer').closeNotification}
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
  surface = 'buyer',
  labels,
  closeLabel,
  bottomOffset = 0,
  compactBottomOffset,
}: ToasterProps) {
  const items = useToasts();
  const resolved = resolveLabels(surface, labels);
  const ariaClose = closeLabel ?? resolved.closeNotification;
  const { individuals, overflow } = selectVisibleToasts(items);
  const viewportContext = useMemo(() => ({ viewport: 'toast-viewport' }), []);
  const viewportStyle = {
    '--toast-bottom-offset': toCssLength(bottomOffset),
    '--toast-compact-bottom-offset': toCssLength(compactBottomOffset ?? bottomOffset),
  } as CSSProperties;

  return (
    <ToastViewportContext.Provider value={viewportContext}>
      <ToastProvider>
        {individuals.map((item) => (
          <Toast key={item.id} item={item}>
            <Icon
              name={TOAST_ICON[item.variant ?? 'default']}
              size="md"
              className={cn('shrink-0', TOAST_ICON_CLASS[item.variant ?? 'default'])}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1 pr-10">
              <ToastTitle>{item.title}</ToastTitle>
              {item.description ? (
                <ToastDescription>{item.description}</ToastDescription>
              ) : null}
              <ToastAction item={item} />
            </div>
            <ToastClose closeLabel={ariaClose} />
          </Toast>
        ))}
        {overflow.length > 0 ? (
          <ToastPrimitive.Root
            data-slot="toast"
            data-toast-summary="true"
            open
            duration={Infinity}
            onOpenChange={(open) => {
              if (!open) dismissMany(overflow.map((item) => item.id));
            }}
            className={cn(toastVariants({ variant: 'default' }))}
          >
            <Icon name="info" size="md" className="shrink-0 text-focus" />
            <div className="flex min-w-0 flex-1 flex-col gap-1 pr-10">
              <ToastTitle>
                {formatLabel(resolved.toastOverflow, { count: overflow.length })}
              </ToastTitle>
              <ToastDescription>
                {overflow
                  .slice(0, 3)
                  .map((item) => item.title)
                  .join(' · ')}
              </ToastDescription>
            </div>
            <ToastClose closeLabel={ariaClose} />
          </ToastPrimitive.Root>
        ) : null}
        <ToastViewport style={viewportStyle} />
      </ToastProvider>
    </ToastViewportContext.Provider>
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
