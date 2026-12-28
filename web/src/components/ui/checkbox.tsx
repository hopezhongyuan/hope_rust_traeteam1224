import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { forwardRef, type ComponentProps } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * Checkbox（04 规范 §3.3 / 补遗 §2.1–2.3 / S-5）：
 * 16x16 外框 + rounded-check（4px 令牌微圆角，禁 rounded-sm/rounded-badge）+ 主色选中白勾；
 * 框内勾 check / 半选 minus 用受控 indicator（唯一 12px 类 + 3.5 线宽补偿），不叠外部 size-* 类；
 * S-5：图标显隐完全由 Indicator 的 data-state（group-data-[state=...]）驱动，不依赖受控 props.checked，
 * 非受控 defaultChecked="indeterminate" 与受控 checked="indeterminate" 均画横杠；
 * M5：disabled 与 checked/indeterminate 组合态用更高优先级组合变体，避免禁用勾选仍呈主色实底。
 */
const Checkbox = forwardRef<HTMLButtonElement, ComponentProps<typeof CheckboxPrimitive.Root>>(
  ({ className, ...props }, ref) => (
    <CheckboxPrimitive.Root
      ref={ref}
      {...props}
      className={cn(
        'peer size-4 shrink-0 rounded-check border border-control bg-surface transition-colors duration-feedback',
        'hover:not-disabled:bg-fill',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2',
        'disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text',
        'data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground',
        'data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground',
        'disabled:data-[state=checked]:border-line disabled:data-[state=checked]:bg-surface-secondary disabled:data-[state=checked]:text-disabled-text',
        'disabled:data-[state=indeterminate]:border-line disabled:data-[state=indeterminate]:bg-surface-secondary disabled:data-[state=indeterminate]:text-disabled-text',
        className,
      )}
    >
      <CheckboxPrimitive.Indicator className="group flex items-center justify-center text-current">
        <span className="hidden group-data-[state=checked]:block">
          <Icon name="check" indicator aria-hidden="true" />
        </span>
        <span className="hidden group-data-[state=indeterminate]:block">
          <Icon name="minus" indicator aria-hidden="true" />
        </span>
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  ),
);
Checkbox.displayName = 'Checkbox';

export { Checkbox };
