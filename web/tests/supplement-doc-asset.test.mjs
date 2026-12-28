import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DESIGN_DIR = join(WEB_ROOT, '../docs/design');
const SUPPLEMENT_PATH = join(DESIGN_DIR, '补遗-v1.1.md');
const EXPECTED_BYTES = 83966;
const EXPECTED_SHA256 = '9a1e19971728ecb4e3e051e6f28769d6c5671e93676b0cc0d6825179861a5236';

describe('补遗 v1.1 原字节入库（docs/design/补遗-v1.1.md，位于 i1/ 目录外）', () => {
  it('文件存在、非符号链接、字节数为 83966 且 SHA256 与原件完全一致', () => {
    expect(existsSync(SUPPLEMENT_PATH)).toBe(true);
    expect(statSync(SUPPLEMENT_PATH).isSymbolicLink()).toBe(false);
    const bytes = readFileSync(SUPPLEMENT_PATH);
    expect(bytes.byteLength).toBe(EXPECTED_BYTES);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    expect(sha256).toBe(EXPECTED_SHA256);
  });

  it('只读镜像目录 docs/design/i1/ 保持 12 个原有文件（11 个镜像 + 确认记录.md），未混入补遗', () => {
    const i1Dir = join(DESIGN_DIR, 'i1');
    const entries = readdirSync(i1Dir).sort();
    expect(entries).toHaveLength(12);
    expect(entries).toContain('确认记录.md');
    expect(entries).not.toContain('补遗-v1.1.md');
  });
});
