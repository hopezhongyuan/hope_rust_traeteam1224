import * as SelectPrimitive from '@radix-ui/react-select';
import { forwardRef, type ComponentProps } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * Select（04 规范 §3.3）：触发器同 Input 高度/字号/边框（按端变量）；
 * 弹层白底不透明（禁玻璃）+ panel 圆角 + popover 阴影；层级统一 z-alert(61)，
 * 保证从 Dialog(51)/Drawer(41) 内 portal 出来时浮层高于当前模态。
 */
const Select = SelectPrimitive.Root;
const SelectGroup = SelectPrimitive.Group;
const SelectValue = SelectPrimitive.Value;

const SelectTrigger = forwardRef<
  HTMLButtonElement,
  ComponentProps<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    className={cn(
      'flex h-(--token-height-field) w-full items-center justify-between gap-2 rounded-control border border-control bg-surface px-3 text-left text-(length:--token-field-text) leading-6 text-ink transition-colors duration-feedback max-compact:min-h-11',
      'data-[placeholder]:text-placeholder',
      'focus-visible:outline-none focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus',
      'disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text',
      'aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:border-danger aria-[invalid=true]:focus-visible:ring-focus',
      'hover:not-disabled:bg-fill [&_svg]:size-icon-sm [&_svg]:shrink-0',
      className,
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <Icon
        name="chevron-down"
        size="sm"
        className="text-muted transition-transform duration-feedback"
      />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = 'SelectTrigger';

const SelectContent = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof SelectPrimitive.Content>
>(({ className, children, position = 'popper', ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      ref={ref}
      position={position}
      sideOffset={4}
      collisionPadding={8}
      className={cn(
        'anim-enter z-alert max-h-[min(24rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-panel border border-line bg-surface text-ink shadow-popover',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = 'SelectContent';

const SelectLabel = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    ref={ref}
    className={cn('px-3 py-2 type-label text-muted', className)}
    {...props}
  />
));
SelectLabel.displayName = 'SelectLabel';

const SelectItem = forwardRef<HTMLDivElement, ComponentProps<typeof SelectPrimitive.Item>>(
  ({ className, children, ...props }, ref) => (
    <SelectPrimitive.Item
      ref={ref}
      className={cn(
        'relative flex min-h-control-backend cursor-default select-none items-center gap-2 rounded-control px-3 py-2 pr-8 type-body-dense text-ink outline-none max-compact:min-h-11',
        'data-[highlighted]:not-data-[disabled]:bg-fill data-[state=checked]:font-medium',
        'data-[disabled]:cursor-not-allowed data-[disabled]:text-disabled-text',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-3 inline-flex items-center">
        <Icon name="check" size="sm" className="text-primary" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  ),
);
SelectItem.displayName = 'SelectItem';

const SelectSeparator = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator
    ref={ref}
    className={cn('-mx-1 my-1 h-px bg-line', className)}
    {...props}
  />
));
SelectSeparator.displayName = 'SelectSeparator';

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
};
