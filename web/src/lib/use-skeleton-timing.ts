import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';

/** 与 tokens.json motionTiming 及 02 §5.4 对齐的节奏参数（15s 上限来自 02 §5.2/§5.4）。 */
export const SKELETON_TIMING_DEFAULTS = {
  delayMs: 200,
  minVisibleMs: 240,
  timeoutMs: 15000,
} as const;

export type SkeletonTimingPhase = 'delay' | 'skeleton' | 'settle' | 'done' | 'timeout';

export interface SkeletonTimingSnapshot {
  phase: SkeletonTimingPhase;
  /** 是否挂载骨架块（t >= delayMs 且已显示不足 240ms 的补尾窗口也算挂载）。 */
  showSkeleton: boolean;
  /** 是否处于加载忙态（0-200ms 延迟窗、骨架展示期与最短可见补尾期均为 true；超时/完成为 false）。 */
  isBusy: boolean;
  /** 加载超过 timeoutMs 未完成。 */
  timedOut: boolean;
}

export interface SkeletonTimingOptions {
  loading: boolean;
  delayMs?: number;
  minVisibleMs?: number;
  timeoutMs?: number;
  /** 查询签名/请求代次：连续切换筛选或重试时变化即开启新计时周期（旧周期作废）。 */
  resetKey?: unknown;
}

function snapshotFor(phase: SkeletonTimingPhase): SkeletonTimingSnapshot {
  return {
    phase,
    showSkeleton: phase === 'skeleton' || phase === 'settle',
    isBusy: phase === 'delay' || phase === 'skeleton' || phase === 'settle',
    timedOut: phase === 'timeout',
  };
}

/**
 * 骨架节奏控制器：计时器只在外部 store 事件/回调里更新快照，组件通过 useSyncExternalStore 订阅，
 * 不在 render 或 effect 体内同步 setState，卸载时彻底清理计时器。
 */
export class SkeletonTimingController {
  readonly resetKey: unknown;
  private readonly delayMs: number;
  private readonly minVisibleMs: number;
  private readonly timeoutMs: number;
  private snapshot: SkeletonTimingSnapshot = snapshotFor('delay');
  private readonly listeners = new Set<() => void>();
  private delayTimer: ReturnType<typeof setTimeout> | undefined;
  private timeoutTimer: ReturnType<typeof setTimeout> | undefined;
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private shownAtMs: number | null = null;
  private startedAtMs = 0;
  private started = false;

  constructor(options: { delayMs: number; minVisibleMs: number; timeoutMs: number; resetKey?: unknown }) {
    this.delayMs = options.delayMs;
    this.minVisibleMs = options.minVisibleMs;
    this.timeoutMs = options.timeoutMs;
    this.resetKey = options.resetKey;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SkeletonTimingSnapshot => this.snapshot;

  /** 由 effect 调用：同步当前 loading 状态并维护计时器（重复调用同状态安全）。 */
  sync(loading: boolean): void {
    if (loading) {
      if (!this.started || this.snapshot.phase === 'done' || this.snapshot.phase === 'timeout') {
        this.startNewCycle();
        return;
      }
      if (this.snapshot.phase === 'delay') {
        if (this.delayTimer === undefined || this.timeoutTimer === undefined) {
          this.scheduleRemainingTimers();
        }
        return;
      }
      if (this.snapshot.phase === 'skeleton' && this.timeoutTimer === undefined) {
        this.scheduleRemainingTimeout();
      }
      return;
    }
    this.completeCycle();
  }

  /** 主动开启新计时周期（超时重试等场景：即便外部 loading 未翻转也重新走 200ms/240ms/15s 节奏）。 */
  restart(): void {
    this.startNewCycle();
  }

  /** StrictMode 重放或卸载清理：只撤计时器不改相位，下一次 sync(true) 会重新排期。 */
  cancelTimers(): void {
    this.clearCycleTimers();
    this.clearSettleTimer();
  }

  private startNewCycle(): void {
    this.clearCycleTimers();
    this.clearSettleTimer();
    this.shownAtMs = null;
    this.startedAtMs = Date.now();
    this.started = true;
    this.setPhase('delay');
    this.scheduleRemainingTimers();
  }

  private scheduleRemainingTimers(): void {
    this.clearCycleTimers();
    if (this.snapshot.phase === 'delay') {
      const delayElapsed = this.startedAtMs > 0 ? Date.now() - this.startedAtMs : 0;
      const remainingDelay = Math.max(0, this.delayMs - delayElapsed);
      this.delayTimer = setTimeout(() => {
        this.delayTimer = undefined;
        if (this.snapshot.phase !== 'delay') return;
        this.shownAtMs = Date.now();
        this.setPhase('skeleton');
        this.scheduleRemainingTimeout();
      }, remainingDelay);
    }
    this.scheduleRemainingTimeout();
  }

  private scheduleRemainingTimeout(): void {
    if (this.timeoutTimer !== undefined) return;
    const elapsed = Date.now() - this.startedAtMs;
    const remainingTimeout = Math.max(0, this.timeoutMs - elapsed);
    this.timeoutTimer = setTimeout(() => {
      this.timeoutTimer = undefined;
      if (this.snapshot.phase !== 'delay' && this.snapshot.phase !== 'skeleton') return;
      this.clearCycleTimers();
      this.started = false;
      this.setPhase('timeout');
    }, remainingTimeout);
  }

  private completeCycle(): void {
    this.clearCycleTimers();
    const phase = this.snapshot.phase;
    if (phase === 'settle') return;
    this.started = false;
    if (phase === 'delay' || phase === 'timeout' || phase === 'done') {
      // 200ms 内完成（或超时后结束在途态）：骨架从未/不再挂载，立即结束。
      this.setPhase('done');
      return;
    }
    const elapsed = this.shownAtMs !== null ? Date.now() - this.shownAtMs : this.minVisibleMs;
    const remaining = Math.max(0, this.minVisibleMs - elapsed);
    if (remaining === 0) {
      this.setPhase('done');
      return;
    }
    this.setPhase('settle');
    this.settleTimer = setTimeout(() => {
      this.settleTimer = undefined;
      if (this.snapshot.phase === 'settle') this.setPhase('done');
    }, remaining);
  }

  private clearCycleTimers(): void {
    if (this.delayTimer !== undefined) {
      clearTimeout(this.delayTimer);
      this.delayTimer = undefined;
    }
    if (this.timeoutTimer !== undefined) {
      clearTimeout(this.timeoutTimer);
      this.timeoutTimer = undefined;
    }
  }

  private clearSettleTimer(): void {
    if (this.settleTimer !== undefined) {
      clearTimeout(this.settleTimer);
      this.settleTimer = undefined;
    }
  }

  private setPhase(phase: SkeletonTimingPhase): void {
    if (this.snapshot.phase === phase) return;
    this.snapshot = snapshotFor(phase);
    for (const listener of this.listeners) listener();
  }
}

export function useSkeletonTimingController({
  loading,
  delayMs = SKELETON_TIMING_DEFAULTS.delayMs,
  minVisibleMs = SKELETON_TIMING_DEFAULTS.minVisibleMs,
  timeoutMs = SKELETON_TIMING_DEFAULTS.timeoutMs,
  resetKey,
}: SkeletonTimingOptions): { snapshot: SkeletonTimingSnapshot; restart: () => void } {
  const controller = useMemo(
    () => new SkeletonTimingController({ delayMs, minVisibleMs, timeoutMs, resetKey }),
    [delayMs, minVisibleMs, timeoutMs, resetKey],
  );

  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);

  useEffect(() => {
    controller.sync(loading);
    return () => {
      controller.cancelTimers();
    };
  }, [controller, loading]);

  const restart = useCallback(() => {
    controller.restart();
  }, [controller]);

  return { snapshot, restart };
}

export function useSkeletonTiming(options: SkeletonTimingOptions): SkeletonTimingSnapshot {
  return useSkeletonTimingController(options).snapshot;
}
