import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { CopyButton } from '@/components/ui/copy-button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { ErrorState } from '@/components/ui/error-state';
import { Icon } from '@/components/ui/icon';
import { CursorPagination } from '@/components/ui/pagination';
import { Spinner } from '@/components/ui/spinner';
import {
  resetToasts,
  toast,
  Toaster,
  toastVariants,
  type ToastOptions,
} from '@/components/ui/toast';
import * as LabelsModule from '@/components/ui/labels';
import type { LabelSurface } from '@/components/ui/labels';
import { SkeletonTimingController } from '@/lib/use-skeleton-timing';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GLOBAL_CSS_PATH = join(WEB_ROOT, 'src/styles/global.css');
const ORIGINAL_LOCATION_DESCRIPTOR = Object.getOwnPropertyDescriptor(window, 'location')!;

function setUrl(url: string) {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: new URL(url),
  });
}

function getResolveLabelSurface(): (surface?: LabelSurface) => LabelSurface {
  const fn = (LabelsModule as unknown as Record<string, unknown>).resolveLabelSurface;
  expect(typeof fn, 'labels.ts 必须导出 resolveLabelSurface').toBe('function');
  return fn as (surface?: LabelSurface) => LabelSurface;
}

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
  const compiler = await compile(readFileSync(GLOBAL_CSS_PATH, 'utf8'), {
    base: join(WEB_ROOT, 'src/styles'),
    loadStylesheet,
  });
  const compiledCss = compiler.build([
    'anim-toast',
    'anim-pop',
    'break-words',
    '[overflow-wrap:anywhere]',
    'pr-10',
    'max-compact:pr-12',
    'size-8',
    'size-9',
    'size-11',
    'max-compact:size-11',
    'font-mono',
    'text-(length:--token-field-text)',
    'leading-6',
    'hidden',
    'block',
    'group',
    'group-data-[state=checked]:block',
    'group-data-[state=indeterminate]:block',
    'min-h-0',
    'flex',
    'flex-1',
    'flex-col',
    'overflow-hidden',
    'overflow-y-auto',
    'p-6',
    'pointer-events-none',
    'pointer-events-auto',
    '[&>form]:flex',
    '[&>form]:min-h-0',
    '[&>form]:flex-1',
    '[&>form]:flex-col',
    '[&>form]:overflow-hidden',
  ]);
  styleEl = document.createElement('style');
  styleEl.setAttribute('data-design01-compiled-css', 'true');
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

function completeDialogExitAnimation() {
  const dialog = screen.queryByRole('dialog');
  if (dialog) fireAnimationEnd(dialog, 'pop-out');
}

function openRoots(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('li[data-slot="toast"][data-state="open"]'),
  );
}

function allToastRoots(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('li[data-slot="toast"]'));
}

/** 找出当前可见（未被 display:none 隐藏）的 svg。 */
function visibleSvgs(root: HTMLElement): SVGElement[] {
  return Array.from(root.querySelectorAll('svg')).filter((svg) => {
    let el: HTMLElement | null = svg as unknown as HTMLElement;
    while (el && el !== root) {
      if (getComputedStyle(el).display === 'none') return false;
      el = el.parentElement;
    }
    return true;
  });
}

beforeEach(() => {
  resetToasts();
});

afterEach(() => {
  cleanup();
  resetToasts();
  vi.useRealTimers();
  document.documentElement.removeAttribute('data-surface');
  Object.defineProperty(window, 'location', ORIGINAL_LOCATION_DESCRIPTOR);
});

describe('Design-01 B-1：Toast open <=3 淘汰最旧非 action/非 danger、无汇总卡、保留各自 duration、dedupeKey 去重', () => {
  it('open <=3 直接展示，不出现折叠汇总卡，不出现 duration=Infinity 路线', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: '消息一', variant: 'success' });
      toast({ title: '消息二', variant: 'info' });
      toast({ title: '消息三', variant: 'warning' });
    });
    expect(openRoots()).toHaveLength(3);
    expect(document.querySelector('[data-toast-summary]')).toBeNull();
    expect(document.body.textContent).toContain('消息一');
    expect(document.body.textContent).toContain('消息三');
    expect(document.body.textContent).not.toMatch(/more notifications|还有 \d+ 条通知/);
  });

  it('第 4 条到来时优先挤掉最旧的非 action/非 danger 项，action 与 danger 均保留，open 立即 <=3 且无汇总卡', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: 'oldest-normal', variant: 'info' });
      toast({
        title: 'middle-action',
        variant: 'info',
        action: { label: '处理', onClick: () => {} },
      });
      toast({ title: 'oldest-danger', variant: 'danger' });
      toast({ title: 'newer-normal', variant: 'success' });
    });
    const open = openRoots();
    expect(open).toHaveLength(3);
    const openTexts = open.map((el) => el.textContent ?? '');
    expect(openTexts.some((t) => t.includes('oldest-normal'))).toBe(false);
    expect(openTexts.some((t) => t.includes('middle-action'))).toBe(true);
    expect(openTexts.some((t) => t.includes('oldest-danger'))).toBe(true);
    expect(openTexts.some((t) => t.includes('newer-normal'))).toBe(true);
    expect(document.querySelector('[data-toast-summary]')).toBeNull();

    // 再入队一条普通消息：仍先挤剩余最旧的非 action/非 danger（newer-normal），action/danger 继续保留。
    act(() => {
      toast({ title: 'third-normal', variant: 'info' });
    });
    const openAfterSecond = openRoots().map((el) => el.textContent ?? '');
    expect(openRoots()).toHaveLength(3);
    expect(openAfterSecond.some((t) => t.includes('newer-normal'))).toBe(false);
    expect(openAfterSecond.some((t) => t.includes('middle-action'))).toBe(true);
    expect(openAfterSecond.some((t) => t.includes('oldest-danger'))).toBe(true);
    expect(openAfterSecond.some((t) => t.includes('third-normal'))).toBe(true);
    expect(document.querySelector('[data-toast-summary]')).toBeNull();
  });

  it('全部带 action 或 danger 时仍维持同屏 open 恒 <=3 硬约束（不并排第 4 条、无汇总卡）', () => {
    render(<Toaster />);
    act(() => {
      for (let i = 1; i <= 8; i += 1) {
        toast({ title: `Danger ${i}`, variant: 'danger' });
      }
    });
    expect(allToastRoots().filter((el) => el.getAttribute('data-state') === 'open')).toHaveLength(3);
    expect(document.querySelector('[data-toast-summary]')).toBeNull();
    const texts = openRoots().map((el) => el.textContent ?? '').join('|');
    expect(texts).toContain('Danger 6');
    expect(texts).toContain('Danger 7');
    expect(texts).toContain('Danger 8');
    expect(texts).not.toContain('Danger 1|');
  });

  it('每条保留项各挂自己的 duration：短 durationMs 先关、默认 success 4s、长 durationMs 后关，不被全局覆盖', () => {
    vi.useFakeTimers();
    render(<Toaster />);
    act(() => {
      toast({ title: 'short-3s', variant: 'info', durationMs: 3000 });
      toast({ title: 'default-success-4s', variant: 'success' });
      toast({ title: 'long-12s', variant: 'info', durationMs: 12000 });
    });
    const isOpen = (title: string) => {
      const el = screen.queryByText(title);
      return el?.closest('li')?.getAttribute('data-state') === 'open';
    };
    expect(isOpen('short-3s')).toBe(true);
    expect(isOpen('default-success-4s')).toBe(true);
    expect(isOpen('long-12s')).toBe(true);

    act(() => vi.advanceTimersByTime(3000));
    expect(isOpen('short-3s')).toBe(false);
    expect(isOpen('default-success-4s')).toBe(true);
    expect(isOpen('long-12s')).toBe(true);

    act(() => vi.advanceTimersByTime(1000));
    expect(isOpen('default-success-4s')).toBe(false);
    expect(isOpen('long-12s')).toBe(true);

    act(() => vi.advanceTimersByTime(7999));
    expect(isOpen('long-12s')).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(isOpen('long-12s')).toBe(false);
  });

  it('去重 key 补 options.dedupeKey（对象 key）维度：同文案同 dedupeKey 去重，不同 dedupeKey 不去重', () => {
    render(<Toaster />);
    const push = (dedupeKey: string) => {
      act(() => {
        toast({
          title: '库存不足',
          description: 'SKU 低于安全库存',
          variant: 'warning',
          ...({ dedupeKey } as Partial<ToastOptions>),
        } as ToastOptions);
      });
    };
    push('sku-001');
    push('sku-001');
    expect(screen.getAllByText('库存不足')).toHaveLength(1);

    push('sku-002');
    expect(screen.getAllByText('库存不足')).toHaveLength(2);

    push('sku-001');
    push('sku-002');
    expect(screen.getAllByText('库存不足')).toHaveLength(2);
    expect(openRoots()).toHaveLength(2);
  });
});

describe('Design-01 B-2：Toast 退出动画 .anim-toast（toast-in 200ms / toast-out 纯 opacity 140ms）与 Radix data-state', () => {
  it('store 驱动 Toaster 关闭后渲染 open=false 项并交给 Radix 驱动 data-state=closed 与 toast-out，不立即卸载', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: '即将退场', variant: 'info', durationMs: 60000 });
    });
    const titleEl = screen.getByText('即将退场');
    const li = titleEl.closest('li') as HTMLElement;
    expect(li).not.toBeNull();
    expect(li.className).toContain('anim-toast');
    expect(li.className).not.toContain('anim-pop');
    expect(li.getAttribute('data-state')).toBe('open');
    expect(getComputedStyle(li).animationName).toBe('toast-in');
    expect(getComputedStyle(li).animationDuration).toBe('0.2s');

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));

    expect(li.isConnected).toBe(true);
    expect(li.getAttribute('data-state')).toBe('closed');
    expect(getComputedStyle(li).animationName).toBe('toast-out');
    expect(getComputedStyle(li).animationDuration).toBe('0.14s');

    fireAnimationEnd(li, 'toast-out');
    expect(li.isConnected).toBe(false);
  });

  it('global.css 集中定义 .anim-toast 与 toast-in/toast-out keyframes（toast-out 纯 opacity 无 transform），纳入 reduced-motion', () => {
    const raw = readFileSync(GLOBAL_CSS_PATH, 'utf8');
    expect(raw).toContain(".anim-toast[data-state='open']");
    expect(raw).toContain(".anim-toast[data-state='closed']");
    expect(toastVariants()).toContain('anim-toast');
    expect(toastVariants()).not.toContain('anim-pop');

    const toastOutMatch = raw.match(/@keyframes\s+toast-out\s*\{([\s\S]*?)\n\}/);
    expect(toastOutMatch, '必须定义 @keyframes toast-out').not.toBeNull();
    expect(toastOutMatch![1]).toContain('opacity');
    expect(toastOutMatch![1]).not.toContain('transform');

    const toastInMatch = raw.match(/@keyframes\s+toast-in\s*\{([\s\S]*?)\n\}/);
    expect(toastInMatch).not.toBeNull();
    expect(toastInMatch![1]).toContain('opacity');
    expect(toastInMatch![1]).toContain('translateY(8px)');

    const reducedMatch = raw.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n {2}\}/);
    expect(reducedMatch).not.toBeNull();
    expect(reducedMatch![1]).toContain('.anim-toast');
  });
});

describe('Design-01 B-3：Toast 标题与正文长文本断词与关闭钮避让', () => {
  it('ToastTitle/ToastDescription 只保留单一断词类 [overflow-wrap:anywhere]（计算值 anywhere 无互斥死类），避让关闭钮', () => {
    render(<Toaster />);
    const longUrl = `https://example.com/orders/${'abcdef0123456789'.repeat(20)}`;
    const longRequestId = `req_${'0123456789abcdef'.repeat(12)}`;
    act(() => {
      toast({ title: longUrl, description: longRequestId, variant: 'danger', durationMs: 60000 });
    });
    const titleEl = screen.getByText(longUrl);
    const descEl = screen.getByText(longRequestId);
    expect(titleEl.className).not.toContain('break-words');
    expect(titleEl.className).toContain('[overflow-wrap:anywhere]');
    expect(descEl.className).not.toContain('break-words');
    expect(descEl.className).toContain('[overflow-wrap:anywhere]');
    const textContainer = titleEl.parentElement as HTMLElement;
    expect(textContainer.className).toContain('min-w-0');
    expect(textContainer.className).toContain('pr-10');
    expect(textContainer.className).toContain('max-compact:pr-12');
    // 几何不溢出与不与关闭钮重叠在真 Chrome 用 Range 墨迹坐标 + close rect 验证；jsdom 验证计算值与避让 padding。
    expect(getComputedStyle(titleEl).overflowWrap).toBe('anywhere');
    expect(getComputedStyle(descEl).overflowWrap).toBe('anywhere');
  });
});

describe('Design-01 B-4：统一 resolveLabelSurface（显式 prop > 根 data-surface > Host 推导）与 Toast 中文播报前缀', () => {
  it('resolveLabelSurface 优先级：显式 prop > documentElement data-surface > Host 推导 > buyer 兜底', () => {
    const resolveLabelSurface = getResolveLabelSurface();

    document.documentElement.setAttribute('data-surface', 'supplier');
    setUrl('http://localhost:5173/');
    expect(resolveLabelSurface('admin')).toBe('admin');
    expect(resolveLabelSurface('buyer')).toBe('buyer');
    expect(resolveLabelSurface()).toBe('supplier');

    document.documentElement.removeAttribute('data-surface');
    setUrl('http://admin.localhost/');
    expect(resolveLabelSurface()).toBe('admin');

    setUrl('http://supplier.localhost:8080/');
    expect(resolveLabelSurface()).toBe('supplier');

    setUrl('http://buyer.localhost/');
    expect(resolveLabelSurface()).toBe('buyer');

    setUrl('http://unknown-host.test/');
    expect(resolveLabelSurface()).toBe('buyer');
  });

  it('各共享组件不再写死默认 buyer：根 data-surface=supplier 时无显式 surface 也取中文默认文案', () => {
    document.documentElement.setAttribute('data-surface', 'supplier');
    render(
      <div>
        <CopyButton value="req-abc" />
        <ErrorState title="读取失败" description="网络异常" onRetry={() => {}} />
        <Spinner />
        <CursorPagination count={5} isFirstSegment hasPrev={false} hasNext={false} />
        <Toaster />
      </div>,
    );
    expect(screen.getByRole('button', { name: '复制' })).toBeDefined();
    expect(screen.getByRole('button', { name: '重试' })).toBeDefined();
    expect(screen.getByRole('button', { name: '上一页' })).toBeDefined();
    expect(screen.getByRole('button', { name: '下一页' })).toBeDefined();
    expect(document.body.textContent).toContain('加载中');
    expect(document.body.textContent).toContain('当前显示首段结果');
  });

  it('源码层面清除 surface = \'buyer\' 默认参数，SurfaceApp 给 Toaster 显式传 surface', () => {
    const uiFiles = [
      'dialog.tsx',
      'drawer.tsx',
      'toast.tsx',
      'copy-button.tsx',
      'error-state.tsx',
      'data-table.tsx',
      'pagination.tsx',
      'spinner.tsx',
    ];
    for (const file of uiFiles) {
      const text = readFileSync(join(WEB_ROOT, 'src/components/ui', file), 'utf8');
      expect(text.includes("surface = 'buyer'"), `${file} 不应保留 surface = 'buyer'`).toBe(false);
      expect(text.includes("resolveLabels('buyer')"), `${file} 不应写死 resolveLabels('buyer')`).toBe(false);
    }
    const surfaceApp = readFileSync(join(WEB_ROOT, 'src/app/SurfaceApp.tsx'), 'utf8');
    expect(surfaceApp).toMatch(/<Toaster\s+surface=\{surface\}/);
  });

  it('中文端（根 data-surface=supplier，Toaster 不传显式 surface）Toast role=status 播报含「通知」且无英文 Notification 前缀', async () => {
    document.documentElement.setAttribute('data-surface', 'supplier');
    setUrl('http://supplier.localhost/');
    render(<Toaster />);
    act(() => {
      toast({ title: '资料已保存', description: '商家资料已提交', variant: 'success' });
    });
    expect(screen.getByRole('button', { name: '关闭通知' })).toBeDefined();

    let announcer: HTMLElement | undefined;
    await waitFor(
      () => {
        announcer = Array.from(document.querySelectorAll<HTMLElement>('[role="status"]')).find(
          (el) => el.textContent?.includes('资料已保存') && el.textContent?.includes('商家资料已提交'),
        );
        expect(announcer).toBeDefined();
      },
      { timeout: 2000 },
    );
    const text = announcer!.textContent ?? '';
    expect(text).toContain('通知');
    expect(text).not.toContain('Notification');
    expect(text.trimStart().startsWith('通知')).toBe(true);
    expect(announcer!.getAttribute('aria-label') ?? '').not.toContain('Notification');
  });

  it('英文 buyer 端 Toast 播报仍保留 Notification 前缀（显式 surface=buyer 优先于根 supplier）', async () => {
    document.documentElement.setAttribute('data-surface', 'supplier');
    setUrl('http://buyer.localhost/');
    render(<Toaster surface="buyer" />);
    act(() => {
      toast({ title: 'Saved order', variant: 'success' });
    });
    await waitFor(
      () => {
        const announcer = Array.from(document.querySelectorAll<HTMLElement>('[role="status"]')).find(
          (el) => el.textContent?.includes('Saved order'),
        );
        expect(announcer?.textContent ?? '').toContain('Notification');
      },
      { timeout: 2000 },
    );
  });
});

describe('Design-01 B-5：DialogContent 支持 <form> 直包，唯一滚动区是 DialogBody', () => {
  function renderFormDialog(extraProps?: { onSubmit?: (e: React.FormEvent) => void; formChildren?: ReactNode }) {
    return render(
      <Dialog open>
        <DialogContent>
          <form
            data-testid="direct-form"
            onSubmit={extraProps?.onSubmit ?? ((e) => e.preventDefault())}
          >
            {extraProps?.formChildren ?? (
              <>
                <DialogHeader>
                  <DialogTitle>编辑商家资料</DialogTitle>
                </DialogHeader>
                <div>
                  <input aria-label="商家名称" defaultValue="示例商家" />
                  <div style={{ height: 1400 }}>长表单占位</div>
                </div>
                <DialogFooter>
                  <button type="button">取消</button>
                  <button type="submit">保存</button>
                </DialogFooter>
              </>
            )}
          </form>
        </DialogContent>
      </Dialog>,
    );
  }

  it('<form> 直包时 form 是面板直接子元素，header/footer 不在任何 .overflow-y-auto 内，全弹窗仅 1 个滚动槽', () => {
    renderFormDialog();
    const dialog = screen.getByRole('dialog');
    const form = screen.getByTestId('direct-form');
    const panel = form.parentElement as HTMLElement;
    expect(panel.className).toContain('[&>form]:flex');
    expect(panel.className).toContain('[&>form]:min-h-0');
    expect(panel.className).toContain('[&>form]:flex-1');
    expect(panel.className).toContain('[&>form]:flex-col');
    expect(panel.className).toContain('[&>form]:overflow-hidden');
    expect(form.closest('.overflow-y-auto')).toBeNull();

    const scrollContainers = dialog.querySelectorAll('.overflow-y-auto');
    expect(scrollContainers).toHaveLength(1);
    const body = scrollContainers[0] as HTMLElement;
    expect(body.getAttribute('data-slot')).toBe('dialog-body');
    expect(body.contains(screen.getByLabelText('商家名称'))).toBe(true);

    const header = dialog.querySelector('[data-slot="dialog-header"]') as HTMLElement;
    const footer = dialog.querySelector('[data-slot="dialog-footer"]') as HTMLElement;
    expect(header).not.toBeNull();
    expect(footer).not.toBeNull();
    expect(header.closest('.overflow-y-auto')).toBeNull();
    expect(footer.closest('.overflow-y-auto')).toBeNull();
    expect(form.contains(header)).toBe(true);
    expect(form.contains(footer)).toBe(true);
  });

  it('<form> 内点击 submit 仍触发表单 onSubmit（表单语义未被破坏）', () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    renderFormDialog({ onSubmit });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('<form> 内显式传 DialogBody 时同样只有一个滚动区且 header/footer 在外', () => {
    render(
      <Dialog open>
        <DialogContent>
          <form data-testid="explicit-form">
            <DialogHeader>
              <DialogTitle>显式 Body</DialogTitle>
            </DialogHeader>
            <DialogBody data-testid="explicit-body">
              <input aria-label="字段甲" />
            </DialogBody>
            <DialogFooter>
              <button type="button">关闭</button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelectorAll('.overflow-y-auto')).toHaveLength(1);
    expect(dialog.querySelector('[data-slot="dialog-header"]')!.closest('.overflow-y-auto')).toBeNull();
    expect(dialog.querySelector('[data-slot="dialog-footer"]')!.closest('.overflow-y-auto')).toBeNull();
  });

  it('平铺非 form Dialog 保持 M8 固定头脚与唯一滚动区不回退', () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>平铺标题</DialogTitle>
          </DialogHeader>
          <input aria-label="平铺输入" />
          <DialogFooter>
            <button type="button">提交</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelectorAll('.overflow-y-auto')).toHaveLength(1);
    expect(dialog.querySelector('[data-slot="dialog-header"]')!.closest('.overflow-y-auto')).toBeNull();
    expect(dialog.querySelector('[data-slot="dialog-footer"]')!.closest('.overflow-y-auto')).toBeNull();
  });
});

describe('Design-01 B-6：Dialog 初始焦点与外部受控无 Trigger 关闭焦点返回', () => {
  it('打开默认聚焦内容区第一个非关闭钮表单控件', async () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑地址</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <button type="button">普通按钮</button>
            <input aria-label="收件人" />
            <input aria-label="详细地址" />
          </DialogBody>
        </DialogContent>
      </Dialog>,
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByLabelText('收件人'));
    });
  });

  it('内容区无表单控件时聚焦标题容器（tabIndex=-1）', async () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>纯文本提示标题</DialogTitle>
          <p>这是一段没有表单控件的说明。</p>
        </DialogContent>
      </Dialog>,
    );
    await waitFor(() => {
      const title = screen.getByText('纯文本提示标题');
      expect(document.activeElement).toBe(title);
      expect(title.getAttribute('tabindex')).toBe('-1');
    });
  });

  it.each(['close-button', 'escape'] as const)(
    '外部受控无 Trigger 打开后通过 %s 关闭，焦点返回打开前的外部按钮',
    async (mode) => {
      function Harness() {
        const [open, setOpen] = useState(false);
        return (
          <>
            <button type="button" data-testid="external-trigger" onClick={() => setOpen(true)}>
              外部打开按钮
            </button>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogContent>
                <DialogTitle>外部受控弹窗</DialogTitle>
                <DialogBody>
                  <input aria-label="弹窗内输入" />
                </DialogBody>
              </DialogContent>
            </Dialog>
          </>
        );
      }
      render(<Harness />);
      const external = screen.getByTestId('external-trigger');
      external.focus();
      fireEvent.click(external);
      await waitFor(() => expect(screen.getByRole('dialog')).toBeDefined());

      if (mode === 'close-button') {
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      } else {
        fireEvent.keyDown(document, { key: 'Escape' });
      }
      completeDialogExitAnimation();

      await waitFor(
        () => {
          expect(screen.queryByRole('dialog')).toBeNull();
          expect(document.activeElement).toBe(external);
        },
        { timeout: 2000 },
      );
    },
  );

  it('带 DialogTrigger 场景关闭后焦点回到 Trigger', async () => {
    render(
      <Dialog>
        <DialogTrigger>打开触发器</DialogTrigger>
        <DialogContent>
          <DialogTitle>带 Trigger 弹窗</DialogTitle>
          <DialogBody>
            <input aria-label="内部输入" />
          </DialogBody>
        </DialogContent>
      </Dialog>,
    );
    const trigger = screen.getByRole('button', { name: '打开触发器' });
    fireEvent.click(trigger);
    await waitFor(() => expect(screen.getByRole('dialog')).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    completeDialogExitAnimation();
    await waitFor(
      () => {
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(document.activeElement).toBe(trigger);
      },
      { timeout: 2000 },
    );
  });

  it('调用方 onOpenAutoFocus / onCloseAutoFocus 先被调用且 defaultPrevented 时放弃默认逻辑', async () => {
    const onOpenAutoFocus = vi.fn((event: Event) => {
      event.preventDefault();
    });
    const sentinelRef = { current: null as HTMLInputElement | null };
    const onCloseAutoFocus = vi.fn((event: Event) => {
      sentinelRef.current?.focus();
      event.preventDefault();
    });

    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <input ref={(el) => { sentinelRef.current = el; }} data-testid="sentinel" aria-label="外部哨兵输入" />
          <button type="button" data-testid="open-btn" onClick={() => setOpen(true)}>
            打开
          </button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent onOpenAutoFocus={onOpenAutoFocus} onCloseAutoFocus={onCloseAutoFocus}>
              <DialogTitle>自定义焦点弹窗</DialogTitle>
              <DialogBody>
                <input aria-label="弹窗输入框" />
              </DialogBody>
            </DialogContent>
          </Dialog>
        </>
      );
    }
    render(<Harness />);
    const openBtn = screen.getByTestId('open-btn');
    openBtn.focus();
    fireEvent.click(openBtn);
    await waitFor(() => expect(onOpenAutoFocus).toHaveBeenCalledTimes(1));
    expect(document.activeElement).not.toBe(screen.getByLabelText('弹窗输入框'));

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    completeDialogExitAnimation();
    await waitFor(() => expect(onCloseAutoFocus).toHaveBeenCalledTimes(1));
    await waitFor(
      () => {
        expect(document.activeElement).toBe(screen.getByTestId('sentinel'));
      },
      { timeout: 2000 },
    );
  });
});

describe('Design-01 B-7：SkeletonTimingController.restart 与 DataTable 超时重试恢复骨架节奏', () => {
  it('controller.restart() 重置 timeout 相位并重新按 delayMs 排期', () => {
    vi.useFakeTimers();
    const controller = new SkeletonTimingController({ delayMs: 200, minVisibleMs: 240, timeoutMs: 15000 });
    const restart = (controller as unknown as Record<string, unknown>).restart as (() => void) | undefined;
    expect(typeof restart).toBe('function');
    controller.sync(true);
    vi.advanceTimersByTime(15000);
    expect(controller.getSnapshot().timedOut).toBe(true);

    restart!.call(controller);
    expect(controller.getSnapshot().timedOut).toBe(false);
    expect(controller.getSnapshot().isBusy).toBe(true);
    expect(controller.getSnapshot().showSkeleton).toBe(false);
    vi.advanceTimersByTime(199);
    expect(controller.getSnapshot().showSkeleton).toBe(false);
    vi.advanceTimersByTime(1);
    expect(controller.getSnapshot().showSkeleton).toBe(true);
  });

  it('DataTable 超时出现 role=alert 后点击重试：alert 归 0、aria-busy=true 恢复、.animate-skeleton 200ms 节奏重现', () => {
    vi.useFakeTimers();
    const columns: ReadonlyArray<DataTableColumn<{ id: string }>> = [
      { key: 'name', header: 'Name', cell: (r) => r.id },
    ];
    const onTimeoutRetry = vi.fn();
    const { container } = render(
      <DataTable columns={columns} status={{ kind: 'loading' }} onTimeoutRetry={onTimeoutRetry} />,
    );
    const tbody = container.querySelector('tbody') as HTMLElement;
    expect(tbody.getAttribute('aria-busy')).toBe('true');
    expect(screen.queryAllByRole('alert')).toHaveLength(0);

    act(() => vi.advanceTimersByTime(15000));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(tbody.getAttribute('aria-busy')).not.toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onTimeoutRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(tbody.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelectorAll('.animate-skeleton')).toHaveLength(0);

    act(() => vi.advanceTimersByTime(199));
    expect(container.querySelectorAll('.animate-skeleton')).toHaveLength(0);
    expect(tbody.getAttribute('aria-busy')).toBe('true');

    act(() => vi.advanceTimersByTime(1));
    expect(container.querySelectorAll('.animate-skeleton').length).toBeGreaterThan(0);
    expect(tbody.getAttribute('aria-busy')).toBe('true');
  });

  it('data-table.tsx 使用 SKELETON_TIMING_DEFAULTS 替代写死 200/240/15000', () => {
    const src = readFileSync(join(WEB_ROOT, 'src/components/ui/data-table.tsx'), 'utf8');
    expect(src).toContain('SKELETON_TIMING_DEFAULTS');
    expect(src).not.toMatch(/skeletonDelayMs\s*\?\?\s*200/);
    expect(src).not.toMatch(/skeletonMinVisibleMs\s*\?\?\s*240/);
    expect(src).not.toMatch(/skeletonTimeoutMs\s*\?\?\s*15000/);
  });
});

describe('Design-01 B-8：AlertDialog 不吞 onOpenAutoFocus', () => {
  it('传入 onOpenAutoFocus 时用户回调恰好被调用 1 次，未 preventDefault 时默认聚焦 Cancel', async () => {
    const onOpenAutoFocus = vi.fn();
    render(
      <AlertDialog open>
        <AlertDialogContent onOpenAutoFocus={onOpenAutoFocus}>
          <AlertDialogTitle>锁定账号</AlertDialogTitle>
          <AlertDialogDescription>锁定后该用户将无法登录</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction>确认锁定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );
    await waitFor(() => expect(onOpenAutoFocus).toHaveBeenCalledTimes(1));
    expect(onOpenAutoFocus).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '取消' }));
  });

  it('传入 onOpenAutoFocus 且 event.preventDefault() 时回调仍调用 1 次且不走默认 Cancel 聚焦', async () => {
    const onOpenAutoFocus = vi.fn((event: Event) => event.preventDefault());
    render(
      <AlertDialog open>
        <AlertDialogContent onOpenAutoFocus={onOpenAutoFocus}>
          <AlertDialogTitle>锁定账号</AlertDialogTitle>
          <AlertDialogDescription>说明</AlertDialogDescription>
          <input aria-label="自定义聚焦输入" />
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction>确认锁定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );
    await waitFor(() => expect(onOpenAutoFocus).toHaveBeenCalledTimes(1));
    expect(onOpenAutoFocus).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: '取消' }));
  });

  it('未传 onOpenAutoFocus 时默认聚焦 Cancel 不回退', async () => {
    render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>删除记录</AlertDialogTitle>
          <AlertDialogDescription>不可恢复</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive">永久删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '取消' }));
    });
  });
});

describe('Design-01 B-9：Button icon 与 CopyButton 尺寸固定 36/44、回退 textarea 字段字号 16px', () => {
  it('Button size=icon 固定 size-9 max-compact:size-11，不复用 --token-height-button', () => {
    const cls = buttonVariants({ size: 'icon' });
    expect(cls).toContain('size-9');
    expect(cls).toContain('max-compact:size-11');
    expect(cls).not.toContain('--token-height-button');
    render(<Button size="icon" aria-label="纯图标按钮" />);
    const btn = screen.getByRole('button', { name: '纯图标按钮' });
    expect(btn.className).toContain('size-9');
    expect(btn.className).toContain('max-compact:size-11');
  });

  it('CopyButton 按钮 size-9 max-compact:size-11（不再用 size-8）', () => {
    render(<CopyButton value="abc" />);
    const btn = screen.getByRole('button', { name: 'Copy' });
    expect(btn.className).toContain('size-9');
    expect(btn.className).toContain('max-compact:size-11');
    expect(btn.className).not.toContain('size-8');
  });

  it('CopyButton 剪贴板被拒回退 textarea 用 font-mono text-(length:--token-field-text) leading-6 且计算字号 16px', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    render(<CopyButton value="req-full-16px" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    const area = (await screen.findByRole('textbox')) as HTMLTextAreaElement;
    expect(area.className).not.toContain('type-code');
    expect(area.className).toContain('font-mono');
    expect(area.className).toContain('text-(length:--token-field-text)');
    expect(area.className).toContain('leading-6');
    expect(getComputedStyle(area).fontSize).toBe('16px');
  });
});

describe('Design-01 S-5：Checkbox 图标由当前 state 驱动（不依赖 props.checked），非受控半选画横杠', () => {
  it('checkbox.tsx 源码不再用 props.checked / effectiveChecked / useState 决定图标分支', () => {
    const raw = readFileSync(join(WEB_ROOT, 'src/components/ui/checkbox.tsx'), 'utf8');
    const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(src).not.toContain('props.checked');
    expect(src).not.toContain('effectiveChecked');
    expect(src).not.toContain('useState');
  });

  it('DOM 渲染 check 与 minus 两个 state 显隐分支，非受控 defaultChecked=indeterminate 可见图标为横杠，点击后切勾', () => {
    render(<Checkbox aria-label="s5-uncontrolled" defaultChecked="indeterminate" />);
    const root = screen.getByRole('checkbox');
    expect(root.getAttribute('data-state')).toBe('indeterminate');

    // 两个图标都在 DOM 中，靠 data-state 驱动显隐。
    expect(root.querySelectorAll('svg')).toHaveLength(2);
    expect(root.querySelector('.group-data-\\[state\\=checked\\]\\:block, [class*="group-data-"][class*="checked"]')).not.toBeNull();
    expect(root.querySelector('[class*="indeterminate"]')).not.toBeNull();

    const visibleInitial = visibleSvgs(root);
    expect(visibleInitial).toHaveLength(1);
    const minusSvg = visibleInitial[0]!;
    expect(minusSvg.getAttribute('stroke-width')).toBe('3.5');
    expect(minusSvg.innerHTML).toBe(minusInner);
    expect(minusInner).not.toBe(checkInner);

    fireEvent.click(root);
    expect(root.getAttribute('data-state')).toBe('checked');
    const visibleAfterClick = visibleSvgs(root);
    expect(visibleAfterClick).toHaveLength(1);
    expect(visibleAfterClick[0]).not.toBe(minusSvg);
    expect(visibleAfterClick[0]!.innerHTML).toBe(checkInner);
    expect(getComputedStyle(visibleAfterClick[0]!.closest('span')!).display).not.toBe('none');
  });

  it('受控 checked 在 indeterminate/true/false 间切换时可见图标随当前 state 变化', () => {
    const { rerender } = render(<Checkbox aria-label="s5-controlled" checked="indeterminate" onCheckedChange={() => {}} />);
    const root = screen.getByRole('checkbox');
    expect(visibleSvgs(root)).toHaveLength(1);
    expect(visibleSvgs(root)[0]!.innerHTML).toBe(minusInner);

    rerender(<Checkbox aria-label="s5-controlled" checked onCheckedChange={() => {}} />);
    expect(visibleSvgs(root)).toHaveLength(1);
    expect(visibleSvgs(root)[0]!.innerHTML).toBe(checkInner);
  });
});
