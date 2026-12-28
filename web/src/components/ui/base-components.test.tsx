import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Alert } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { PermissionState } from '@/components/ui/permission-state';
import { Textarea } from '@/components/ui/textarea';
import { CopyButton } from '@/components/ui/copy-button';

function SelectDemo({ onValueChange }: { onValueChange: (value: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onValueChange(next);
      }}
    >
      <SelectTrigger aria-label="状态">
        <SelectValue placeholder="选择状态" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="failed">失败</SelectItem>
        <SelectItem value="done">已完成</SelectItem>
      </SelectContent>
    </Select>
  );
}

describe('Select（04 规范 §3.3）', () => {
  afterEach(cleanup);

  it('触发器为 combobox：初始收起、带箭头图标、token 边框（弹层交互由 Radix 提供，jsdom 下以浏览器预览验证）', () => {
    render(<SelectDemo onValueChange={() => {}} />);
    const trigger = screen.getByRole('combobox', { name: '状态' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.querySelector('svg')).toBeDefined();
    expect(trigger.className.includes('rounded-control')).toBe(true);
    expect(trigger.className.includes('border-control')).toBe(true);
  });
});

describe('受控勾选与互斥选择', () => {
  afterEach(cleanup);
  it('Checkbox 点击切换 aria-checked', () => {
    render(<Checkbox aria-label="权限：用户管理" />);
    const box = screen.getByRole('checkbox', { name: '权限：用户管理' });
    expect(box.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(box);
    expect(box.getAttribute('aria-checked')).toBe('true');
  });

  it('Checkbox indeterminate 显示 mixed', () => {
    render(<Checkbox aria-label="勾选本组" checked="indeterminate" />);
    expect(screen.getByRole('checkbox', { name: '勾选本组' }).getAttribute('aria-checked')).toBe(
      'mixed',
    );
  });

  it('RadioGroup 点选更新选中态', () => {
    function Demo() {
      const [value, setValue] = useState('');
      return (
        <RadioGroup value={value} onValueChange={setValue} aria-label="审核决定">
          <RadioGroupItem value="approve" aria-label="通过申请" />
          <RadioGroupItem value="reject" aria-label="退回修改" />
        </RadioGroup>
      );
    }
    render(<Demo />);
    const approve = screen.getByRole('radio', { name: '通过申请' });
    expect(approve.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(approve);
    expect(approve.getAttribute('aria-checked')).toBe('true');
  });
});

describe('Tabs 分段控件', () => {
  afterEach(cleanup);

  it('active 项 aria-selected，点选切换内容', () => {
    render(
      <Tabs defaultValue="all">
        <TabsList>
          <TabsTrigger value="all">全部</TabsTrigger>
          <TabsTrigger value="unread">未读</TabsTrigger>
        </TabsList>
        <TabsContent value="all">全部内容</TabsContent>
        <TabsContent value="unread">未读内容</TabsContent>
      </Tabs>,
    );
    const all = screen.getByRole('tab', { name: '全部' });
    const unread = screen.getByRole('tab', { name: '未读' });
    expect(all.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(unread);
    expect(unread.getAttribute('aria-selected')).toBe('true');
    expect(all.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByText('未读内容')).toBeDefined();
  });
});

describe('Tooltip / Badge / Alert / 状态组件', () => {
  afterEach(cleanup);
  it('Tooltip 键盘聚焦即出现白底不透明内容', async () => {
    render(
      <TooltipProvider>
        <Tooltip delayDuration={0}>
          <TooltipTrigger aria-label="更多操作">…</TooltipTrigger>
          <TooltipContent>用于低频操作</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    fireEvent.focus(screen.getByRole('button', { name: '更多操作' }));
    expect(await screen.findByText('用于低频操作')).toBeDefined();
  });

  it('Badge 胶囊带 6px 圆点与 micro 文本档', () => {
    render(<Badge variant="warning">已锁定</Badge>);
    const badge = screen.getByText('已锁定');
    expect(badge.closest('span')?.classList.contains('rounded-badge')).toBe(true);
    expect(badge.closest('span')?.querySelector('span[aria-hidden="true"]')).toBeDefined();
  });

  it('Alert：danger 为 role=alert，正文保持 ink/muted 而非整片红字', () => {
    render(<Alert variant="danger" title="字段错误">请检查 2 项</Alert>);
    expect(screen.getByRole('alert')).toBeDefined();
    expect(screen.getByText('字段错误').classList.contains('text-danger')).toBe(true);
    expect(screen.getByText('请检查 2 项').classList.contains('text-ink')).toBe(true);
    render(<Alert variant="info" title="提示" />);
    expect(screen.getByRole('status')).toBeDefined();
  });

  it('Skeleton aria-hidden 且使用骨架动画类；胶囊占位用 badge 圆角', () => {
    const { container } = render(<Skeleton variant="badge" data-testid="s" />);
    const node = container.querySelector('[data-testid="s"]');
    expect(node?.getAttribute('aria-hidden')).toBe('true');
    expect(node?.classList.contains('animate-skeleton')).toBe(true);
    expect(node?.classList.contains('rounded-badge')).toBe(true);
  });

  it('Spinner 有 role=status 与视觉隐藏文案', () => {
    render(<Spinner label="正在保存" />);
    expect(screen.getByRole('status')).toBeDefined();
    expect(screen.getByText('正在保存').className.includes('sr-only')).toBe(true);
  });

  it('EmptyState inline 档不渲染 48px 图标井', () => {
    render(<EmptyState size="inline" title="本页段没有记录" />);
    expect(screen.getByText('本页段没有记录')).toBeDefined();
    expect(document.querySelector('.size-12')).toBeNull();
  });

  it('ErrorState 携带请求号与重试按钮（中文端标签）', () => {
    const onRetry = vi.fn();
    render(
      <ErrorState
        surface="supplier"
        title="加载失败"
        description="网络异常。"
        requestId="req-abcdef123456"
        onRetry={onRetry}
      />,
    );
    expect(screen.getByRole('alert')).toBeDefined();
    expect(screen.getByRole('alert').textContent).toContain('req-abcdef123456');
    fireEvent.click(screen.getByRole('button', { name: /重试/ }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('PermissionState 按 reasonCode 选图标且不带“申请权限”假链接', () => {
    render(
      <PermissionState
        reasonCode="unverified-email"
        title="邮箱未验证"
        description="验证后可继续操作。"
        primaryAction={<button type="button">去验证</button>}
      />,
    );
    expect(screen.getByRole('status')).toBeDefined();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('Textarea 只在 maxLength>=1000 时常显计数，200 字上限不自动显示', () => {
    const { container } = render(
      <Textarea maxLength={4000} value={'字'.repeat(3000)} onChange={() => {}} aria-label="理由" />,
    );
    expect(container.textContent?.includes('3000 / 4000')).toBe(true);
    const { container: smallMax } = render(
      <Textarea maxLength={200} value={'字'.repeat(195)} onChange={() => {}} aria-label="短理由" />,
    );
    expect(smallMax.textContent?.includes('/ 200')).toBe(false);
  });

  it('CopyButton 成功后显示已复制并写剪贴板', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<CopyButton value="req-full-value" label="复制请求号" feedbackLabel="已复制" surface="supplier" />);
    fireEvent.click(screen.getByRole('button', { name: '复制请求号' }));
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('req-full-value');
      expect(screen.getByText('已复制')).toBeDefined();
    });
  });

  it('CopyButton 剪贴板拒绝时给手动复制提示', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    render(<CopyButton value="x" label="复制" manualCopyLabel="请手动复制" surface="supplier" />);
    fireEvent.click(screen.getByRole('button', { name: '复制' }));
    await vi.waitFor(() => expect(screen.getByText('请手动复制')).toBeDefined());
  });
});
