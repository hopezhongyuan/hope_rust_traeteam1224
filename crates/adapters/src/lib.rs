//! 适配层：端口实现（postgres/redis/search/storage/mail/channel）。
//!
//! I0-01 只建立 crate 骨架，不包含任何基础设施实现；仅允许依赖 `mall-business` 与 `mall-domain`。

/// 返回业务层契约基线标识，验证 `adapters -> business -> domain` 单向依赖连通。
pub fn contract_baseline() -> &'static str {
    mall_business::contract_baseline()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn forwards_business_baseline() {
        assert_eq!(contract_baseline(), mall_domain::CONTRACT_BASELINE);
    }
}
