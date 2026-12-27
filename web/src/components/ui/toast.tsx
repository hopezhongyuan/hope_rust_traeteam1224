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

import { cn } from '@/lib/utils';

const toastVariants = cva(
  'pointer-events-auto relative flex w-full items-center justify-between gap-4 rounded-panel border p-4 shadow-lg transition-all data-[state=open]:animate-in data-[state=closed]:animate-out data-[swipe=end]:animate-out data-[state=closed]:opacity-0',
  {
    variants: {
      variant: {
        default: 'border-line bg-surface text-ink',
        success: 'border-success bg-surface text-ink',
        danger: 'border-danger bg-surface text-ink',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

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
  toastCounter += 1;
  const id = `toast-${toastCounter}`;
  toasts = [...toasts.slice(-4), { ...options, id, open: true }];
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
      'fixed bottom-0 right-0 z-100 flex max-h-dvh w-full max-w-100 flex-col-reverse gap-2 p-4 outline-none',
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
      duration={item.durationMs ?? 5000}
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
  <ToastPrimitive.Title ref={ref} className={cn('text-backend font-medium', className)} {...props} />
));
ToastTitle.displayName = 'ToastTitle';

const ToastDescription = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof ToastPrimitive.Description>
>(({ className, ...props }, ref) => (
  <ToastPrimitive.Description
    ref={ref}
    className={cn('text-caption text-muted [&_strong]:text-ink', className)}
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
      className="inline-flex h-8 shrink-0 items-center rounded-badge border border-line px-3 text-caption font-medium text-ink transition-colors duration-feedback hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      {item.action.label}
    </ToastPrimitive.Action>
  );
}

function ToastClose() {
  return (
    <ToastPrimitive.Close
      aria-label="关闭提示"
      className="absolute right-2 top-2 rounded-badge p-1 text-control transition-colors duration-feedback hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      ✕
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
            <div className="flex flex-col gap-1">
              <ToastTitle>{item.title}</ToastTitle>
              {item.description ? (
                <ToastDescription>
                  <strong>{item.description}</strong>
                </ToastDescription>
              ) : null}
            </div>
            <ToastAction item={item} />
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
