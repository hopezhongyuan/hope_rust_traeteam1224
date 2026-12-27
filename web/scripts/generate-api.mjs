/**
 * OpenAPI → TypeScript 类型生成（D-08：仅生成类型 + 手写薄请求封装）。
 *
 * 产物（均由本脚本生成、禁止手改；--check 模式重新生成并与在库版本比对，作 CI 门禁）：
 *   1. web/src/generated/api.d.ts         openapi-typescript 生成的契约类型。
 *   2. web/src/generated/extensions.d.ts  x-access/x-permission/x-alternative-permission/x-rules
 *      操作扩展索引。openapi-typescript 7.x 不输出操作级 x- 扩展，而冻结决议 D-08 要求保留，
 *      故由本脚本以类型级字面量补齐（零运行时成本，按契约原值保留）。
 *
 * 用法：node scripts/generate-api.mjs [--check]
 */
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BANNER = [
  '/*',
  ' * 本文件由 `pnpm gen:api`（openapi-typescript）从 docs/baseline/BL-1/B2B-OpenAPI.json 自动生成。',
  ' * 禁止手改：任何调整必须通过契约变更 + 重新生成完成（冻结决议 D-08）。',
  ' */',
  '',
].join('\n');

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = join(WEB_ROOT, '../docs/baseline/BL-1/B2B-OpenAPI.json');
const OUTPUT = join(WEB_ROOT, 'src/generated/api.d.ts');
const EXTENSIONS_OUTPUT = join(WEB_ROOT, 'src/generated/extensions.d.ts');
const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);

function runOpenapiTypescript(outFile) {
  execFileSync(
    'pnpm',
    [
      'exec',
      'openapi-typescript',
      SPEC,
      '--output',
      outFile,
      // 保留字面量联合而非 TS enum，便于窄化与 JSON 兼容；契约校验由 ops/ci 门禁承担。
    ],
    { stdio: 'inherit', cwd: WEB_ROOT },
  );
}

function withBanner(raw) {
  const withoutDefaultBanner = raw.replace(
    /^\/\*\*?\s*\*?\s*This file was auto-generated[^*]*\*\/\s*/u,
    '',
  );
  return BANNER + withoutDefaultBanner;
}

/** 把任意 JSON 值序列化为等价的 TypeScript 只读字面量类型（键序稳定）。 */
export function jsonLiteralType(value, indent = '') {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'number':
      return Number.isInteger(value) ? String(value) : JSON.stringify(value);
    case 'boolean':
      return String(value);
    case 'object': {
      const inner = `${indent}  `;
      if (Array.isArray(value)) {
        if (value.length === 0) return 'readonly []';
        const items = value.map((item) => `${jsonLiteralType(item, inner)}`);
        return `readonly [${items.join(', ')}]`;
      }
      const keys = Object.keys(value).sort();
      if (keys.length === 0) return 'Record<string, never>';
      const fields = keys
        .map((key) => `${inner}${JSON.stringify(key)}: ${jsonLiteralType(value[key], inner)};`)
        .join('\n');
      return `{\n${fields}\n${indent}}`;
    }
    default:
      throw new Error(`不支持的扩展值类型: ${typeof value}`);
  }
}

/** 遍历契约，抽取每个操作的 x- 扩展（D-08 要求保留的四个）。 */
export function collectOperationExtensions(spec) {
  const entries = [];
  for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
    for (const [method, operation] of Object.entries(pathItem ?? {})) {
      if (!HTTP_METHODS.has(method) || operation === null || typeof operation !== 'object') {
        continue;
      }
      const operationId = operation.operationId;
      if (typeof operationId !== 'string' || operationId.length === 0) continue;
      const record = {};
      if ('x-access' in operation) record.access = operation['x-access'];
      if ('x-permission' in operation) record.permission = operation['x-permission'];
      if ('x-alternative-permission' in operation) {
        record.alternativePermission = operation['x-alternative-permission'];
      }
      if ('x-rules' in operation) record.rules = operation['x-rules'];
      entries.push({ method, operationId, path, record });
    }
  }
  entries.sort((a, b) => a.operationId.localeCompare(b.operationId));
  return entries;
}

export function extensionsToDts(spec) {
  const entries = collectOperationExtensions(spec);
  const lines = [
    BANNER,
    '/**',
    ' * 操作级 x- 扩展索引（D-08）：按 operationId 保留 x-access / x-permission /',
    ' * x-alternative-permission / x-rules。类型级字面量，运行时零成本。',
    ' */',
    'export type OperationExtensions = {',
  ];
  for (const { operationId, record } of entries) {
    lines.push(`  readonly ${JSON.stringify(operationId)}: {`);
    for (const key of Object.keys(record).sort()) {
      const property = key === 'access' ? 'access' : key;
      lines.push(`    readonly ${property}: ${jsonLiteralType(record[key], '    ')};`);
    }
    lines.push('  };');
  }
  lines.push('};', '');
  return lines.join('\n');
}

function generateBoth(tempDir) {
  const tempFile = join(tempDir, 'api.d.ts');
  runOpenapiTypescript(tempFile);
  const apiDts = withBanner(readFileSync(tempFile, 'utf8'));
  const extensionsDts = extensionsToDts(JSON.parse(readFileSync(SPEC, 'utf8')));
  return { apiDts, extensionsDts };
}

/** 在内存中生成期望产物（不落盘到仓库），供 --check 与漂移测试复用。 */
export function generateExpected() {
  const tempDir = mkdtempSync(join(tmpdir(), 'mall-web-genapi-'));
  try {
    return generateBoth(tempDir);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

function main() {
  const check = process.argv.includes('--check');
  const { apiDts, extensionsDts } = generateExpected();
  if (check) {
    const mismatches = [];
    if (readFileSync(OUTPUT, 'utf8') !== apiDts) mismatches.push('src/generated/api.d.ts');
    if (readFileSync(EXTENSIONS_OUTPUT, 'utf8') !== extensionsDts) {
      mismatches.push('src/generated/extensions.d.ts');
    }
    if (mismatches.length > 0) {
      console.error(`generate-api: ${mismatches.join('、')} 与契约不一致，请运行 pnpm gen:api`);
      process.exit(1);
    }
    console.log('generate-api: OK (api.d.ts / extensions.d.ts 与契约一致)');
    return;
  }
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, apiDts);
  writeFileSync(EXTENSIONS_OUTPUT, extensionsDts);
  console.log(`generate-api: written ${OUTPUT} 与 ${EXTENSIONS_OUTPUT}`);
}

// 仅 CLI 直跑时执行；被测试导入时绝不落盘（生成物漂移必须让测试失败，而非被静默覆盖）。
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
