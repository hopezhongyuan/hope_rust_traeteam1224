import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveConfig } from 'vite';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('M10：覆盖率阈值门禁接线（>=80% 行覆盖硬门禁，分支不作门槛）', () => {
  it('package.json 提供 test:coverage 且 test 脚本接入 --coverage（CI/web-check 现有 pnpm test 自动执行门禁）', () => {
    const pkg = JSON.parse(readFileSync(join(WEB_ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts['test:coverage']).toContain('--coverage');
    expect(pkg.scripts.test).toContain('--coverage');
    expect(pkg.devDependencies['@vitest/coverage-v8']).toBe('5.1.2');
  });

  it('vitest 配置 lines >= 80 行覆盖阈值，branches 不设门槛', async () => {
    const config = await resolveConfig({ configFile: join(WEB_ROOT, 'vite.config.ts') }, 'test');
    const coverage = config.test.coverage;
    expect(coverage.provider).toBe('v8');
    expect(Number(coverage.thresholds?.lines)).toBeGreaterThanOrEqual(80);
    expect(coverage.thresholds?.branches).toBeUndefined();
    expect(coverage.thresholds?.perFile).not.toBe(true);
  });

  it('coverage 产物目录已忽略且不被 git 跟踪', () => {
    const gitignore = readFileSync(join(WEB_ROOT, '.gitignore'), 'utf8');
    expect(gitignore.split('\n').map((line) => line.trim())).toContain('coverage/');
  });
});
