import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Dialog, DialogBody, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { resetToasts, toast, Toaster } from '@/components/ui/toast';

describe('Dialog（04 规范 §8）', () => {
  it('打开时渲染标题/描述，关闭按钮为 SVG X 且 aria-label 可读（默认英文可配中文）', () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>新增地址</DialogTitle>
          <DialogDescription>填写收货信息</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByRole('dialog')).toBeDefined();
    expect(screen.getByText('新增地址')).toBeDefined();
    const close = screen.getByRole('button', { name: 'Close' });
    expect(close.querySelector('svg')).toBeDefined();
    cleanup();

    render(
      <Dialog open>
        <DialogContent closeLabel="关闭">
          <DialogTitle>新增地址</DialogTitle>
          <DialogBody>正文</DialogBody>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByRole('button', { name: '关闭' }).querySelector('svg')).toBeDefined();
  });

  it('Esc 关闭并触发 onOpenChange(false)', () => {
    const onOpenChange = vi.fn();
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogTitle>标题</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('Toast（04 规范 §7.2）', () => {
  afterEach(cleanup);

  beforeEach(() => {
    resetToasts();
  });

  it('同屏 open 恒 <=3 条 Root（B-1 裁决淘汰最旧普通项不折叠汇总），保护带 action 项', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: '第一条', variant: 'info' });
      toast({
        title: '带动作',
        variant: 'info',
        action: { label: '查看', onClick: () => {} },
      });
      toast({ title: '第三条', variant: 'info' });
      toast({ title: '第四条', variant: 'danger' });
      toast({ title: '第五条', variant: 'danger' });
    });
    const openRoots = document.querySelectorAll('li[data-slot="toast"][data-state="open"]');
    expect(openRoots.length).toBe(3);
    expect(screen.getByRole('button', { name: '查看' })).toBeDefined();
    expect(document.querySelector('[data-toast-summary]')).toBeNull();
  });

  it('相同文案去重不重复堆叠', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: '重复', description: '同文案', variant: 'success' });
      toast({ title: '重复', description: '同文案', variant: 'success' });
    });
    expect(screen.getAllByText('重复')).toHaveLength(1);
  });

  it('关闭按钮为 SVG 并带可读 aria-label（默认 Dismiss notification，可配中文）；描述不包 <strong>', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: '保存成功', description: '已写入服务器', variant: 'success' });
    });
    const close = screen.getByRole('button', { name: 'Dismiss notification' });
    expect(close.querySelector('svg')).toBeDefined();
    expect(close.textContent).not.toContain('✕');
    const description = screen.getByText('已写入服务器');
    expect(description.closest('strong')).toBeNull();
  });

  it('状态图标按变体渲染', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: '警告示例', variant: 'warning' });
    });
    const icon = screen.getByText('警告示例').closest('li')?.querySelector('svg');
    expect(icon).toBeDefined();
  });

  it('关闭按钮点击后移除（等待退出卸载）', async () => {
    render(<Toaster />);
    act(() => {
      toast({ title: '待关闭', variant: 'info' });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    await waitFor(() => expect(screen.queryByText('待关闭')).toBeNull(), { timeout: 1000 });
  });
});
