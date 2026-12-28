import { Toaster } from '@/components/ui/toast';
import { presentApiError } from '@/app/api/presentation';
import { ErrorBoundary } from '@/app/error/ErrorBoundary';
import {
  configuredHosts,
  entrySurfaceMatches,
  resolveSurface,
  SURFACE_TITLES,
  type Surface,
} from '@/app/hosts';
import { resolveRoute } from '@/app/routes';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { isApiError } from '@/app/api/ApiError';

/**
 * 三端共用骨架：Host 守卫 → 路由解析 → 占位页。
 * I0-03 只打底：不渲染任何业务数据，业务页面由后续轮次填入。
 */
export function SurfaceApp({ surface }: { surface: Surface }) {
  return (
    <ErrorBoundary surface={surface}>
      <Toaster surface={surface} />
      <SurfaceBody surface={surface} />
    </ErrorBoundary>
  );
}

function SurfaceBody({ surface }: { surface: Surface }) {
  const hosts = configuredHosts();
  const hostname = window.location.hostname;
  const resolved = resolveSurface(hostname, hosts);

  if (!entrySurfaceMatches(surface, hostname, hosts)) {
    return <HostBlockedScreen expected={surface} resolved={resolved} />;
  }

  const route = resolveRoute(surface, window.location.pathname);
  if (!route) {
    return <NotFoundScreen surface={surface} />;
  }

  return <PlaceholderPage surface={surface} pattern={route.pattern} params={route.params} />;
}

function PlaceholderPage({
  surface,
  pattern,
  params,
}: {
  surface: Surface;
  pattern: string;
  params: Record<string, string>;
}) {
  const demoApiError = (): void => {
    // 打底阶段的错误链路自检入口：展示统一错误文案（正式页面接入后移除）。
    toast({
      title: '错误链路自检',
      description: '请求号 req-selfcheck-demo',
      variant: 'danger',
      durationMs: 4000,
    });
  };
  const paramText = Object.entries(params)
    .map(([key, value]) => `${key}=${value}`)
    .join(', ');
  return (
    <main className="mx-auto flex min-h-dvh max-w-layout-max-width flex-col gap-4 p-6">
      <header className="rounded-panel border border-line bg-surface p-6">
        <p className="type-caption text-muted">I0-03 前端打底</p>
        <h1 className="type-page text-ink">{SURFACE_TITLES[surface]}</h1>
        <p className="type-body-dense text-muted">
          Host 守卫通过；业务页面按冻结计划在后续轮次实现。
        </p>
      </header>
      <section className="rounded-panel border border-line bg-surface p-6">
        <h2 className="type-section text-ink">当前路由（占位）</h2>
        <dl className="mt-2 grid gap-1 type-body-dense text-muted">
          <div>
            <dt className="inline text-muted">路径模式：</dt>
            <dd className="inline text-ink">{pattern}</dd>
          </div>
          {paramText ? (
            <div>
              <dt className="inline text-muted">路径参数：</dt>
              <dd className="inline text-ink">{paramText}</dd>
            </div>
          ) : null}
        </dl>
        <div className="mt-4 flex gap-2">
          <Button onClick={demoApiError}>错误链路自检</Button>
          <Button variant="secondary" onClick={() => window.location.reload()}>
            刷新
          </Button>
        </div>
      </section>
    </main>
  );
}

function HostBlockedScreen({
  expected,
  resolved,
}: {
  expected: Surface;
  resolved: Surface | null;
}) {
  return (
    <main
      role="alert"
      className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas p-8 text-center"
    >
      <h1 className="type-page text-ink">访问被拒绝</h1>
      <p className="type-body-dense text-muted">
        当前主机不属于 {SURFACE_TITLES[expected]}。
        {resolved ? '请从正确的入口访问。' : '该主机未配置，服务端将拒绝未知 Host。'}
      </p>
      <p className="type-caption text-muted">
        路由按 Host 隔离；本入口期望主机与当前主机不一致。
      </p>
    </main>
  );
}

function NotFoundScreen({ surface }: { surface: Surface }) {
  return (
    <main
      role="alert"
      className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas p-8 text-center"
    >
      <h1 className="type-page text-ink">页面不存在</h1>
      <p className="type-body-dense text-muted">
        {SURFACE_TITLES[surface]} 未登记此路径；API 404 不会被后台回退吞掉。
      </p>
    </main>
  );
}

/** 把 ApiError 展示为统一 toast（供后续业务页复用的薄助手）。 */
export function showApiErrorToast(error: unknown): void {
  if (!isApiError(error)) return;
  const presentation = presentApiError(error);
  const options: Parameters<typeof toast>[0] = {
    title: presentation.title,
    description: presentation.description,
    variant: 'danger',
    durationMs: 7000,
  };
  if (presentation.action === 'signin') {
    options.action = {
      label: '重新登录',
      onClick: () => window.location.assign('/access'),
    };
  } else if (presentation.action === 'retry') {
    options.action = { label: '重试', onClick: () => window.location.reload() };
  }
  toast(options);
}
