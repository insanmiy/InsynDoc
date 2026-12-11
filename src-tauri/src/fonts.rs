use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;

pub const MAX_FONT_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledFont {
    pub family: String,
    pub weight: u16,
    pub style: String,
    pub path: String,
}

const REGISTRY_FONT_PATH: &str = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts";

const FONT_EXTENSIONS: &[&str] = &["ttf", "otf", "ttc"];

fn font_directories() -> Vec<PathBuf> {
    let mut directories = Vec::new();
    if let Some(windir) = std::env::var_os("WINDIR") {
        directories.push(Path::new(&windir).join("Fonts"));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        directories.push(Path::new(&local).join("Microsoft").join("Windows").join("Fonts"));
    }
    directories
}

fn build_font_index(directories: &[PathBuf]) -> HashMap<String, PathBuf> {
    let mut index = HashMap::new();
    for directory in directories {
        let Ok(entries) = fs::read_dir(directory) else { continue; };
        for entry in entries.flatten() {
            let Ok(file_type) = entry.file_type() else { continue; };
            let path = entry.path();
            if !file_type.is_file() && !(file_type.is_symlink() && path.is_file()) {
                continue;
            }
            let key = entry.file_name().to_string_lossy().to_lowercase();
            index.entry(key).or_insert(path);
        }
    }
    index
}

fn resolve_font_path(raw: &str, directories: &[PathBuf], index: &HashMap<String, PathBuf>) -> Option<PathBuf> {
    let raw = raw.trim().trim_matches('"');
    if raw.is_empty() { return None; }
    let path = Path::new(raw);
    if path.is_absolute() { return Some(path.to_path_buf()); }
    if let Some(found) = index.get(&raw.to_lowercase()) {
        return Some(found.clone());
    }
    if raw.contains(['\\', '/']) {
        for directory in directories {
            let candidate = directory.join(raw);
            if candidate.is_file() { return Some(candidate); }
        }
    }
    directories.first().map(|directory| directory.join(raw))
}

fn style_token(token: &str) -> Option<(Option<u16>, bool)> {
    match token {
        "bold" => Some((Some(700), false)),
        "italic" | "oblique" => Some((None, true)),
        "regular" | "book" => Some((None, false)),
        "medium" => Some((Some(500), false)),
        "semibold" | "demibold" => Some((Some(600), false)),
        "light" | "thin" => Some((Some(300), false)),
        "extralight" | "ultralight" => Some((Some(200), false)),
        "black" | "heavy" => Some((Some(800), false)),
        _ => None,
    }
}

const EXCLUDED_FAMILIES: &[&str] = &[
    "bookshelf symbol 7",
    "hololens mdl2 assets",
    "marlett",
    "ms outlook",
    "ms reference specialty",
    "mt extra",
    "segoe fluent icons",
    "segoe mdl2 assets",
    "symbol",
    "webdings",
    "wingdings",
    "wingdings 2",
    "wingdings 3",
];

fn parse_font_entry(raw_name: &str, _raw_path: &str) -> Option<(String, u16, bool)> {
    let name = raw_name.split('(').next()?.trim();
    if name.is_empty() { return None; }
    let tokens: Vec<&str> = name.split_whitespace().collect();
    let mut italic = false;
    let mut weight = 400u16;
    let mut family_end = tokens.len();
    for index in (0..tokens.len()).rev() {
        let Some((value, is_italic)) = style_token(&tokens[index].to_lowercase()) else { break; };
        italic |= is_italic;
        if let Some(value) = value { weight = value; }
        family_end = index;
    }
    if family_end == 0 { return None; }
    let family = tokens[..family_end].join(" ");
    if family.is_empty() || EXCLUDED_FAMILIES.contains(&family.to_lowercase().as_str()) { return None; }
    Some((family, weight.clamp(100, 900), italic))
}

#[cfg(target_os = "windows")]
fn query_registry_fonts() -> Vec<(String, String)> {
    use windows_registry::{CURRENT_USER, LOCAL_MACHINE, Type};

    let mut entries = Vec::new();
    for hive in [LOCAL_MACHINE, CURRENT_USER] {
        let Ok(key) = hive.open(REGISTRY_FONT_PATH) else { continue; };
        let Ok(values) = key.values() else { continue; };
        for (name, value) in values {
            if !matches!(value.ty(), Type::String) { continue; }
            let Ok(text) = String::try_from(value) else { continue; };
            let name = name.trim();
            let text = text.trim();
            if name.is_empty() || text.is_empty() { continue; }
            entries.push((name.to_string(), text.to_string()));
        }
    }
    entries
}

#[cfg(not(target_os = "windows"))]
fn query_registry_fonts() -> Vec<(String, String)> {
    Vec::new()
}

static FONT_CACHE: OnceLock<Vec<InstalledFont>> = OnceLock::new();

pub fn installed_fonts() -> Result<Vec<InstalledFont>, String> {
    Ok(FONT_CACHE.get_or_init(collect_installed_fonts).clone())
}

fn collect_installed_fonts() -> Vec<InstalledFont> {
    let directories = font_directories();
    let index = build_font_index(&directories);
    let mut seen = HashSet::new();
    let mut fonts = Vec::new();
    for (name, value) in query_registry_fonts() {
        let Some(path) = resolve_font_path(&value, &directories, &index) else { continue; };
        let extension = path.extension().and_then(|value| value.to_str()).unwrap_or("").to_lowercase();
        if !FONT_EXTENSIONS.contains(&extension.as_str()) { continue; }
        let display = path.to_string_lossy().into_owned();
        let base_name = name.split('(').next().unwrap_or(&name);
        for part in base_name.split('&') {
            let Some((family, weight, italic)) = parse_font_entry(part, &value) else { continue; };
            if !seen.insert((family.to_lowercase(), weight, italic, display.clone())) { continue; }
            fonts.push(InstalledFont { family, weight, style: if italic { "italic".into() } else { "normal".into() }, path: display.clone() });
        }
    }
    fonts.sort_by_cached_key(|font| (font.family.to_lowercase(), font.weight, font.style != "italic"));
    fonts
}

static ALLOWED_FONT_ROOTS: OnceLock<Vec<PathBuf>> = OnceLock::new();

fn allowed_font_roots() -> &'static [PathBuf] {
    ALLOWED_FONT_ROOTS.get_or_init(|| {
        font_directories()
            .into_iter()
            .map(|directory| directory.canonicalize().unwrap_or(directory))
            .collect()
    })
}

fn allowed_font_root(path: &Path) -> bool {
    allowed_font_roots().iter().any(|root| path.starts_with(root))
}

pub fn read_font_file(path: &Path) -> Result<Vec<u8>, String> {
    let canonical = path.canonicalize().map_err(|_| "The font file is unavailable.".to_string())?;
    if !allowed_font_root(&canonical) {
        return Err("The font file is outside the allowed font folders.".into());
    }
    let extension = canonical.extension().and_then(|value| value.to_str()).unwrap_or("").to_lowercase();
    if !FONT_EXTENSIONS.contains(&extension.as_str()) {
        return Err("This file type cannot be used as a font.".into());
    }
    let file = fs::File::open(&canonical).map_err(|error| format!("Could not read the font file. {error}"))?;
    let metadata = file.metadata().map_err(|error| format!("Could not read the font file. {error}"))?;
    if !metadata.is_file() {
        return Err("The font file is outside the allowed font folders.".into());
    }
    if metadata.len() > MAX_FONT_BYTES {
        return Err("The font file exceeds the size limit.".into());
    }
    let mut bytes = Vec::with_capacity(metadata.len() as usize);
    file.take(MAX_FONT_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("Could not read the font file. {error}"))?;
    if bytes.len() as u64 > MAX_FONT_BYTES {
        return Err("The font file exceeds the size limit.".into());
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_family_weight_and_style_from_registry_names() {
        assert_eq!(parse_font_entry("Arial (TrueType)", "arial.ttf"), Some(("Arial".into(), 400, false)));
        assert_eq!(parse_font_entry("Arial Bold (TrueType)", "arialbd.ttf"), Some(("Arial".into(), 700, false)));
        assert_eq!(parse_font_entry("Arial Italic (TrueType)", "ariali.ttf"), Some(("Arial".into(), 400, true)));
        assert_eq!(parse_font_entry("Arial Bold Italic (TrueType)", "arialbi.ttf"), Some(("Arial".into(), 700, true)));
        assert_eq!(parse_font_entry("Segoe UI Semibold (TrueType)", "seguisb.ttf"), Some(("Segoe UI".into(), 600, false)));
        assert_eq!(parse_font_entry("Courier New Bold Oblique (TrueType)", "courbi.ttf"), Some(("Courier New".into(), 700, true)));
        assert_eq!(parse_font_entry("Arial Narrow (TrueType)", "arialn.ttf"), Some(("Arial Narrow".into(), 400, false)));
        assert_eq!(parse_font_entry("Microsoft Sans Serif (TrueType)", "micross.ttf"), Some(("Microsoft Sans Serif".into(), 400, false)));
        assert!(parse_font_entry("(TrueType)", "x.ttf").is_none());
    }

    #[test]
    fn resolves_font_paths_from_directory_index_with_priority() {
        let system_dir = tempfile::tempdir().unwrap();
        let user_dir = tempfile::tempdir().unwrap();
        let system_font = system_dir.path().join("SharedFont.TTF");
        let user_duplicate = user_dir.path().join("sharedfont.ttf");
        let user_only = user_dir.path().join("CustomUser.otf");
        fs::write(&system_font, b"sys").unwrap();
        fs::write(&user_duplicate, b"user").unwrap();
        fs::write(&user_only, b"custom").unwrap();
        let directories = vec![system_dir.path().to_path_buf(), user_dir.path().to_path_buf()];
        let index = build_font_index(&directories);
        assert_eq!(resolve_font_path("sharedfont.ttf", &directories, &index), Some(system_font));
        assert_eq!(resolve_font_path("CUSTOMUSER.OTF", &directories, &index), Some(user_only));
        assert_eq!(
            resolve_font_path("missing.ttf", &directories, &index),
            Some(system_dir.path().join("missing.ttf"))
        );
    }

    #[test]
    fn rejects_font_files_outside_allowed_roots() {
        let outside = std::env::temp_dir().join("not-a-font.ttf");
        std::fs::write(&outside, b"not a font").unwrap();
        assert!(read_font_file(&outside).is_err());
        let _ = std::fs::remove_file(&outside);
    }
}
