//! 嵌入式静态资源（I0-03）。表内容由 `build.rs` 从 `web/dist` 生成，
//! 本模块只包装访问与自检；运行时零依赖、不读磁盘、不依赖 Node。

include!(concat!(env!("OUT_DIR"), "/web_assets_gen.rs"));

#[cfg(test)]
#[path = "../build_support.rs"]
mod build_support;

/// 三端入口 HTML 的 URL 路径（与 web/ 根入口同名，Vite 产物保留文件名）。
/// 入口 HTML 只能经各自 Host 的 `/` 提供（见 http::dispatch_by_host），
/// 直链一律拒绝，杜绝跨端取入口。
pub const ENTRY_BUYER: &str = "/buyer.html";
pub const ENTRY_SUPPLIER: &str = "/supplier.html";
pub const ENTRY_ADMIN: &str = "/admin.html";

/// 允许跨端直链的公共静态文件白名单（必须在嵌入表中真实存在才会被返回）。
pub const PUBLIC_FILE_WHITELIST: &[&str] = &["/favicon.ico", "/robots.txt", "/site.webmanifest"];

const ENTRY_FILES: [&str; 3] = [ENTRY_BUYER, ENTRY_SUPPLIER, ENTRY_ADMIN];

/// 该路径是否为某端入口 HTML（不可跨端直链）。
pub fn is_entry_path(path: &str) -> bool {
    ENTRY_FILES.contains(&path)
}

/// 该路径是否允许查静态表：`/assets/*` 产物或公共白名单文件。
pub fn is_shareable_static_path(path: &str) -> bool {
    path.starts_with("/assets/") || PUBLIC_FILE_WHITELIST.contains(&path)
}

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
            assert!(
                path.starts_with("/assets/")
                    || ENTRY_FILES.contains(path)
                    || PUBLIC_FILE_WHITELIST.contains(path),
                "嵌入表出现未分类路径: {path}"
            );
            assert!(!asset.content_type.is_empty());
            assert!(!asset.cache_control.is_empty());
        }
        // 白名单三件套必须真实提供，不允许悬空条目
        for public_file in PUBLIC_FILE_WHITELIST {
            assert!(
                lookup(public_file).is_some(),
                "白名单文件 {public_file} 必须存在于 web/public 并已嵌入"
            );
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

    #[test]
    fn entry_paths_and_shareable_paths_are_classified() {
        assert!(is_entry_path(ENTRY_BUYER));
        assert!(is_entry_path(ENTRY_ADMIN));
        assert!(!is_entry_path("/assets/x.js"));
        assert!(is_shareable_static_path("/assets/x.js"));
        assert!(!is_shareable_static_path(ENTRY_BUYER));
        assert!(is_shareable_static_path("/robots.txt"));
        assert!(!is_shareable_static_path("/orders"));
    }
}
