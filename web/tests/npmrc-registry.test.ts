import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OFFICIAL_REGISTRY = 'https://registry.npmjs.org/';
const INVALID_REGISTRY = 'https://invalid.invalid';

function registryWith(overrides: Record<string, string | undefined>): string {
  const env = { ...process.env };
  delete env.NPM_CONFIG_REGISTRY;
  delete env.npm_config_registry;
  delete env.PNPM_CONFIG_REGISTRY;
  delete env.pnpm_config_registry;
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return execFileSync('pnpm', ['config', 'get', 'registry'], {
    cwd: WEB_ROOT,
    env,
    encoding: 'utf8',
  }).trim();
}

describe('web/.npmrc registry 固定与优先级', () => {
  it('web/.npmrc 固定官方 npmjs registry', () => {
    const content = readFileSync(join(WEB_ROOT, '.npmrc'), 'utf8');
    expect(content.split(/\r?\n/)).toContain(`registry=${OFFICIAL_REGISTRY}`);
  });

  it('未设置 NPM_CONFIG_REGISTRY 时生效的是 web/.npmrc 官方源', () => {
    expect(registryWith({})).toBe(OFFICIAL_REGISTRY);
  });

  it('NPM_CONFIG_REGISTRY 环境变量优先级高于 .npmrc（反证）', () => {
    // 实测优先级：环境变量 > 项目 .npmrc > 用户配置；CI/本地不得让该环境变量覆盖项目固定源。
    expect(registryWith({ NPM_CONFIG_REGISTRY: INVALID_REGISTRY })).toBe(INVALID_REGISTRY);
  });
});
