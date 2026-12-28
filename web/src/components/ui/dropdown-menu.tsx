import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { forwardRef, type ComponentProps } from 'react';

import { Icon, type IconName } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * DropdownMenu（04 规范 §10 / M6 / B3）：菜单项只包含当前权限允许的动作；
 * 白底不透明 panel + 发丝边框 + popover 阴影；层级 z-alert(61)；
 * 菜单项桌面 >=36px、H5（<600px）>=44px；禁用项高亮不落 fill（disabledText 在 fill 上仅 4.30:1）；
 * CheckboxItem 指示器使用勾选图标而非圆点，并补齐禁用态样式与 Sub 三件套导出。
 */
const DropdownMenu = DropdownMenuPrimitive.Root;
const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;
const DropdownMenuGroup = DropdownMenuPrimitive.Group;
const DropdownMenuPortal = DropdownMenuPrimitive.Portal;
const DropdownMenuSub = DropdownMenuPrimitive.Sub;

const MENU_ITEM_CLASSES =
  'flex min-h-control-backend max-compact:min-h-11 cursor-default select-none items-center gap-2 rounded-control px-3 py-2 text-left type-body-dense text-ink outline-none data-[highlighted]:not-data-[disabled]:bg-fill data-[disabled]:cursor-not-allowed data-[disabled]:text-disabled-text';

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
        'anim-enter z-alert min-w-40 overflow-hidden rounded-panel border border-line bg-surface p-1 shadow-popover',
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
  /** 前置 16px 图标语义 key（危险项未传时默认 alert-triangle）。 */
  icon?: IconName;
}

const DropdownMenuItem = forwardRef<HTMLDivElement, DropdownMenuItemProps>(
  ({ className, tone, icon, children, ...props }, ref) => {
    const leadingIcon = icon ?? (tone === 'destructive' ? 'alert-triangle' : undefined);
    return (
      <DropdownMenuPrimitive.Item
        ref={ref}
        data-variant={tone === 'destructive' ? 'destructive' : undefined}
        className={cn(
          MENU_ITEM_CLASSES,
          'data-[variant=destructive]:text-danger data-[variant=destructive]:data-[highlighted]:not-data-[disabled]:bg-danger-soft',
          'data-[variant=destructive]:data-[disabled]:text-disabled-text',
          className,
        )}
        {...props}
      >
        {leadingIcon ? <Icon name={leadingIcon} size="sm" aria-hidden="true" /> : null}
        {children}
      </DropdownMenuPrimitive.Item>
    );
  },
);
DropdownMenuItem.displayName = 'DropdownMenuItem';

const DropdownMenuCheckboxItem = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>
>(({ className, children, ...props }, ref) => (
  <DropdownMenuPrimitive.CheckboxItem
    ref={ref}
    className={cn(MENU_ITEM_CLASSES, className)}
    {...props}
  >
    <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
      <DropdownMenuPrimitive.ItemIndicator>
        <Icon name="check" size="sm" />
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
    className={cn(MENU_ITEM_CLASSES, className)}
    {...props}
  >
    <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
      <DropdownMenuPrimitive.ItemIndicator>
        <span className="size-2 rounded-full bg-primary" />
      </DropdownMenuPrimitive.ItemIndicator>
    </span>
    {children}
  </DropdownMenuPrimitive.RadioItem>
));
DropdownMenuRadioItem.displayName = 'DropdownMenuRadioItem';

const DropdownMenuSubTrigger = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof DropdownMenuPrimitive.SubTrigger>
>(({ className, children, ...props }, ref) => (
  <DropdownMenuPrimitive.SubTrigger
    ref={ref}
    className={cn(
      'flex min-h-control-backend max-compact:min-h-11 cursor-default select-none items-center gap-2 rounded-control px-3 py-2 type-body-dense text-ink outline-none data-[highlighted]:not-data-[disabled]:bg-fill data-[state=open]:bg-surface-secondary data-[disabled]:cursor-not-allowed data-[disabled]:text-disabled-text',
      className,
    )}
    {...props}
  >
    {children}
    <span className="ml-auto inline-flex items-center pl-2" aria-hidden="true">
      <Icon name="chevron-right" size="sm" className="text-muted" />
    </span>
  </DropdownMenuPrimitive.SubTrigger>
));
DropdownMenuSubTrigger.displayName = 'DropdownMenuSubTrigger';

const DropdownMenuSubContent = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof DropdownMenuPrimitive.SubContent>
>(({ className, collisionPadding = 8, ...props }, ref) => (
  <DropdownMenuPrimitive.Portal>
    <DropdownMenuPrimitive.SubContent
      ref={ref}
      collisionPadding={collisionPadding}
      className={cn(
        'anim-enter z-alert min-w-40 overflow-hidden rounded-panel border border-line bg-surface p-1 shadow-popover',
        className,
      )}
      {...props}
    />
  </DropdownMenuPrimitive.Portal>
));
DropdownMenuSubContent.displayName = 'DropdownMenuSubContent';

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
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
};
