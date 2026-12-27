#!/usr/bin/env bash
# I0-03 web 质量门禁：依赖冻结安装 → 生成物一致性 → 类型 → lint → 测试 → 生产构建 → Rust 嵌入。
# 前置：node>=22 与 pnpm（版本见 web/package.json packageManager）；Rust 工具链（rust-toolchain.toml）。
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "${script_dir}/../.." && pwd)"
web="${root}/web"

step() { printf '\n=== %s ===\n' "$1"; }

cd "${web}"

step "pnpm install --frozen-lockfile"
pnpm install --frozen-lockfile

step "生成物一致性（OpenAPI 类型 / UI 令牌，禁止手改）"
pnpm gen:check

step "TypeScript 类型检查（strict）"
pnpm typecheck

step "ESLint"
pnpm lint

step "Vitest（三端 Host 路由隔离 / Problem 错误体 / 错误边界 / 令牌转换）"
pnpm test

step "Vite 生产构建（三入口）"
pnpm build

step "Rust 侧门禁（fmt / 全目标 clippy -D warnings / workspace test --locked）"
cd "${root}"
cargo fmt --all --check
cargo clippy --workspace --all-targets --locked -- -D warnings
# migrate 集成测试自建临时 PostgreSQL，需要 initdb/pg_ctl 在 PATH（预检脚本已提供）
cargo test --workspace --locked

step "二进制嵌入证据（产物字节必须能在 mall 内找到）"
python3 - "${root}" <<'PY'
import sys, pathlib
root = pathlib.Path(sys.argv[1])
binary = (root / 'target/debug/mall').read_bytes()
missing = []
for asset in sorted((root / 'web/dist').rglob('*')):
    if asset.is_file():
        if binary.find(asset.read_bytes()) == -1:
            missing.append(str(asset.relative_to(root)))
if missing:
    print('missing embedded assets:', missing)
    sys.exit(1)
print('all web/dist assets embedded in target/debug/mall')
PY

printf '\nweb-check: ALL GATES PASSED\n'
