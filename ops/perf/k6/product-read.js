// 商品读取场景骨架（冻结包 C.3 第 6 项：2,000 QPS，P95 ≤ 200 ms，单项 30 分钟）。
// 仅提供脚本骨架与阈值口径；本轮不执行压测、不产生性能结论。
import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://buyer.localhost:8080';
const PRODUCT_IDS = (__ENV.PRODUCT_IDS || '00000000-0000-0000-0000-000000000001').split(',');
const DURATION = __ENV.K6_DURATION || '30m';

export const options = {
  scenarios: {
    product_read: {
      executor: 'constant-arrival-rate',
      rate: 2000,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: 200,
      maxVUs: 800,
      tags: { scenario: 'product_read' },
    },
  },
  thresholds: {
    'http_req_duration{scenario:product_read}': ['p(95)<=200'],
    'http_req_failed{scenario:product_read}': ['rate<0.001'],
    'checks{scenario:product_read}': ['rate>0.999'],
  },
};

export default function () {
  const id = PRODUCT_IDS[Math.floor(Math.random() * PRODUCT_IDS.length)];
  const response = http.get(`${BASE_URL}/api/v1/products/${id}`, {
    headers: { Accept: 'application/json' },
    tags: { scenario: 'product_read' },
  });
  check(response, { 'product read status 200': (r) => r.status === 200 });
}
