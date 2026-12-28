import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { forwardRef, type ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * DropdownMenu（04 规范 §10）：菜单项只包含当前权限允许的动作；
 * 白底不透明 panel + 发丝边框 + popover 阴影；层级与 SelectContent 一致用 z-alert(61)，
 * 兼容从 Dialog/Drawer 内打开；菜单项 ≥36px，危险项 text-danger 且必须配图标/文字。
 */
const DropdownMenu = DropdownMenuPrimitive.Root;
const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;
const DropdownMenuGroup = DropdownMenuPrimitive.Group;
const DropdownMenuPortal = DropdownMenuPrimitive.Portal;
const DropdownMenuSub = DropdownMenuPrimitive.Sub;

const DropdownMenuContent = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof DropdownMenuPrimitive.Content>
>(({ className, sideOffset = 4, collisionPadding = 8, ...props }, ref) => (
  <DropdownMenuPrimitive.Portal>
    <DropdownMenuPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      className={cn(
        'anim-pop z-alert min-w-40 overflow-hidden rounded-panel border border-line bg-surface p-1 shadow-popover',
        className,
      )}
      {...props}
    />
  </DropdownMenuPrimitive.Portal>
));
DropdownMenuContent.displayName = 'DropdownMenuContent';

export interface DropdownMenuItemProps
  extends Omit<ComponentProps<typeof DropdownMenuPrimitive.Item>, 'variant'> {
  /** 危险菜单项必须配图标/文字说明，不只靠红字。 */
  tone?: 'default' | 'destructive';
}

const DropdownMenuItem = forwardRef<HTMLDivElement, DropdownMenuItemProps>(
  ({ className, tone, ...props }, ref) => (
    <DropdownMenuPrimitive.Item
      ref={ref}
      data-variant={tone === 'destructive' ? 'destructive' : undefined}
      className={cn(
        'flex min-h-control-backend cursor-default select-none items-center gap-2 rounded-control px-3 py-2 text-left type-body-dense text-ink outline-none',
        'data-[highlighted]:bg-fill data-[disabled]:cursor-not-allowed data-[disabled]:text-disabled-text',
        'data-[variant=destructive]:text-danger data-[variant=destructive]:data-[highlighted]:bg-danger-soft',
        className,
      )}
      {...props}
    />
  ),
);
DropdownMenuItem.displayName = 'DropdownMenuItem';

const DropdownMenuCheckboxItem = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>
>(({ className, children, ...props }, ref) => (
  <DropdownMenuPrimitive.CheckboxItem
    ref={ref}
    className={cn(
      'relative flex min-h-control-backend cursor-default select-none items-center gap-2 rounded-control py-2 pl-8 pr-3 type-body-dense text-ink outline-none data-[highlighted]:bg-fill',
      className,
    )}
    {...props}
  >
    <span className="absolute left-3 inline-flex items-center" aria-hidden="true">
      <DropdownMenuPrimitive.ItemIndicator>
        <span className="size-1.5 rounded-full bg-primary" />
      </DropdownMenuPrimitive.ItemIndicator>
    </span>
    {children}
  </DropdownMenuPrimitive.CheckboxItem>
));
DropdownMenuCheckboxItem.displayName = 'DropdownMenuCheckboxItem';

const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup;

const DropdownMenuRadioItem = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof DropdownMenuPrimitive.RadioItem>
>(({ className, children, ...props }, ref) => (
  <DropdownMenuPrimitive.RadioItem
    ref={ref}
    className={cn(
      'relative flex min-h-control-backend cursor-default select-none items-center gap-2 rounded-control py-2 pl-8 pr-3 type-body-dense text-ink outline-none data-[highlighted]:bg-fill',
      className,
    )}
    {...props}
  >
    <span className="absolute left-3 inline-flex items-center" aria-hidden="true">
      <DropdownMenuPrimitive.ItemIndicator>
        <span className="size-1.5 rounded-full bg-primary" />
      </DropdownMenuPrimitive.ItemIndicator>
    </span>
    {children}
  </DropdownMenuPrimitive.RadioItem>
));
DropdownMenuRadioItem.displayName = 'DropdownMenuRadioItem';

const DropdownMenuLabel = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof DropdownMenuPrimitive.Label>
>(({ className, ...props }, ref) => (
  <DropdownMenuPrimitive.Label
    ref={ref}
    className={cn('px-3 py-2 type-label text-muted', className)}
    {...props}
  />
));
DropdownMenuLabel.displayName = 'DropdownMenuLabel';

const DropdownMenuSeparator = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof DropdownMenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <DropdownMenuPrimitive.Separator
    ref={ref}
    className={cn('-mx-1 my-1 h-px bg-line', className)}
    {...props}
  />
));
DropdownMenuSeparator.displayName = 'DropdownMenuSeparator';

export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuTrigger,
};
