import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import type { ReactNode } from 'react';

import { ErrorBoundary } from '@/app/error/ErrorBoundary';
import { ApiError } from '@/app/api/ApiError';

function Bomb({ error }: { error: unknown }): ReactNode {
  throw error;
}

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('ErrorBoundary 全局错误边界', () => {
  it('子组件抛错时渲染兜底界面（含 surface 标识）', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary surface="buyer">
        <Bomb error={new Error('boom')} />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeDefined();
    // 文本被 JSX 拆成多个节点，用正则匹配
    expect(screen.getByText(/端错误边界/)).toBeDefined();
    // 非 ApiError 不展示请求号
    expect(screen.queryByText(/请求号/)).toBeNull();
  });

  it('ApiError 兜底界面回显请求号（脱敏，不含堆栈）', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary surface="admin">
        <Bomb
          error={
            new ApiError({
              kind: 'server',
              status: 500,
              requestId: 'req-eb-0001',
              code: 'x',
              message: 'x',
              retryable: true,
            })
          }
        />
      </ErrorBoundary>,
    );
    expect(screen.getByText(/req-eb-0001/)).toBeDefined();
  });

  it('子树恢复正常后点击重试可复位渲染', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const healthy = (
      <ErrorBoundary surface="supplier">
        <div>已恢复</div>
      </ErrorBoundary>
    );
    const view = render(
      <ErrorBoundary surface="supplier">
        <Bomb error={new Error('x')} />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeDefined();
    // 外层已把子树换成正常内容；边界仍停留在错误态，点击“重试”复位
    view.rerender(healthy);
    act(() => {
      screen.getByRole('button', { name: '重试' }).click();
    });
    expect(screen.getByText('已恢复')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('生产模式下异常时 console.error 不接收原始 Error（0 次调用）', async () => {
    // 模拟生产构建 + 复刻三入口的真实挂载方式：
    // import.meta.env.PROD = true 且 createRoot 传 { onCaughtError: () => {} }
    vi.stubEnv('PROD', true);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const thrown = new Error('raw production error');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container, { onCaughtError: () => {} });
    await act(async () => {
      root.render(
        <ErrorBoundary surface="buyer">
          <Bomb error={thrown} />
        </ErrorBoundary>,
      );
      await Promise.resolve();
    });
    expect(container.querySelector('[role="alert"]')).toBeDefined();
    // 0 次调用：边界生产静默 + 入口 onCaughtError 置空，原始 Error 不进控制台
    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleError.mock.calls.flat()).not.toContain(thrown);
    act(() => {
      root.unmount();
    });
    container.remove();
  });
});
