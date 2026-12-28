import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Icon, isIconName } from '@/components/ui/icon';

describe('Icon 统一线性图标（04 规范 §12）', () => {
  afterEach(cleanup);
  it('默认装饰性 aria-hidden，三档尺寸映射令牌类', () => {
    const { container, rerender } = render(<Icon name="search" />);
    const svg = container.querySelector('svg');
    expect(svg).toBeDefined();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');

    rerender(<Icon name="search" size="md" />);
    expect(container.querySelector('svg')?.classList.contains('size-icon-md')).toBe(true);

    rerender(<Icon name="search" size="lg" />);
    expect(container.querySelector('svg')?.classList.contains('size-icon-lg')).toBe(true);
  });

  it('传入 label 时变为独立含义图标（可访问名称在图标上）', () => {
    const { container } = render(<Icon name="shield-check" size="md" label="安全检查通过" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('安全检查通过');
  });

  it('固定 1.75 描边、round cap/join（lucide 默认）', () => {
    const { container } = render(<Icon name="close" size="md" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('stroke-width')).toBe('1.75');
    expect(svg?.getAttribute('stroke-linecap')).toBe('round');
    expect(svg?.getAttribute('stroke-linejoin')).toBe('round');
  });

  it('注册表白名单外抛错；isIconName 收窄', () => {
    expect(() => {
      // @ts-expect-error 故意传未知名称验证运行时防御
      render(<Icon name="definitely-not-an-icon" />);
    }).toThrowError(/未知图标/);
    expect(isIconName('search')).toBe(true);
    expect(isIconName('nope')).toBe(false);
  });
});
