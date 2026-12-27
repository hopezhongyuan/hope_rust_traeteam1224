//! 嵌入式静态资源（I0-03）。表内容由 `build.rs` 从 `web/dist` 生成，
//! 本模块只包装访问与自检；运行时零依赖、不读磁盘、不依赖 Node。

include!(concat!(env!("OUT_DIR"), "/web_assets_gen.rs"));

/// 三端入口 HTML 的 URL 路径（与 web/ 根入口同名，Vite 产物保留文件名）。
pub const ENTRY_BUYER: &str = "/buyer.html";
pub const ENTRY_SUPPLIER: &str = "/supplier.html";
pub const ENTRY_ADMIN: &str = "/admin.html";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_tables_are_consistent() {
        if !EMBEDDED {
            // web/dist 缺失的纯 Rust 环境：空表合法，查找一律 None。
            assert!(lookup(ENTRY_BUYER).is_none());
            return;
        }
        assert!(!ASSETS.is_empty(), "EMBEDDED=true 时必须有产物");
        for (path, asset) in ASSETS {
            assert!(path.starts_with("/assets/") || ENTRY_FILES.contains(path));
            assert!(!asset.content_type.is_empty());
            assert!(!asset.cache_control.is_empty());
        }
    }

    #[test]
    fn entry_html_resolvable_when_embedded() {
        if !EMBEDDED {
            return;
        }
        for entry in [ENTRY_BUYER, ENTRY_SUPPLIER, ENTRY_ADMIN] {
            let asset = lookup(entry).unwrap_or_else(|| panic!("{entry} 应已嵌入"));
            assert!(asset.body.starts_with(b"<!doctype html>"));
        }
    }

    #[test]
    fn unknown_path_returns_none() {
        assert!(lookup("/definitely-not-a-real-asset.js").is_none());
    }
}

#[cfg(test)]
const ENTRY_FILES: [&str; 3] = [ENTRY_BUYER, ENTRY_SUPPLIER, ENTRY_ADMIN];
