import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

function ConfirmDemo({
  onConfirm,
  onOpenChange,
}: {
  onConfirm: () => void;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <AlertDialog onOpenChange={onOpenChange}>
      <AlertDialogTrigger>删除地址</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>确认删除该地址？</AlertDialogTitle>
        <AlertDialogDescription>该操作不可逆，删除后需重新添加。</AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            永久删除地址
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

describe('AlertDialog（04 规范 §8.1）', () => {
  afterEach(cleanup);
  it('打开后初始焦点在“取消”按钮（防误触危险确认）', async () => {
    render(<ConfirmDemo onConfirm={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '删除地址' }));
    const cancel = await screen.findByRole('button', { name: '取消' });
    expect(cancel.getAttribute('data-alert-dialog-cancel')).toBe('');
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(cancel);
    });
  });

  it('确认按钮为具体动作文案并触发回调', async () => {
    const onConfirm = vi.fn();
    render(<ConfirmDemo onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: '删除地址' }));
    fireEvent.click(await screen.findByRole('button', { name: '永久删除地址' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('Esc 关闭等同取消（onOpenChange false）', async () => {
    const onOpenChange = vi.fn();
    render(<ConfirmDemo onConfirm={() => {}} onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole('button', { name: '删除地址' }));
    await screen.findByRole('alertdialog');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('danger 变体不使用透明度 hover（对比度保护）', () => {
    render(<ConfirmDemo onConfirm={() => {}} />);
    expect(document.body.innerHTML.includes('bg-danger/')).toBe(false);
  });
});
