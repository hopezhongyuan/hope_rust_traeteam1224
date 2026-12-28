import * as ToastPrimitive from '@radix-ui/react-toast';
import { cva, type VariantProps } from 'class-variance-authority';
import {
  createContext,
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
} from 'react';

import { Icon, type IconName } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * Toast（04 规范 §7.2）：短促辅助确认，不承载唯一关键结果。
 * 同屏最多 3 条、同文案去重；白底不透明 + 发丝边框 + popover 阴影；
 * 左侧状态线性图标，关闭按钮为 SVG（不用字面乘号字符伪图标）；进出场用集中 data-state 动画。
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

interface ToastItem extends ToastOptions {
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

/** 模块级 toast 总线：非组件代码（如请求封装）也能触发统一展示。 */
export function toast(options: ToastOptions): void {
  const key = `${options.variant ?? 'default'}|${options.title}|${options.description ?? ''}`;
  // 相同文案+对象的去重：不重复堆叠（已有时不再新增）。
  if (toasts.some((item) => item.key === key && item.open)) return;
  toastCounter += 1;
  const item: ToastItem = { ...options, id: `toast-${toastCounter}`, key, open: true };
  // 超过 3 条挤掉最旧的非 danger（错误需要用户处理，优先保留）。
  const overflow = toasts.filter((existing) => existing.open);
  if (overflow.length >= MAX_VISIBLE_TOASTS) {
    const evict = overflow.find((existing) => existing.variant !== 'danger');
    if (evict) toasts = toasts.filter((existing) => existing.id !== evict.id);
  }
  toasts = [...toasts, item];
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

const ToastViewport = forwardRef<
  HTMLOListElement,
  ComponentProps<typeof ToastPrimitive.Viewport>
>(({ className, ...props }, ref) => (
  <ToastPrimitive.Viewport
    ref={ref}
    className={cn(
      'fixed bottom-6 right-6 z-toast flex max-h-dvh w-[360px] max-w-[calc(100vw-32px)] flex-col-reverse gap-2 outline-none',
      'max-compact:-translate-x-1/2 max-compact:bottom-[calc(16px+env(safe-area-inset-bottom))] max-compact:left-1/2 max-compact:right-auto',
      className,
    )}
    {...props}
  />
));
ToastViewport.displayName = 'ToastViewport';

const Toast = forwardRef<HTMLLIElement, ComponentProps<typeof ToastPrimitive.Root> & { item: ToastItem }>(
  ({ className, item, ...props }, ref) => (
    <ToastPrimitive.Root
      ref={ref}
      open={item.open}
      onOpenChange={(open) => {
        if (!open) dismissToast(item.id);
      }}
      duration={item.durationMs ?? TOAST_DURATION_MS[item.variant ?? 'default']}
      className={cn(toastVariants({ variant: item.variant }), className)}
      {...props}
    />
  ),
);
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
    // 描述为普通字重 muted（修掉旧版整段 <strong> 的写法）。
    className={cn('type-body-dense font-normal text-muted', className)}
    {...props}
  />
));
ToastDescription.displayName = 'ToastDescription';

function ToastAction({ item }: { item: ToastItem }) {
  if (!item.action) return null;
  return (
    <ToastPrimitive.Action
      altText={item.action.label}
      onClick={item.action.onClick}
      className="inline-flex h-control-backend shrink-0 items-center rounded-control border border-control bg-surface px-3 type-button text-ink transition-colors duration-feedback hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      {item.action.label}
    </ToastPrimitive.Action>
  );
}

function ToastClose() {
  return (
    <ToastPrimitive.Close
      aria-label="关闭通知"
      className="absolute right-1.5 top-1.5 flex size-8 items-center justify-center rounded-control text-muted transition-colors duration-feedback hover:bg-fill hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      <Icon name="close" size="sm" />
    </ToastPrimitive.Close>
  );
}

/** 应用根挂载一次；视口样式由 context 提供以便单测覆盖。 */
export function Toaster() {
  const items = useToasts();
  const viewport = useMemo(() => ({ viewport: 'toast-viewport' }), []);
  return (
    <ToastViewportContext.Provider value={viewport}>
      <ToastProvider>
        {items.map((item) => (
          <Toast key={item.id} item={item}>
            <Icon
              name={TOAST_ICON[item.variant ?? 'default']}
              size="md"
              className={cn('mt-0.5', TOAST_ICON_CLASS[item.variant ?? 'default'])}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1 pr-8">
              <ToastTitle>{item.title}</ToastTitle>
              {item.description ? (
                <ToastDescription>{item.description}</ToastDescription>
              ) : null}
              <ToastAction item={item} />
            </div>
            <ToastClose />
          </Toast>
        ))}
        <ToastViewport />
      </ToastProvider>
    </ToastViewportContext.Provider>
  );
}

export { Toast, ToastAction as ToastActionPrimitive, ToastClose, ToastDescription, ToastProvider, ToastTitle, ToastViewport, toastVariants };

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
