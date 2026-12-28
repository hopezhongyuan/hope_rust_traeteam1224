import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';

import { Input } from '@/components/ui/input';

describe('Input（04 规范 §3.1）', () => {
  it('高度/字号/边界走端变量 token，错误态与禁用态为独立类而非透明度', () => {
    render(<Input aria-label="关键词" />);
    const input = screen.getByLabelText('关键词') as HTMLInputElement;
    expect(input.className).toContain('h-(--token-height-field)');
    expect(input.className).toContain('text-(length:--token-field-text)');
    expect(input.className).toContain('border-control');
    expect(input.className).toContain('placeholder:text-placeholder');
    expect(input.className).not.toContain('opacity-');
  });

  it('aria-invalid 由表单侧驱动：携带 aria-invalid 时保留 danger 边框选择器', () => {
    render(<Input aria-label="邮箱" aria-invalid />);
    const input = screen.getByLabelText('邮箱');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.className).toContain('aria-[invalid=true]:border-danger');
  });

  it('disabled 为浅底深字，禁用属性透传', () => {
    render(<Input aria-label="编号" disabled />);
    const input = screen.getByLabelText('编号') as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(input.className).toContain('disabled:bg-surface-secondary');
    expect(input.className).toContain('disabled:text-disabled-text');
  });

  it('支持 ref 转发、type 透传与 className 追加（追加在后可覆盖）', () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <Input ref={ref} type="password" aria-label="密码" className="tracking-wide" />,
    );
    expect(ref.current).toBeInstanceOf(HTMLInputElement);
    expect(ref.current?.type).toBe('password');
    expect(ref.current?.className.trim().endsWith('tracking-wide')).toBe(true);
  });
});
