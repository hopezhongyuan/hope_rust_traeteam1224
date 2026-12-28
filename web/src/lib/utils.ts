import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/** tokens.json typePx 对应的 --text-* 字号工具类名（与颜色组严格分离，避免 text-body 被当作颜色吞掉）。 */
const TOKEN_FONT_SIZES = [
  'h1',
  'h1-compact',
  'h2',
  'h3',
  'body',
  'backend',
  'label',
  'caption',
  'micro',
  'metric',
];

/** tokens.json color + colorAliases 的全部 kebab 颜色名。 */
const TOKEN_TEXT_COLORS = [
  'ink',
  'muted',
  'placeholder',
  'disabled-text',
  'canvas',
  'surface',
  'surface-secondary',
  'fill',
  'fill-hover',
  'line',
  'control',
  'buyer',
  'buyer-hover',
  'buyer-soft',
  'supplier',
  'supplier-hover',
  'supplier-soft',
  'admin',
  'admin-hover',
  'admin-soft',
  'success',
  'success-soft',
  'warning',
  'warning-soft',
  'danger',
  'danger-soft',
  'focus',
  'info-soft',
  'skeleton',
  'on-primary',
  'overlay',
  'glass',
  'primary',
  'primary-hover',
  'primary-soft',
  'primary-foreground',
];

/** tokens.json radiusPx 令牌。 */
const TOKEN_RADII = ['check', 'control', 'media', 'panel', 'overlay', 'badge'];

/** tokens.json controlHeightPx 与 iconSizePx 写入 --spacing-* 后派生的高度/尺寸档位。 */
const TOKEN_CONTROL_SPACINGS = [
  'control-buyer',
  'control-h5',
  'control-backend',
  'control-risk',
  'icon-sm',
  'icon-md',
  'icon-lg',
];

const TYPE_UTILITIES = [
  'display',
  'page',
  'section',
  'card',
  'body',
  'body-dense',
  'button',
  'label',
  'caption',
  'micro',
  'metric',
  'code',
];

const twMergeTokens = extendTailwindMerge<'type'>({
  extend: {
    theme: {
      text: TOKEN_FONT_SIZES,
      color: TOKEN_TEXT_COLORS,
      radius: TOKEN_RADII,
      spacing: TOKEN_CONTROL_SPACINGS,
    },
    classGroups: {
      // 语义排版 @utility type-* 独立成组：同组后者覆盖前者，不与 text 颜色/字号互吞。
      type: [{ type: TYPE_UTILITIES }],
      'font-size': [{ text: TOKEN_FONT_SIZES }],
      'text-color': [{ text: TOKEN_TEXT_COLORS }],
      rounded: [{ rounded: TOKEN_RADII }],
      'rounded-l': [{ 'rounded-l': TOKEN_RADII }],
      'rounded-r': [{ 'rounded-r': TOKEN_RADII }],
      'rounded-t': [{ 'rounded-t': TOKEN_RADII }],
      'rounded-b': [{ 'rounded-b': TOKEN_RADII }],
      'rounded-tl': [{ 'rounded-tl': TOKEN_RADII }],
      'rounded-tr': [{ 'rounded-tr': TOKEN_RADII }],
      'rounded-br': [{ 'rounded-br': TOKEN_RADII }],
      'rounded-bl': [{ 'rounded-bl': TOKEN_RADII }],
      h: [{ h: TOKEN_CONTROL_SPACINGS }],
      'min-h': [{ 'min-h': TOKEN_CONTROL_SPACINGS }],
      w: [{ w: TOKEN_CONTROL_SPACINGS }],
      size: [{ size: TOKEN_CONTROL_SPACINGS }],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMergeTokens(clsx(inputs));
}
