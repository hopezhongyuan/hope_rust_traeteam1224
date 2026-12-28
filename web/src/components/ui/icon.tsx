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
  X,
  type LucideIcon,
} from 'lucide-react';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * 全项目唯一线性图标注册表（04 规范 §12）：静态具名导入 + 语义 key 白名单，
 * 统一 strokeWidth=1.75、round cap/join（lucide 默认）、16/20/24 三档；
 * 业务代码禁止绕过封装直接引第三方图标或使用 emoji/字符伪图标。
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
} as const satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;
export type IconSize = 'sm' | 'md' | 'lg';

const SIZE_CLASS: Record<IconSize, string> = {
  sm: 'size-icon-sm',
  md: 'size-icon-md',
  lg: 'size-icon-lg',
};

export interface IconProps extends Omit<ComponentProps<'svg'>, 'name'> {
  name: IconName;
  size?: IconSize;
  /** 独立含义图标才传；按钮内装饰图标必须保持 aria-hidden，由外层按钮提供 aria-label。 */
  label?: string;
}

export function Icon({ name, size = 'sm', label, className, ...props }: IconProps) {
  const Component = ICONS[name];
  if (!Component) {
    throw new Error(`未知图标: ${name}`);
  }
  return (
    <Component
      // 04 规范 §12：固定 1.75 描边（tokens.iconStrokeWidth），round cap/join 为 lucide 默认。
      strokeWidth={1.75}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
      focusable="false"
      className={cn(SIZE_CLASS[size], 'shrink-0', className)}
      {...props}
    />
  );
}

export function isIconName(value: string): value is IconName {
  return value in ICONS;
}
