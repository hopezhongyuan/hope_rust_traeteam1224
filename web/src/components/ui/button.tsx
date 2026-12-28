import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from '@radix-ui/react-slot';
import {
  Children,
  cloneElement,
  forwardRef,
  isValidElement,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';

/**
 * Button（04 规范 §2）：决策区四类变体 + 仅句内链接。
 * 高度按端取 --token-height-button（buyer 44 / 后台 36 / H5 48），不写死单端高度；
 * disabled 用独立浅底深字+边框（不用整体透明度），loading 保宽占位且读屏保留原文本。
 * H5（compact 以下）非 link 尺寸补 min-h-11（>=44px）触控区。
 */
const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control type-button transition-colors duration-feedback ease-standard select-none',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2',
    'disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-secondary disabled:text-disabled-text disabled:hover:bg-surface-secondary',
    'aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:bg-surface-secondary aria-disabled:text-disabled-text aria-disabled:hover:bg-surface-secondary',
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
        default: 'h-(--token-height-button) px-4 max-compact:min-h-11',
        sm: 'h-control-backend px-3 max-compact:min-h-11',
        risk: 'h-control-risk px-4 max-compact:min-h-11',
        touch: 'h-control-h5 px-6',
        icon: 'size-(--token-height-button) p-0 max-compact:size-11',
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
  /** 载入中：aria-busy + sr-only 原文本 + 保宽 spinner + loadingLabel，拦截重复点击（服务端仍需幂等）。 */
  loading?: boolean;
  loadingLabel?: string;
}

function renderLoadingContent(children: ReactNode, loadingLabel: string | undefined): ReactNode {
  return (
    <span className="grid place-items-center">
      <span className="sr-only">{children}</span>
      <span className="invisible col-start-1 row-start-1 flex items-center gap-2" aria-hidden="true">
        {children}
      </span>
      <span className="col-start-1 row-start-1 flex items-center gap-2" aria-hidden="true">
        <Icon name="loader" className="animate-spinner motion-reduce:animate-none" />
        {loadingLabel}
      </span>
    </span>
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      type,
      loading = false,
      loadingLabel,
      children,
      disabled,
      onClick,
      ...props
    },
    ref,
  ) => {
    const isBlocked = Boolean(disabled || loading);
    const classes = cn(buttonVariants({ variant, size, className }));
    const content = loading ? renderLoadingContent(children, loadingLabel) : children;

    if (asChild) {
      const child = Children.only(children);
      if (!isValidElement(child)) return null;
      const childProps = (child as ReactElement<Record<string, unknown>>).props;
      const childText = childProps.children as ReactNode;
      const childOnClick = typeof childProps.onClick === 'function' ? (childProps.onClick as (event: MouseEvent) => void) : undefined;
      const mergedChild = cloneElement(child as ReactElement<Record<string, unknown>>, {
        children: loading ? renderLoadingContent(childText, loadingLabel) : childText,
        onClick: (event: MouseEvent) => {
          if (isBlocked) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          childOnClick?.(event);
          onClick?.(event as MouseEvent<HTMLButtonElement>);
        },
        onClickCapture: (event: MouseEvent) => {
          if (isBlocked) {
            // 捕获阶段拦截：阻止子元素自带冒泡 onClick 与原生跳转。
            event.preventDefault();
            event.stopPropagation();
          }
        },
      });
      return (
        <Slot
          ref={ref}
          aria-busy={loading || undefined}
          aria-disabled={isBlocked ? true : undefined}
          className={classes}
          {...props}
        >
          {mergedChild}
        </Slot>
      );
    }

    return (
      <button
        ref={ref}
        type={type ?? 'button'}
        aria-busy={loading || undefined}
        disabled={disabled || loading || undefined}
        className={classes}
        onClick={onClick}
        {...props}
      >
        {content}
      </button>
    );
  },
);
Button.displayName = 'Button';

export { buttonVariants };
