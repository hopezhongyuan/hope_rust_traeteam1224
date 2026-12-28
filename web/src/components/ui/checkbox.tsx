import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { forwardRef, type ComponentProps } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * Checkbox（04 规范 §3.3）：16px 方块 + 主色选中白勾。
 * M5：disabled 与 checked/indeterminate 组合态用更高优先级组合变体，
 * 避免 [data-state=checked] 与 :disabled 同特异性时被主色绿底覆盖。
 */
const Checkbox = forwardRef<HTMLButtonElement, ComponentProps<typeof CheckboxPrimitive.Root>>(
  ({ className, ...props }, ref) => (
    <CheckboxPrimitive.Root
      ref={ref}
      className={cn(
        'peer size-4 shrink-0 rounded-sm border border-control bg-surface transition-colors duration-feedback',
        'hover:not-disabled:bg-fill',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2',
        'disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text',
        'data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground',
        'data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground',
        'disabled:data-[state=checked]:border-line disabled:data-[state=checked]:bg-surface-secondary disabled:data-[state=checked]:text-disabled-text',
        'disabled:data-[state=indeterminate]:border-line disabled:data-[state=indeterminate]:bg-surface-secondary disabled:data-[state=indeterminate]:text-disabled-text',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
        <Icon
          name={props.checked === 'indeterminate' ? 'minus' : 'check'}
          size="sm"
          className="size-3"
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  ),
);
Checkbox.displayName = 'Checkbox';

export { Checkbox };
