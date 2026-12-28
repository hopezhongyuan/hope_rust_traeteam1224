import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { resetToasts, Toaster, useToastApiError } from '@/components/ui/toast';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GLOBAL_CSS_PATH = join(WEB_ROOT, 'src/styles/global.css');

let styleEl: HTMLStyleElement | null = null;

async function loadStylesheet(id: string, base: string) {
  const fromDir = base.endsWith('.css') ? dirname(base) : join(WEB_ROOT, 'src/styles');
  const target = id === 'tailwindcss' ? join(WEB_ROOT, 'node_modules/tailwindcss/index.css') : resolve(fromDir, id);
  return { path: target, base: dirname(target), content: readFileSync(target, 'utf8') };
}

beforeAll(async () => {
  const compiler = await compile(readFileSync(GLOBAL_CSS_PATH, 'utf8'), {
    base: join(WEB_ROOT, 'src/styles'),
    loadStylesheet,
  });
  const compiledCss = compiler.build([
    'anim-pop',
    'anim-overlay',
    'anim-slide-right',
    'anim-toast',
    'pointer-events-none',
    'pointer-events-auto',
  ]);
  styleEl = document.createElement('style');
  styleEl.setAttribute('data-overlay-focus-test-css', 'true');
  styleEl.textContent = compiledCss;
  document.head.appendChild(styleEl);
});

afterAll(() => {
  styleEl?.remove();
  styleEl = null;
});

afterEach(() => {
  cleanup();
  resetToasts();
  vi.useRealTimers();
  document.documentElement.removeAttribute('data-surface');
});

function fireAnimationEnd(node: Element, animationName: string) {
  const event = new Event('animationend', { bubbles: false, cancelable: false });
  Object.defineProperty(event, 'animationName', { value: animationName });
  act(() => {
    node.dispatchEvent(event);
  });
}

function fireAllDialogsExitAnimation(animationName: string) {
  const dialogs = document.querySelectorAll('[role="dialog"][data-state="closed"]');
  for (const d of dialogs) fireAnimationEnd(d, animationName);
}

describe('M-1：Drawer 实现与 Dialog 一致的焦点圈定与返回（04 §8.1 L232）', () => {
  function ExternalControlledDrawer({ onCloseMode }: { onCloseMode: 'escape' | 'close' | 'trigger-escape' | 'trigger-close' }) {
    const [open, setOpen] = useState(false);
    const useTrigger = onCloseMode.startsWith('trigger');
    return (
      <div>
        {!useTrigger ? (
          <button type="button" data-testid="drawer-external-open" onClick={() => setOpen(true)}>
            外部打开抽屉
          </button>
        ) : null}
        <Drawer open={useTrigger ? undefined : open} onOpenChange={setOpen}>
          {useTrigger ? <DrawerTrigger data-testid="drawer-trigger">抽屉 Trigger</DrawerTrigger> : null}
          <DrawerContent closeLabel="关闭详情">
            <DrawerHeader>
              <DrawerTitle>抽屉详情标题</DrawerTitle>
            </DrawerHeader>
            <DrawerBody>
              <button type="button">正文普通按钮</button>
              <input id="drawer-first-input" aria-label="抽屉首个输入" defaultValue="abc" />
              <input aria-label="抽屉第二输入" />
            </DrawerBody>
          </DrawerContent>
        </Drawer>
      </div>
    );
  }

  it('无 Trigger 受控打开：初始焦点落在 body 内首个 input（#drawer-first-input），不是右上角 Close details', async () => {
    render(<ExternalControlledDrawer onCloseMode="escape" />);
    const ext = screen.getByTestId('drawer-external-open');
    ext.focus();
    fireEvent.click(ext);
    await waitFor(() => expect(screen.getByRole('dialog')).toBeDefined());
    await waitFor(() => {
      expect(document.activeElement).toBe(document.getElementById('drawer-first-input'));
    });
  });

  it('无 Trigger 受控打开但 body 无表单控件：初始焦点落在标题（tabIndex=-1）', async () => {
    render(
      <Drawer open>
        <DrawerContent closeLabel="关闭详情">
          <DrawerHeader>
            <DrawerTitle>纯标题抽屉</DrawerTitle>
          </DrawerHeader>
          <DrawerBody>
            <p>只有只读文本，没有输入控件</p>
          </DrawerBody>
        </DrawerContent>
      </Drawer>,
    );
    await waitFor(() => {
      const title = screen.getByText('纯标题抽屉');
      expect(document.activeElement).toBe(title);
      expect(title.getAttribute('tabindex')).toBe('-1');
    });
  });

  it.each(['escape', 'close'] as const)(
    '无 Trigger 外部受控 Drawer 通过 %s 关闭后 document.activeElement 回到外部打开按钮',
    async (mode) => {
      render(<ExternalControlledDrawer onCloseMode={mode} />);
      const ext = screen.getByTestId('drawer-external-open');
      ext.focus();
      fireEvent.click(ext);
      await waitFor(() => expect(document.activeElement).toBe(document.getElementById('drawer-first-input')));

      if (mode === 'escape') fireEvent.keyDown(document, { key: 'Escape' });
      else fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));

      fireAllDialogsExitAnimation('slide-out-right');
      await waitFor(
        () => {
          expect(screen.queryByRole('dialog')).toBeNull();
          expect(document.activeElement).toBe(ext);
        },
        { timeout: 2000 },
      );
    },
  );

  it.each(['trigger-escape', 'trigger-close'] as const)(
    '带 DrawerTrigger 打开 Drawer，通过 %s 关闭后焦点回到 DrawerTrigger',
    async (mode) => {
      render(<ExternalControlledDrawer onCloseMode={mode} />);
      const trigger = screen.getByTestId('drawer-trigger');
      fireEvent.click(trigger);
      await waitFor(() => expect(document.activeElement).toBe(document.getElementById('drawer-first-input')));

      if (mode === 'trigger-escape') fireEvent.keyDown(document, { key: 'Escape' });
      else fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));

      fireAllDialogsExitAnimation('slide-out-right');
      await waitFor(
        () => {
          expect(screen.queryByRole('dialog')).toBeNull();
          expect(document.activeElement).toBe(trigger);
        },
        { timeout: 2000 },
      );
    },
  );

  it('Drawer 尊重调用方 onOpenAutoFocus/onCloseAutoFocus 回调与 event.preventDefault()', async () => {
    const onOpenAutoFocus = vi.fn((e: Event) => {
      e.preventDefault();
    });
    const sentinelRef = { current: null as HTMLInputElement | null };
    const onCloseAutoFocus = vi.fn((e: Event) => {
      sentinelRef.current?.focus();
      e.preventDefault();
    });
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <input ref={(el) => { sentinelRef.current = el; }} aria-label="Drawer 外部哨兵" />
          <button type="button" data-testid="drawer-custom-open" onClick={() => setOpen(true)}>打开</button>
          <Drawer open={open} onOpenChange={setOpen}>
            <DrawerContent closeLabel="关闭详情" onOpenAutoFocus={onOpenAutoFocus} onCloseAutoFocus={onCloseAutoFocus}>
              <DrawerBody>
                <input aria-label="Drawer 内输入" />
              </DrawerBody>
            </DrawerContent>
          </Drawer>
        </>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByTestId('drawer-custom-open'));
    await waitFor(() => expect(onOpenAutoFocus).toHaveBeenCalledTimes(1));
    expect(document.activeElement).not.toBe(screen.getByLabelText('Drawer 内输入'));

    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    fireAllDialogsExitAnimation('slide-out-right');
    await waitFor(() => expect(onCloseAutoFocus).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Drawer 外部哨兵')), { timeout: 2000 });
  });
});

describe('M-2：叠层弹窗焦点返回（只排除当前实例自己面板，允许外层 Dialog/Drawer 内触发按钮作为 origin）', () => {
  function StackedFromDialog() {
    const [innerOpen, setInnerOpen] = useState(false);
    return (
      <Dialog open>
        <DialogContent data-testid="outer-dialog" closeLabel="关闭外层 Dialog">
          <DialogHeader>
            <DialogTitle>外层 Dialog</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <input aria-label="外层输入" defaultValue="outer" />
            <button type="button" data-testid="btn-from-outer-dialog" onClick={() => setInnerOpen(true)}>
              从外层 Dialog 打开二级
            </button>
          </DialogBody>
        </DialogContent>
        <Dialog open={innerOpen} onOpenChange={setInnerOpen}>
          <DialogContent data-testid="inner-dialog" closeLabel="关闭二级 Dialog">
            <DialogHeader>
              <DialogTitle>二级 Dialog 标题</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <input aria-label="二级 Dialog 输入" />
            </DialogBody>
          </DialogContent>
        </Dialog>
      </Dialog>
    );
  }

  function StackedFromDrawer() {
    const [innerOpen, setInnerOpen] = useState(false);
    return (
      <Drawer open>
        <DrawerContent data-testid="outer-drawer" closeLabel="关闭外层 Drawer">
          <DrawerHeader>
            <DrawerTitle>外层 Drawer</DrawerTitle>
          </DrawerHeader>
          <DrawerBody>
            <input aria-label="外层 Drawer 输入" defaultValue="drawer" />
            <button type="button" data-testid="btn-from-outer-drawer" onClick={() => setInnerOpen(true)}>
              从外层 Drawer 打开二级
            </button>
          </DrawerBody>
        </DrawerContent>
        <Dialog open={innerOpen} onOpenChange={setInnerOpen}>
          <DialogContent data-testid="inner-dialog" closeLabel="关闭二级 Dialog">
            <DialogHeader>
              <DialogTitle>Drawer 上的二级 Dialog</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <input aria-label="二级输入" />
            </DialogBody>
          </DialogContent>
        </Dialog>
      </Drawer>
    );
  }

  it.each(['escape', 'close-button'] as const)(
    '外层 Dialog 内按钮打开二级 Dialog，二级通过 %s 关闭后焦点回到外层按钮且外层仍打开',
    async (mode) => {
      render(<StackedFromDialog />);
      const outerTrigger = screen.getByTestId('btn-from-outer-dialog');
      outerTrigger.focus();
      fireEvent.click(outerTrigger);

      await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('二级 Dialog 输入')));
      if (mode === 'escape') fireEvent.keyDown(document, { key: 'Escape' });
      else fireEvent.click(screen.getByRole('button', { name: '关闭二级 Dialog' }));

      fireAllDialogsExitAnimation('pop-out');
      await waitFor(
        () => {
          expect(screen.queryByTestId('inner-dialog')).toBeNull();
          expect(screen.getByTestId('outer-dialog')).toBeDefined();
          expect(document.activeElement).toBe(outerTrigger);
        },
        { timeout: 2000 },
      );
    },
  );

  it.each(['escape', 'close-button'] as const)(
    '外层 Drawer 内按钮打开二级 Dialog，二级通过 %s 关闭后焦点回到外层 Drawer 按钮且 Drawer 仍打开',
    async (mode) => {
      render(<StackedFromDrawer />);
      const drawerTrigger = screen.getByTestId('btn-from-outer-drawer');
      drawerTrigger.focus();
      fireEvent.click(drawerTrigger);

      await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('二级输入')));
      if (mode === 'escape') fireEvent.keyDown(document, { key: 'Escape' });
      else fireEvent.click(screen.getByRole('button', { name: '关闭二级 Dialog' }));

      fireAllDialogsExitAnimation('pop-out');
      await waitFor(
        () => {
          expect(screen.queryByTestId('inner-dialog')).toBeNull();
          expect(screen.getByTestId('outer-drawer')).toBeDefined();
          expect(document.activeElement).toBe(drawerTrigger);
        },
        { timeout: 2000 },
      );
    },
  );

  it('originRef 只排除本实例面板：外层自身打开时 origin 仍是页面外部按钮，不被外层内部焦点覆盖', async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" data-testid="page-ext-btn" onClick={() => setOpen(true)}>页面外部按钮</button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent closeLabel="关闭外层 Dialog">
              <DialogBody>
                <input aria-label="外层内字段" />
              </DialogBody>
            </DialogContent>
          </Dialog>
        </>
      );
    }
    render(<Harness />);
    const pageBtn = screen.getByTestId('page-ext-btn');
    pageBtn.focus();
    fireEvent.click(pageBtn);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('外层内字段')));
    // 打开状态下触发一次内部重渲染（焦点已在本实例面板内，不应覆盖 originRef）
    fireEvent.click(screen.getByLabelText('外层内字段'));
    fireEvent.click(screen.getByRole('button', { name: '关闭外层 Dialog' }));
    fireAllDialogsExitAnimation('pop-out');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(pageBtn);
    }, { timeout: 2000 });
  });
});

describe('顺手项：useToastApiError danger 默认时长、自定义超时文案秒数、Dialog 槽位 JSDoc', () => {
  it('useToastApiError 走 danger 默认 8000ms（不在 7000ms 提前关闭），源码不再写死 durationMs: 7000', () => {
    vi.useFakeTimers();
    let runToast: ReturnType<typeof useToastApiError> | null = null;
    function Probe() {
      runToast = useToastApiError();
      return null;
    }
    render(
      <>
        <Probe />
        <Toaster />
      </>,
    );
    act(() => {
      runToast!('请求失败', '网络异常');
    });
    const isOpen = () => screen.queryByText('请求失败')?.closest('li')?.getAttribute('data-state') === 'open';
    expect(isOpen()).toBe(true);
    act(() => vi.advanceTimersByTime(7000));
    expect(isOpen(), 'danger 默认 8000ms，不应在 7000ms 关闭').toBe(true);
    act(() => vi.advanceTimersByTime(1000));
    expect(isOpen()).toBe(false);

    const src = readFileSync(join(WEB_ROOT, 'src/components/ui/toast.tsx'), 'utf8');
    expect(src).not.toContain('durationMs: 7000');
  });

  it('DataTable 自定义 skeletonTimeoutMs 小于 15000 时超时文案按实际秒数渲染（中英文），默认仍 15 秒', () => {
    vi.useFakeTimers();
    const columns: ReadonlyArray<DataTableColumn<{ id: string }>> = [{ key: 'id', header: 'ID', cell: (r) => r.id }];
    const { unmount } = render(
      <DataTable columns={columns} status={{ kind: 'loading' }} skeletonTimeoutMs={2000} />,
    );
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByText(/2 seconds/)).toBeDefined();
    expect(document.body.textContent).not.toContain('15 seconds');
    unmount();

    render(
      <DataTable columns={columns} status={{ kind: 'loading' }} skeletonTimeoutMs={2500} surface="supplier" />,
    );
    act(() => vi.advanceTimersByTime(2500));
    expect(screen.getByText(/2\.5 秒/)).toBeDefined();
    expect(document.body.textContent).not.toContain('15 秒');
  });

  it('DataTable 默认 skeletonTimeoutMs 文案仍保持 15 seconds / 15 秒', () => {
    vi.useFakeTimers();
    const columns: ReadonlyArray<DataTableColumn<{ id: string }>> = [{ key: 'id', header: 'ID', cell: (r) => r.id }];
    render(<DataTable columns={columns} status={{ kind: 'loading' }} />);
    act(() => vi.advanceTimersByTime(15000));
    expect(screen.getByText(/15 seconds/)).toBeDefined();
  });

  it('DialogContent 与 DialogBody JSDoc 写明直接 JSX 子节点（可经 Fragment）约束与自定义子组件限制', () => {
    const src = readFileSync(join(WEB_ROOT, 'src/components/ui/dialog.tsx'), 'utf8');
    expect(src).toContain('直接 JSX 子节点');
    expect(src).toContain('Fragment');
    expect(src).toContain('自定义子组件');
  });
});
