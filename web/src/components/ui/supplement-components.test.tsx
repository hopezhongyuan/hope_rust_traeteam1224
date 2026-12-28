import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AlertDialog, AlertDialogContent } from '@/components/ui/alert-dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon, ICONS } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { CursorPagination } from '@/components/ui/pagination';
import { PermissionState, type PermissionReasonCode } from '@/components/ui/permission-state';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

afterEach(cleanup);

function iconMarkup(name: Parameters<typeof Icon>[0]['name'], size: 'sm' | 'md' | 'lg' = 'lg'): string {
  const { container, unmount } = render(<Icon name={name} size={size} />);
  const html = container.querySelector('svg')!.outerHTML;
  unmount();
  return html;
}

describe('补遗 §1：43 个语义图标 key 契约（04 §12.3 + minus，不含旧别名）', () => {
  it('ICONS 键集合与规范 §12.3 表 42 键 + minus 完全相等，双向差集为空', () => {
    const docPath = join(process.cwd(), '../docs/design/i1/04-基础组件与图标规范.md');
    const md = readFileSync(docPath, 'utf8');
    const section = md.split('### 12.3')[1]!.split('### 12.4')[0]!;
    const specKeys = new Set<string>();
    for (const line of section.split('\n')) {
      if (!line.startsWith('| `')) continue;
      const firstCell = line.split('|')[1] ?? '';
      for (const match of firstCell.matchAll(/`([^`]+)`/g)) {
        specKeys.add(match[1]!);
      }
    }
    specKeys.add('minus');
    expect(specKeys.size).toBe(43);

    const implKeys = Object.keys(ICONS);
    expect(implKeys).toHaveLength(43);
    const specToImpl = [...specKeys].filter((key) => !(key in ICONS));
    const implToSpec = implKeys.filter((key) => !specKeys.has(key));
    expect(specToImpl, '规范有而实现缺').toEqual([]);
    expect(implToSpec, '实现有而规范未登记').toEqual([]);
    expect(implKeys).not.toContain('check-circle-2');
    expect(implKeys).not.toContain('building-2');
    expect(implKeys).not.toContain('wifi-off');
  });

  it('Icon size 联合类型不扩档、strokeWidth 类型禁用、indicator 受控输出 3.5 线宽且不带 size-icon-*', () => {
    // @ts-expect-error size 联合类型不扩 xs/12px 档
    const invalidSize = <Icon name="check" size="xs" />;
    // @ts-expect-error strokeWidth 不允许外部通过 prop 覆盖
    const invalidStroke = <Icon name="check" strokeWidth={2} />;
    expect(invalidSize).toBeDefined();
    expect(invalidStroke).toBeDefined();

    const hostileStroke = { strokeWidth: 1 };
    const { container } = render(<Icon name="check" indicator {...hostileStroke} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('stroke-width')).toBe('3.5');
    expect(svg.className.baseVal).not.toContain('size-icon-sm');
    expect(svg.className.baseVal).not.toContain('size-icon-md');
    expect(svg.getAttribute('class')).toMatch(/icon-indicator/);
  });

  it('EmptyState 四档 tone 未传 icon 时默认图标固定为 inbox/check-circle/info/alert-triangle', () => {
    const expected = {
      neutral: 'inbox',
      positive: 'check-circle',
      info: 'info',
      warning: 'alert-triangle',
    } as const;
    for (const [tone, key] of Object.entries(expected)) {
      const { container, unmount } = render(<EmptyState tone={tone as never} title="T" />);
      const rendered = container.querySelector('svg')!.outerHTML;
      const wellSvg = rendered.replace(/ class="[^"]*"/, '');
      const expectedSvg = iconMarkup(key, 'lg').replace(/ class="[^"]*"/, '');
      expect(wellSvg, `${tone} 默认图标`).toBe(expectedSvg);
      unmount();
    }
  });
});

describe('补遗 §2：Checkbox rounded-check 与 12px indicator；菜单勾选 16px 固定槽', () => {
  it('Checkbox 外框用 rounded-check（禁 rounded-sm/rounded-badge），勾选/半选用 indicator 3.5 线宽', () => {
    const { container, unmount } = render(<Checkbox aria-label="c" defaultChecked />);
    const root = screen.getByRole('checkbox');
    expect(root.className).toContain('rounded-check');
    expect(root.className).not.toContain('rounded-sm');
    expect(root.className).not.toContain('rounded-badge');
    const checkSvg = root.querySelector('svg')!;
    expect(checkSvg.getAttribute('stroke-width')).toBe('3.5');
    expect(checkSvg.getAttribute('class')).not.toContain('size-icon');
    expect(container.querySelector('button > span.size-3')).toBeNull();
    unmount();

    render(<Checkbox aria-label="ind" checked="indeterminate" onCheckedChange={() => {}} />);
    const indSvg = screen.getByRole('checkbox').querySelector('svg')!;
    expect(indSvg.getAttribute('stroke-width')).toBe('3.5');
    expect(indSvg.getAttribute('class')).not.toContain('size-icon');
  });

  it('源码中没有任何 <Icon ... className="size-..." 外部宽高覆盖', () => {
    const uiDir = join(process.cwd(), 'src/components/ui');
    const offenders: string[] = [];
    for (const file of readdirSync(uiDir)) {
      if (!file.endsWith('.tsx') || file.endsWith('.test.tsx')) continue;
      const text = readFileSync(join(uiDir, file), 'utf8');
      const iconTags = text.match(/<Icon\b[\s\S]*?\/>/g) ?? [];
      for (const tag of iconTags) {
        if (/className=.*size-/.test(tag)) offenders.push(`${file}: ${tag}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  function MenuHarness({ disabled = false }: { disabled?: boolean } = {}) {
    const onCheckedChange = vi.fn();
    render(
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>More</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuCheckboxItem checked={false} onCheckedChange={onCheckedChange} disabled={disabled}>
            Unchecked option
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    return onCheckedChange;
  }

  it('CheckboxItem 左侧 16px 固定槽未选中保留空占位，选中渲染勾图标（无固定 text-primary 色类）', () => {
    MenuHarness();
    const item = screen.getByRole('menuitemcheckbox', { name: 'Unchecked option' });
    const slot = item.querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(slot).not.toBeNull();
    expect(slot.classList.contains('size-4')).toBe(true); // 16px 固定槽
    expect(slot.querySelector('svg')).toBeNull(); // 未选中留空槽
    expect(item.className).toContain('gap-2');
    cleanup();

    render(
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>More</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuCheckboxItem checked>Checked option</DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const checkedItem = screen.getByRole('menuitemcheckbox', { name: 'Checked option' });
    const checkedSlot = checkedItem.querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(checkedSlot.classList.contains('size-4')).toBe(true);
    const svg = checkedSlot.querySelector('svg')!;
    expect(svg).not.toBeNull();
    expect(svg.getAttribute('class')).not.toContain('text-primary'); // 继承 currentColor 保证禁用对比
    expect(checkedItem.innerHTML).not.toContain('rounded-full bg-primary');
  });

  it('CheckboxItem Space 切换 aria-checked；disabled 不触发 onCheckedChange', () => {
    const onCheckedChange = vi.fn();
    render(
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>More</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuCheckboxItem checked={false} onCheckedChange={onCheckedChange} onSelect={(e) => e.preventDefault()}>
            Toggle me
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem disabled checked={false} onCheckedChange={onCheckedChange}>
            Disabled toggle
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const item = screen.getByRole('menuitemcheckbox', { name: 'Toggle me' });
    fireEvent.keyDown(item, { key: ' ', code: 'Space' });
    expect(onCheckedChange).toHaveBeenCalledWith(true);

    const disabledItem = screen.getByRole('menuitemcheckbox', { name: 'Disabled toggle' });
    onCheckedChange.mockClear();
    fireEvent.click(disabledItem);
    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});

describe('补遗 §3/§5：H5 16px 字段字号类唯一、集中动画类分离', () => {
  it('Input/Textarea/SelectTrigger 仅引用 text-(length:--token-field-text) 与 leading-6，不混 type-* 字号类', () => {
    render(
      <>
        <Input aria-label="f-in" />
        <Textarea aria-label="f-ta" />
        <Select>
          <SelectTrigger aria-label="f-st">t</SelectTrigger>
          <SelectContent>
            <SelectItem value="a">A</SelectItem>
          </SelectContent>
        </Select>
      </>,
    );
    for (const label of ['f-in', 'f-ta', 'f-st']) {
      const cls = screen.getByLabelText(label).className;
      expect(cls).toContain('text-(length:--token-field-text)');
      expect(cls).toContain('leading-6');
      expect(cls).not.toMatch(/(?:^|\s)type-[a-z]/);
    }
  });

  it('CursorPagination 原生 select 用 --token-field-text + leading-6，去掉 14px type-button', () => {
    render(<CursorPagination count={20} isFirstSegment hasPrev={false} hasNext limit={20} onLimitChange={() => {}} />);
    const select = screen.getByLabelText('Rows per page');
    expect(select.className).toContain('text-(length:--token-field-text)');
    expect(select.className).toContain('leading-6');
    expect(select.className).not.toContain('type-button');
    expect(select.className).not.toMatch(/(?:^|\s)type-[a-z]/);
  });

  it('SelectContent/DropdownMenuContent/SubContent 用 anim-enter，Tooltip 用 anim-fade，Dialog/AlertDialog 保持 anim-pop', () => {
    render(
      <Select open>
        <SelectTrigger aria-label="motion-sel">t</SelectTrigger>
        <SelectContent>
          <SelectItem value="a">A</SelectItem>
        </SelectContent>
      </Select>,
    );
    expect(document.querySelector('[role="listbox"]')!.className).toContain('anim-enter');
    expect(document.querySelector('[role="listbox"]')!.className).not.toContain('anim-pop');
    cleanup();

    render(
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>M</DropdownMenuTrigger>
        <DropdownMenuContent data-testid="dd-content">
          <DropdownMenuItem>Item</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Sub</DropdownMenuSubTrigger>
            <DropdownMenuSubContent data-testid="dd-subcontent">Sub item</DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    expect(screen.getByTestId('dd-content').className).toContain('anim-enter');
    expect(screen.getByTestId('dd-content').className).not.toContain('anim-pop');
    cleanup();

    render(
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>M</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuSub open>
            <DropdownMenuSubTrigger>Sub</DropdownMenuSubTrigger>
            <DropdownMenuSubContent data-testid="dd-subcontent-open">Sub item</DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    expect(screen.getByTestId('dd-subcontent-open').className).toContain('anim-enter');
    cleanup();

    render(
      <TooltipProvider>
        <Tooltip open>
          <TooltipTrigger>t</TooltipTrigger>
          <TooltipContent>Tip</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    expect(screen.getByRole('tooltip').className).toContain('anim-fade');
    expect(screen.getByRole('tooltip').className).not.toContain('anim-pop');
    expect(screen.getByRole('tooltip').className).not.toContain('anim-enter');
    cleanup();

    render(
      <>
        <Dialog open>
          <DialogContent>body</DialogContent>
        </Dialog>
      </>,
    );
    expect(document.querySelector('.anim-pop')).not.toBeNull();
    cleanup();
    render(
      <AlertDialog open>
        <AlertDialogContent>confirm</AlertDialogContent>
      </AlertDialog>,
    );
    expect(document.querySelector('.anim-pop')).not.toBeNull();
  });

  it('DropdownMenuItem 危险项自动前置 16px 警示/动作图标，不只靠红字', () => {
    render(
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>M</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem tone="destructive">Delete address</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const item = screen.getByRole('menuitem', { name: 'Delete address' });
    expect(item.querySelector('svg')).not.toBeNull();
  });
});

describe('补遗 §4.4：PermissionState API 定稿（title/description/primaryAction 必填、四图标）', () => {
  it('四种 reasonCode 固定 lock/mail/building/file-text；primaryAction 必传渲染；panel 为 min-h-60', () => {
    const expected: Record<PermissionReasonCode, Parameters<typeof Icon>[0]['name']> = {
      'no-permission': 'lock',
      'unverified-email': 'mail',
      'no-workspace': 'building',
      'qualification-pending': 'file-text',
    };
    for (const [code, key] of Object.entries(expected) as Array<[PermissionReasonCode, Parameters<typeof Icon>[0]['name']]>) {
      const { container, unmount } = render(
        <PermissionState
          reasonCode={code}
          title="Title"
          description="Desc"
          primaryAction={<button type="button">Primary next</button>}
        />,
      );
      expect(container.querySelector('svg')!.outerHTML).toBe(iconMarkup(key, 'lg'));
      expect(screen.getByRole('button', { name: 'Primary next' })).toBeDefined();
      unmount();
    }

    // @ts-expect-error primaryAction 为必填主下一步动作
    const missingPrimary = <PermissionState title="T" description="D" />;
    // @ts-expect-error homeAction 已更名 primaryAction，旧 prop 不再接受
    const oldProp = <PermissionState title="T" description="D" homeAction={<button>old</button>} />;
    void missingPrimary;
    void oldProp;

    render(
      <PermissionState
        scope="panel"
        title="P"
        description="D"
        primaryAction={<button type="button">Act</button>}
      />,
    );
    const root = screen.getByRole('status');
    expect(root.className).toContain('min-h-60');
    expect(root.className).not.toContain('min-h-72');
  });
});

describe('补遗 §2.4/§4.6 源码护栏：圆角白名单与数字 z 白名单', () => {
  function listSourceFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...listSourceFiles(full));
      else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.')) out.push(full);
    }
    return out;
  }

  it('非测试源码不含 rounded-sm/md/lg/xl/裸 rounded 与数字/任意值 z-* 类', () => {
    const srcDir = join(process.cwd(), 'src');
    const badRounded: string[] = [];
    const badZ: string[] = [];
    for (const file of listSourceFiles(srcDir)) {
      // 去注释后扫描类字符串，避免注释文字误报
      const raw = readFileSync(file, 'utf8');
      const text = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      if (/(?:^|[\s"'`])rounded(?:-(?:sm|md|lg|xl|2xl))?(?=[\s"'`]|$)/.test(text)) {
        badRounded.push(file);
      }
      if (/(?:^|[\s"'`:])z-(?:\d+|\[)/.test(text)) {
        badZ.push(file);
      }
    }
    expect(badRounded).toEqual([]);
    expect(badZ).toEqual([]);
  });

  it('icon.tsx 之外业务与基元源码零 lucide-react 直接导入', () => {
    const files = listSourceFiles(join(process.cwd(), 'src')).filter(
      (file) => !file.endsWith('components/ui/icon.tsx'),
    );
    const offenders = files.filter((file) =>
      readFileSync(file, 'utf8').includes("from 'lucide-react'"),
    );
    expect(offenders).toEqual([]);
  });
});
