import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

function Menu({ onSelect }: { onSelect?: () => void }) {
  const [open, setOpen] = useState(true);
  const [checked, setChecked] = useState(true);
  const [platform, setPlatform] = useState('pc');
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
      }}
    >
      <DropdownMenuTrigger>更多操作</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>操作</DropdownMenuLabel>
        <DropdownMenuItem onSelect={onSelect}>查看详情</DropdownMenuItem>
        <DropdownMenuItem tone="destructive" onSelect={onSelect}>
          删除记录
        </DropdownMenuItem>
        <DropdownMenuItem disabled>不可用项</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={checked}
          onCheckedChange={(next) => setChecked(next === true)}
          // 断言切换后的 data-state 需保持菜单展开，阻止 Radix 选中后默认收起。
          onSelect={(event) => event.preventDefault()}
        >
          只看异常
        </DropdownMenuCheckboxItem>
        <DropdownMenuRadioGroup value={platform} onValueChange={setPlatform}>
          <DropdownMenuRadioItem value="pc" onSelect={(event) => event.preventDefault()}>
            PC
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="h5" onSelect={(event) => event.preventDefault()}>
            H5
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

describe('DropdownMenu（04 规范 §10）', () => {
  it('受控打开：role=menu，label/普通与危险/禁用项齐全', () => {
    render(<Menu />);
    expect(screen.getByRole('menu')).toBeInstanceOf(HTMLElement);
    expect(screen.queryByText('操作')).not.toBeNull();
    expect(screen.queryByRole('menuitem', { name: '查看详情' })).not.toBeNull();
    expect(screen.queryByRole('menuitem', { name: '删除记录' })).not.toBeNull();
    expect(screen.getByRole('menuitem', { name: '不可用项' }).getAttribute('data-disabled')).not.toBeNull();
  });

  it('危险项带 data-variant=destructive（样式层据此外观，不只靠红字）', () => {
    render(<Menu />);
    expect(screen.getByRole('menuitem', { name: '删除记录' }).getAttribute('data-variant')).toBe(
      'destructive',
    );
    expect(
      screen.getByRole('menuitem', { name: '查看详情' }).hasAttribute('data-variant'),
    ).toBe(false);
  });

  it('选中菜单项：触发 onSelect', () => {
    const onSelect = vi.fn();
    render(<Menu onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('menuitem', { name: '查看详情' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('CheckboxItem：选中时渲染勾选图标，切换后回调 false', () => {
    render(<Menu />);
    const item = screen.getByRole('menuitemcheckbox', { name: '只看异常' });
    expect(item.getAttribute('data-state')).toBe('checked');
    expect(item.querySelector('svg')).not.toBeNull();
    expect(item.querySelector('span.rounded-full')).toBeNull();
    fireEvent.click(item);
    expect(screen.getByRole('menuitemcheckbox', { name: '只看异常' }).getAttribute('data-state')).toBe(
      'unchecked',
    );
  });

  it('RadioGroup：仅当前值渲染指示点，点击切换取值', () => {
    render(<Menu />);
    expect(screen.getByRole('menuitemradio', { name: 'PC' }).getAttribute('data-state')).toBe('checked');
    expect(screen.getByRole('menuitemradio', { name: 'H5' }).getAttribute('data-state')).toBe('unchecked');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'H5' }));
    expect(screen.getByRole('menuitemradio', { name: 'H5' }).getAttribute('data-state')).toBe('checked');
  });
});
