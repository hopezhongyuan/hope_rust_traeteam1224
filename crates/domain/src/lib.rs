//! 领域层：纯值对象、状态守卫、错误与事件 DTO。
//!
//! I0-01 只建立 crate 骨架，不包含业务逻辑；禁止依赖 axum、sqlx 或系统时钟。

/// 冻结契约基线标识，供启动日志与后续契约校验引用。
pub const CONTRACT_BASELINE: &str = "BL-1 / API 1.1.0";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_contract_baseline() {
        assert!(CONTRACT_BASELINE.contains("BL-1"));
        assert!(CONTRACT_BASELINE.contains("1.1.0"));
    }
}
