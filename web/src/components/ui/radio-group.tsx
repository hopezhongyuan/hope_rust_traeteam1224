import * as RadioGroupPrimitive from '@radix-ui/react-radio-group';
import { forwardRef, type ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * RadioGroup（04 规范 §3.3）：审核 approve/reject 决策卡等互斥选择；
 * 初始 value=undefined 时两者均不选；方向键切换由 Radix 提供。
 */
const RadioGroup = forwardRef<HTMLDivElement, ComponentProps<typeof RadioGroupPrimitive.Root>>(
  ({ className, ...props }, ref) => (
    <RadioGroupPrimitive.Root
      ref={ref}
      className={cn('grid gap-2 outline-none', className)}
      {...props}
    />
  ),
);
RadioGroup.displayName = 'RadioGroup';

const RadioGroupItem = forwardRef<
  HTMLButtonElement,
  ComponentProps<typeof RadioGroupPrimitive.Item>
>(({ className, ...props }, ref) => (
  <RadioGroupPrimitive.Item
    ref={ref}
    className={cn(
      'group size-4 shrink-0 rounded-full border border-control bg-surface transition-colors duration-feedback',
      'hover:not-disabled:bg-fill',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2',
      'disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary',
      'data-[state=checked]:border-primary',
      'disabled:data-[state=checked]:border-line disabled:data-[state=checked]:bg-surface-secondary',
      className,
    )}
    {...props}
  >
    <RadioGroupPrimitive.Indicator className="flex items-center justify-center">
      <span className="size-2 rounded-full bg-primary group-disabled:bg-disabled-text" aria-hidden="true" />
    </RadioGroupPrimitive.Indicator>
  </RadioGroupPrimitive.Item>
));
RadioGroupItem.displayName = 'RadioGroupItem';

export { RadioGroup, RadioGroupItem };
