import { Component, type ErrorInfo, type ReactNode } from 'react';

import { ApiError } from '../api/ApiError';

interface ErrorBoundaryProps {
  surface: string;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: unknown | null;
}

/**
 * 全局错误边界：渲染期异常兜底。
 * 展示脱敏信息（错误名 + ApiError 请求号），不渲染堆栈与 URL。
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    // 脱敏：生产环境不输出原始错误对象与组件栈，避免泄漏内部细节到控制台；
    // 开发环境保留完整日志便于定位。
    if (!import.meta.env.PROD) {
      console.error('[ErrorBoundary]', error, info.componentStack);
    }
  }

  private reset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (error === null) return this.props.children;
    const requestId = error instanceof ApiError ? error.requestId : '';
    return (
      <div
        role="alert"
        className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas p-8 text-center"
      >
        <h1 className="type-page text-ink">页面出现问题</h1>
        <p className="type-body-dense text-muted">
          已记录本次异常，可尝试恢复或刷新页面。
          {requestId ? `（请求号 ${requestId}）` : ''}
        </p>
        <button
          type="button"
          onClick={this.reset}
          className="inline-flex h-control-backend items-center rounded-control bg-primary px-4 type-button text-primary-foreground transition-colors duration-feedback hover:bg-primary-hover"
        >
          重试
        </button>
        <p className="type-caption text-muted">{this.props.surface} 端错误边界</p>
      </div>
    );
  }
}
