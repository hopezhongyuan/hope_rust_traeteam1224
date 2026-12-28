import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { forwardRef, useState, type ComponentProps } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * Checkbox（04 规范 §3.3 / 补遗 §2.1–2.3）：
 * 16x16 外框 + rounded-check（4px 令牌微圆角，禁 rounded-sm/rounded-badge）+ 主色选中白勾；
 * 框内勾 check / 半选 minus 用受控 indicator（唯一 12px 类 + 3.5 线宽补偿），不叠外部 size-* 类；
 * M5：disabled 与 checked/indeterminate 组合态用更高优先级组合变体，避免禁用勾选仍呈主色实底。
 */
const Checkbox = forwardRef<HTMLButtonElement, ComponentProps<typeof CheckboxPrimitive.Root>>(
  ({ className, onCheckedChange, ...props }, ref) => {
    // 支持非受控 defaultChecked（含 'indeterminate'）：未传受控 checked 时跟踪内部选中态，
    // 图标按有效选中态取横杠 minus 或勾 check；受控场景以 props.checked 为准。
    const isControlled = props.checked !== undefined;
    const [uncontrolledChecked, setUncontrolledChecked] = useState<boolean | 'indeterminate'>(
      props.defaultChecked ?? false,
    );
    const effectiveChecked = isControlled ? props.checked : uncontrolledChecked;
    return (
      <CheckboxPrimitive.Root
        ref={ref}
        {...props}
        onCheckedChange={(next) => {
          if (!isControlled) setUncontrolledChecked(next);
          onCheckedChange?.(next);
        }}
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
        <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
          <Icon
            name={effectiveChecked === 'indeterminate' ? 'minus' : 'check'}
            indicator
            aria-hidden="true"
          />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
    );
  },
);
Checkbox.displayName = 'Checkbox';

export { Checkbox };
