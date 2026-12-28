import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS_CSS = readFileSync(join(WEB_ROOT, 'src/styles/tokens.css'), 'utf8');

/**
 * 05 规范 §2.1：提案候选工具类（>=67 个）。旧测试只搜字符串漏掉了
 * duration-feedback 不生成的问题，这里断言每个类都编译出真实选择器。
 */
const CANDIDATES = [
  // 颜色语义（含三端 soft 与状态对）
  'bg-primary',
  'bg-primary-hover',
  'bg-primary-soft',
  'text-primary',
  'text-primary-foreground',
  'text-ink',
  'text-muted',
  'text-placeholder',
  'text-disabled-text',
  'bg-canvas',
  'bg-surface',
  'bg-surface-secondary',
  'bg-fill',
  'bg-fill-hover',
  'border-line',
  'border-control',
  'bg-success-soft',
  'text-success',
  'bg-warning-soft',
  'text-warning',
  'bg-danger-soft',
  'text-danger',
  'bg-info-soft',
  'text-focus',
  'ring-focus',
  'bg-overlay',
  'bg-glass',
  'bg-skeleton',
  'bg-on-primary',
  // 动效时长 / 缓动
  'duration-hover',
  'duration-feedback',
  'duration-enter',
  'duration-exit',
  'duration-drawer',
  'duration-dialog',
  'duration-skeleton-pulse',
  'duration-spinner',
  'duration-reduced',
  'ease-standard',
  'ease-exit',
  'ease-move',
  'ease-linear',
  // 阴影（拍板 5：极浅卡片 + 浮层重点）
  'shadow-card',
  'shadow-raised',
  'shadow-popover',
  'shadow-dialog',
  // 层级（--z-index-* 命名空间）
  'z-base',
  'z-sticky',
  'z-header',
  'z-bottom-bar',
  'z-drawer-backdrop',
  'z-drawer',
  'z-dialog-backdrop',
  'z-dialog',
  'z-alert-backdrop',
  'z-alert',
  'z-toast',
  'z-tooltip',
  // 图标三档（拍板 4）
  'size-icon-sm',
  'size-icon-md',
  'size-icon-lg',
  // 控件高度（按端）
  'h-control-buyer',
  'h-control-h5',
  'h-control-backend',
  'h-control-risk',
  // 布局尺寸
  'w-layout-dialog',
  'w-layout-sidebar',
  'w-layout-rail',
  'h-layout-header',
  'h-layout-mobile-bar',
  'min-h-layout-table-header',
  'min-h-layout-table-row',
  'min-h-layout-table-row-tall',
  'w-layout-drawer-1',
  'w-layout-drawer-2',
  'max-w-layout-max-width',
  'max-w-layout-form-max-width',
  'max-w-layout-auth-card',
  // 圆角（拍板 2）
  'rounded-control',
  'rounded-media',
  'rounded-panel',
  'rounded-overlay',
  'rounded-badge',
  // 语义排版 @utility（拍板 3）
  'type-display',
  'type-page',
  'type-section',
  'type-card',
  'type-body',
  'type-body-dense',
  'type-button',
  'type-label',
  'type-caption',
  'type-micro',
  'type-metric',
  'type-code',
  // 动画（无 tailwindcss-animate）
  'animate-skeleton',
  'animate-spinner',
  // 断点变体（h5:360 / compact:600 编译期媒体查询）
  'h5:px-4',
  'compact:px-5',
  'md:text-backend',
];

const selectorFor = (candidate) => `.${candidate.replace(/:/g, '\\:')}`;

/** compile() 的离线样式表解析：仅解析 tailwindcss 包内 CSS，不做任何网络请求。 */
function loadStylesheet(id, base) {
  const fromFile = typeof base === 'string' && base.endsWith('.css') ? dirname(base) : String(base ?? WEB_ROOT);
  const target = id === 'tailwindcss'
    ? join(WEB_ROOT, 'node_modules/tailwindcss/index.css')
    : resolve(fromFile, id);
  return { content: readFileSync(target, 'utf8'), base: dirname(target) };
}

async function compileTokensCss() {
  return compile(`@import "tailwindcss";\n${TOKENS_CSS}`, {
    base: WEB_ROOT,
    onDependency: () => {},
    loadStylesheet,
  });
}

describe('Tailwind 4 真实编译集成（05 规范 §5 阶段 1）', () => {
  let compiled = '';

  it('以 tokens.css 为设计系统离线编译候选类', async () => {
    const compiler = await compileTokensCss();
    compiled = compiler.build(CANDIDATES);
    expect(compiled.length).toBeGreaterThan(0);
  });

  it(`候选工具类全部生成真实规则（${CANDIDATES.length} >= 67）`, () => {
    expect(CANDIDATES.length).toBeGreaterThanOrEqual(67);
    const missing = CANDIDATES.filter((candidate) => !compiled.includes(selectorFor(candidate)));
    expect(missing).toEqual([]);
  });

  it('animate-in / animate-out（未安装 tailwindcss-animate）不生成', async () => {
    const compiler = await compileTokensCss();
    const css = compiler.build(['animate-in', 'animate-out', 'fade-in-0']);
    expect(css).not.toContain('.animate-in');
    expect(css).not.toContain('.animate-out');
    expect(css).not.toContain('.fade-in-0');
  });
});
