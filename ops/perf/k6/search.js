// 搜索场景骨架（冻结包 C.3 第 6 项：300 QPS，P95 ≤ 500 ms，单项 30 分钟）。
// 仅提供脚本骨架与阈值口径；本轮不执行压测、不产生性能结论。
import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://buyer.localhost:8080';
const QUERY = __ENV.SEARCH_QUERY || 'steel';
const DURATION = __ENV.K6_DURATION || '30m';

export const options = {
  scenarios: {
    search: {
      executor: 'constant-arrival-rate',
      rate: 300,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: 60,
      maxVUs: 300,
      tags: { scenario: 'search' },
    },
  },
  thresholds: {
    'http_req_duration{scenario:search}': ['p(95)<=500'],
    'http_req_failed{scenario:search}': ['rate<0.001'],
    'checks{scenario:search}': ['rate>0.999'],
  },
};

export default function () {
  const response = http.get(
    `${BASE_URL}/api/v1/products?q=${encodeURIComponent(QUERY)}&limit=20`,
    {
      headers: { Accept: 'application/json' },
      tags: { scenario: 'search' },
    },
  );
  check(response, { 'search status 200': (r) => r.status === 200 });
}
