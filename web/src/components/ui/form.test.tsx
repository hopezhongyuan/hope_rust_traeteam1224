import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';

import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useFormField,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';

interface Values {
  name: string;
}

function NameField() {
  return (
    <FormField
      name="name"
      rules={{ required: '名称不能为空' }}
      render={({ field }) => (
        <FormItem>
          <FormLabel>名称</FormLabel>
          <FormControl>
            <Input {...field} />
          </FormControl>
          <FormDescription>不超过 40 个字符。</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function ValidatedForm({ onSubmit }: { onSubmit: (v: Values) => void }) {
  const form = useForm<Values>({ defaultValues: { name: '' } });
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} data-testid="form">
        <NameField />
        <button type="submit">提交</button>
      </form>
    </Form>
  );
}

describe('Form（04 规范 §3.2）', () => {
  it('校验失败：label 不变红，消息带语义图标，输入框 aria-invalid 且关联描述与消息', async () => {
    render(<ValidatedForm onSubmit={() => {}} />);
    fireEvent.click(screen.getByText('提交'));

    await waitFor(() => expect(screen.queryByText('名称不能为空')).not.toBeNull());
    const label = screen.getByText('名称');
    expect(label.className).toContain('text-ink');
    expect(label.className).not.toContain('text-danger');

    const input = screen.getByLabelText('名称');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const describedby = input.getAttribute('aria-describedby') ?? '';
    expect(describedby).toContain('form-item-description');
    expect(describedby).toContain('form-item-message');

    // 消息前有 alert-circle 装饰图标（aria-hidden，不重复播报）。
    const message = screen.getByText('名称不能为空').closest('p');
    expect(message?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('校验通过：无 aria-invalid，aria-describedby 只挂描述，回调收到值', async () => {
    let submitted: Values | undefined;
    render(<ValidatedForm onSubmit={(v) => (submitted = v)} />);
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '测试名称' } });
    fireEvent.click(screen.getByText('提交'));

    await waitFor(() => expect(submitted).toEqual({ name: '测试名称' }));
    const input = screen.getByLabelText('名称');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.getAttribute('aria-describedby') ?? '').not.toContain('form-item-message');
  });

  it('无错误时 FormMessage 不渲染占位节点', () => {
    render(<ValidatedForm onSubmit={() => {}} />);
    expect(screen.queryByText('名称不能为空')).toBeNull();
  });

  it('useFormField 脱离 FormField/FormItem 上下文时抛出可读错误', () => {
    function Orphan() {
      useFormField();
      return null;
    }
    const silence = console.error;
    console.error = () => {};
    try {
      expect(() => render(<Orphan />)).toThrow('useFormField 必须在 <FormField> 与 <FormItem> 内使用');
    } finally {
      console.error = silence;
    }
  });
});
