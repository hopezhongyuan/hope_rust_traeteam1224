//! build.rs 与单元测试共享的纯函数：静态资源 URL 生成与 Rust 字符串字面量转义。
//!
//! 仅依赖 std；由 build.rs 与 `web_assets` 的测试模块共同 include，
//! 保证生成 `web_assets_gen.rs` 时对含引号、反斜杠或控制字符的文件名做安全转义。

/// 由相对路径分量生成静态资源 URL（以 `/` 开头，`/` 分隔）。
pub fn asset_url(components: &[String]) -> String {
    format!("/{}", components.join("/"))
}

/// 把任意字符串编码为合法的 Rust 双引号字符串字面量（含首尾引号）。
pub fn rust_string_literal(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for ch in value.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c.is_control() => out.push_str(&format!("\\u{{{:x}}}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn url_with_quote_in_filename_is_escaped_in_generated_literal() {
        let components = vec!["assets".to_owned(), "quo\"te.js".to_owned()];
        let url = asset_url(&components);
        assert_eq!(url, "/assets/quo\"te.js");
        let literal = rust_string_literal(&url);
        assert_eq!(literal, "\"/assets/quo\\\"te.js\"");
        assert!(literal.contains("\\\""));
    }

    #[test]
    fn rust_string_literal_escapes_backslash_newline_and_controls() {
        assert_eq!(
            rust_string_literal("a\\b\nc\rd\te\u{1}"),
            "\"a\\\\b\\nc\\rd\\te\\u{1}\""
        );
        assert_eq!(rust_string_literal(""), "\"\"");
        assert_eq!(rust_string_literal("普通文件名.js"), "\"普通文件名.js\"");
    }
}
