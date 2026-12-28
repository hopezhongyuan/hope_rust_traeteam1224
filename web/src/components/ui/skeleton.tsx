import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * Skeleton（02 规范 §5.3）：预占已知结构空间的静态占位块，aria-hidden；
 * 只做透明度脉冲（禁扫光），减少动效下自动静止。假按钮形状永远不是 <button>。
 * 32px 圆角方块命名为 icon-well（图标井占位），不命名 avatar（避免给无头像场景画假头像）。
 */
const skeletonVariants = cva('block bg-skeleton animate-skeleton', {
  variants: {
    variant: {
      text: 'h-4 w-full rounded-control',
      title: 'h-4 w-1/3 rounded-control',
      badge: 'h-6 w-16 rounded-badge',
      metric: 'h-6 w-20 rounded-control',
      card: 'h-24 w-full rounded-panel',
      row: 'h-12 w-full rounded-control',
      'icon-well': 'size-8 rounded-control',
    },
  },
  defaultVariants: { variant: 'text' },
});

export interface SkeletonProps extends ComponentProps<'div'>, VariantProps<typeof skeletonVariants> {}

export function Skeleton({ className, variant, ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(skeletonVariants({ variant, className }))}
      {...props}
    />
  );
}

export { skeletonVariants };
