import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createCursorPager,
  CursorPagination,
  pagerCursor,
  popCursor,
  pushCursor,
  resetPager,
} from '@/components/ui/pagination';

describe('CursorPager 游标栈逻辑（04 规范 §6.1）', () => {
  it('初始为 [undefined]、index 0；push 追加并前进', () => {
    let pager = createCursorPager('q=a&limit=20');
    expect(pager.cursorStack).toEqual([undefined]);
    expect(pager.index).toBe(0);
    pager = pushCursor(pager, 'cursor-2');
    expect(pager.index).toBe(1);
    expect(pagerCursor(pager)).toBe('cursor-2');
    pager = pushCursor(pager, 'cursor-3');
    expect(pagerCursor(pager)).toBe('cursor-3');
  });

  it('回退后前进走新分支：替换 index+1 之后的旧游标', () => {
    let pager = pushCursor(pushCursor(createCursorPager(), 'c2'), 'c3');
    pager = popCursor(pager);
    expect(pagerCursor(pager)).toBe('c2');
    pager = popCursor(pager);
    expect(pagerCursor(pager)).toBeUndefined();
    pager = popCursor(pager); // 首段再回退是 no-op
    expect(pager.index).toBe(0);
    pager = pushCursor(pager, 'new-branch');
    expect(pager.cursorStack).toEqual([undefined, 'new-branch']);
  });

  it('查询签名变化立即重置游标栈（绝不清空筛选只留第 3 页）', () => {
    let pager = pushCursor(createCursorPager('state=failed'), 'c2');
    pager = resetPager(pager, 'state=failed');
    expect(pager.index).toBe(1); // 同签名不重置
    pager = resetPager(pager, 'state=done');
    expect(pager).toEqual({ signature: 'state=done', cursorStack: [undefined], index: 0 });
  });
});

function PagerDemo(props: Partial<Parameters<typeof CursorPagination>[0]>) {
  return <CursorPagination count={20} isFirstSegment hasPrev={false} hasNext {...props} />;
}

describe('CursorPagination 组件（04 规范 §6.2）', () => {
  afterEach(cleanup);
  it('首段禁用上一页并显示首段说明（只表达一次首段语义）', () => {
    const { container } = render(<PagerDemo />);
    const prev = screen.getByRole('button', { name: /Previous/ }) as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    const summary = container.querySelector('p')?.textContent ?? '';
    expect(summary).toContain('20');
    expect(summary.split('First segment').length - 1).toBe(1);
  });

  it('末段禁用下一页并显示末尾说明', () => {
    render(<PagerDemo isFirstSegment={false} hasPrev hasNext={false} />);
    expect((screen.getByRole('button', { name: /Next/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/End of current results/)).toBeDefined();
  });

  it('加载中两侧禁用并提示正在翻页', () => {
    render(<PagerDemo hasPrev loading />);
    expect((screen.getByRole('button', { name: /Previous/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Next/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Loading page/)).toBeDefined();
  });

  it('点击上一页/下一页触发回调；页长选择触发 onLimitChange', () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onLimitChange = vi.fn();
    render(
      <PagerDemo
        isFirstSegment={false}
        hasPrev
        hasNext
        onPrev={onPrev}
        onNext={onNext}
        limit={20}
        onLimitChange={onLimitChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(onNext).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Previous/ }));
    expect(onPrev).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText(/Rows per page/), { target: { value: '50' } });
    expect(onLimitChange).toHaveBeenCalledWith(50);
  });

  it('不渲染假总数/跳页（规范：无 total）', () => {
    render(<PagerDemo />);
    expect(screen.queryByText(/共.*条/)).toBeNull();
    expect(screen.queryByRole('button', { name: /最后一页/ })).toBeNull();
  });
});
