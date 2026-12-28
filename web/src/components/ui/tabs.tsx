import * as TabsPrimitive from '@radix-ui/react-tabs';
import { forwardRef, type ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * Tabs / 分段控件（04 规范 §3.3 / M1）：槽 surfaceSecondary + 内项 media 圆角满足同心圆；
 * 选中白底 text-primary + border-line 发丝边框（拍板 5：shadow-card 只给独立信息卡，分段控件不用阴影）；
 * 键盘左右方向键切换由 Radix 提供。TabsList 横向可滚且不溢出容器，H5 触控 >=44px。
 */
const Tabs = TabsPrimitive.Root;

const TabsList = forwardRef<HTMLDivElement, ComponentProps<typeof TabsPrimitive.List>>(
  ({ className, ...props }, ref) => (
    <TabsPrimitive.List
      ref={ref}
      className={cn(
        'inline-flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-panel bg-surface-secondary p-1',
        className,
      )}
      {...props}
    />
  ),
);
TabsList.displayName = 'TabsList';

const TabsTrigger = forwardRef<HTMLButtonElement, ComponentProps<typeof TabsPrimitive.Trigger>>(
  ({ className, ...props }, ref) => (
    <TabsPrimitive.Trigger
      ref={ref}
      className={cn(
        'inline-flex h-control-backend items-center justify-center gap-2 whitespace-nowrap rounded-media border border-transparent px-3 type-button text-muted transition-colors duration-feedback max-compact:min-h-11',
        'hover:not-disabled:text-ink',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
        'disabled:cursor-not-allowed disabled:text-disabled-text',
        'data-[state=active]:border-line data-[state=active]:bg-surface data-[state=active]:text-primary',
        className,
      )}
      {...props}
    />
  ),
);
TabsTrigger.displayName = 'TabsTrigger';

const TabsContent = forwardRef<HTMLDivElement, ComponentProps<typeof TabsPrimitive.Content>>(
  ({ className, ...props }, ref) => (
    <TabsPrimitive.Content
      ref={ref}
      className={cn('outline-none focus-visible:ring-2 focus-visible:ring-focus', className)}
      {...props}
    />
  ),
);
TabsContent.displayName = 'TabsContent';

export { Tabs, TabsContent, TabsList, TabsTrigger };
