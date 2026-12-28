import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS_CSS = readFileSync(join(WEB_ROOT, 'src/styles/tokens.css'), 'utf8');

function loadStylesheet(id, base) {
  const fromFile = typeof base === 'string' && base.endsWith('.css') ? dirname(base) : String(base ?? WEB_ROOT);
  const target = id === 'tailwindcss'
    ? join(WEB_ROOT, 'node_modules/tailwindcss/index.css')
    : resolve(fromFile, id);
  return { content: readFileSync(target, 'utf8'), base: dirname(target) };
}

async function compileClasses(candidates) {
  const compiler = await compile(`@import "tailwindcss";\n${TOKENS_CSS}`, {
    base: WEB_ROOT,
    onDependency: () => {},
    loadStylesheet,
  });
  return compiler.build(candidates);
}

const readUi = (name) => readFileSync(join(WEB_ROOT, 'src/components/ui', name), 'utf8');

describe('M5/M6/M9：Tailwind 真实编译验证新工具类与组合变体', () => {
  it('触控与滚动/容器类全部产出真实 CSS 规则', async () => {
    const candidates = [
      'max-compact:min-h-11',
      'max-compact:min-w-11',
      'max-compact:size-11',
      'min-h-60',
      'min-h-[280px]',
      'w-18',
      'data-[highlighted]:not-data-[disabled]:bg-fill',
      'disabled:data-[state=checked]:bg-surface-secondary',
      'disabled:data-[state=checked]:border-line',
      'disabled:data-[state=checked]:text-disabled-text',
      'disabled:data-[state=indeterminate]:bg-surface-secondary',
      'aria-[invalid=true]:focus-visible:ring-focus',
      'aria-[invalid=true]:focus-visible:border-danger',
      '[&>*]:w-full',
      'sm:[&>*]:w-auto',
      'bottom-[calc(24px_+_var(--toast-bottom-offset,0px))]',
      'max-compact:bottom-[calc(16px_+_env(safe-area-inset-bottom)_+_var(--toast-compact-bottom-offset,0px))]',
    ];
    const css = await compileClasses(candidates);
    for (const candidate of candidates) {
      const escaped = candidate.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
      expect(css.includes(`.${escaped}`), `${candidate} 未生成选择器`).toBe(true);
    }
  });

  it('禁用+勾选 Checkbox 的组合变体特异性高于普通 checked，覆盖底色/边框/前景', async () => {
    const css = await compileClasses([
      'disabled:bg-surface-secondary',
      'data-[state=checked]:bg-primary',
      'disabled:data-[state=checked]:bg-surface-secondary',
      'disabled:data-[state=checked]:border-line',
      'disabled:data-[state=checked]:text-disabled-text',
    ]);
    expect(css).toContain(':disabled[data-state="checked"]');
    expect(css).toContain('background-color: var(--token-color-surface-secondary)');
    expect(css).toContain('border-color: var(--token-color-line)');
  });

  it('input/textarea/select 源码移除 aria-[invalid=true]:ring-danger，改用 focus-visible:ring-focus', async () => {
    for (const file of ['input.tsx', 'textarea.tsx', 'select.tsx']) {
      expect(readUi(file), file).not.toContain('aria-[invalid=true]:ring-danger');
      expect(readUi(file), file).toContain('aria-[invalid=true]:focus-visible:ring-focus');
    }
    const css = await compileClasses([
      'aria-[invalid=true]:focus-visible:ring-focus',
      'focus-visible:ring-focus',
    ]);
    expect(css).toContain('[aria-invalid="true"]:focus-visible');
    expect(css).toContain('--token-color-focus');
  });
});
