// 建单场景骨架（冻结包 C.3 第 6 项：100 TPS，P95 ≤ 500 ms，单项 30 分钟；
// 建单按唯一已提交订单计数，压测前需准备真实可用的合成买家会话/预览/幂等键）。
// 仅提供脚本骨架与阈值口径；本轮不执行压测、不产生性能结论。
import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://buyer.localhost:8080';
const DURATION = __ENV.K6_DURATION || '30m';
const ORDER_BODY =
  __ENV.ORDER_BODY ||
  JSON.stringify({
    preview_id: '00000000-0000-0000-0000-000000000002',
    payment_method: 'online',
  });

export const options = {
  scenarios: {
    order_create: {
      executor: 'constant-arrival-rate',
      rate: 100,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: 40,
      maxVUs: 200,
      tags: { scenario: 'order_create' },
    },
  },
  thresholds: {
    'http_req_duration{scenario:order_create}': ['p(95)<=500'],
    'http_req_failed{scenario:order_create}': ['rate<0.001'],
    'checks{scenario:order_create}': ['rate>0.999'],
  },
};

export default function () {
  // 每个请求使用唯一幂等键（16–128 位）；避免 k6 重试/重放被误计为多单。
  const idempotencyKey = `k6-${__VU}-${__ITER}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  const response = http.post(`${BASE_URL}/api/v1/orders`, ORDER_BODY, {
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    tags: { scenario: 'order_create' },
  });
  check(response, {
    'order create accepted': (r) => r.status === 200 || r.status === 201,
  });
}
