//! Native Rust skill synchronization and management for OpenCode (`~/.config/opencode/skills`)
//! and DeskDive persistent profile memory (`deskdive memory`).

use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::os::unix::fs as unix_fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::{Query, State};
use axum::http::{HeaderMap, header};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{
    ApiError, AppPaths, AppState, atomic_write_sync, check_csrf, check_local_origin,
    read_opencode_cfg, reload_opencode_service, run_cmd, write_opencode_cfg,
};

const HEAVY_DIR_NAMES: &[&str] = &[
    ".venv",
    "venv",
    "node_modules",
    "__pycache__",
    ".git",
    "target",
    ".mypy_cache",
    ".pytest_cache",
];
const MAX_DIRECT_COPY_BYTES: u64 = 5 * 1024 * 1024; // Symlink individual files > 5 MiB

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillOriginMeta {
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plugin: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin_path: Option<String>,
    pub synced_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillSummary {
    pub id: String,
    pub name: String,
    pub description: String,
    pub source: String,
    pub plugin: Option<String>,
    pub origin_path: Option<String>,
    pub path: String,
    pub permission: String,
    pub size_bytes: u64,
    pub support_files: usize,
    pub also_in_agents_dir: bool,
}

#[derive(Deserialize)]
pub struct SkillDetailQuery {
    pub id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncSkillsRequest {
    #[serde(default)]
    pub overwrite_existing: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSkillRequest {
    pub id: Option<String>,
    pub content: Option<String>,
    #[serde(default)]
    pub also_save_to_agy: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillPermissionRequest {
    pub ids: Option<Vec<String>>,
    pub effect: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSkillRequest {
    pub id: Option<String>,
    #[serde(default = "default_true")]
    pub deny_if_in_agents: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeskDiveMemoryRequest {
    pub action: Option<String>,
    pub enabled: Option<bool>,
    pub entry: Option<String>,
    pub skill_id: Option<String>,
    pub index: Option<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSkillUrlRequest {
    pub url: Option<String>,
    pub skill_id: Option<String>,
    #[serde(default)]
    pub preview_only: bool,
    #[serde(default = "default_true")]
    pub also_save_to_agy: bool,
    #[serde(default = "default_true")]
    pub overwrite: bool,
}

const fn default_true() -> bool {
    true
}

pub fn is_valid_skill_id(id: &str) -> bool {
    let mut chars = id.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !(first.is_ascii_alphanumeric() || first == '_') || id.len() > 80 {
        return false;
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
}

pub fn opencode_skills_dir(paths: &AppPaths) -> PathBuf {
    paths.home.join(".config/opencode/skills")
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Extract `name` and `description` from YAML frontmatter of `SKILL.md` (with heading fallback).
pub fn parse_skill_frontmatter(markdown: &str, fallback_id: &str) -> (String, String) {
    let trimmed = markdown.trim_start_matches('\u{feff}');
    let mut name = String::new();
    let mut desc = String::new();

    if let Some(after_open) = trimmed.strip_prefix("---\n").or_else(|| trimmed.strip_prefix("---\r\n"))
        && let Some(end_idx) = after_open.find("\n---")
    {
        let yaml = &after_open[..end_idx];
        let lines: Vec<&str> = yaml.lines().collect();
        let mut idx = 0;
        while idx < lines.len() {
            let line = lines[idx];
            let t = line.trim();
            if let Some(rest) = t.strip_prefix("name:") {
                name = unquote_yaml(rest.trim());
                idx += 1;
                continue;
            }
            if let Some(rest) = t.strip_prefix("description:") {
                let r = rest.trim();
                if r.is_empty() || r == ">" || r == "|" || r == ">-" || r == "|-" {
                    let mut parts = Vec::new();
                    idx += 1;
                    while idx < lines.len() {
                        let next = lines[idx];
                        if next.starts_with(' ') || next.starts_with('\t') {
                            let nt = next.trim();
                            if !nt.is_empty() {
                                parts.push(nt);
                            }
                            idx += 1;
                        } else {
                            break;
                        }
                    }
                    desc = parts.join(" ");
                    continue;
                } else {
                    desc = unquote_yaml(r);
                    idx += 1;
                    continue;
                }
            }
            idx += 1;
        }
    }

    if name.is_empty() {
        name = fallback_id.to_owned();
    }
    if desc.is_empty() {
        for line in trimmed.lines() {
            let t = line.trim();
            if t.is_empty() || t == "---" || t.starts_with('#') {
                continue;
            }
            desc = t.chars().take(240).collect();
            break;
        }
    }
    let clean_desc: String = desc.split_whitespace().collect::<Vec<_>>().join(" ");
    (name, clean_desc.chars().take(320).collect())
}

fn unquote_yaml(s: &str) -> String {
    if s.len() >= 2
        && ((s.starts_with('"') && s.ends_with('"')) || (s.starts_with('\'') && s.ends_with('\'')))
    {
        s[1..s.len() - 1].to_owned()
    } else {
        s.to_owned()
    }
}

fn copy_skill_tree_smart(src_dir: &Path, dst_dir: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst_dir)?;
    for entry_res in fs::read_dir(src_dir)? {
        let entry = entry_res?;
        let fname = entry.file_name();
        let Some(name_str) = fname.to_str() else {
            continue;
        };
        if name_str == ".skill-origin.json" {
            continue;
        }
        let src_path = entry.path();
        let dst_path = dst_dir.join(&fname);
        let sym_meta = fs::symlink_metadata(&src_path)?;

        if sym_meta.file_type().is_symlink() {
            let resolved = fs::canonicalize(&src_path).unwrap_or(src_path.clone());
            replace_with_symlink(&resolved, &dst_path)?;
            continue;
        }

        if sym_meta.is_dir() {
            if HEAVY_DIR_NAMES.contains(&name_str) {
                replace_with_symlink(&src_path, &dst_path)?;
            } else {
                copy_skill_tree_smart(&src_path, &dst_path)?;
            }
        } else if sym_meta.is_file() {
            if sym_meta.len() > MAX_DIRECT_COPY_BYTES && name_str != "SKILL.md" {
                replace_with_symlink(&src_path, &dst_path)?;
            } else {
                if dst_path.exists() || fs::symlink_metadata(&dst_path).is_ok() {
                    let _ = fs::remove_file(&dst_path);
                }
                fs::copy(&src_path, &dst_path)?;
            }
        }
    }
    Ok(())
}

fn replace_with_symlink(target: &Path, link_path: &Path) -> std::io::Result<()> {
    if let Ok(meta) = fs::symlink_metadata(link_path) {
        if meta.is_dir() && !meta.file_type().is_symlink() {
            fs::remove_dir_all(link_path)?;
        } else {
            fs::remove_file(link_path)?;
        }
    }
    unix_fs::symlink(target, link_path)
}

fn count_support_files(dir: &Path) -> usize {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut count = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(s) = name.to_str() else { continue };
        if s == "SKILL.md" || s == ".skill-origin.json" {
            continue;
        }
        count += 1;
    }
    count
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub added: usize,
    pub updated: usize,
    pub skipped: usize,
    pub total_sources: usize,
}

pub fn sync_all_agy_skills_blocking(home: &Path, overwrite_existing: bool) -> std::io::Result<SyncReport> {
    let target_root = home.join(".config/opencode/skills");
    fs::create_dir_all(&target_root)?;

    let mut candidates: Vec<(String, Option<String>, String, PathBuf)> = Vec::new();

    // 1. User / Agent skills (~/.agents/skills)
    let agents_dir = home.join(".agents/skills");
    if agents_dir.is_dir()
        && let Ok(rd) = fs::read_dir(&agents_dir)
    {
        let mut items: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
        items.sort();
        for p in items {
            if p.is_dir() && p.join("SKILL.md").is_file()
                && let Some(id) = p.file_name().and_then(|n| n.to_str())
            {
                let src_kind = if id == "deskdive" {
                    "deskdive_official"
                } else {
                    "agy_user"
                };
                candidates.push((src_kind.to_owned(), None, id.to_owned(), p));
            }
        }
    }

    // 2. Antigravity Builtin skills
    let builtin_dir = home.join(".gemini/antigravity-cli/builtin/skills");
    if builtin_dir.is_dir()
        && let Ok(rd) = fs::read_dir(&builtin_dir)
    {
        let mut items: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
        items.sort();
        for p in items {
            if p.is_dir() && p.join("SKILL.md").is_file()
                && let Some(id) = p.file_name().and_then(|n| n.to_str())
            {
                candidates.push(("agy_builtin".to_owned(), None, id.to_owned(), p));
            }
        }
    }

    // 3. Antigravity Plugin skills
    let plugins_dir = home.join(".gemini/config/plugins");
    if plugins_dir.is_dir()
        && let Ok(prd) = fs::read_dir(&plugins_dir)
    {
        let mut pdirs: Vec<PathBuf> = prd.flatten().map(|e| e.path()).collect();
        pdirs.sort();
        for plugin_path in pdirs {
            let Some(plugin_name) = plugin_path.file_name().and_then(|n| n.to_str()).map(str::to_owned) else {
                continue;
            };
            let sdir = plugin_path.join("skills");
            if sdir.is_dir()
                && let Ok(srd) = fs::read_dir(&sdir)
            {
                let mut sitems: Vec<PathBuf> = srd.flatten().map(|e| e.path()).collect();
                sitems.sort();
                for p in sitems {
                    if p.is_dir() && p.join("SKILL.md").is_file()
                        && let Some(id) = p.file_name().and_then(|n| n.to_str())
                    {
                        candidates.push((
                            "agy_plugin".to_owned(),
                            Some(plugin_name.clone()),
                            id.to_owned(),
                            p,
                        ));
                    }
                }
            }
        }
    }

    let mut report = SyncReport::default();
    let ts = now_unix_secs();
    let mut seen_ids = std::collections::BTreeSet::new();

    for (source, plugin, id, src_path) in candidates {
        if !is_valid_skill_id(&id) || !seen_ids.insert(id.clone()) {
            continue;
        }
        report.total_sources += 1;
        let dst_dir = target_root.join(&id);
        let existed = dst_dir.join("SKILL.md").is_file();
        if existed && !overwrite_existing {
            report.skipped += 1;
            continue;
        }
        copy_skill_tree_smart(&src_path, &dst_dir)?;
        let meta = SkillOriginMeta {
            source,
            plugin,
            origin_path: Some(src_path.display().to_string()),
            synced_at: ts,
        };
        if let Ok(meta_json) = serde_json::to_string_pretty(&meta) {
            let mut f = fs::File::create(dst_dir.join(".skill-origin.json"))?;
            let _ = f.write_all(meta_json.as_bytes());
        }
        if existed {
            report.updated += 1;
        } else {
            report.added += 1;
        }
    }

    Ok(report)
}

fn read_skill_permissions_map(oc_cfg: &Value) -> (String, BTreeMap<String, String>) {
    let mut default_effect = "allow".to_owned();
    let mut map = BTreeMap::new();
    if let Some(arr) = oc_cfg.get("permissions").and_then(Value::as_array) {
        for rule in arr {
            let action = rule.get("action").and_then(Value::as_str).unwrap_or("");
            if action != "skill" {
                continue;
            }
            let resource = rule.get("resource").and_then(Value::as_str).unwrap_or("");
            let effect = rule.get("effect").and_then(Value::as_str).unwrap_or("");
            if !matches!(effect, "allow" | "ask" | "deny") {
                continue;
            }
            if resource == "*" {
                default_effect = effect.to_owned();
            } else if !resource.is_empty() {
                map.insert(resource.to_owned(), effect.to_owned());
            }
        }
    }
    (default_effect, map)
}

fn collect_skills_blocking(
    home: &Path,
    default_effect: &str,
    perm_map: &BTreeMap<String, String>,
) -> Vec<SkillSummary> {
    let root = home.join(".config/opencode/skills");
    let agents_root = home.join(".agents/skills");
    let Ok(rd) = fs::read_dir(&root) else {
        return Vec::new();
    };
    let mut dirs: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
    dirs.sort();

    let mut out = Vec::with_capacity(dirs.len());
    for dir in dirs {
        let Some(id) = dir.file_name().and_then(|n| n.to_str()).map(str::to_owned) else {
            continue;
        };
        let md_path = dir.join("SKILL.md");
        if !md_path.is_file() {
            continue;
        }
        let raw = fs::read_to_string(&md_path).unwrap_or_default();
        let size_bytes = fs::metadata(&md_path).map(|m| m.len()).unwrap_or(0);
        let (name, description) = parse_skill_frontmatter(&raw, &id);

        let origin: Option<SkillOriginMeta> = fs::read_to_string(dir.join(".skill-origin.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok());

        let source = origin
            .as_ref()
            .map(|o| o.source.clone())
            .unwrap_or_else(|| {
                if id == "deskdive" {
                    "deskdive_official".to_owned()
                } else {
                    "custom".to_owned()
                }
            });
        let plugin = origin.as_ref().and_then(|o| o.plugin.clone());
        let origin_path = origin.as_ref().and_then(|o| o.origin_path.clone());
        let permission = perm_map
            .get(&id)
            .cloned()
            .unwrap_or_else(|| default_effect.to_owned());

        out.push(SkillSummary {
            also_in_agents_dir: agents_root.join(&id).join("SKILL.md").is_file(),
            id,
            name,
            description,
            source,
            plugin,
            origin_path,
            path: md_path.display().to_string(),
            permission,
            size_bytes,
            support_files: count_support_files(&dir),
        });
    }
    out
}

fn parse_deskdive_memory_enabled(toml_text: &str) -> bool {
    let mut in_memory = false;
    for line in toml_text.lines() {
        let t = line.trim();
        if t.starts_with('[') && t.ends_with(']') {
            in_memory = t == "[memory]";
            continue;
        }
        if in_memory
            && let Some(rest) = t.strip_prefix("enabled")
            && let Some(eq) = rest.trim_start().strip_prefix('=')
        {
            return eq.trim() == "true";
        }
    }
    false
}

fn set_deskdive_memory_enabled_toml(toml_text: &str, enabled: bool) -> String {
    let val_str = if enabled { "true" } else { "false" };
    let mut in_memory = false;
    let mut replaced = false;
    let mut out = String::with_capacity(toml_text.len() + 32);

    for line in toml_text.lines() {
        let t = line.trim();
        if t.starts_with('[') && t.ends_with(']') {
            in_memory = t == "[memory]";
            out.push_str(line);
            out.push('\n');
            continue;
        }
        if in_memory
            && !replaced
            && t.starts_with("enabled")
            && t["enabled".len()..].trim_start().starts_with('=')
        {
            out.push_str(&format!("enabled = {val_str}\n"));
            replaced = true;
        } else {
            out.push_str(line);
            out.push('\n');
        }
    }

    if !replaced {
        if let Some(idx) = out.find("[memory]\n") {
            let insert_at = idx + "[memory]\n".len();
            out.insert_str(insert_at, &format!("enabled = {val_str}\n"));
        } else {
            out.push_str(&format!("\n[memory]\nenabled = {val_str}\nprofile = \"default\"\n"));
        }
    }
    out
}

async fn read_deskdive_memory_state(paths: &AppPaths) -> Value {
    let toml_res = tokio::fs::read_to_string(&paths.deskdive_toml).await;
    let enabled = toml_res
        .ok()
        .is_some_and(|txt| parse_deskdive_memory_enabled(&txt));
    let (rc, out, _) = if paths.deskdive_bin.is_file() {
        run_cmd(paths, &paths.deskdive_bin, &["memory", "list", "--json"], None, 10, None).await
    } else {
        (127, String::new(), String::new())
    };
    let mut entries = Vec::new();
    let mut profile = "default".to_owned();
    if rc == 0
        && !out.is_empty()
        && let Ok(v) = serde_json::from_str::<Value>(&out)
    {
        if let Some(p) = v.pointer("/memory/profile").and_then(Value::as_str) {
            profile = p.to_owned();
        }
        if let Some(arr) = v.pointer("/memory/entries").and_then(Value::as_array) {
            entries = arr.clone();
        }
    }
    json!({
        "enabled": enabled,
        "profile": profile,
        "entries": entries,
    })
}

async fn build_skills_payload(paths: &AppPaths) -> anyhow::Result<Value> {
    let skills_root = opencode_skills_dir(paths);
    let need_initial_sync = !skills_root.is_dir()
        || fs::read_dir(&skills_root)
            .map(|mut r| r.next().is_none())
            .unwrap_or(true);
    if need_initial_sync {
        let home = paths.home.clone();
        let _ = tokio::task::spawn_blocking(move || sync_all_agy_skills_blocking(&home, false)).await?;
    }

    let (oc_cfg, dd_mem) = tokio::join!(read_opencode_cfg(paths), read_deskdive_memory_state(paths));
    let (default_effect, perm_map) = read_skill_permissions_map(&oc_cfg);
    let home = paths.home.clone();
    let def_clone = default_effect.clone();
    let skills =
        tokio::task::spawn_blocking(move || collect_skills_blocking(&home, &def_clone, &perm_map))
            .await?;

    Ok(json!({
        "ok": true,
        "skillsDir": skills_root.display().to_string(),
        "defaultPermission": default_effect,
        "skills": skills,
        "deskdiveMemory": dd_mem,
    }))
}

pub async fn list_skills(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    check_local_origin(&headers)?;
    let payload = build_skills_payload(&state.paths)
        .await
        .map_err(|e| ApiError::internal(e.to_string()))?;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(payload)).into_response())
}

pub async fn get_skill_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<SkillDetailQuery>,
) -> Result<Response, ApiError> {
    check_local_origin(&headers)?;
    let id = q.id.as_deref().unwrap_or("").trim();
    if !is_valid_skill_id(id) {
        return Err(ApiError::bad_request("ID skill tidak valid."));
    }
    let dir = opencode_skills_dir(&state.paths).join(id);
    let md_path = dir.join("SKILL.md");
    let content = tokio::fs::read_to_string(&md_path)
        .await
        .map_err(|_| ApiError::bad_request(format!("Skill '{id}' tidak ditemukan.")))?;
    let (name, description) = parse_skill_frontmatter(&content, id);

    let oc_cfg = read_opencode_cfg(&state.paths).await;
    let (def_eff, perm_map) = read_skill_permissions_map(&oc_cfg);
    let permission = perm_map.get(id).cloned().unwrap_or(def_eff);

    let mut entries = Vec::new();
    if let Ok(mut rd) = tokio::fs::read_dir(&dir).await {
        while let Ok(Some(ent)) = rd.next_entry().await {
            if let Some(s) = ent.file_name().to_str()
                && s != ".skill-origin.json"
            {
                entries.push(s.to_owned());
            }
        }
    }
    entries.sort();

    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({
            "ok": true,
            "id": id,
            "name": name,
            "description": description,
            "permission": permission,
            "path": md_path.display().to_string(),
            "files": entries,
            "content": content,
        })),
    )
        .into_response())
}

pub async fn sync_skills(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SyncSkillsRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let home = state.paths.home.clone();
    let overwrite = req.overwrite_existing;
    let report = tokio::task::spawn_blocking(move || sync_all_agy_skills_blocking(&home, overwrite))
        .await
        .map_err(|e| ApiError::internal(e.to_string()))?
        .map_err(|e| ApiError::internal(format!("Gagal sinkronisasi skill: {e}")))?;

    reload_opencode_service(&state.paths, false).await;
    let payload = build_skills_payload(&state.paths)
        .await
        .map_err(|e| ApiError::internal(e.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "message": format!(
            "Sinkronisasi selesai dari {} skill AGY: {} baru, {} diperbarui, {} dilewati.",
            report.total_sources, report.added, report.updated, report.skipped
        ),
        "report": report,
        "data": payload,
    })))
}

pub async fn save_skill(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SaveSkillRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let id = req.id.as_deref().unwrap_or("").trim();
    if !is_valid_skill_id(id) {
        return Err(ApiError::bad_request(
            "ID skill hanya boleh huruf, angka, '-', '_', '.' (maks 80 karakter).",
        ));
    }
    let content = req.content.as_deref().unwrap_or("").trim();
    if content.is_empty() {
        return Err(ApiError::bad_request("Isi SKILL.md tidak boleh kosong."));
    }
    let formatted = format!("{content}\n");
    let dst_dir = opencode_skills_dir(&state.paths).join(id);
    let md_path = dst_dir.join("SKILL.md");
    let origin_file = dst_dir.join(".skill-origin.json");
    let also_agy = req.also_save_to_agy;
    let agy_md_path = state.paths.home.join(".agents/skills").join(id).join("SKILL.md");
    let ts = now_unix_secs();

    tokio::task::spawn_blocking(move || -> std::io::Result<()> {
        atomic_write_sync(&md_path, &formatted, 0o644)?;
        if !origin_file.exists() {
            let meta = SkillOriginMeta {
                source: "custom".to_owned(),
                plugin: None,
                origin_path: None,
                synced_at: ts,
            };
            if let Ok(s) = serde_json::to_string_pretty(&meta) {
                atomic_write_sync(&origin_file, &s, 0o644)?;
            }
        }
        if also_agy {
            atomic_write_sync(&agy_md_path, &formatted, 0o644)?;
        }
        Ok(())
    })
    .await
    .map_err(|e| ApiError::internal(e.to_string()))?
    .map_err(|e| ApiError::internal(format!("Gagal menyimpan SKILL.md: {e}")))?;

    reload_opencode_service(&state.paths, false).await;
    let payload = build_skills_payload(&state.paths)
        .await
        .map_err(|e| ApiError::internal(e.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "message": if also_agy {
            format!("Skill '{id}' disimpan ke OpenCode dan disalin juga ke AGY (~/.agents/skills).")
        } else {
            format!("Skill '{id}' berhasil disimpan ke OpenCode.")
        },
        "data": payload,
    })))
}

pub async fn set_skill_permission(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SkillPermissionRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let ids = req.ids.unwrap_or_default();
    if ids.is_empty() {
        return Err(ApiError::bad_request("Pilih minimal 1 skill."));
    }
    let effect = req.effect.as_deref().unwrap_or("").trim();
    if !matches!(effect, "allow" | "ask" | "deny" | "default") {
        return Err(ApiError::bad_request(
            "Effect harus salah satu dari: allow, ask, deny, default.",
        ));
    }
    for id in &ids {
        if id != "*" && !is_valid_skill_id(id) {
            return Err(ApiError::bad_request(format!("ID skill tidak valid: {id}")));
        }
    }

    let mut cfg = read_opencode_cfg(&state.paths).await;
    let mut rules: Vec<Value> = cfg
        .get("permissions")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let id_set: std::collections::BTreeSet<&str> = ids.iter().map(String::as_str).collect();
    rules.retain(|rule| {
        let action = rule.get("action").and_then(Value::as_str).unwrap_or("");
        let res = rule.get("resource").and_then(Value::as_str).unwrap_or("");
        !(action == "skill" && id_set.contains(res))
    });

    if effect != "default" {
        for id in &ids {
            rules.push(json!({
                "action": "skill",
                "resource": id,
                "effect": effect,
            }));
        }
    }

    if let Some(root) = cfg.as_object_mut() {
        if rules.is_empty() {
            root.remove("permissions");
        } else {
            root.insert("permissions".to_owned(), Value::Array(rules));
        }
    }

    write_opencode_cfg(&state.paths, cfg)
        .await
        .map_err(|e| ApiError::internal(format!("Gagal menyimpan permission skill: {e}")))?;
    reload_opencode_service(&state.paths, false).await;

    let payload = build_skills_payload(&state.paths)
        .await
        .map_err(|e| ApiError::internal(e.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "message": format!("Izin {} skill diperbarui ke '{}'.", ids.len(), effect),
        "data": payload,
    })))
}

pub async fn delete_skill(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<DeleteSkillRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let id = req.id.as_deref().unwrap_or("").trim();
    if !is_valid_skill_id(id) {
        return Err(ApiError::bad_request("ID skill tidak valid."));
    }
    let skill_dir = opencode_skills_dir(&state.paths).join(id);
    let in_agents = state
        .paths
        .home
        .join(".agents/skills")
        .join(id)
        .join("SKILL.md")
        .is_file();

    if skill_dir.exists() {
        let dir_clone = skill_dir.clone();
        tokio::task::spawn_blocking(move || fs::remove_dir_all(&dir_clone))
            .await
            .map_err(|e| ApiError::internal(e.to_string()))?
            .map_err(|e| ApiError::internal(format!("Gagal menghapus direktori skill: {e}")))?;
    }

    if in_agents && req.deny_if_in_agents {
        let mut cfg = read_opencode_cfg(&state.paths).await;
        let mut rules: Vec<Value> = cfg
            .get("permissions")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        rules.retain(|r| {
            !(r.get("action").and_then(Value::as_str) == Some("skill")
                && r.get("resource").and_then(Value::as_str) == Some(id))
        });
        rules.push(json!({
            "action": "skill",
            "resource": id,
            "effect": "deny",
        }));
        if let Some(root) = cfg.as_object_mut() {
            root.insert("permissions".to_owned(), Value::Array(rules));
        }
        write_opencode_cfg(&state.paths, cfg)
            .await
            .map_err(|e| ApiError::internal(e.to_string()))?;
    }

    reload_opencode_service(&state.paths, false).await;
    let payload = build_skills_payload(&state.paths)
        .await
        .map_err(|e| ApiError::internal(e.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "message": if in_agents && req.deny_if_in_agents {
            format!("Salinan OpenCode '{id}' dihapus dan diblokir (deny) di OpenCode tanpa menyentuh file asli AGY.")
        } else {
            format!("Skill '{id}' dihapus dari OpenCode.")
        },
        "data": payload,
    })))
}

pub async fn manage_deskdive_memory(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<DeskDiveMemoryRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let action = req.action.as_deref().unwrap_or("").trim();
    let msg: String;

    match action {
        "toggle" => {
            let enabled = req.enabled.unwrap_or(true);
            let txt = tokio::fs::read_to_string(&state.paths.deskdive_toml)
                .await
                .map_err(|_| ApiError::bad_request("deskdive.toml tidak ditemukan."))?;
            let updated = set_deskdive_memory_enabled_toml(&txt, enabled);
            let path = state.paths.deskdive_toml.clone();
            tokio::task::spawn_blocking(move || atomic_write_sync(&path, &updated, 0o600))
                .await
                .map_err(|e| ApiError::internal(e.to_string()))?
                .map_err(|e| ApiError::internal(e.to_string()))?;
            msg = format!(
                "Persistent memory DeskDive {}.",
                if enabled { "diaktifkan" } else { "dinonaktifkan" }
            );
        }
        "add" => {
            let entry = req.entry.as_deref().unwrap_or("").trim();
            if entry.is_empty() {
                return Err(ApiError::bad_request("Isi instruksi memori tidak boleh kosong."));
            }
            let (rc, _, err) = run_cmd(
                &state.paths,
                &state.paths.deskdive_bin,
                &["memory", "add", entry],
                None,
                10,
                None,
            )
            .await;
            if rc != 0 {
                return Err(ApiError::internal(format!("Gagal menambah memori DeskDive: {err}")));
            }
            msg = "Instruksi baru ditambahkan ke memori profil DeskDive.".to_owned();
        }
        "export_skill" => {
            let sid = req.skill_id.as_deref().unwrap_or("").trim();
            if !is_valid_skill_id(sid) {
                return Err(ApiError::bad_request("ID skill tidak valid."));
            }
            let md_path = opencode_skills_dir(&state.paths).join(sid).join("SKILL.md");
            let raw = tokio::fs::read_to_string(&md_path)
                .await
                .map_err(|_| ApiError::bad_request("SKILL.md tidak ditemukan."))?;
            let (name, desc) = parse_skill_frontmatter(&raw, sid);
            let summary: String = format!("[Skill {name}] {desc}").chars().take(360).collect();

            if let Ok(txt) = tokio::fs::read_to_string(&state.paths.deskdive_toml).await
                && !parse_deskdive_memory_enabled(&txt)
            {
                let updated = set_deskdive_memory_enabled_toml(&txt, true);
                let path = state.paths.deskdive_toml.clone();
                let _ = tokio::task::spawn_blocking(move || atomic_write_sync(&path, &updated, 0o600)).await;
            }

            let (rc, _, err) = run_cmd(
                &state.paths,
                &state.paths.deskdive_bin,
                &["memory", "add", &summary],
                None,
                10,
                None,
            )
            .await;
            if rc != 0 {
                return Err(ApiError::internal(format!(
                    "Gagal menyalin intisari skill ke DeskDive: {err}"
                )));
            }
            msg = format!("Intisari skill '{name}' ditambahkan ke memori aktif DeskDive.");
        }
        "forget" => {
            let idx = req
                .index
                .ok_or_else(|| ApiError::bad_request("Index memori wajib diisi."))?;
            let idx_str = idx.to_string();
            let (rc, _, err) = run_cmd(
                &state.paths,
                &state.paths.deskdive_bin,
                &["memory", "forget", &idx_str],
                None,
                10,
                None,
            )
            .await;
            if rc != 0 {
                return Err(ApiError::internal(format!("Gagal menghapus memori DeskDive: {err}")));
            }
            msg = format!("Entri memori DeskDive #{idx} dihapus.");
        }
        _ => return Err(ApiError::bad_request("Aksi memori DeskDive tidak dikenal.")),
    }

    let dd_mem = read_deskdive_memory_state(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": msg,
        "deskdiveMemory": dd_mem,
    })))
}

#[derive(Debug, PartialEq, Eq)]
pub enum GitHubSkillTarget {
    GitHubArchive {
        owner: String,
        repo: String,
        git_ref: Option<String>,
        subpath: Option<String>,
        direct_raw_hint: Option<String>,
    },
    DirectRawUrl {
        url: String,
        suggested_id: String,
    },
}

fn sanitize_skill_slug(raw: &str) -> String {
    let trimmed = raw
        .trim()
        .trim_end_matches(".git")
        .trim_end_matches(".md")
        .trim_matches('/');
    let mut out = String::with_capacity(trimmed.len());
    for ch in trimmed.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.' {
            out.push(ch.to_ascii_lowercase());
        } else if ch == ' ' || ch == '/' {
            out.push('-');
        }
    }
    let cleaned = out.trim_matches('-').trim_matches('.').to_owned();
    if is_valid_skill_id(&cleaned) {
        cleaned
    } else {
        "imported-skill".to_owned()
    }
}

fn reject_private_host(host: &str) -> Result<(), ApiError> {
    let h = host.split(':').next().unwrap_or("").to_ascii_lowercase();
    if h.is_empty()
        || h == "localhost"
        || h == "127.0.0.1"
        || h == "0.0.0.0"
        || h == "[::1]"
        || h.ends_with(".local")
        || h.starts_with("10.")
        || h.starts_with("192.168.")
        || h.starts_with("169.254.")
        || (h.starts_with("172.")
            && h.split('.')
                .nth(1)
                .and_then(|o| o.parse::<u8>().ok())
                .is_some_and(|n| (16..=31).contains(&n)))
    {
        return Err(ApiError::bad_request(
            "URL lokal/privat tidak diizinkan untuk cURL skill.",
        ));
    }
    Ok(())
}

pub fn parse_github_skill_target(input: &str) -> Result<GitHubSkillTarget, ApiError> {
    let trimmed = input.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(ApiError::bad_request("Masukkan URL repo GitHub atau link SKILL.md."));
    }

    // Support shorthand `owner/repo`
    if !trimmed.contains("://") && !trimmed.starts_with('/') {
        let parts: Vec<&str> = trimmed.split('/').filter(|s| !s.is_empty()).collect();
        if parts.len() == 2
            && parts
                .iter()
                .all(|p| p.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.'))
        {
            let owner = parts[0].to_owned();
            let repo = parts[1].trim_end_matches(".git").to_owned();
            return Ok(GitHubSkillTarget::GitHubArchive {
                direct_raw_hint: Some(format!(
                    "https://raw.githubusercontent.com/{owner}/{repo}/HEAD/SKILL.md"
                )),
                owner,
                repo,
                git_ref: None,
                subpath: None,
            });
        }
    }

    let rest = trimmed.strip_prefix("https://").ok_or_else(|| {
        ApiError::bad_request("Gunakan URL https:// (contoh: https://github.com/owner/repo) atau format owner/repo.")
    })?;
    let (host, path_part) = rest.split_once('/').unwrap_or((rest, ""));
    reject_private_host(host)?;
    let clean_path = path_part.split('?').next().unwrap_or("").split('#').next().unwrap_or("");
    let segs: Vec<&str> = clean_path.split('/').filter(|s| !s.is_empty()).collect();

    if host.eq_ignore_ascii_case("github.com") || host.eq_ignore_ascii_case("www.github.com") {
        if segs.len() < 2 {
            return Err(ApiError::bad_request(
                "URL GitHub harus menyertakan owner dan nama repositori.",
            ));
        }
        let owner = segs[0].to_owned();
        let repo = segs[1].trim_end_matches(".git").to_owned();

        if segs.len() == 2 {
            return Ok(GitHubSkillTarget::GitHubArchive {
                direct_raw_hint: Some(format!(
                    "https://raw.githubusercontent.com/{owner}/{repo}/HEAD/SKILL.md"
                )),
                owner,
                repo,
                git_ref: None,
                subpath: None,
            });
        }

        if segs.len() >= 4 && (segs[2] == "tree" || segs[2] == "blob") {
            let kind = segs[2];
            let git_ref = segs[3].to_owned();
            let tail = segs[4..].join("/");
            if kind == "blob" {
                let raw_url = if tail.is_empty() {
                    format!("https://raw.githubusercontent.com/{owner}/{repo}/{git_ref}/SKILL.md")
                } else {
                    format!("https://raw.githubusercontent.com/{owner}/{repo}/{git_ref}/{tail}")
                };
                let parent_subpath = if tail.ends_with("/SKILL.md") {
                    Some(tail.trim_end_matches("/SKILL.md").to_owned())
                } else if tail.eq_ignore_ascii_case("SKILL.md") {
                    Some(String::new())
                } else {
                    None
                };
                if let Some(sub) = parent_subpath {
                    return Ok(GitHubSkillTarget::GitHubArchive {
                        owner,
                        repo,
                        git_ref: Some(git_ref),
                        subpath: if sub.is_empty() { None } else { Some(sub) },
                        direct_raw_hint: Some(raw_url),
                    });
                }
                let fallback_slug = segs
                    .iter()
                    .rev()
                    .find(|s| !s.eq_ignore_ascii_case("SKILL.md"))
                    .copied()
                    .unwrap_or(&repo);
                return Ok(GitHubSkillTarget::DirectRawUrl {
                    url: raw_url,
                    suggested_id: sanitize_skill_slug(fallback_slug),
                });
            }

            let raw_hint = if tail.is_empty() {
                format!("https://raw.githubusercontent.com/{owner}/{repo}/{git_ref}/SKILL.md")
            } else {
                format!("https://raw.githubusercontent.com/{owner}/{repo}/{git_ref}/{tail}/SKILL.md")
            };
            return Ok(GitHubSkillTarget::GitHubArchive {
                owner,
                repo,
                git_ref: Some(git_ref),
                subpath: if tail.is_empty() { None } else { Some(tail) },
                direct_raw_hint: Some(raw_hint),
            });
        }
    }

    if host.eq_ignore_ascii_case("raw.githubusercontent.com") && segs.len() >= 4 {
        let repo = segs[1];
        let parent = if segs.len() >= 5 {
            segs[segs.len() - 2]
        } else {
            repo
        };
        let slug = if parent == "main" || parent == "master" || parent == "HEAD" || parent == "heads" {
            sanitize_skill_slug(repo)
        } else {
            sanitize_skill_slug(parent)
        };
        return Ok(GitHubSkillTarget::DirectRawUrl {
            url: format!("https://{host}/{clean_path}"),
            suggested_id: slug,
        });
    }

    let last_non_md = segs
        .iter()
        .rev()
        .find(|s| !s.eq_ignore_ascii_case("SKILL.md"))
        .copied()
        .unwrap_or("imported-skill");
    let final_url = if clean_path.ends_with(".md") {
        format!("https://{host}/{clean_path}")
    } else if clean_path.is_empty() {
        format!("https://{host}/SKILL.md")
    } else {
        format!("https://{host}/{clean_path}/SKILL.md")
    };
    Ok(GitHubSkillTarget::DirectRawUrl {
        url: final_url,
        suggested_id: sanitize_skill_slug(last_non_md),
    })
}

fn discover_skill_dirs_in_tree(base: &Path, fallback_slug: &str) -> Vec<(String, PathBuf)> {
    let mut found = Vec::new();
    if base.join("SKILL.md").is_file() {
        let md = fs::read_to_string(base.join("SKILL.md")).unwrap_or_default();
        let (fm_name, _) = parse_skill_frontmatter(&md, fallback_slug);
        let slug = sanitize_skill_slug(&fm_name);
        found.push((slug, base.to_path_buf()));
        return found;
    }

    // Check `skills/*` and immediate children `*`, plus `*/skills/*`
    let search_roots = [base.join("skills"), base.to_path_buf()];
    let mut seen = std::collections::BTreeSet::new();

    for sroot in search_roots {
        let Ok(rd) = fs::read_dir(&sroot) else { continue };
        let mut entries: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
        entries.sort();
        for p in entries {
            if !p.is_dir() {
                continue;
            }
            if p.join("SKILL.md").is_file() {
                let folder = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(fallback_slug);
                let slug = sanitize_skill_slug(folder);
                if seen.insert(slug.clone()) {
                    found.push((slug, p));
                }
            } else {
                let nested_skills = p.join("skills");
                if nested_skills.is_dir()
                    && let Ok(nrd) = fs::read_dir(&nested_skills)
                {
                    let mut nentries: Vec<PathBuf> = nrd.flatten().map(|e| e.path()).collect();
                    nentries.sort();
                    for np in nentries {
                        if np.is_dir() && np.join("SKILL.md").is_file() {
                            let folder = np
                                .file_name()
                                .and_then(|n| n.to_str())
                                .unwrap_or(fallback_slug);
                            let slug = sanitize_skill_slug(folder);
                            if seen.insert(slug.clone()) {
                                found.push((slug, np));
                            }
                        }
                    }
                }
            }
        }
    }
    found
}

pub async fn import_skill_from_url(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ImportSkillUrlRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let raw_input = req.url.as_deref().unwrap_or("").trim();
    let target = parse_github_skill_target(raw_input)?;
    let override_id = req
        .skill_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(sanitize_skill_slug);

    match target {
        GitHubSkillTarget::DirectRawUrl { url, suggested_id } => {
            let resp = state
                .http
                .get(&url)
                .header("User-Agent", "AI-API-Manager/0.3-rs")
                .send()
                .await
                .map_err(|e| ApiError::bad_request(format!("Gagal cURL URL: {e}")))?;
            if !resp.status().is_success() {
                return Err(ApiError::bad_request(format!(
                    "Server mengembalikan HTTP {} saat mengambil {url}",
                    resp.status().as_u16()
                )));
            }
            let bytes = resp
                .bytes()
                .await
                .map_err(|e| ApiError::internal(format!("Gagal membaca body: {e}")))?;
            if bytes.len() > 2 * 1024 * 1024 {
                return Err(ApiError::bad_request("Ukuran SKILL.md melebihi batas 2 MiB."));
            }
            let content = String::from_utf8_lossy(&bytes).trim().to_owned();
            if content.is_empty() {
                return Err(ApiError::bad_request("Berkas SKILL.md dari URL tersebut kosong."));
            }
            let (fm_name, _) = parse_skill_frontmatter(&content, &suggested_id);
            let final_id = override_id.unwrap_or_else(|| sanitize_skill_slug(&fm_name));
            let curl_cmd = format!("curl -fsSL {}", crate::shell_single_quote(&url));

            if req.preview_only {
                return Ok(Json(json!({
                    "ok": true,
                    "previewOnly": true,
                    "suggestedId": final_id,
                    "resolvedUrl": url,
                    "curlCommand": curl_cmd,
                    "content": content,
                    "message": format!("Berhasil cURL SKILL.md untuk '{final_id}'."),
                })));
            }

            let dst_dir = opencode_skills_dir(&state.paths).join(&final_id);
            if dst_dir.join("SKILL.md").exists() && !req.overwrite {
                return Err(ApiError::bad_request(format!(
                    "Skill '{final_id}' sudah ada. Aktifkan opsi timpa untuk memperbaruinya."
                )));
            }
            let formatted = format!("{content}\n");
            let also_agy = req.also_save_to_agy;
            let agy_dir = state.paths.home.join(".agents/skills").join(&final_id);
            let ts = now_unix_secs();
            let origin_url = url.clone();

            tokio::task::spawn_blocking(move || -> std::io::Result<()> {
                atomic_write_sync(&dst_dir.join("SKILL.md"), &formatted, 0o644)?;
                let meta = SkillOriginMeta {
                    source: "github_import".to_owned(),
                    plugin: None,
                    origin_path: Some(origin_url),
                    synced_at: ts,
                };
                if let Ok(s) = serde_json::to_string_pretty(&meta) {
                    atomic_write_sync(&dst_dir.join(".skill-origin.json"), &s, 0o644)?;
                }
                if also_agy {
                    atomic_write_sync(&agy_dir.join("SKILL.md"), &formatted, 0o644)?;
                }
                Ok(())
            })
            .await
            .map_err(|e| ApiError::internal(e.to_string()))?
            .map_err(|e| ApiError::internal(format!("Gagal menulis SKILL.md: {e}")))?;

            reload_opencode_service(&state.paths, false).await;
            let payload = build_skills_payload(&state.paths)
                .await
                .map_err(|e| ApiError::internal(e.to_string()))?;

            Ok(Json(json!({
                "ok": true,
                "imported": [final_id],
                "curlCommand": curl_cmd,
                "message": format!("Skill '{final_id}' berhasil di-cURL dan dipasang."),
                "data": payload,
            })))
        }

        GitHubSkillTarget::GitHubArchive {
            owner,
            repo,
            git_ref,
            subpath,
            direct_raw_hint,
        } => {
            // Fast path for preview_only if direct raw SKILL.md exists
            if req.preview_only
                && let Some(ref raw_url) = direct_raw_hint
                && let Ok(resp) = state
                    .http
                    .get(raw_url)
                    .header("User-Agent", "AI-API-Manager/0.3-rs")
                    .send()
                    .await
                && resp.status().is_success()
                && let Ok(bytes) = resp.bytes().await
                && bytes.len() <= 2 * 1024 * 1024
            {
                let content = String::from_utf8_lossy(&bytes).trim().to_owned();
                if !content.is_empty() {
                    let fallback = subpath
                        .as_deref()
                        .and_then(|s| s.rsplit('/').next())
                        .unwrap_or(&repo);
                    let (fm_name, _) = parse_skill_frontmatter(&content, fallback);
                    let final_id = override_id.unwrap_or_else(|| sanitize_skill_slug(&fm_name));
                    let curl_cmd = format!("curl -fsSL {}", crate::shell_single_quote(raw_url));
                    return Ok(Json(json!({
                        "ok": true,
                        "previewOnly": true,
                        "suggestedId": final_id,
                        "resolvedUrl": raw_url,
                        "curlCommand": curl_cmd,
                        "content": content,
                        "message": format!("Berhasil cURL SKILL.md dari {owner}/{repo}."),
                    })));
                }
            }

            let ref_seg = git_ref.as_deref().unwrap_or("HEAD");
            let archive_url = format!("https://github.com/{owner}/{repo}/archive/{ref_seg}.tar.gz");
            let curl_cmd = format!(
                "curl -fsSL {} | tar -xz",
                crate::shell_single_quote(&archive_url)
            );

            let resp = state
                .http
                .get(&archive_url)
                .header("User-Agent", "AI-API-Manager/0.3-rs")
                .send()
                .await
                .map_err(|e| ApiError::bad_request(format!("Gagal mengunduh repo GitHub: {e}")))?;
            if !resp.status().is_success() {
                return Err(ApiError::bad_request(format!(
                    "GitHub mengembalikan HTTP {} untuk repo {owner}/{repo} (ref: {ref_seg}). Pastikan repo bersifat publik dan branch/path benar.",
                    resp.status().as_u16()
                )));
            }
            let archive_bytes = resp
                .bytes()
                .await
                .map_err(|e| ApiError::internal(format!("Gagal mengunduh arsip repo: {e}")))?;
            if archive_bytes.len() > 64 * 1024 * 1024 {
                return Err(ApiError::bad_request(
                    "Ukuran arsip repo melebihi batas aman 64 MiB. Gunakan link subfolder spesifik atau raw SKILL.md.",
                ));
            }

            let stage_dir = std::env::temp_dir().join(format!(
                "ai-skill-import-{}-{}",
                std::process::id(),
                now_unix_secs()
            ));
            fs::create_dir_all(&stage_dir)
                .map_err(|e| ApiError::internal(format!("Gagal membuat folder staging: {e}")))?;
            let tar_file = stage_dir.join("repo.tar.gz");
            let extract_dir = stage_dir.join("extracted");
            let _ = fs::create_dir_all(&extract_dir);

            let write_tar = fs::write(&tar_file, &archive_bytes);
            if let Err(e) = write_tar {
                let _ = fs::remove_dir_all(&stage_dir);
                return Err(ApiError::internal(format!("Gagal menyimpan arsip sementara: {e}")));
            }

            let tar_str = tar_file.display().to_string();
            let ext_str = extract_dir.display().to_string();
            let (rc, _, err_tar) = run_cmd(
                &state.paths,
                Path::new("tar"),
                &["-xzf", &tar_str, "-C", &ext_str],
                None,
                25,
                None,
            )
            .await;
            if rc != 0 {
                let _ = fs::remove_dir_all(&stage_dir);
                return Err(ApiError::internal(format!("Gagal mengekstrak tar.gz: {err_tar}")));
            }

            let preview_only = req.preview_only;
            let overwrite = req.overwrite;
            let also_agy = req.also_save_to_agy;
            let oc_skills_root = opencode_skills_dir(&state.paths);
            let agy_skills_root = state.paths.home.join(".agents/skills");
            let repo_clone = repo.clone();
            let origin_label = format!("https://github.com/{owner}/{repo}");
            let ts = now_unix_secs();

            let import_res = tokio::task::spawn_blocking(move || -> Result<Value, String> {
                let cleanup = || {
                    let _ = fs::remove_dir_all(&stage_dir);
                };
                let mut top_dirs: Vec<PathBuf> = fs::read_dir(&extract_dir)
                    .map_err(|e| e.to_string())?
                    .flatten()
                    .map(|e| e.path())
                    .filter(|p| p.is_dir())
                    .collect();
                top_dirs.sort();
                let Some(repo_root) = top_dirs.into_iter().next() else {
                    cleanup();
                    return Err("Arsip GitHub kosong.".to_owned());
                };

                let search_base = if let Some(ref sub) = subpath {
                    let clean_sub = sub.trim_matches('/');
                    if clean_sub.contains("..") {
                        cleanup();
                        return Err("Subpath tidak valid.".to_owned());
                    }
                    let candidate = repo_root.join(clean_sub);
                    if !candidate.exists() {
                        cleanup();
                        return Err(format!("Path '{clean_sub}' tidak ditemukan di dalam repo."));
                    }
                    candidate
                } else {
                    repo_root
                };

                let fallback_slug = subpath
                    .as_deref()
                    .and_then(|s| s.rsplit('/').next())
                    .unwrap_or(&repo_clone);
                let discovered = discover_skill_dirs_in_tree(&search_base, fallback_slug);
                if discovered.is_empty() {
                    cleanup();
                    return Err("Tidak ditemukan berkas SKILL.md di repo/path GitHub tersebut.".to_owned());
                }

                if preview_only {
                    let (first_id, first_dir) = &discovered[0];
                    let content = fs::read_to_string(first_dir.join("SKILL.md"))
                        .map_err(|e| e.to_string())?;
                    let final_id = override_id.unwrap_or_else(|| first_id.clone());
                    let total_found = discovered.len();
                    cleanup();
                    return Ok(json!({
                        "previewOnly": true,
                        "suggestedId": final_id,
                        "totalFoundInRepo": total_found,
                        "content": content.trim(),
                    }));
                }

                fs::create_dir_all(&oc_skills_root).map_err(|e| e.to_string())?;
                let single = discovered.len() == 1;
                let mut imported_ids = Vec::new();
                let mut skipped_ids = Vec::new();

                for (slug, src_skill_dir) in discovered {
                    let final_id = if single {
                        override_id.clone().unwrap_or(slug)
                    } else {
                        slug
                    };
                    let dst_dir = oc_skills_root.join(&final_id);
                    if dst_dir.join("SKILL.md").exists() && !overwrite {
                        skipped_ids.push(final_id);
                        continue;
                    }
                    copy_skill_tree_smart(&src_skill_dir, &dst_dir).map_err(|e| e.to_string())?;
                    let meta = SkillOriginMeta {
                        source: "github_import".to_owned(),
                        plugin: None,
                        origin_path: Some(origin_label.clone()),
                        synced_at: ts,
                    };
                    if let Ok(s) = serde_json::to_string_pretty(&meta) {
                        let _ = atomic_write_sync(&dst_dir.join(".skill-origin.json"), &s, 0o644);
                    }
                    if also_agy {
                        let agy_dst = agy_skills_root.join(&final_id);
                        let _ = copy_skill_tree_smart(&src_skill_dir, &agy_dst);
                    }
                    imported_ids.push(final_id);
                }

                cleanup();
                Ok(json!({
                    "previewOnly": false,
                    "imported": imported_ids,
                    "skipped": skipped_ids,
                }))
            })
            .await
            .map_err(|e| ApiError::internal(e.to_string()))?
            .map_err(ApiError::bad_request)?;

            if import_res.get("previewOnly").and_then(Value::as_bool) == Some(true) {
                let sid = import_res
                    .get("suggestedId")
                    .and_then(Value::as_str)
                    .unwrap_or("imported-skill");
                let total_found = import_res
                    .get("totalFoundInRepo")
                    .and_then(Value::as_u64)
                    .unwrap_or(1);
                return Ok(Json(json!({
                    "ok": true,
                    "previewOnly": true,
                    "suggestedId": sid,
                    "totalFoundInRepo": total_found,
                    "resolvedUrl": archive_url,
                    "curlCommand": curl_cmd,
                    "content": import_res.get("content").and_then(Value::as_str).unwrap_or(""),
                    "message": if total_found > 1 {
                        format!("Ditemukan {total_found} skill di repo {owner}/{repo}; menampilkan pratinjau '{sid}'. Gunakan Impor Langsung untuk memasang semuanya sekaligus.")
                    } else {
                        format!("Berhasil memuat pratinjau SKILL.md '{sid}' dari {owner}/{repo}.")
                    }
                })));
            }

            reload_opencode_service(&state.paths, false).await;
            let payload = build_skills_payload(&state.paths)
                .await
                .map_err(|e| ApiError::internal(e.to_string()))?;

            let imported_arr = import_res
                .get("imported")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let skipped_arr = import_res
                .get("skipped")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();

            Ok(Json(json!({
                "ok": true,
                "imported": imported_arr,
                "skipped": skipped_arr,
                "curlCommand": curl_cmd,
                "message": format!(
                    "Berhasil mengimpor {} skill dari GitHub {owner}/{repo}{}.",
                    imported_arr.len(),
                    if skipped_arr.is_empty() {
                        String::new()
                    } else {
                        format!(" ({} dilewati karena sudah ada)", skipped_arr.len())
                    }
                ),
                "data": payload,
            })))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_single_and_multiline_yaml_frontmatter() {
        let md = "---\nname: rust-skills\ndescription: >\n  Rust rules for writing,\n  reviewing, and refactoring.\n---\n# Body\n";
        let (n, d) = parse_skill_frontmatter(md, "fallback");
        assert_eq!(n, "rust-skills");
        assert_eq!(d, "Rust rules for writing, reviewing, and refactoring.");
    }

    #[test]
    fn updates_deskdive_memory_enabled_flag() {
        let src = "[ui]\nlocale = \"en\"\n\n[memory]\nenabled = false\nprofile = \"default\"\n";
        let enabled = set_deskdive_memory_enabled_toml(src, true);
        assert!(parse_deskdive_memory_enabled(&enabled));
        let disabled = set_deskdive_memory_enabled_toml(&enabled, false);
        assert!(!parse_deskdive_memory_enabled(&disabled));
    }

    #[test]
    fn parses_github_repo_tree_blob_and_raw_urls() {
        assert_eq!(
            parse_github_skill_target("lymvista/DeskDive").ok(),
            Some(GitHubSkillTarget::GitHubArchive {
                owner: "lymvista".to_owned(),
                repo: "DeskDive".to_owned(),
                git_ref: None,
                subpath: None,
                direct_raw_hint: Some(
                    "https://raw.githubusercontent.com/lymvista/DeskDive/HEAD/SKILL.md".to_owned()
                ),
            })
        );
        assert_eq!(
            parse_github_skill_target(
                "https://github.com/lymvista/DeskDive/tree/main/skills/deskdive"
            )
            .ok(),
            Some(GitHubSkillTarget::GitHubArchive {
                owner: "lymvista".to_owned(),
                repo: "DeskDive".to_owned(),
                git_ref: Some("main".to_owned()),
                subpath: Some("skills/deskdive".to_owned()),
                direct_raw_hint: Some(
                    "https://raw.githubusercontent.com/lymvista/DeskDive/main/skills/deskdive/SKILL.md"
                        .to_owned()
                ),
            })
        );
        assert!(parse_github_skill_target("http://127.0.0.1:8000/SKILL.md").is_err());
    }
}
