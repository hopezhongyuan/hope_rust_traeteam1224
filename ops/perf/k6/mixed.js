// 混合场景骨架（冻结包 C.3 第 6 项：60 分钟 商品 1,000 QPS / 搜索 150 QPS / 建单 50 TPS，
// 非预期错误率 < 0.1%，P95 分别 ≤ 200 / 500 / 500 ms）。
// 仅提供脚本骨架与阈值口径；本轮不执行压测、不产生性能结论。
import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://buyer.localhost:8080';
const PRODUCT_IDS = (__ENV.PRODUCT_IDS || '00000000-0000-0000-0000-000000000001').split(',');
const QUERY = __ENV.SEARCH_QUERY || 'steel';
const DURATION = __ENV.K6_MIX_DURATION || '60m';
const ORDER_BODY =
  __ENV.ORDER_BODY ||
  JSON.stringify({
    preview_id: '00000000-0000-0000-0000-000000000002',
    payment_method: 'online',
  });

export const options = {
  scenarios: {
    mixed_product_read: {
      executor: 'constant-arrival-rate',
      exec: 'productRead',
      rate: 1000,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: 200,
      maxVUs: 800,
      tags: { scenario: 'mixed_product_read' },
    },
    mixed_search: {
      executor: 'constant-arrival-rate',
      exec: 'search',
      rate: 150,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: 60,
      maxVUs: 300,
      tags: { scenario: 'mixed_search' },
    },
    mixed_order_create: {
      executor: 'constant-arrival-rate',
      exec: 'orderCreate',
      rate: 50,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: 40,
      maxVUs: 200,
      tags: { scenario: 'mixed_order_create' },
    },
  },
  thresholds: {
    'http_req_duration{scenario:mixed_product_read}': ['p(95)<=200'],
    'http_req_duration{scenario:mixed_search}': ['p(95)<=500'],
    'http_req_duration{scenario:mixed_order_create}': ['p(95)<=500'],
    http_req_failed: ['rate<0.001'],
  },
};

export function productRead() {
  const id = PRODUCT_IDS[Math.floor(Math.random() * PRODUCT_IDS.length)];
  const response = http.get(`${BASE_URL}/api/v1/products/${id}`, {
    headers: { Accept: 'application/json' },
    tags: { scenario: 'mixed_product_read' },
  });
  check(response, { 'mixed product read status 200': (r) => r.status === 200 });
}

export function search() {
  const response = http.get(
    `${BASE_URL}/api/v1/products?q=${encodeURIComponent(QUERY)}&limit=20`,
    {
      headers: { Accept: 'application/json' },
      tags: { scenario: 'mixed_search' },
    },
  );
  check(response, { 'mixed search status 200': (r) => r.status === 200 });
}

export function orderCreate() {
  const idempotencyKey = `k6-mix-${__VU}-${__ITER}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  const response = http.post(`${BASE_URL}/api/v1/orders`, ORDER_BODY, {
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    tags: { scenario: 'mixed_order_create' },
  });
  check(response, {
    'mixed order create accepted': (r) => r.status === 200 || r.status === 201,
  });
}

export default function () {
  productRead();
}
