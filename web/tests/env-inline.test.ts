import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VITE_BIN = join(WEB_ROOT, 'node_modules/vite/bin/vite.js');
const UNDECLARED_CANARY = 'VITE_UNDECLARED_CANARY_VALUE_9f3c2a';
const DECLARED_HOST = 'buyer.build-canary.test';

function listFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) files.push(...listFiles(path));
    else files.push(path);
  }
  return files;
}

describe('构建产物环境变量内联范围', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'mall-web-env-inline-'));

  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true });
  });

  it('只内联声明的 VITE_BUYER_HOST，未声明的 VITE_* 不进入产物', () => {
    execFileSync(
      process.execPath,
      [VITE_BIN, 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'silent'],
      {
        cwd: WEB_ROOT,
        env: {
          ...process.env,
          VITE_BUYER_HOST: DECLARED_HOST,
          VITE_UNDECLARED_CANARY: UNDECLARED_CANARY,
        },
        stdio: 'pipe',
      },
    );

    const files = listFiles(outDir);
    expect(files.length).toBeGreaterThan(0);
    const contents = files.map((file) => readFileSync(file, 'utf8')).join('\n');
    expect(contents).toContain(DECLARED_HOST);
    expect(contents).not.toContain(UNDECLARED_CANARY);
  }, 60_000);
});
