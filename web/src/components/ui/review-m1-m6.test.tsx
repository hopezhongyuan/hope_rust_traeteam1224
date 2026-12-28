import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { CopyButton } from '@/components/ui/copy-button';
import { CursorPagination } from '@/components/ui/pagination';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ErrorState } from '@/components/ui/error-state';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Toaster, resetToasts, toast } from '@/components/ui/toast';

afterEach(() => {
  cleanup();
  resetToasts();
  vi.useRealTimers();
});

describe('M1：Tabs 激活项去掉 shadow-card，改用发丝边框', () => {
  it('TabsTrigger 不含 shadow-card，激活态有 border-line 且普通态边框透明防位移', () => {
    render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const active = screen.getByRole('tab', { name: 'Alpha' });
    expect(active.className).not.toContain('shadow-card');
    expect(active.className).not.toContain('data-[state=active]:shadow-card');
    expect(active.className).toContain('data-[state=active]:border-line');
    expect(active.className).toContain('border-transparent');
    expect(active.className).toContain('max-compact:min-h-11');
  });

  it('TabsList 可横向滚动且不溢出容器', () => {
    render(
      <Tabs defaultValue="a">
        <TabsList data-testid="tabs-list">
          <TabsTrigger value="a">Alpha</TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const list = screen.getByTestId('tabs-list');
    expect(list.className).toContain('max-w-full');
    expect(list.className).toContain('overflow-x-auto');
  });
});

describe('M2：Textarea 不硬截断 + 计数阈值与阈值变色 + 非受控初值长度', () => {
  it('不透传原生 maxLength 到 DOM，超长输入完整保留', () => {
    render(<Textarea aria-label="reason" maxLength={10} defaultValue="" />);
    const textarea = screen.getByLabelText('reason') as HTMLTextAreaElement;
    expect(textarea.hasAttribute('maxlength')).toBe(false);
    fireEvent.change(textarea, { target: { value: '12345678901234567890' } });
    expect(textarea.value).toBe('12345678901234567890');
  });

  it('maxLength < 1000 不自动显示计数，showCount 可显式开启', () => {
    render(<Textarea aria-label="short" maxLength={200} defaultValue={'字'.repeat(195)} />);
    expect(screen.queryByText(/195 \/ 200/)).toBeNull();
    cleanup();
    render(<Textarea aria-label="forced" maxLength={200} showCount defaultValue={'字'.repeat(195)} />);
    expect(screen.getByText('195 / 200')).toBeDefined();
  });

  it('maxLength>=1000 常显计数：未达提示线 text-muted，达 warning 阈值 text-warning，达上限 text-danger', () => {
    const { rerender, container } = render(
      <Textarea aria-label="reason" maxLength={4000} value={'字'.repeat(2999)} onChange={() => {}} />,
    );
    expect(container.textContent).toContain('2999 / 4000');
    expect(screen.getByText('2999 / 4000').className).toContain('text-muted');

    rerender(<Textarea aria-label="reason" maxLength={4000} value={'字'.repeat(3000)} onChange={() => {}} />);
    expect(screen.getByText('3000 / 4000').className).toContain('text-warning');

    rerender(<Textarea aria-label="reason" maxLength={4000} value={'字'.repeat(4000)} onChange={() => {}} />);
    expect(screen.getByText('4000 / 4000').className).toContain('text-danger');

    rerender(<Textarea aria-label="reason" maxLength={4000} value={'字'.repeat(4200)} onChange={() => {}} />);
    const textarea = screen.getByLabelText('reason') as HTMLTextAreaElement;
    expect(textarea.value.length).toBe(4200);
    expect(screen.getByText('4200 / 4000').className).toContain('text-danger');
  });

  it('非受控 defaultValue 初始长度正确，输入与外部 onChange 同步更新', () => {
    const onChange = vi.fn();
    render(<Textarea aria-label="notes" maxLength={4000} defaultValue={'字'.repeat(3005)} onChange={onChange} />);
    expect(screen.getByText('3005 / 4000').className).toContain('text-warning');
    const textarea = screen.getByLabelText('notes') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'abc' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.getByText('3 / 4000')).toBeDefined();
  });

  it('invalid 聚焦环走 focus 蓝而不是 danger 环', () => {
    render(<Textarea aria-label="invalid-notes" aria-invalid maxLength={4000} />);
    const cls = screen.getByLabelText('invalid-notes').className;
    expect(cls).toContain('aria-[invalid=true]:border-danger');
    expect(cls).toContain('aria-[invalid=true]:focus-visible:ring-focus');
    expect(cls).not.toContain('aria-[invalid=true]:ring-danger');
  });
});

describe('M3：Toast 同屏恒 <=3（全 danger 折叠/汇总）+ action 保护 + 底部偏移 + H5 关闭触控', () => {
  beforeEach(() => resetToasts());

  const renderedToastRoots = () =>
    Array.from(document.querySelectorAll<HTMLElement>('li[data-slot="toast"]')).filter(
      (node) => node.getAttribute('data-state') === 'open' || node.getAttribute('open') === '',
    );

  it('连发 8 条全 danger：同屏 open Toast Root 恒 <=3 且出现汇总信息，不并排第 4 条', () => {
    render(<Toaster />);
    act(() => {
      for (let i = 1; i <= 8; i += 1) {
        toast({ title: `Danger ${i}`, variant: 'danger' });
      }
    });
    const allRoots = document.querySelectorAll('li[data-slot="toast"]');
    expect(allRoots.length).toBeLessThanOrEqual(3);
    const openRoots = document.querySelectorAll('li[data-slot="toast"][data-state="open"]');
    expect(openRoots.length).toBeLessThanOrEqual(3);
    expect(document.body.textContent).toMatch(/more notifications|Danger/);
    expect(document.querySelector('[data-toast-summary="true"]')).not.toBeNull();
  });

  it('淘汰/折叠保护带 action 的项：带 action 的通知仍可见且按钮可点', () => {
    const onAction = vi.fn();
    render(<Toaster />);
    act(() => {
      toast({
        title: 'Needs action',
        variant: 'info',
        action: { label: 'Retry now', onClick: onAction },
      });
      for (let i = 1; i <= 6; i += 1) {
        toast({ title: `Later ${i}`, variant: 'success' });
      }
    });
    expect(document.querySelectorAll('li[data-slot="toast"]').length).toBeLessThanOrEqual(3);
    const actionButton = screen.getByRole('button', { name: 'Retry now' });
    fireEvent.click(actionButton);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('Toaster 底部偏移机制：bottomOffset/compactBottomOffset 写入视口 CSS 变量与 calc 类', () => {
    render(<Toaster bottomOffset={72} compactBottomOffset="80px" />);
    const viewport = document.querySelector('ol') as HTMLElement;
    expect(viewport).not.toBeNull();
    expect(viewport.style.getPropertyValue('--toast-bottom-offset')).toBe('72px');
    expect(viewport.style.getPropertyValue('--toast-compact-bottom-offset')).toBe('80px');
    expect(viewport.className).toContain('z-toast');
    expect(viewport.className).toContain('--toast-bottom-offset');
    expect(viewport.className).toContain('--toast-compact-bottom-offset');
  });

  it('Toast 关闭按钮 H5 >=44px 且 aria-label 可配置（买家默认英文）', () => {
    render(<Toaster />);
    act(() => {
      toast({ title: 'Saved', variant: 'success' });
    });
    const close = screen.getByRole('button', { name: 'Dismiss notification' });
    expect(close.className).toContain('max-compact:size-11');
    cleanup();
    render(<Toaster closeLabel="关闭通知" />);
    expect(screen.getByRole('button', { name: '关闭通知' })).toBeDefined();
  });
});

describe('M4：剪贴板拒绝后可见可选文本不自动消失；ErrorState requestId 复用 CopyButton', () => {
  it('CopyButton 剪贴板被拒后展示可见可选 readOnly 文本，推进 10s 仍不消失', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    const value = 'req-full-9f8e7d6c5b4a3210';
    render(<CopyButton value={value} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    const manualArea = await screen.findByRole('textbox') as HTMLTextAreaElement;
    expect(manualArea.value).toBe(value);
    expect(manualArea.readOnly).toBe(true);
    expect(manualArea.className).not.toContain('sr-only');
    expect(screen.getByText('Copy manually')).toBeDefined();
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(screen.getByRole('textbox')).toBeDefined();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(value);
  });

  it('CopyButton 按钮 H5 >=44px，label/feedbackLabel/manualCopyLabel 可覆盖', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    render(<CopyButton value="abc" surface="supplier" label="复制编号" feedbackLabel="已复制！" />);
    const btn = screen.getByRole('button', { name: '复制编号' });
    expect(btn.className).toContain('max-compact:size-11');
    fireEvent.click(btn);
    await waitFor(() => expect(screen.getByText('已复制！')).toBeDefined());
  });

  it('ErrorState 请求号复用 CopyButton：完整值可见可选且可复制，不只靠 title', () => {
    const fullId = 'req-12345678-90ab-cdef-1234-567890abcdef';
    render(
      <ErrorState
        title="Failed to load"
        description="Network error"
        requestId={fullId}
        onRetry={() => {}}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain(fullId);
    expect(alert.querySelector('code, textarea')?.textContent ?? (alert.querySelector('textarea') as HTMLTextAreaElement | null)?.value).toContain(fullId);
    expect(screen.getByRole('button', { name: 'Copy request ID' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDefined();
  });
});

describe('M5：disabled 组合类与 invalid focus-visible 环在组件 DOM 类上落地', () => {
  it('Checkbox 禁用+勾选/indeterminate 组合提权类存在且 twMerge 不吞禁用类', () => {
    render(<Checkbox disabled defaultChecked aria-label="disabled-checked" />);
    const box = screen.getByRole('checkbox');
    expect(box.getAttribute('data-state')).toBe('checked');
    expect(box.className).toContain('disabled:data-[state=checked]:bg-surface-secondary');
    expect(box.className).toContain('disabled:data-[state=checked]:border-line');
    expect(box.className).toContain('disabled:data-[state=checked]:text-disabled-text');
    expect(box.className).toContain('data-[state=checked]:bg-primary');
    // 勾选指示图标 size-3 经 cn 合并后保留 size-3，不被 size-icon-sm 覆盖成死类
    const indicatorSvg = box.querySelector('svg')!;
    expect(indicatorSvg.classList.contains('size-3')).toBe(true);
    expect(indicatorSvg.classList.contains('size-icon-sm')).toBe(false);
  });

  it('RadioGroupItem 禁用+勾选补组合边框/底色类', () => {
    render(
      <RadioGroup defaultValue="a">
        <RadioGroupItem value="a" disabled aria-label="disabled-radio" />
      </RadioGroup>,
    );
    const radio = screen.getByRole('radio');
    expect(radio.className).toContain('disabled:data-[state=checked]:border-line');
  });

  it('Input / SelectTrigger / Textarea 均无 aria ring-danger，聚焦环保持 focus', () => {
    render(
      <>
        <Input aria-label="i1" aria-invalid />
        <Select>
          <SelectTrigger aria-label="s1" aria-invalid>
            <SelectItem value="x">x</SelectItem>
          </SelectTrigger>
          <SelectContent />
        </Select>
        <Textarea aria-label="t1" aria-invalid />
      </>,
    );
    for (const label of ['i1', 's1', 't1']) {
      const el = screen.getByLabelText(label);
      expect(el.className).toContain('aria-[invalid=true]:focus-visible:ring-focus');
      expect(el.className).not.toContain('aria-[invalid=true]:ring-danger');
    }
  });
});

describe('M6：统一 H5 触控 >=44px 与分页底框整合', () => {
  it('AlertDialog 按钮使用 buttonVariants 并支持 risk 档，内容卡补 max-h 与内部滚动', () => {
    render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>Risk action</AlertDialogTitle>
          <AlertDialogFooter>
            <AlertDialogCancel size="risk">Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" size="risk">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const confirm = screen.getByRole('button', { name: 'Delete' });
    expect(cancel.className).toContain('h-control-risk');
    expect(confirm.className).toContain('h-control-risk');
    expect(cancel.className).toContain('max-compact:min-h-11');
    expect(confirm.className).toContain('max-compact:min-h-11');
    expect(confirm.className).toContain('bg-danger');
    expect(document.querySelector('.overflow-y-auto.min-h-0')).not.toBeNull();
    expect(document.body.innerHTML).toContain('max-h-[min(85dvh,calc(100dvh-32px))]');
  });

  it('Pagination 按钮与每页下拉补 H5 >=44px', () => {
    render(
      <CursorPagination count={20} isFirstSegment={false} hasPrev hasNext limit={20} onLimitChange={() => {}} />,
    );
    expect(screen.getByRole('button', { name: 'Previous' }).className).toContain('max-compact:min-h-11');
    expect(screen.getByRole('button', { name: 'Next' }).className).toContain('max-compact:min-h-11');
    expect(screen.getByLabelText('Rows per page').className).toContain('max-compact:min-h-11');
  });

  it('SelectItem / DropdownMenuItem / Dialog 与 Drawer 关闭钮 / TabsTrigger 补 H5 >=44px', () => {
    const selectRender = render(
      <Select open>
        <SelectTrigger aria-label="sel">t</SelectTrigger>
        <SelectContent>
          <SelectItem value="a">Item A</SelectItem>
          <SelectItem value="b" disabled>Disabled B</SelectItem>
        </SelectContent>
      </Select>,
    );
    expect(selectRender.getByRole('option', { name: /Item A/ }).className).toContain('max-compact:min-h-11');
    selectRender.unmount();
    cleanup();

    const menuRender = render(
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Plain</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    expect(menuRender.getByRole('menuitem', { name: 'Plain' }).className).toContain('max-compact:min-h-11');
    menuRender.unmount();
    cleanup();

    const dialogRender = render(
      <Dialog open>
        <DialogContent closeLabel="Close D">
          <DialogTitle>D</DialogTitle>
          <DialogFooter>foot</DialogFooter>
        </DialogContent>
      </Dialog>,
    );
    expect(dialogRender.getByRole('button', { name: 'Close D' }).className).toContain('max-compact:size-11');
    dialogRender.unmount();
    cleanup();

    const drawerRender = render(
      <Drawer open>
        <DrawerContent closeLabel="Close W">
          <DrawerTitle>W</DrawerTitle>
        </DrawerContent>
      </Drawer>,
    );
    expect(drawerRender.getByRole('button', { name: 'Close W' }).className).toContain('max-compact:size-11');
  });

  it('DropdownMenuCheckboxItem 补 disabled 样式且指示器用勾选图标而非圆点', () => {
    render(
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>More</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuCheckboxItem checked disabled>Locked filter</DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem checked>Enabled filter</DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const disabledItem = screen.getByRole('menuitemcheckbox', { name: 'Locked filter' });
    expect(disabledItem.getAttribute('data-disabled')).not.toBeNull();
    expect(disabledItem.className).toContain('data-[disabled]:text-disabled-text');
    expect(disabledItem.className).toContain('data-[disabled]:cursor-not-allowed');
    expect(disabledItem.className).toContain('data-[highlighted]:not-data-[disabled]:bg-fill');
    const enabledItem = screen.getByRole('menuitemcheckbox', { name: 'Enabled filter' });
    expect(enabledItem.querySelector('svg')).not.toBeNull();
    expect(disabledItem.querySelector('span.rounded-full')).toBeNull();
    expect(enabledItem.className).toContain('max-compact:min-h-11');
  });

  it('SelectItem 禁用高亮不落 fill，普通高亮排除 disabled', () => {
    render(
      <Select open>
        <SelectTrigger aria-label="sel2">t</SelectTrigger>
        <SelectContent>
          <SelectItem value="ok">OK</SelectItem>
        </SelectContent>
      </Select>,
    );
    const item = screen.getByRole('option', { name: 'OK' });
    expect(item.className).toContain('data-[highlighted]:not-data-[disabled]:bg-fill');
  });

  it('DataTable pagination 插槽整合在表格底框内（border-t），不游离在卡片外', () => {
    const columns: ReadonlyArray<DataTableColumn<{ id: string }>> = [
      { key: 'id', header: 'ID', cell: (row) => row.id },
    ];
    const { container } = render(
      <DataTable
        columns={columns}
        status={{ kind: 'success', rows: [{ id: '1' }] }}
        pagination={<div data-testid="pager-slot">pager</div>}
      />,
    );
    const pager = screen.getByTestId('pager-slot');
    const frame = container.querySelector('.rounded-panel.border.border-line') as HTMLElement;
    expect(frame.contains(pager)).toBe(true);
    expect(pager.parentElement?.className).toContain('border-t');
    expect(pager.parentElement?.className).toContain('border-line');
  });
});
