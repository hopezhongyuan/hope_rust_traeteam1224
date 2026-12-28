import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Image as ImageIcon,
  Inbox,
  Info,
  KeyRound,
  LoaderCircle,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Minus,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  User,
  Users,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * 全项目唯一线性图标注册表（04 规范 §12）：静态具名导入 + 语义 key 白名单，
 * 固定 strokeWidth=1.75、round cap/join（外部不可覆盖）；
 * 默认尺寸按 04 §12.3 表（双档项取首档，组件内特定几何可显式传 size）。
 */
const ICONS = {
  search: Search,
  bell: Bell,
  user: User,
  users: Users,
  building: Building2,
  'map-pin': MapPin,
  minus: Minus,
  shield: Shield,
  'shield-check': ShieldCheck,
  'key-round': KeyRound,
  lock: Lock,
  'lock-open': Unlock,
  mail: Mail,
  'file-text': FileText,
  image: ImageIcon,
  upload: Upload,
  download: Download,
  check: Check,
  'check-circle': CheckCircle2,
  'alert-circle': AlertCircle,
  'alert-triangle': AlertTriangle,
  info: Info,
  loader: LoaderCircle,
  inbox: Inbox,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
  'arrow-left': ArrowLeft,
  'arrow-right': ArrowRight,
  close: X,
  plus: Plus,
  trash: Trash2,
  edit: Pencil,
  refresh: RefreshCw,
  replay: RotateCcw,
  eye: Eye,
  'eye-off': EyeOff,
  copy: Copy,
  clock: Clock,
  filter: Filter,
  settings: Settings,
  'log-out': LogOut,
  more: MoreHorizontal,
  'wifi-off': WifiOff,
} as const satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;
export type IconSize = 'sm' | 'md' | 'lg';

/** 04 §12.3 语义默认尺寸；表中双档（如 md/lg、lg/sm）取首档并在此注明。 */
export const DEFAULT_ICON_SIZE: Record<IconName, IconSize> = {
  search: 'sm',
  bell: 'md',
  user: 'md',
  users: 'md',
  building: 'md', // md(20)/lg(24) 取首档
  'map-pin': 'lg',
  minus: 'sm', // 半选/减号紧凑几何
  shield: 'lg',
  'shield-check': 'lg',
  'key-round': 'md', // md(20)/lg(24) 取首档
  lock: 'md',
  'lock-open': 'sm',
  mail: 'lg',
  'file-text': 'lg', // lg(24)/sm(16) 取首档
  image: 'lg',
  upload: 'md', // md(20)/lg(24) 取首档
  download: 'sm',
  check: 'sm',
  'check-circle': 'lg', // lg(24)/md(20) 取首档
  'alert-circle': 'md',
  'alert-triangle': 'md',
  info: 'md',
  loader: 'sm',
  inbox: 'lg',
  'chevron-left': 'sm',
  'chevron-right': 'sm',
  'chevron-down': 'sm',
  'arrow-left': 'sm',
  'arrow-right': 'sm',
  close: 'md',
  plus: 'sm',
  trash: 'sm',
  edit: 'sm',
  refresh: 'sm',
  replay: 'sm',
  eye: 'md',
  'eye-off': 'md',
  copy: 'sm',
  clock: 'md',
  filter: 'sm',
  settings: 'lg',
  'log-out': 'sm',
  more: 'md',
  'wifi-off': 'md', // offline 断网语义图标，ErrorState 内显式传 lg
};

const SIZE_CLASS: Record<IconSize, string> = {
  sm: 'size-icon-sm',
  md: 'size-icon-md',
  lg: 'size-icon-lg',
};

export interface IconProps extends Omit<ComponentProps<'svg'>, 'name' | 'strokeWidth'> {
  name: IconName;
  size?: IconSize;
  /** 独立含义图标才传；按钮内装饰图标必须保持 aria-hidden，由外层按钮提供 aria-label。 */
  label?: string;
}

export function Icon({ name, size, label, className, ...props }: IconProps) {
  const Component = ICONS[name];
  if (!Component) {
    throw new Error(`未知图标: ${name}`);
  }
  const resolvedSize = size ?? DEFAULT_ICON_SIZE[name] ?? 'sm';
  return (
    <Component
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
      focusable="false"
      className={cn(SIZE_CLASS[resolvedSize], 'shrink-0', className)}
      {...props}
      // 04 规范 §12：放在展开属性之后强制 1.75 与圆角端点，外部无法覆盖。
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

export function isIconName(value: string): value is IconName {
  return value in ICONS;
}
