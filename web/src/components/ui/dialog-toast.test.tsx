import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { resetToasts, toast, Toaster, useToasts } from '@/components/ui/toast';

describe('Dialog（04 规范 §8）', () => {
  it('打开时渲染标题/描述，关闭按钮为 SVG X 且 aria-label 可读', () => {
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
    const close = screen.getByRole('button', { name: '关闭' });
    expect(close.querySelector('svg')).toBeDefined();
    expect(close.textContent?.includes('✕')).toBe(false);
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

function ToastProbe() {
  const items = useToasts();
  return (
    <div>
      {items.map((item) => (
        <span key={item.id} data-testid="probe">
          {item.title}
        </span>
      ))}
    </div>
  );
}

describe('Toast（04 规范 §7.2）', () => {
  afterEach(cleanup);

  beforeEach(() => {
    resetToasts();
  });

  it('同屏最多 3 条，超出挤掉最旧的非 danger', () => {
    render(
      <>
        <Toaster />
        <ToastProbe />
      </>,
    );
    act(() => {
      toast({ title: '第一条', variant: 'info' });
      toast({ title: '第二条', variant: 'info' });
      toast({ title: '第三条', variant: 'info' });
      toast({ title: '第四条', variant: 'danger' });
    });
    const probes = screen.getAllByTestId('probe');
    expect(probes).toHaveLength(3);
    const titles = probes.map((node) => node.textContent);
    expect(titles.includes('第一条')).toBe(false);
    expect(titles.includes('第四条')).toBe(true);
  });

  it('相同文案去重不重复堆叠', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: '重复', description: '同文案', variant: 'success' });
      toast({ title: '重复', description: '同文案', variant: 'success' });
    });
    expect(screen.getAllByText('重复')).toHaveLength(1);
  });

  it('关闭按钮为 SVG（非字面 ✕）并带可读 aria-label；描述不包 <strong>', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: '保存成功', description: '已写入服务器', variant: 'success' });
    });
    const close = screen.getByRole('button', { name: '关闭通知' });
    expect(close.querySelector('svg')).toBeDefined();
    expect(close.textContent?.includes('✕')).toBe(false);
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
    fireEvent.click(screen.getByRole('button', { name: '关闭通知' }));
    await waitFor(() => expect(screen.queryByText('待关闭')).toBeNull(), { timeout: 1000 });
  });
});
