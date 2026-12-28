import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import * as DialogModule from '@/components/ui/dialog';
import { CopyButton } from '@/components/ui/copy-button';
import { CursorPagination } from '@/components/ui/pagination';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Icon } from '@/components/ui/icon';
import { PermissionState } from '@/components/ui/permission-state';
import { Spinner } from '@/components/ui/spinner';
import { resetToasts, Toaster, toast } from '@/components/ui/toast';

afterEach(() => {
  cleanup();
  resetToasts();
  vi.useRealTimers();
});

describe('M7：共享基元中文不锁死，按端给默认值（buyer 默认英文）且可覆盖', () => {
  it('Dialog / Drawer 关闭 aria-label：buyer 默认英文、supplier 默认中文、closeLabel 覆盖', () => {
    const { unmount } = render(
      <DialogModule.Dialog open>
        <DialogModule.DialogContent>
          <DialogModule.DialogTitle>Title</DialogModule.DialogTitle>
        </DialogModule.DialogContent>
      </DialogModule.Dialog>,
    );
    expect(screen.getByRole('button', { name: 'Close' })).toBeDefined();
    unmount();

    render(
      <DialogModule.Dialog open>
        <DialogModule.DialogContent surface="supplier">
          <DialogModule.DialogTitle>标题</DialogModule.DialogTitle>
        </DialogModule.DialogContent>
      </DialogModule.Dialog>,
    );
    expect(screen.getByRole('button', { name: '关闭' })).toBeDefined();
    cleanup();

    const drawerBuyer = render(
      <Drawer open>
        <DrawerContent>
          <DrawerTitle>Details</DrawerTitle>
        </DrawerContent>
      </Drawer>,
    );
    expect(drawerBuyer.getByRole('button', { name: 'Close details' })).toBeDefined();
    drawerBuyer.unmount();
    cleanup();

    const drawerZh = render(
      <Drawer open>
        <DrawerContent surface="supplier">
          <DrawerTitle>详情</DrawerTitle>
        </DrawerContent>
      </Drawer>,
    );
    expect(drawerZh.getByRole('button', { name: '关闭详情' })).toBeDefined();
  });

  it('ErrorState「Request ID / 请求号」「Retry / 重试」按 surface 与 retryLabel 切换', () => {
    const { unmount } = render(
      <ErrorState title="T" description="D" requestId="req-abcdef123456" onRetry={() => {}} />,
    );
    expect(screen.getByText('Request ID')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDefined();
    unmount();

    render(
      <ErrorState
        surface="supplier"
        title="T"
        description="D"
        requestId="req-abcdef123456"
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText('请求号')).toBeDefined();
    expect(screen.getByRole('button', { name: '重试' })).toBeDefined();
  });

  it('CopyButton 默认文案按端切换：buyer Copy/Copied，supplier 复制/已复制', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    const { unmount } = render(<CopyButton value="v1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText('Copied')).toBeDefined();
    unmount();

    render(<CopyButton value="v2" surface="supplier" />);
    fireEvent.click(screen.getByRole('button', { name: '复制' }));
    expect(await screen.findByText('已复制')).toBeDefined();
  });

  it('Pagination 全部标签可配置，首段文案只出现一次「首段/First segment」不重复', () => {
    const { unmount, container } = render(
      <CursorPagination count={20} isFirstSegment hasPrev={false} hasNext={false} />,
    );
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDefined();
    expect(container.querySelector('p')?.textContent?.split('First segment')).toHaveLength(2);
    expect(container.querySelector('p')?.textContent).not.toMatch(/当前为结果首段/);
    unmount();

    const zh = render(
      <CursorPagination surface="supplier" count={20} isFirstSegment hasPrev={false} hasNext={false} limit={20} onLimitChange={() => {}} />,
    );
    const summaryText = zh.container.querySelector('p')?.textContent ?? '';
    expect(summaryText.split('首段').length - 1).toBe(1);
    expect(summaryText).toContain('20');
    expect(zh.container.querySelector('p')?.textContent).not.toContain('（');
    expect(screen.getByLabelText('每页条数')).toBeDefined();
    expect(screen.getByRole('button', { name: '上一页' })).toBeDefined();
    expect(screen.getByRole('button', { name: '下一页' })).toBeDefined();
  });

  it('Toast 关闭通知标签与 DataTable 骨架 sr-only 文案按 surface 切换', () => {
    render(<Toaster surface="supplier" />);
    act(() => {
      toast({ title: '已保存' });
    });
    expect(screen.getByRole('button', { name: '关闭通知' })).toBeDefined();
    cleanup();

    const columns = [{ key: 'a', header: 'A', cell: () => 'x' }];
    render(
      <DataTable
        columns={columns}
        status={{ kind: 'loading' }}
        surface="supplier"
        skeletonDelayMs={0}
      />,
    );
    return screen.findByText('正在加载列表').then((node) => expect(node).toBeDefined());
  });
});

describe('M8：Dialog 固定 header/footer + 可滚动 DialogBody + 关闭钮前置 + footer 顺序一致', () => {
  it('导出 DialogBody，关闭按钮 DOM 位于滚动 body 之前，body 含 min-h-0 flex-1 overflow-y-auto', () => {
    const DialogBody = (DialogModule as unknown as Record<string, unknown>).DialogBody as
      | ((props: { children?: ReactNode; className?: string }) => ReactNode)
      | undefined;
    expect(DialogBody).toBeDefined();
    const Body = DialogBody!;
    render(
      <DialogModule.Dialog open>
        <DialogModule.DialogContent>
          <DialogModule.DialogHeader>
            <DialogModule.DialogTitle>Header</DialogModule.DialogTitle>
          </DialogModule.DialogHeader>
          <Body data-testid="dialog-body">
            <input aria-label="first-field" />
            <input aria-label="last-field" />
          </Body>
          <DialogModule.DialogFooter>
            <button type="button">Cancel</button>
            <button type="button">Save</button>
          </DialogModule.DialogFooter>
        </DialogModule.DialogContent>
      </DialogModule.Dialog>,
    );
    const close = screen.getByRole('button', { name: 'Close' });
    const body = screen.getByTestId('dialog-body');
    expect(close.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(body.className).toContain('min-h-0');
    expect(body.className).toContain('flex-1');
    expect(body.className).toContain('overflow-y-auto');

    const footerButtons = Array.from(
      (screen.getByText('Cancel').parentElement as HTMLElement).querySelectorAll('button'),
    );
    const visualOrder = footerButtons.map((b) => b.textContent);
    // 窄屏 flex-col（非 flex-col-reverse）保证视觉顺序与 DOM/Tab 顺序一致
    const footer = screen.getByText('Cancel').parentElement as HTMLElement;
    expect(footer.className).toContain('flex-col');
    expect(footer.className).not.toContain('flex-col-reverse');
    expect(visualOrder).toEqual(['Cancel', 'Save']);
    expect(body.contains(footer)).toBe(false);
  });
});

describe('M9：骨架 200ms 延迟 / 240ms 最短可见 / 15s 超时 + 表格占位与空错态几何', () => {
  it('DataTable 接入骨架节奏：0-200ms 预留空白不挂骨架，>=200ms 骨架行 48px min-h 且按列类型分档占位', () => {
    vi.useFakeTimers();
    const columns: ReadonlyArray<DataTableColumn<{ id: string }>> = [
      { key: 'name', header: 'Name', cell: (r) => r.id, placeholder: 'title' },
      { key: 'status', header: 'Status', cell: () => 'ok', placeholder: 'badge' },
      { key: 'amount', header: 'Amount', align: 'right', cell: () => 1, placeholder: 'metric' },
      { key: 'op', header: 'Action', cell: () => null, placeholder: 'action' },
    ];
    const { container, rerender } = render(
      <DataTable columns={columns} status={{ kind: 'loading' }} loadingRows={6} />,
    );
    expect(container.querySelector('tbody')?.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelectorAll('.animate-skeleton')).toHaveLength(0);
    act(() => vi.advanceTimersByTime(200));
    expect(container.querySelectorAll('.animate-skeleton').length).toBeGreaterThanOrEqual(4);
    const skeletonRows = Array.from(container.querySelectorAll('tbody tr')).filter((tr) =>
      tr.querySelector('.animate-skeleton'),
    );
    expect(skeletonRows.length).toBe(6);
    for (const row of skeletonRows) {
      expect(row.className).toContain('min-h-layout-table-row');
    }
    expect(skeletonRows[0]!.innerHTML).toContain('w-1/3'); // title 占位
    expect(skeletonRows[0]!.innerHTML).toContain('rounded-badge'); // badge 占位

    // 骨架出现 40ms 后数据到达（t=240ms）：仍补足到 240ms 再一次性换真实行
    act(() => vi.advanceTimersByTime(40));
    rerender(<DataTable columns={columns} status={{ kind: 'success', rows: [{ id: 'r1' }] }} />);
    expect(container.querySelector('.animate-skeleton')).not.toBeNull();
    act(() => vi.advanceTimersByTime(199)); // 骨架累计可见 40 + 199 = 239ms
    expect(container.querySelector('.animate-skeleton')).not.toBeNull();
    act(() => vi.advanceTimersByTime(1)); // 满 240ms
    expect(container.querySelector('.animate-skeleton')).toBeNull();
    expect(container.textContent).toContain('r1');
    expect(container.querySelector('tbody')?.getAttribute('aria-busy')).toBeNull();
  });

  it('DataTable 加载超过 15s 自动撤骨架并渲染超时 ErrorState（含 requestId 与重试）', () => {
    vi.useFakeTimers();
    const columns = [{ key: 'a', header: 'A', cell: () => 'x' }];
    const onRetry = vi.fn();
    const { container } = render(
      <DataTable
        columns={columns}
        status={{ kind: 'loading' }}
        timeoutRequestId="req-timeout-999"
        onTimeoutRetry={onRetry}
      />,
    );
    act(() => vi.advanceTimersByTime(15000));
    expect(container.querySelector('.animate-skeleton')).toBeNull();
    expect(container.querySelector('tbody')?.getAttribute('aria-busy')).toBeNull();
    expect(screen.getByRole('alert')).toBeDefined();
    expect(screen.getByRole('alert').textContent).toContain('req-timeout-999');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('空态区分首次真空与筛选无结果，删除万能「没有匹配的记录」兜底，表体 min-h-[280px]', () => {
    const columns = [{ key: 'a', header: 'A', cell: () => 'x' }];
    const { container, unmount } = render(
      <DataTable
        columns={columns}
        status={{
          kind: 'empty',
          content: (
            <EmptyState
              variant="initial"
              title="No orders yet"
              description="Orders will appear here once created."
            />
          ),
        }}
      />,
    );
    expect(container.textContent).not.toContain('没有匹配的记录');
    expect(container.textContent).not.toContain('暂无数据');
    expect(container.querySelector('td .min-h-\\[280px\\], td [class*="min-h-"]')).not.toBeNull();
    const emptyWrap = container.querySelector('td > div') as HTMLElement;
    expect(emptyWrap.className).toContain('min-h-[280px]');
    expect(emptyWrap.className).toContain('flex');
    unmount();

    render(<EmptyState variant="filtered" title="No matching orders" description="Try clearing filters." />);
    expect(document.querySelector('[data-empty-variant="filtered"]')).not.toBeNull();

    // 即使调用方用 any 绕过 TS 传空 content 且无 empty prop，也绝不输出万能兜底文案
    const bare = render(
      <DataTable
        columns={columns}
        status={{ kind: 'empty' } as unknown as { kind: 'empty'; content: ReactNode }}
      />,
    );
    expect(bare.container.textContent).not.toContain('没有匹配的记录');
  });

  it('EmptyState 窄屏动作纵向全宽；size=inline 不丢 description', () => {
    render(
      <EmptyState
        title="No addresses"
        description="Add an address to continue."
        primaryAction={<button type="button">Add address</button>}
        secondaryAction={<button type="button">Cancel</button>}
      />,
    );
    const primary = screen.getByRole('button', { name: 'Add address' }).parentElement as HTMLElement;
    expect(primary.className).toContain('w-full');
    cleanup();

    render(
      <EmptyState
        size="inline"
        title="No items in this segment"
        description="Return to the first segment to see records."
      />,
    );
    expect(screen.getByText('Return to the first segment to see records.')).toBeDefined();
  });

  it('ErrorState / PermissionState panel 级补 min-h-60；ErrorState offline 不用 refresh 图标', () => {
    const { unmount } = render(<ErrorState scope="panel" title="E" description="D" />);
    expect(screen.getByRole('alert').className).toContain('min-h-60');
    unmount();

    render(
      <PermissionState
        scope="panel"
        title="P"
        description="D"
        primaryAction={<button type="button">Next</button>}
      />,
    );
    expect(screen.getByRole('status').className).toContain('min-h-60');
    unmount();

    const ref = render(<Icon name="alert-triangle" size="lg" />);
    const expectedInner = ref.container.querySelector('svg')!.innerHTML;
    ref.unmount();

    const off = render(<ErrorState severity="offline" title="Offline" description="Check network" />);
    const wellSvg = off.container.querySelector('[role="alert"] .size-12 svg') as SVGElement;
    expect(wellSvg.innerHTML).toBe(expectedInner);
    expect(wellSvg.getAttribute('stroke-width')).toBe('1.75');
  });

  it('Spinner 支持可视 label（showLabel）与默认 sr-only 模式，且标签本地化', () => {
    const { unmount } = render(<Spinner showLabel label="Syncing" />);
    const text = screen.getByText('Syncing');
    expect(text.classList.contains('sr-only')).toBe(false);
    unmount();

    const sr = render(<Spinner surface="supplier" />);
    expect(sr.getByText('加载中').classList.contains('sr-only')).toBe(true);
  });
});
