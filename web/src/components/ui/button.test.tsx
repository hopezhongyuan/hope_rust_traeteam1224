import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Button, buttonVariants } from '@/components/ui/button';

describe('Button（04 规范 §2）', () => {
  afterEach(cleanup);
  it('变体类名全部使用主题 token，不散落 hex', () => {
    for (const variant of ['primary', 'secondary', 'ghost', 'destructive', 'link'] as const) {
      for (const size of ['default', 'sm', 'risk', 'touch', 'icon'] as const) {
        const className = buttonVariants({ variant, size });
        expect(className, `${variant}/${size}`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      }
    }
  });

  it('尺寸收敛为规范命名：sm 用 rounded-control，不再用 rounded-badge 胶囊按钮，H5 最小高 44', () => {
    expect(buttonVariants({ size: 'sm' }).includes('h-control-backend')).toBe(true);
    expect(buttonVariants({ size: 'sm' }).includes('max-compact:min-h-11')).toBe(true);
    expect(buttonVariants({ size: 'sm' }).includes('rounded-badge')).toBe(false);
    expect(buttonVariants({ size: 'default' }).includes('h-(--token-height-button)')).toBe(true);
    expect(buttonVariants({ size: 'icon' }).includes('size-9')).toBe(true);
    expect(buttonVariants({ size: 'icon' }).includes('max-compact:size-11')).toBe(true);
    expect(buttonVariants({ size: 'icon' }).includes('--token-height-button')).toBe(false);
  });

  it('disabled 不用整体透明度，用独立浅底深字', () => {
    const className = buttonVariants();
    expect(className.includes('disabled:bg-surface-secondary')).toBe(true);
    expect(className.includes('disabled:text-disabled-text')).toBe(true);
    expect(className.includes('disabled:opacity')).toBe(false);
    expect(className.includes('disabled:pointer-events-none')).toBe(false);
  });

  it('loading：aria-busy、禁用拦截重复点击、保宽占位与 spinner 存在，读屏名称保留原文本', () => {
    const onClick = vi.fn();
    render(
      <Button loading loadingLabel="保存中…" onClick={onClick}>
        保存
      </Button>,
    );
    const button = screen.getByRole('button', { name: '保存' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect((button as HTMLButtonElement).disabled).toBe(true);
    // 保宽：默认文案以 invisible 占位存在，spinner 图标渲染。
    expect(button.querySelector('.invisible')?.textContent?.includes('保存')).toBe(true);
    expect(button.querySelector('.animate-spinner')).toBeDefined();

    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('非 loading 时默认 type=button，不意外提交表单', () => {
    render(<Button>确定</Button>);
    expect(screen.getByRole('button', { name: '确定' }).getAttribute('type')).toBe('button');
  });
});
