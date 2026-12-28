import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useSkeletonTiming } from '@/lib/use-skeleton-timing';

afterEach(() => {
  vi.useRealTimers();
});

describe('M9：useSkeletonTiming 落地 200ms 延迟 / 240ms 最短可见 / 15s 超时', () => {
  it('默认参数 200ms / 240ms / 15000ms：200ms 内完成从未挂载骨架', () => {
    vi.useFakeTimers();
    const view = renderHook(({ loading }) => useSkeletonTiming({ loading }), {
      initialProps: { loading: true },
    });
    expect(view.result.current.isBusy).toBe(true);
    expect(view.result.current.showSkeleton).toBe(false);
    act(() => vi.advanceTimersByTime(150));
    view.rerender({ loading: false });
    expect(view.result.current.showSkeleton).toBe(false);
    expect(view.result.current.isBusy).toBe(false);
    expect(view.result.current.timedOut).toBe(false);
  });

  it('199ms 未挂载，200ms 挂载骨架；骨架出现后数据到达补足 240ms 再撤', () => {
    vi.useFakeTimers();
    const view = renderHook(({ loading }) => useSkeletonTiming({ loading }), {
      initialProps: { loading: true },
    });
    act(() => vi.advanceTimersByTime(199));
    expect(view.result.current.showSkeleton).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(view.result.current.showSkeleton).toBe(true);
    expect(view.result.current.isBusy).toBe(true);

    act(() => vi.advanceTimersByTime(100)); // 骨架显示 100ms
    view.rerender({ loading: false });
    expect(view.result.current.showSkeleton).toBe(true);
    expect(view.result.current.isBusy).toBe(true); // 补足最短可见期间仍 busy
    act(() => vi.advanceTimersByTime(139));
    expect(view.result.current.showSkeleton).toBe(true);
    act(() => vi.advanceTimersByTime(1)); // 满 240ms
    expect(view.result.current.showSkeleton).toBe(false);
    expect(view.result.current.isBusy).toBe(false);
  });

  it('骨架显示满 240ms 后数据到达立即撤，不硬拖慢', () => {
    vi.useFakeTimers();
    const view = renderHook(({ loading }) => useSkeletonTiming({ loading }), {
      initialProps: { loading: true },
    });
    act(() => vi.advanceTimersByTime(500)); // 骨架已显示 300ms
    expect(view.result.current.showSkeleton).toBe(true);
    view.rerender({ loading: false });
    expect(view.result.current.showSkeleton).toBe(false);
    expect(view.result.current.isBusy).toBe(false);
  });

  it('加载超过 15s 未完成：timedOut=true、关闭 busy、撤骨架；loading 重启或 resetKey 变化开启新周期', () => {
    vi.useFakeTimers();
    const view = renderHook(
      ({ loading, resetKey }: { loading: boolean; resetKey?: string }) =>
        useSkeletonTiming({ loading, resetKey }),
      { initialProps: { loading: true, resetKey: 'q=1' as string | undefined } },
    );
    act(() => vi.advanceTimersByTime(14999));
    expect(view.result.current.timedOut).toBe(false);
    expect(view.result.current.showSkeleton).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(view.result.current.timedOut).toBe(true);
    expect(view.result.current.showSkeleton).toBe(false);
    expect(view.result.current.isBusy).toBe(false);

    // 重试：resetKey 变化重置为新请求周期
    view.rerender({ loading: true, resetKey: 'q=2' });
    expect(view.result.current.timedOut).toBe(false);
    expect(view.result.current.isBusy).toBe(true);
    expect(view.result.current.showSkeleton).toBe(false);
    act(() => vi.advanceTimersByTime(200));
    expect(view.result.current.showSkeleton).toBe(true);

    // loading false -> true 连续新请求同样重置
    view.rerender({ loading: false, resetKey: 'q=2' });
    act(() => vi.advanceTimersByTime(300));
    view.rerender({ loading: true, resetKey: 'q=3' });
    expect(view.result.current.timedOut).toBe(false);
    expect(view.result.current.isBusy).toBe(true);
  });

  it('支持自定义 delay/minVisible/timeout 参数且卸载清理计时器不再回调', () => {
    vi.useFakeTimers();
    const view = renderHook(() =>
      useSkeletonTiming({ loading: true, delayMs: 50, minVisibleMs: 80, timeoutMs: 1000 }),
    );
    act(() => vi.advanceTimersByTime(50));
    expect(view.result.current.showSkeleton).toBe(true);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
