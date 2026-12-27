#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "${script_dir}/../.." && pwd)"
baseline="${root}/docs/baseline"

if [[ ! -f "${baseline}/SHA256SUMS" ]]; then
  echo "check-baseline: missing ${baseline}/SHA256SUMS" >&2
  exit 1
fi

cd "${baseline}"

echo "check-baseline: verifying docs/baseline/SHA256SUMS"
sha256sum --strict -c SHA256SUMS

echo "check-baseline: verifying BL-1/B2B-BL1.sha256"
(cd BL-1 && sha256sum --strict -c B2B-BL1.sha256)

echo "check-baseline: verifying file inventory"
expected="$(mktemp)"
actual="$(mktemp)"
trap 'rm -f "${expected}" "${actual}"' EXIT

awk '{ sub(/^\*/, "", $2); print $2 }' SHA256SUMS | LC_ALL=C sort > "${expected}"
find BL-1 Plan -type f | LC_ALL=C sort > "${actual}"

if ! diff -u "${expected}" "${actual}"; then
  echo "check-baseline: file inventory mismatch" >&2
  exit 1
fi

count="$(wc -l < "${expected}" | tr -d ' ')"
if [[ "${count}" != "37" ]]; then
  echo "check-baseline: expected 37 baseline files, found ${count}" >&2
  exit 1
fi

echo "check-baseline: OK (${count} files)"
