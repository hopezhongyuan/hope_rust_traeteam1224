import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Button } from '@/components/ui/button';
import * as DropdownModule from '@/components/ui/dropdown-menu';
import { Icon, type IconName } from '@/components/ui/icon';
import { Skeleton, skeletonVariants } from '@/components/ui/skeleton';

describe('B1：Button loading 无障碍名称保留原文本，asChild disabled 用 aria-disabled 拦截', () => {
  it('loading 时保留 sr-only 原文本，可视占位与 loading 层对读屏隐藏', () => {
    render(
      <Button loading loadingLabel="Saving…">
        Save changes
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Save changes' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect((button as HTMLButtonElement).disabled).toBe(true);
    const srText = button.querySelector('.sr-only');
    expect(srText?.textContent).toBe('Save changes');
    expect(srText?.getAttribute('aria-hidden')).not.toBe('true');
    expect(button.querySelector('.invisible')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('asChild disabled 用 aria-disabled 不用原生 disabled，点击与键盘激活被拦截', () => {
    const onClick = vi.fn();
    render(
      <Button asChild disabled onClick={onClick}>
        <a href="/orders" data-testid="link-btn">Orders</a>
      </Button>,
    );
    const link = screen.getByTestId('link-btn');
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(link.hasAttribute('disabled')).toBe(false);
    const dispatchResult = fireEvent.click(link);
    expect(dispatchResult).toBe(false); // preventDefault 已调用
    expect(onClick).not.toHaveBeenCalled();
  });

  it('asChild 子元素自带 onClick 时 disabled/loading 仍被拦截，正常态不重复触发', () => {
    const childClick = vi.fn();
    const buttonClick = vi.fn();
    const { rerender } = render(
      <Button asChild disabled onClick={buttonClick}>
        <a href="/orders" onClick={childClick}>Orders</a>
      </Button>,
    );
    fireEvent.click(screen.getByRole('link'));
    expect(childClick).not.toHaveBeenCalled();
    expect(buttonClick).not.toHaveBeenCalled();

    rerender(
      <Button asChild onClick={buttonClick}>
        <a href="/orders" onClick={childClick}>Orders</a>
      </Button>,
    );
    fireEvent.click(screen.getByRole('link'));
    expect(childClick).toHaveBeenCalledTimes(1);
    expect(buttonClick).toHaveBeenCalledTimes(1);
  });

  it('Button sm 补 H5 >=44px 触控尺寸', () => {
    render(<Button size="sm">Small</Button>);
    expect(screen.getByRole('button', { name: 'Small' }).className).toContain('max-compact:min-h-11');
  });
});

describe('B2：Icon 按 04 §12.3 默认尺寸表且禁止外部覆盖 strokeWidth', () => {
  it('各语义 key 未传 size 时使用规范默认档位', () => {
    const expected: Array<[IconName, string]> = [
      ['search', 'size-icon-sm'],
      ['bell', 'size-icon-md'],
      ['map-pin', 'size-icon-lg'],
      ['shield', 'size-icon-lg'],
      ['shield-check', 'size-icon-lg'],
      ['mail', 'size-icon-lg'],
      ['inbox', 'size-icon-lg'],
      ['close', 'size-icon-md'],
      ['eye', 'size-icon-md'],
      ['eye-off', 'size-icon-md'],
      ['clock', 'size-icon-md'],
      ['more', 'size-icon-md'],
      ['settings', 'size-icon-lg'],
      ['copy', 'size-icon-sm'],
      ['check', 'size-icon-sm'],
      ['loader', 'size-icon-sm'],
      ['lock-open', 'size-icon-sm'],
    ];
    for (const [name, cls] of expected) {
      const { container, unmount } = render(<Icon name={name} />);
      expect(container.querySelector('svg')!.classList.contains(cls), `${name} 默认尺寸`).toBe(true);
      unmount();
    }
  });

  it('外部即使通过展开属性传入 strokeWidth=3 也被强制 1.75，类型层 Omit strokeWidth', () => {
    const hostile = { strokeWidth: 3, name: 'search' as const };
    const { container } = render(<Icon {...hostile} />);
    expect(container.querySelector('svg')!.getAttribute('stroke-width')).toBe('1.75');
  });
});

describe('B3：4px 网格外间距清理、子菜单三件套、Skeleton 变体命名与禁用悬停底色', () => {
  it('components/ui 源码不含 0.5 步进的布局间距工具类（gap-1.5/mt-0.5/right-1.5 等）', () => {
    const uiDir = join(process.cwd(), 'src/components/ui');
    const offenders: string[] = [];
    const pattern = /\b(?:gap(?:-[xy])?|m[trblxy]?|p[trblxy]?|top|right|bottom|left)-\d+\.5\b/;
    for (const file of readdirSync(uiDir)) {
      if (!file.endsWith('.tsx') || file.endsWith('.test.tsx')) continue;
      const content = readFileSync(join(uiDir, file), 'utf8');
      if (pattern.test(content)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  it('DropdownMenuSub 三件套全部导出且可渲染', () => {
    const mod = DropdownModule as unknown as Record<string, unknown>;
    expect(mod.DropdownMenuSub).toBeDefined();
    expect(mod.DropdownMenuSubTrigger).toBeDefined();
    expect(mod.DropdownMenuSubContent).toBeDefined();
  });

  it('Skeleton 变体使用 icon-well（32px 圆角方块，不命名假头像 avatar）', () => {
    expect(skeletonVariants({ variant: 'icon-well' as never })).toContain('size-8');
    const { container } = render(<Skeleton variant={'icon-well' as never} />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.classList.contains('size-8')).toBe(true);
    expect(el.classList.contains('rounded-control')).toBe(true);
  });

  it('DropdownMenu 与 Select 禁用项高亮不落 fill（disabledText 在 fill 上仅 4.30:1）', () => {
    const menuSrc = readFileSync(join(process.cwd(), 'src/components/ui/dropdown-menu.tsx'), 'utf8');
    const selectSrc = readFileSync(join(process.cwd(), 'src/components/ui/select.tsx'), 'utf8');
    expect(menuSrc).not.toMatch(/['"]data-\[highlighted\]:bg-fill/);
    expect(selectSrc).not.toMatch(/['"]data-\[highlighted\]:bg-fill/);
    expect(menuSrc).toContain('data-[highlighted]:not-data-[disabled]:bg-fill');
  });
});
