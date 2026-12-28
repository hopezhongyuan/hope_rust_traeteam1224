import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from '@radix-ui/react-slot';
import { forwardRef, type ButtonHTMLAttributes } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * Button（04 规范 §2）：决策区四类变体 + 仅句内链接。
 * 高度按端取 --token-height-button（buyer 44 / 后台 36 / H5 48），不写死单端高度；
 * disabled 用独立浅底深字+边框（不用整体透明度），loading 保宽占位并拦截重复提交。
 */
const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control type-button transition-colors duration-feedback ease-standard select-none',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2',
    'disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text disabled:hover:bg-surface-secondary',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0',
  ].join(' '),
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground hover:bg-primary-hover',
        secondary: 'border border-control bg-surface text-ink hover:bg-surface-secondary',
        ghost: 'text-ink hover:bg-fill',
        destructive:
          'bg-danger text-on-primary hover:ring-2 hover:ring-inset hover:ring-danger hover:ring-offset-0',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-(--token-height-button) px-4',
        sm: 'h-control-backend px-3',
        risk: 'h-control-risk px-4',
        touch: 'h-control-h5 px-6',
        icon: 'size-(--token-height-button) p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** 载入中：aria-busy + 保宽 spinner + loadingLabel，重复点击被禁用拦截（服务端仍需幂等）。 */
  loading?: boolean;
  loadingLabel?: string;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant, size, asChild = false, type, loading = false, loadingLabel, children, disabled, ...props },
    ref,
  ) => {
    const Component = asChild ? Slot : 'button';
    return (
      <Component
        ref={ref}
        // asChild 时类型由子元素决定；button 默认 type=button 防止意外提交。
        {...(asChild ? {} : { type: type ?? 'button' })}
        aria-busy={loading || undefined}
        disabled={asChild ? undefined : disabled || loading || undefined}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      >
        {loading ? (
          <span className="grid place-items-center">
            <span className="col-start-1 row-start-1 invisible flex items-center gap-2" aria-hidden="true">
              {children}
            </span>
            <span className="col-start-1 row-start-1 flex items-center gap-2">
              <Icon name="loader" size="sm" className="animate-spinner" />
              {loadingLabel}
            </span>
          </span>
        ) : (
          children
        )}
      </Component>
    );
  },
);
Button.displayName = 'Button';

export { buttonVariants };
