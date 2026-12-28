import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { SurfaceApp } from '@/app/SurfaceApp';
import { SURFACE_TITLES } from '@/app/hosts';

// jsdom 里 window.location 只能整只替换（history 不能换源），逐用例换主机与路径。
function goto(url: string): void {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: new URL(url),
  });
}

afterEach(() => {
  goto('http://buyer.localhost/');
});

describe('SurfaceApp（三端骨架）', () => {
  it('buyer 域 + 根路径：渲染 buyer 占位页标题与路由占位卡', () => {
    goto('http://buyer.localhost/');
    render(<SurfaceApp surface="buyer" />);
    expect(screen.queryByRole('heading', { level: 1, name: SURFACE_TITLES.buyer })).not.toBeNull();
    expect(screen.queryByText('当前路由（占位）')).not.toBeNull();
  });

  it('路由未命中：渲染 404 提示而非空白', () => {
    goto('http://buyer.localhost/not-exist');
    render(<SurfaceApp surface="buyer" />);
    const alert = screen.getByRole('alert');
    expect(within(alert).queryByText('页面不存在')).not.toBeNull();
    expect(within(alert).queryByText(/未登记此路径/)).not.toBeNull();
  });

  it('域不匹配：渲染阻断页并说明原因，不渲染占位内容', () => {
    goto('http://supplier.localhost/');
    render(<SurfaceApp surface="buyer" />);
    const alert = screen.getByRole('alert');
    expect(within(alert).queryByText('访问被拒绝')).not.toBeNull();
    expect(within(alert).queryByText(new RegExp(`当前主机不属于 ${SURFACE_TITLES.buyer}`))).not.toBeNull();
    expect(screen.queryByText('当前路由（占位）')).toBeNull();
  });

  it('错误链路自检：点击后弹出 danger toast（通知区可见）', async () => {
    goto('http://buyer.localhost/');
    render(<SurfaceApp surface="buyer" />);
    fireEvent.click(screen.getByRole('button', { name: '错误链路自检' }));
    const region = screen.getByRole('region', { name: /Notifications/ });
    await waitFor(() => expect(region.textContent).toContain('错误链路自检'));
    expect(region.textContent).toContain('请求号 req-selfcheck-demo');
  });
});
