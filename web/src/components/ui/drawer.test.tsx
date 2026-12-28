import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer';

function ControlledDrawer({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        onOpenChange?.(next);
      }}
    >
      <DrawerTrigger>打开详情</DrawerTrigger>
      <DrawerContent surface="supplier">
        <DrawerHeader>
          <DrawerTitle>订单详情</DrawerTitle>
          <DrawerDescription>展示订单完整信息</DrawerDescription>
        </DrawerHeader>
        <DrawerBody>
          <p>内容区</p>
          <DrawerClose>关闭按钮</DrawerClose>
        </DrawerBody>
        <DrawerFooter>底部操作</DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

describe('Drawer（04 规范 §8.1，Radix Dialog 封装）', () => {
  it('打开：遮罩与面板挂载，role=dialog，标题/描述/关闭钮齐全', () => {
    render(<ControlledDrawer />);
    fireEvent.click(screen.getByText('打开详情'));

    expect(screen.getByRole('dialog')).toBeInstanceOf(HTMLElement);
    expect(screen.queryByText('订单详情')).not.toBeNull();
    expect(screen.queryByText('展示订单完整信息')).not.toBeNull();
    // 内置关闭钮为 SVG 图标 + 中文 aria-label，不用 emoji/字符伪图标。
    expect(screen.queryByRole('button', { name: '关闭详情' })).not.toBeNull();
    expect(screen.queryByText('底部操作')).not.toBeNull();
  });

  it('关闭：内置关闭钮回调 onOpenChange(false)', () => {
    const onOpenChange = vi.fn();
    render(<ControlledDrawer onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText('打开详情'));

    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('尺寸变体：default/wide 输出不同的 compact 断点宽度类，均保持 H5 全宽', () => {
    const { unmount } = render(
      <Drawer open>
        <DrawerContent aria-label="面板A">
          <DrawerTitle>A</DrawerTitle>
        </DrawerContent>
      </Drawer>,
    );
    const panel = screen.getByRole('dialog');
    expect(panel.className).toContain('w-full');
    expect(panel.className).toContain('compact:w-layout-drawer-1');
    unmount();

    render(
      <Drawer open>
        <DrawerContent size="wide" aria-label="面板B">
          <DrawerTitle>B</DrawerTitle>
        </DrawerContent>
      </Drawer>,
    );
    const wide = screen.getByRole('dialog');
    expect(wide.className).toContain('w-full');
    expect(wide.className).toContain('compact:w-layout-drawer-2');
  });

  it('遮罩类名走 token 层级与 overlay 色，不散落 hex/z-index 数字', () => {
    render(
      <Drawer open>
        <DrawerContent aria-label="层级">
          <DrawerTitle>层级</DrawerTitle>
        </DrawerContent>
      </Drawer>,
    );
    const panel = screen.getByRole('dialog');
    expect(panel.className).toContain('z-drawer');
    expect(panel.className).not.toMatch(/z-\[\d+\]/);
    expect(document.querySelector('.anim-overlay.z-drawer-backdrop.bg-overlay')).not.toBeNull();
  });
});
