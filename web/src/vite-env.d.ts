/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 买家端 Host（与 mall MALL_BUYER_HOST 一致，不含端口） */
  readonly VITE_BUYER_HOST?: string;
  /** 商家后台 Host（与 mall MALL_SUPPLIER_HOST 一致） */
  readonly VITE_SUPPLIER_HOST?: string;
  /** 平台后台 Host（与 mall MALL_ADMIN_HOST 一致） */
  readonly VITE_ADMIN_HOST?: string;
}
