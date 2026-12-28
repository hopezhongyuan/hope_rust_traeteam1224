import { act, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { useState } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import {
  Toast,
  ToastClose,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from '@/components/ui/toast';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GLOBAL_CSS_PATH = join(WEB_ROOT, 'src/styles/global.css');

async function loadStylesheet(id: string, base: string) {
  const fromDir = base.endsWith('.css') ? dirname(base) : join(WEB_ROOT, 'src/styles');
  const target =
    id === 'tailwindcss'
      ? join(WEB_ROOT, 'node_modules/tailwindcss/index.css')
      : resolve(fromDir, id);
  return { path: target, base: dirname(target), content: readFileSync(target, 'utf8') };
}

let styleEl: HTMLStyleElement | null = null;
let minusInner = '';
let checkInner = '';

beforeAll(async () => {
  // 真实 Tailwind 编译 global.css 注入 jsdom：断言 getComputedStyle 计算样式而非类名存在性。
  const compiler = await compile(readFileSync(GLOBAL_CSS_PATH, 'utf8'), {
    base: join(WEB_ROOT, 'src/styles'),
    loadStylesheet,
  });
  const compiledCss = compiler.build([
    'anim-fade',
    'anim-pop',
    'anim-overlay',
    'anim-enter',
    'anim-toast',
    'hidden',
    'block',
    'group',
    'group-data-[state=checked]:block',
    'group-data-[state=indeterminate]:block',
    'pointer-events-none',
    'pointer-events-auto',
  ]);
  styleEl = document.createElement('style');
  styleEl.setAttribute('data-qa-compiled-css', 'true');
  styleEl.textContent = compiledCss;
  document.head.appendChild(styleEl);

  const ref = render(
    <div>
      <Icon name="minus" indicator aria-hidden="true" />
      <Icon name="check" indicator aria-hidden="true" />
    </div>,
  );
  const svgs = ref.container.querySelectorAll('svg');
  minusInner = svgs[0]?.innerHTML ?? '';
  checkInner = svgs[1]?.innerHTML ?? '';
  ref.unmount();
});

afterAll(() => {
  styleEl?.remove();
  styleEl = null;
});

function fireAnimationEnd(node: Element, animationName: string) {
  const event = new Event('animationend', { bubbles: false, cancelable: false });
  Object.defineProperty(event, 'animationName', { value: animationName });
  act(() => {
    node.dispatchEvent(event);
  });
}

function hoverPointerMove(node: Element) {
  const event = new MouseEvent('pointermove', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  fireEvent(node, event);
}

describe('B-1：Tooltip anim-fade 在真实 Radix data-state 下的计算样式动画（非仅类名）', () => {
  it('global.css 选择器显式覆盖 delayed-open 与 instant-open，保留 open 与 closed', () => {
    const raw = readFileSync(GLOBAL_CSS_PATH, 'utf8');
    expect(raw).toContain(".anim-fade[data-state='open']");
    expect(raw).toContain(".anim-fade[data-state='delayed-open']");
    expect(raw).toContain(".anim-fade[data-state='instant-open']");
    expect(raw).toContain(".anim-fade[data-state='closed']");
  });

  it('悬停打开（delayed-open）计算 animationName=tooltip-fade-in、时长 160ms，类名含 anim-fade', async () => {
    render(
      <TooltipProvider delayDuration={30}>
        <Tooltip>
          <TooltipTrigger>Hover me</TooltipTrigger>
          <TooltipContent>Hover tip</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    const trigger = screen.getByRole('button', { name: 'Hover me' });
    hoverPointerMove(trigger);

    const tip = await screen.findByRole('tooltip', {}, { timeout: 2000 });
    expect(tip.getAttribute('data-state')).toBe('delayed-open');
    const openStyle = getComputedStyle(tip);
    expect(openStyle.animationName).toBe('tooltip-fade-in');
    expect(openStyle.animationDuration).toBe('0.16s');
    expect(tip.className).toContain('anim-fade');
  });

  it('instant-open 计算 animationName=tooltip-fade-in、时长 160ms（Popper 定位收敛去除临时内联 animation:none 后）', async () => {
    render(
      <TooltipProvider>
        <Tooltip open>
          <TooltipTrigger>Instant trigger</TooltipTrigger>
          <TooltipContent>Instant tip</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    const tip = screen.getByRole('tooltip');
    expect(tip.getAttribute('data-state')).toBe('instant-open');
    await vi.waitFor(() => {
      expect(getComputedStyle(tip).animationName).toBe('tooltip-fade-in');
    });
    expect(getComputedStyle(tip).animationDuration).toBe('0.16s');
  });

  it('Tooltip Esc 关闭过程中执行 tooltip-fade-out(140ms) 且未立刻卸载，animationend 后卸载', async () => {
    render(
      <TooltipProvider delayDuration={20}>
        <Tooltip>
          <TooltipTrigger>Hover close me</TooltipTrigger>
          <TooltipContent>Hover close tip</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    hoverPointerMove(screen.getByRole('button', { name: 'Hover close me' }));
    const tip = await screen.findByRole('tooltip', {}, { timeout: 2000 });
    expect(tip.getAttribute('data-state')).toBe('delayed-open');
    expect(getComputedStyle(tip).animationName).toBe('tooltip-fade-in');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(tip.isConnected).toBe(true);
    expect(tip.getAttribute('data-state')).toBe('closed');
    const closeStyle = getComputedStyle(tip);
    expect(closeStyle.animationName).toBe('tooltip-fade-out');
    expect(closeStyle.animationDuration).toBe('0.14s');

    fireAnimationEnd(tip, 'tooltip-fade-out');
    expect(tip.isConnected).toBe(false);
  });
});

describe('B-2：Dialog / AlertDialog 的 anim-pop 落在带 data-state 的 Radix Content 上，关闭动画执行后才卸载', () => {
  function DialogHarness({ defaultOpen = false }: { defaultOpen?: boolean }) {
    const [open, setOpen] = useState(defaultOpen);
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger>Open motion dialog</DialogTrigger>
        <DialogContent>
          <DialogTitle>Dialog motion</DialogTitle>
          <DialogDescription>Dialog motion body</DialogDescription>
        </DialogContent>
      </Dialog>
    );
  }

  function AlertDialogHarness({ defaultOpen = false }: { defaultOpen?: boolean }) {
    const [open, setOpen] = useState(defaultOpen);
    return (
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogTrigger>Open motion alert</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogTitle>Alert motion</AlertDialogTitle>
          <AlertDialogDescription>Alert motion body</AlertDialogDescription>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  it('Dialog 打开后 role=dialog 计算 animationName=pop-in(200ms)', async () => {
    render(<DialogHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open motion dialog' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.getAttribute('data-state')).toBe('open');
    const openStyle = getComputedStyle(dialog);
    expect(openStyle.animationName).toBe('pop-in');
    expect(openStyle.animationDuration).toBe('0.2s');
    expect(dialog.className).toContain('anim-pop');
  });

  it('Dialog 按 Esc 关闭未立刻卸载（isConnected=true），关闭动画 pop-out(140ms)，animationend 后卸载', async () => {
    render(<DialogHarness defaultOpen />);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.getAttribute('data-state')).toBe('open');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(dialog.isConnected).toBe(true);
    expect(dialog.getAttribute('data-state')).toBe('closed');
    expect(screen.queryByText('Dialog motion body')).not.toBeNull();
    const closeStyle = getComputedStyle(dialog);
    expect(closeStyle.animationName).toBe('pop-out');
    expect(closeStyle.animationDuration).toBe('0.14s');

    fireAnimationEnd(dialog, 'pop-out');
    expect(dialog.isConnected).toBe(false);
  });

  it('AlertDialog 打开后 role=alertdialog 计算 animationName=pop-in(200ms)', async () => {
    render(<AlertDialogHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open motion alert' }));
    const alert = await screen.findByRole('alertdialog');
    expect(alert.getAttribute('data-state')).toBe('open');
    const openStyle = getComputedStyle(alert);
    expect(openStyle.animationName).toBe('pop-in');
    expect(openStyle.animationDuration).toBe('0.2s');
    expect(alert.className).toContain('anim-pop');
  });

  it('AlertDialog 按 Esc 关闭未立刻卸载（isConnected=true），关闭动画 pop-out(140ms)，animationend 后卸载', async () => {
    render(<AlertDialogHarness defaultOpen />);
    const alert = await screen.findByRole('alertdialog');
    expect(alert.getAttribute('data-state')).toBe('open');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(alert.isConnected).toBe(true);
    expect(alert.getAttribute('data-state')).toBe('closed');
    const closeStyle = getComputedStyle(alert);
    expect(closeStyle.animationName).toBe('pop-out');
    expect(closeStyle.animationDuration).toBe('0.14s');

    fireAnimationEnd(alert, 'pop-out');
    expect(alert.isConnected).toBe(false);
  });

  it('Toast 动效按 Design-01 B-2 使用 .anim-toast（toast-in 200ms / toast-out 140ms）且关闭不立即卸载', () => {
    function ToastHarness() {
      const [open, setOpen] = useState(true);
      return (
        <ToastProvider>
          <Toast
            item={{ id: 'direct-toast', key: 'direct-toast', title: 'Direct', open: true }}
            open={open}
            onOpenChange={setOpen}
          >
            <ToastTitle>Direct toast title</ToastTitle>
            <ToastClose closeLabel="Close toast" />
          </Toast>
          <ToastViewport />
        </ToastProvider>
      );
    }
    render(<ToastHarness />);
    const toastNode = screen.getByText('Direct toast title').closest('li');
    expect(toastNode).not.toBeNull();
    const li = toastNode as HTMLElement;
    expect(li.getAttribute('data-state')).toBe('open');
    expect(getComputedStyle(li).animationName).toBe('toast-in');
    expect(getComputedStyle(li).animationDuration).toBe('0.2s');
    expect(li.className).toContain('anim-toast');
    expect(li.className).not.toContain('anim-pop');

    fireEvent.click(screen.getByRole('button', { name: 'Close toast' }));
    expect(li.isConnected).toBe(true);
    expect(li.getAttribute('data-state')).toBe('closed');
    expect(getComputedStyle(li).animationName).toBe('toast-out');
    expect(getComputedStyle(li).animationDuration).toBe('0.14s');

    fireAnimationEnd(li, 'toast-out');
    expect(li.isConnected).toBe(false);
  });
});

function firstVisibleSvg(root: HTMLElement): SVGElement {
  const visibles = Array.from(root.querySelectorAll('svg')).filter((svg) => {
    let el: HTMLElement | null = svg as unknown as HTMLElement;
    while (el && el !== root) {
      if (getComputedStyle(el).display === 'none') return false;
      el = el.parentElement;
    }
    return true;
  });
  expect(visibles, 'Checkbox 当前 state 可见 svg 数量必须恰好为 1').toHaveLength(1);
  return visibles[0]!;
}

describe('Checkbox 非受控 defaultChecked="indeterminate" 渲染横杠而非勾选（S-5 state 驱动）', () => {
  it('defaultChecked="indeterminate" 初始可见图标为 minus 横杠、data-state=indeterminate，点击后转 checked 白勾', () => {
    expect(minusInner).not.toBe('');
    expect(checkInner).not.toBe(minusInner);
    const onCheckedChange = vi.fn();
    render(
      <Checkbox
        aria-label="uncontrolled-ind"
        defaultChecked="indeterminate"
        onCheckedChange={onCheckedChange}
      />,
    );
    const root = screen.getByRole('checkbox');
    expect(root.getAttribute('data-state')).toBe('indeterminate');
    expect(root.getAttribute('aria-checked')).toBe('mixed');
    const initialSvg = firstVisibleSvg(root);
    expect(initialSvg.innerHTML).toBe(minusInner);
    expect(initialSvg.innerHTML).not.toBe(checkInner);

    fireEvent.click(root);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    expect(root.getAttribute('data-state')).toBe('checked');
    expect(firstVisibleSvg(root).innerHTML).toBe(checkInner);
  });

  it('受控 checked="indeterminate" 回归不破坏', () => {
    render(<Checkbox aria-label="controlled-ind" checked="indeterminate" />);
    const controlled = screen.getByRole('checkbox');
    expect(controlled.getAttribute('data-state')).toBe('indeterminate');
    expect(firstVisibleSvg(controlled).innerHTML).toBe(minusInner);
  });
});
