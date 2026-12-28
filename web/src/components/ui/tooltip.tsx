import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { forwardRef, type ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * Tooltip（04 规范 §10）：只是补充说明，绝不作为 icon-only 危险按钮的唯一标签；
 * 白底不透明 + control 圆角 + 发丝边框 + popover 阴影，层级 z-tooltip(110)。
 * 键盘 focus 与 hover 均触发，Esc 可关（Radix 默认）。
 */
const TooltipProvider = TooltipPrimitive.Provider;
const Tooltip = TooltipPrimitive.Root;
const TooltipTrigger = TooltipPrimitive.Trigger;

const TooltipContent = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 6, collisionPadding = 8, children, ...props }, ref) => (
  <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      className={cn(
        'anim-fade z-tooltip max-w-60 rounded-control border border-line bg-surface px-3 py-2 type-caption text-ink shadow-popover',
        className,
      )}
      {...props}
    >
      {children}
    </TooltipPrimitive.Content>
  </TooltipPrimitive.Portal>
));
TooltipContent.displayName = 'TooltipContent';

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
