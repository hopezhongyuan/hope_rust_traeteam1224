import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';

interface Row {
  id: string;
  email: string;
  amountMinor: number;
}

const columns: ReadonlyArray<DataTableColumn<Row>> = [
  { key: 'email', header: '邮箱', priority: 1, cell: (row) => row.email },
  { key: 'country', header: '国家', priority: 2, cell: () => 'GB' },
  { key: 'amount', header: '金额', priority: 1, align: 'right', cell: (row) => row.amountMinor },
  { key: 'meta', header: '备注', priority: 3, cell: () => 'meta' },
];

const rows: Row[] = [
  { id: '1', email: 'a@example.com', amountMinor: 105000 },
  { id: '2', email: 'b@example.com', amountMinor: 0 },
];

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('DataTable 状态渲染（04 规范 §5）', () => {
  it('表头默认 scope="col"，成功行渲染单元格', () => {
    render(<DataTable columns={columns} status={{ kind: 'success', rows }} />);
    const table = screen.getByRole('table');
    for (const header of ['邮箱', '国家', '金额', '备注']) {
      const th = within(table).getByRole('columnheader', { name: header });
      expect(th.getAttribute('scope')).toBe('col');
    }
    expect(within(table).getByText('a@example.com')).toBeDefined();
    expect(within(table).getByText('105000')).toBeDefined();
  });

  it('loading：前 200ms 仅 aria-busy 预留空白不挂骨架；200ms 后输出骨架行 + sr-only 状态文本', () => {
    vi.useFakeTimers();
    const { container } = render(
      <DataTable columns={columns} status={{ kind: 'loading' }} surface="supplier" />,
    );
    expect(container.querySelector('tbody')?.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelectorAll('.animate-skeleton')).toHaveLength(0);
    expect(screen.queryByText('正在加载列表')).toBeNull();

    act(() => vi.advanceTimersByTime(200));
    expect(container.querySelector('tbody')?.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('正在加载列表')).toBeDefined();
    const skeletons = container.querySelectorAll('.animate-skeleton');
    expect(skeletons.length).toBeGreaterThanOrEqual(columns.length);
    // 假按钮形状永远不是 button。
    expect(container.querySelector('tbody button')).toBeNull();
  });

  it('empty：colSpan 整行渲染 02 §2.2 传入槽位并保留真实表头，无万能文案', () => {
    render(
      <DataTable
        columns={columns}
        status={{
          kind: 'empty',
          content: (
            <EmptyState
              variant="filtered"
              title="没有匹配的用户"
              description="调整筛选后重试。"
            />
          ),
        }}
      />,
    );
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader')).toHaveLength(columns.length);
    expect(screen.getByText('没有匹配的用户')).toBeDefined();
    expect(screen.queryByText('没有匹配的记录')).toBeNull();
    const td = screen.getByText('没有匹配的用户').closest('td');
    expect(td?.getAttribute('colspan')).toBe(String(columns.length));
  });

  it('empty 槽位 content 在 TS 契约上为必填（禁止无上下文空态）', () => {
    // @ts-expect-error DataTableStatus empty 分支必须显式提供 content 槽位（02 §2.2）
    const invalidStatus: Parameters<typeof DataTable<Row>>[0]['status'] = { kind: 'empty' };
    expect(invalidStatus.kind).toBe('empty');
  });

  it('error：colSpan 整行渲染 ErrorState（role=alert）', () => {
    render(
      <DataTable
        columns={columns}
        status={{
          kind: 'error',
          content: (
            <ErrorState
              title="加载失败"
              description="网络超时，可重试。"
              requestId="req-12345678"
              onRetry={() => {}}
            />
          ),
        }}
      />,
    );
    expect(screen.getByRole('alert')).toBeDefined();
    expect(screen.getByText('加载失败')).toBeDefined();
  });

  it('forbidden：整行渲染权限说明', () => {
    render(
      <DataTable
        columns={columns}
        status={{
          kind: 'forbidden',
          content: <EmptyState title="没有查看权限" description="该列表仅对管理员开放。" />,
        }}
      />,
    );
    expect(screen.getByText('没有查看权限')).toBeDefined();
  });
});
