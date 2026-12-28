import * as DialogPrimitive from '@radix-ui/react-dialog';
import { forwardRef, type ComponentProps } from 'react';

import { Icon } from '@/components/ui/icon';
import { resolveLabels, type LabelSurface, type PrimitiveLabels } from '@/components/ui/labels';
import { cn } from '@/lib/utils';

/**
 * Drawer / Sheet（04 规范 §8.1）：列表右侧详情抽屉，用已装 Radix Dialog 封装，不引 vaul。
 * <600px 全宽且无圆角；≥600px 右侧贴边、仅左侧两角 20px；z-drawer(41)/遮罩 40；
 * 内部再开 AlertDialog 走 60/61 层。切换记录时由页面先清旧详情数据防串内容。
 */
const Drawer = DialogPrimitive.Root;
const DrawerTrigger = DialogPrimitive.Trigger;
const DrawerClose = DialogPrimitive.Close;
const DrawerPortal = DialogPrimitive.Portal;

const DrawerOverlay = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn('anim-overlay fixed inset-0 z-drawer-backdrop bg-overlay', className)}
    {...props}
  />
));
DrawerOverlay.displayName = 'DrawerOverlay';

export type DrawerSize = 'default' | 'wide';

const SIZE_CLASS: Record<DrawerSize, string> = {
  default: 'compact:w-layout-drawer-1',
  wide: 'compact:w-layout-drawer-2',
};

export interface DrawerContentProps extends ComponentProps<typeof DialogPrimitive.Content> {
  size?: DrawerSize;
  closeLabel?: string;
  surface?: LabelSurface;
  labels?: Partial<PrimitiveLabels>;
}

const DrawerContent = forwardRef<HTMLDivElement, DrawerContentProps>(
  ({ className, children, size = 'default', closeLabel, surface = 'buyer', labels, ...props }, ref) => {
    const ariaClose = closeLabel ?? resolveLabels(surface, labels).closeDetails;
    return (
      <DrawerPortal>
        <DrawerOverlay />
        <DialogPrimitive.Content
          ref={ref}
          className={cn(
            'anim-slide-right fixed inset-y-0 right-0 z-drawer flex max-w-full flex-col bg-surface shadow-dialog outline-none',
            'rounded-none compact:rounded-l-overlay',
            'w-full',
            SIZE_CLASS[size],
            className,
          )}
          {...props}
        >
          <DialogPrimitive.Close
            aria-label={ariaClose}
            className="absolute right-4 top-4 z-sticky flex size-9 items-center justify-center rounded-control text-muted transition-colors duration-feedback hover:bg-fill hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus max-compact:size-11"
          >
            <Icon name="close" size="md" />
          </DialogPrimitive.Close>
          {children}
        </DialogPrimitive.Content>
      </DrawerPortal>
    );
  },
);
DrawerContent.displayName = 'DrawerContent';

const DrawerHeader = ({ className, ...props }: ComponentProps<'div'>) => (
  <div className={cn('flex shrink-0 flex-col gap-1 border-b border-line p-6 pr-16', className)} {...props} />
);

const DrawerTitle = forwardRef<
  HTMLHeadingElement,
  ComponentProps<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn('type-section text-ink', className)} {...props} />
));
DrawerTitle.displayName = 'DrawerTitle';

const DrawerDescription = forwardRef<
  HTMLParagraphElement,
  ComponentProps<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('type-body-dense text-muted', className)}
    {...props}
  />
));
DrawerDescription.displayName = 'DrawerDescription';

const DrawerBody = ({ className, ...props }: ComponentProps<'div'>) => (
  <div className={cn('min-h-0 flex-1 overflow-y-auto p-6', className)} {...props} />
);

const DrawerFooter = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    className={cn('flex shrink-0 flex-col gap-2 border-t border-line bg-surface p-4 sm:flex-row sm:justify-end', className)}
    {...props}
  />
);

export {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerOverlay,
  DrawerPortal,
  DrawerTitle,
  DrawerTrigger,
};
