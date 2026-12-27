//! 业务层：用例、命令/查询、端口 trait、进程内任务定义与策略。
//!
//! I0-01 只建立 crate 骨架，不包含业务逻辑；仅允许依赖 `mall-domain`。

/// 返回领域层契约基线标识，验证 `business -> domain` 单向依赖连通。
pub fn contract_baseline() -> &'static str {
    mall_domain::CONTRACT_BASELINE
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn forwards_domain_baseline() {
        assert_eq!(contract_baseline(), mall_domain::CONTRACT_BASELINE);
    }
}
