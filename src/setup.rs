//! Device bootstrap, Git clone preparation, and sanitized portable blueprint export/import.
//!
//! Ensures zero raw secrets are ever exported into Git or portable JSON blueprints,
//! while normalizing user `$HOME` paths so configurations work across different Linux usernames.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, header};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::failover::{
    default_rotator_config, ensure_rotator_plugin_in_opencode, is_rotator_plugin_registered,
    key_rotator_path, read_rotator_config, sanitize_rotator_config,
};
use crate::skills::{self, SkillOriginMeta, is_valid_skill_id, opencode_skills_dir};
use crate::{
    ApiError, AppPaths, AppState, DEFAULT_PORT, atomic_write_sync, check_csrf, check_local_origin,
    ensure_opencode_env_loader, env_var_name_for_alias, find_bin, read_env_map, read_opencode_cfg,
    reload_opencode_service, run_cmd, write_opencode_cfg,
};

const MAX_BLUEPRINT_SKILL_BYTES: usize = 64 * 1024;
const MAX_BLUEPRINT_TOTAL_SKILLS: usize = 60;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupCheckItem {
    pub id: String,
    pub group: String,
    pub label: String,
    pub detail: String,
    pub ok: bool,
    pub action: Option<String>,
    pub action_label: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRepoStatus {
    pub repo_dir: String,
    pub initialized: bool,
    pub branch: String,
    pub remote_url: String,
    pub head_commit: String,
    pub dirty_count: usize,
    pub secret_guard_ok: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupActionRequest {
    pub action: Option<String>,
    pub target: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRemoteRequest {
    pub remote_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlueprintSkillEntry {
    pub id: String,
    pub content: String,
    #[serde(default)]
    pub origin_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableBlueprint {
    pub schema_version: u32,
    pub exported_at: u64,
    #[serde(default)]
    pub required_key_aliases: Vec<String>,
    #[serde(default)]
    pub opencode_config: Value,
    #[serde(default)]
    pub deskdive_toml: String,
    #[serde(default)]
    pub key_rotator_config: Value,
    #[serde(default)]
    pub custom_skills: Vec<BlueprintSkillEntry>,
}

fn repo_root_dir(paths: &AppPaths) -> PathBuf {
    paths.home.join("WebProject/AI-HUB")
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn is_valid_git_remote_url(raw: &str) -> bool {
    let s = raw.trim();
    if s.is_empty() || s.len() > 260 {
        return false;
    }
    if s.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    let valid_scheme = s.starts_with("https://")
        || s.starts_with("ssh://")
        || (s.starts_with("git@") && s.contains(':'));
    if !valid_scheme {
        return false;
    }
    !s.contains(';') && !s.contains('|') && !s.contains('&') && !s.contains('`') && !s.contains('$')
}

/// Replaces occurrences of the current user's `$HOME` prefix with `$HOME` for portable export,
/// and scrubs any accidental raw `apiKey` / `api_key` / `token` values in `opencode.json`.
pub fn sanitize_opencode_for_blueprint(
    cfg: &Value,
    home_str: &str,
) -> (Value, BTreeSet<String>) {
    let mut required_aliases = BTreeSet::new();
    let mut cloned = cfg.clone();

    let prov_key = if cloned.get("provider").is_some() {
        "provider"
    } else {
        "providers"
    };
    if let Some(providers) = cloned.get_mut(prov_key).and_then(Value::as_object_mut)
    {
        for (alias, pval) in providers.iter_mut() {
            required_aliases.insert(alias.clone());
            let env_var = env_var_name_for_alias(alias);
            if let Some(pobj) = pval.as_object_mut() {
                pobj.insert("env".to_owned(), json!([env_var]));
                for key_field in ["options", "settings"] {
                    if let Some(opts) = pobj.get_mut(key_field).and_then(Value::as_object_mut) {
                        if opts.contains_key("apiKey") {
                            opts.insert(
                                "apiKey".to_owned(),
                                Value::String(format!("{{env:{env_var}}}")),
                            );
                        }
                        opts.remove("api_key");
                        opts.remove("secret");
                        opts.remove("token");
                    }
                }
            }
        }
    }

    normalize_home_in_value(&mut cloned, home_str, "$HOME");
    (cloned, required_aliases)
}

fn normalize_home_in_value(val: &mut Value, from_prefix: &str, to_prefix: &str) {
    if from_prefix.is_empty() {
        return;
    }
    match val {
        Value::String(s) => {
            if s == from_prefix {
                *s = to_prefix.to_owned();
            } else if let Some(rest) = s.strip_prefix(&format!("{from_prefix}/")) {
                *s = format!("{to_prefix}/{rest}");
            }
        }
        Value::Array(arr) => {
            for item in arr {
                normalize_home_in_value(item, from_prefix, to_prefix);
            }
        }
        Value::Object(map) => {
            for (_, v) in map.iter_mut() {
                normalize_home_in_value(v, from_prefix, to_prefix);
            }
        }
        _ => {}
    }
}

/// Strips any accidental inline secret assignments from `deskdive.toml` while preserving
/// provider definitions (`credential_name`), routing roles, control mode, and memory.
pub fn sanitize_deskdive_toml(raw: &str, home_str: &str) -> (String, BTreeSet<String>) {
    let mut aliases = BTreeSet::new();
    let mut out = String::with_capacity(raw.len());
    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("credential_name")
            && let Some(eq) = rest.trim_start().strip_prefix('=')
        {
            let name = eq.trim().trim_matches('"').trim_matches('\'');
            if !name.is_empty() {
                aliases.insert(name.to_owned());
            }
        }
        let lower = trimmed.to_ascii_lowercase();
        let is_raw_secret = (lower.starts_with("api_key")
            && !lower.starts_with("api_key_env")
            && lower.contains('='))
            || (lower.starts_with("secret") && lower.contains('='))
            || (lower.starts_with("bearer_token") && lower.contains('='));
        if is_raw_secret {
            continue;
        }
        let cleaned = if !home_str.is_empty() && line.contains(home_str) {
            line.replace(home_str, "$HOME")
        } else {
            line.to_owned()
        };
        out.push_str(&cleaned);
        out.push('\n');
    }
    (out, aliases)
}

async fn inspect_git_repo(paths: &AppPaths, repo_dir: &Path) -> GitRepoStatus {
    let git_bin = find_bin("git", PathBuf::from("/usr/bin/git"));
    let git_dir = repo_dir.join(".git");
    let gitignore_txt = tokio::fs::read_to_string(repo_dir.join(".gitignore"))
        .await
        .unwrap_or_default();
    let secret_guard_ok = gitignore_txt.contains("csrf.token")
        && gitignore_txt.contains(".env")
        && gitignore_txt.contains("target");

    if !git_dir.exists() || !git_bin.is_file() {
        return GitRepoStatus {
            repo_dir: repo_dir.display().to_string(),
            initialized: false,
            branch: "main".to_owned(),
            remote_url: String::new(),
            head_commit: String::new(),
            dirty_count: 0,
            secret_guard_ok,
        };
    }

    let dir_str = repo_dir.to_string_lossy().into_owned();
    let args_branch = ["-C", dir_str.as_str(), "branch", "--show-current"];
    let args_remote = ["-C", dir_str.as_str(), "remote", "get-url", "origin"];
    let args_head = ["-C", dir_str.as_str(), "log", "-1", "--pretty=format:%h %s"];
    let args_status = ["-C", dir_str.as_str(), "status", "--porcelain"];
    let (
        (_, branch_out, _),
        (rc_rem, rem_out, _),
        (rc_head, head_out, _),
        (rc_st, st_out, _),
    ) = tokio::join!(
        run_cmd(paths, &git_bin, &args_branch, None, 5, None),
        run_cmd(paths, &git_bin, &args_remote, None, 5, None),
        run_cmd(paths, &git_bin, &args_head, None, 5, None),
        run_cmd(paths, &git_bin, &args_status, None, 5, None),
    );

    let branch = {
        let b = branch_out.trim();
        if b.is_empty() { "main".to_owned() } else { b.to_owned() }
    };
    let remote_url = if rc_rem == 0 {
        rem_out.trim().to_owned()
    } else {
        String::new()
    };
    let head_commit = if rc_head == 0 {
        head_out.trim().to_owned()
    } else {
        String::new()
    };
    let dirty_count = if rc_st == 0 {
        st_out.lines().filter(|l| !l.trim().is_empty()).count()
    } else {
        0
    };

    GitRepoStatus {
        repo_dir: dir_str,
        initialized: true,
        branch,
        remote_url,
        head_commit,
        dirty_count,
        secret_guard_ok,
    }
}

async fn first_line_version(paths: &AppPaths, bin: &Path, args: &[&str]) -> Option<String> {
    if !bin.is_file() {
        return None;
    }
    let (rc, out, err) = run_cmd(paths, bin, args, None, 5, None).await;
    let combined = if !out.trim().is_empty() { out } else { err };
    if rc == 0 || !combined.trim().is_empty() {
        combined
            .lines()
            .map(str::trim)
            .find(|l| !l.is_empty())
            .map(ToOwned::to_owned)
    } else {
        None
    }
}

async fn compute_missing_key_aliases(paths: &AppPaths) -> (Vec<String>, usize) {
    let env_map = read_env_map(paths).await;
    let stored_count = env_map.values().filter(|v| !v.trim().is_empty()).count();
    let oc_cfg = read_opencode_cfg(paths).await;
    let dd_toml = tokio::fs::read_to_string(&paths.deskdive_toml)
        .await
        .unwrap_or_default();

    let (_, mut needed) = sanitize_opencode_for_blueprint(&oc_cfg, "");
    let (_, dd_needed) = sanitize_deskdive_toml(&dd_toml, "");
    needed.extend(dd_needed);

    let missing: Vec<String> = needed
        .into_iter()
        .filter(|alias| {
            env_map
                .get(alias)
                .map(|v| v.trim().is_empty())
                .unwrap_or(true)
        })
        .collect();
    (missing, stored_count)
}

pub async fn build_setup_status_payload(paths: &AppPaths) -> Value {
    let repo_dir = repo_root_dir(paths);
    let port = std::env::var("AI_API_MANAGER_PORT")
        .ok()
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(DEFAULT_PORT);

    let git_bin = find_bin("git", PathBuf::from("/usr/bin/git"));
    let cargo_bin = find_bin("cargo", paths.home.join(".cargo/bin/cargo"));
    let node_bin = find_bin("node", PathBuf::from("/usr/bin/node"));
    let npm_bin = find_bin("npm", PathBuf::from("/usr/bin/npm"));
    let browse_bin = find_bin("browse", paths.home.join(".local/bin/browse"));
    let systemctl_bin = find_bin("systemctl", PathBuf::from("/usr/bin/systemctl"));

    let (
        git_repo,
        git_ver,
        cargo_ver,
        node_ver,
        npm_ver,
        oc_ver,
        dd_ver,
        browse_status_res,
        systemd_active_res,
        (missing_keys, stored_keys_count),
        oc_cfg,
    ) = tokio::join!(
        inspect_git_repo(paths, &repo_dir),
        first_line_version(paths, &git_bin, &["--version"]),
        first_line_version(paths, &cargo_bin, &["--version"]),
        first_line_version(paths, &node_bin, &["--version"]),
        first_line_version(paths, &npm_bin, &["--version"]),
        first_line_version(paths, &paths.opencode_bin, &["--version"]),
        first_line_version(paths, &paths.deskdive_bin, &["--version"]),
        async {
            if browse_bin.is_file() {
                run_cmd(paths, &browse_bin, &["status"], None, 5, None).await
            } else {
                (127, String::new(), String::new())
            }
        },
        async {
            if systemctl_bin.is_file() {
                run_cmd(
                    paths,
                    &systemctl_bin,
                    &["--user", "is-active", "ai-api-manager.service"],
                    None,
                    5,
                    None,
                )
                .await
            } else {
                (127, String::new(), String::new())
            }
        },
        compute_missing_key_aliases(paths),
        read_opencode_cfg(paths),
    );

    let x11_ok = std::env::var_os("DISPLAY").is_some() || Path::new("/tmp/.X11-unix/X0").exists();
    let browse_installed = browse_bin.is_file();
    let browse_connected = browse_status_res.0 == 0
        && browse_status_res
            .1
            .lines()
            .any(|l| l.to_ascii_lowercase().contains("extension:") && l.contains("connected"));
    let browse_ver_line = browse_status_res
        .1
        .lines()
        .find(|l| l.trim_start().starts_with("Version:"))
        .map(|l| l.trim_start_matches("Version:").trim().to_owned())
        .unwrap_or_else(|| "0.5.x".to_owned());

    let service_unit = paths.home.join(".config/systemd/user/ai-api-manager.service");
    let systemd_ok = service_unit.is_file() && systemd_active_res.1.trim() == "active";

    let launcher_names = [
        "ai-api-manager",
        "vibe",
        "vibe-terminal",
        "vibe-web",
        "deskdive-launch",
    ];
    let installed_launchers = launcher_names
        .iter()
        .filter(|n| paths.home.join(".local/bin").join(n).is_file())
        .count();
    let launchers_ok = installed_launchers == launcher_names.len();

    let desktop_names = [
        "ai-api-manager.desktop",
        "vibe-coding.desktop",
        "deskdive.desktop",
    ];
    let installed_desktops = desktop_names
        .iter()
        .filter(|n| paths.home.join(".local/share/applications").join(n).is_file())
        .count();
    let desktops_ok = installed_desktops == desktop_names.len();

    let skills_dir = opencode_skills_dir(paths);
    let skills_count = std::fs::read_dir(&skills_dir)
        .map(|rd| {
            rd.filter_map(Result::ok)
                .filter(|e| e.path().join("SKILL.md").is_file())
                .count()
        })
        .unwrap_or(0);

    let oc_provider_count = oc_cfg
        .get("provider")
        .or_else(|| oc_cfg.get("providers"))
        .and_then(Value::as_object)
        .map_or(0, serde_json::Map::len);

    let configs_exist = paths.opencode_json.is_file()
        && paths.deskdive_env.is_file()
        && paths.opencode_env_loader.is_file();

    let oc_cfg_for_rotator = read_opencode_cfg(paths).await;
    let rotator_plugin_ok = is_rotator_plugin_registered(&oc_cfg_for_rotator);
    let rotator_file_ok = key_rotator_path(paths).is_file();

    let checks = vec![
        SetupCheckItem {
            id: "toolchain-git".to_owned(),
            group: "Toolchain & Sistem".to_owned(),
            label: "Git CLI".to_owned(),
            detail: git_ver.unwrap_or_else(|| "Belum terpasang di PATH".to_owned()),
            ok: git_bin.is_file(),
            action: None,
            action_label: None,
        },
        SetupCheckItem {
            id: "toolchain-rust".to_owned(),
            group: "Toolchain & Sistem".to_owned(),
            label: "Rust & Cargo Toolchain".to_owned(),
            detail: cargo_ver.unwrap_or_else(|| "Belum ditemukan (otomatis diinstal via bootstrap.sh)".to_owned()),
            ok: cargo_bin.is_file(),
            action: None,
            action_label: None,
        },
        SetupCheckItem {
            id: "toolchain-node".to_owned(),
            group: "Toolchain & Sistem".to_owned(),
            label: "Node.js & npm".to_owned(),
            detail: match (node_ver, npm_ver) {
                (Some(n), Some(m)) => format!("node {n}, npm {m}"),
                _ => "Node.js / npm belum terdeteksi".to_owned(),
            },
            ok: node_bin.is_file() && npm_bin.is_file(),
            action: None,
            action_label: None,
        },
        SetupCheckItem {
            id: "toolchain-x11".to_owned(),
            group: "Toolchain & Sistem".to_owned(),
            label: "Sesi Grafis X11 / Display".to_owned(),
            detail: if x11_ok {
                "Socket X11 aktif (:0)".to_owned()
            } else {
                "Headless / non-X11 (DeskDive UI membutuhkan sesi desktop)".to_owned()
            },
            ok: x11_ok,
            action: None,
            action_label: None,
        },
        SetupCheckItem {
            id: "engine-opencode".to_owned(),
            group: "Engine AI & Jembatan MCP".to_owned(),
            label: "OpenCode CLI".to_owned(),
            detail: match oc_ver {
                Some(v) => format!("Terpasang ({v}) di {}", paths.opencode_bin.display()),
                None => "Belum terpasang di ~/.opencode/bin/opencode".to_owned(),
            },
            ok: paths.opencode_bin.is_file(),
            action: if paths.opencode_bin.is_file() {
                None
            } else {
                Some("install_opencode".to_owned())
            },
            action_label: if paths.opencode_bin.is_file() {
                None
            } else {
                Some("Instal OpenCode".to_owned())
            },
        },
        SetupCheckItem {
            id: "engine-deskdive".to_owned(),
            group: "Engine AI & Jembatan MCP".to_owned(),
            label: "DeskDive Runtime (v0.4.1)".to_owned(),
            detail: match dd_ver {
                Some(v) => format!("Terpasang ({v}) di {}", paths.deskdive_bin.display()),
                None => "Belum terpasang di ~/.local/bin/deskdive".to_owned(),
            },
            ok: paths.deskdive_bin.is_file(),
            action: if paths.deskdive_bin.is_file() {
                None
            } else {
                Some("install_deskdive".to_owned())
            },
            action_label: if paths.deskdive_bin.is_file() {
                None
            } else {
                Some("Instal DeskDive".to_owned())
            },
        },
        SetupCheckItem {
            id: "engine-browse".to_owned(),
            group: "Engine AI & Jembatan MCP".to_owned(),
            label: "OpenCode Browse Bridge".to_owned(),
            detail: if browse_installed {
                if browse_connected {
                    format!("Terpasang ({browse_ver_line}), ekstensi browser terhubung")
                } else {
                    format!("Binary siap ({browse_ver_line}), ekstensi browser belum dipasangkan")
                }
            } else {
                "Belum terpasang di ~/.local/bin/browse".to_owned()
            },
            ok: browse_installed,
            action: if !browse_installed {
                Some("install_browse".to_owned())
            } else {
                Some("connect_bridges".to_owned())
            },
            action_label: if !browse_installed {
                Some("Instal Browse".to_owned())
            } else {
                Some("Sinkronkan MCP".to_owned())
            },
        },
        SetupCheckItem {
            id: "service-systemd".to_owned(),
            group: "Layanan & Shortcut Workspace".to_owned(),
            label: "Daemon systemd (ai-api-manager.service)".to_owned(),
            detail: if systemd_ok {
                format!("Aktif otomatis saat login di 127.0.0.1:{port}")
            } else {
                "Unit systemd user belum aktif".to_owned()
            },
            ok: systemd_ok,
            action: Some("install_shortcuts".to_owned()),
            action_label: Some("Pasang Layanan & Shortcut".to_owned()),
        },
        SetupCheckItem {
            id: "service-launchers".to_owned(),
            group: "Layanan & Shortcut Workspace".to_owned(),
            label: "Peluncur CLI & Menu Desktop".to_owned(),
            detail: format!(
                "{installed_launchers}/{} CLI launcher di ~/.local/bin, {installed_desktops}/{} shortcut aplikasi",
                launcher_names.len(),
                desktop_names.len()
            ),
            ok: launchers_ok && desktops_ok,
            action: Some("install_shortcuts".to_owned()),
            action_label: Some("Perbarui Shortcut".to_owned()),
        },
        SetupCheckItem {
            id: "config-files".to_owned(),
            group: "Konfigurasi & Skill".to_owned(),
            label: "Berkas Konfigurasi Privat (0600/0700)".to_owned(),
            detail: format!(
                "{oc_provider_count} provider terdaftar, {stored_keys_count} API key tersimpan lokal"
            ),
            ok: configs_exist,
            action: Some("init_configs".to_owned()),
            action_label: Some("Inisialisasi & Sync Skill".to_owned()),
        },
        SetupCheckItem {
            id: "config-skills".to_owned(),
            group: "Konfigurasi & Skill".to_owned(),
            label: "Katalog Skill OpenCode".to_owned(),
            detail: format!("{skills_count} skill siap dipakai di {}", skills_dir.display()),
            ok: skills_count > 0,
            action: Some("init_configs".to_owned()),
            action_label: Some("Sinkronkan Skill".to_owned()),
        },
        SetupCheckItem {
            id: "config-failover".to_owned(),
            group: "Konfigurasi & Skill".to_owned(),
            label: "Auto-Failover Lintas Provider".to_owned(),
            detail: if rotator_plugin_ok && rotator_file_ok {
                "Plugin @calvinti12/opencode-key-rotator & opencode-key-rotator.json aktif".to_owned()
            } else {
                "Plugin atau berkas opencode-key-rotator.json belum lengkap".to_owned()
            },
            ok: rotator_plugin_ok && rotator_file_ok,
            action: Some("init_configs".to_owned()),
            action_label: Some("Aktifkan Failover".to_owned()),
        },
    ];

    let ready_count = checks.iter().filter(|c| c.ok).count();
    let total_count = checks.len();

    json!({
        "ok": true,
        "port": port,
        "readyCount": ready_count,
        "totalCount": total_count,
        "missingKeyAliases": missing_keys,
        "storedKeysCount": stored_keys_count,
        "skillsCount": skills_count,
        "providersCount": oc_provider_count,
        "bootstrapScriptPath": repo_dir.join("scripts/bootstrap.sh").display().to_string(),
        "git": git_repo,
        "checks": checks,
    })
}

pub async fn get_setup_status(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    check_local_origin(&headers)?;
    Ok(Json(build_setup_status_payload(&state.paths).await))
}

pub async fn run_setup_action(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SetupActionRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let action = req.action.as_deref().unwrap_or("").trim();
    let repo_dir = repo_root_dir(&state.paths);
    let bash_bin = find_bin("bash", PathBuf::from("/usr/bin/bash"));

    let msg = match action {
        "init_configs" => {
            let home = state.paths.home.clone();
            let dd_env = state.paths.deskdive_env.clone();
            let oc_json = state.paths.opencode_json.clone();
            let rotator_json = key_rotator_path(&state.paths);
            tokio::task::spawn_blocking(move || -> anyhow::Result<usize> {
                std::fs::create_dir_all(home.join(".config/deskdive"))?;
                std::fs::create_dir_all(home.join(".config/opencode/skills"))?;
                if !dd_env.exists() {
                    atomic_write_sync(&dd_env, "", 0o600)?;
                }
                if !oc_json.exists() {
                    atomic_write_sync(
                        &oc_json,
                        "{\n  \"$schema\": \"https://opencode.ai/config.json\"\n}\n",
                        0o600,
                    )?;
                }
                if !rotator_json.exists() {
                    let rendered = format!("{}\n", serde_json::to_string_pretty(&default_rotator_config())?);
                    atomic_write_sync(&rotator_json, &rendered, 0o600)?;
                }
                let report = skills::sync_all_agy_skills_blocking(&home, false)?;
                Ok(report.total_sources)
            })
            .await
            .map_err(|e| ApiError::internal(format!("Task gagal: {e}")))?
            .map_err(|e| ApiError::internal(format!("Gagal inisialisasi konfigurasi: {e}")))?;

            let mut oc_cfg_mut = read_opencode_cfg(&state.paths).await;
            if !is_rotator_plugin_registered(&oc_cfg_mut) {
                ensure_rotator_plugin_in_opencode(&mut oc_cfg_mut);
                let _ = write_opencode_cfg(&state.paths, oc_cfg_mut).await;
            }

            ensure_opencode_env_loader(&state.paths)
                .await
                .map_err(|e| ApiError::internal(format!("Gagal menulis env-loader.sh: {e}")))?;

            if state.paths.deskdive_bin.is_file() && state.paths.opencode_bin.is_file() {
                let _ = run_cmd(
                    &state.paths,
                    &state.paths.deskdive_bin,
                    &["connect", "opencode"],
                    None,
                    10,
                    None,
                )
                .await;
            }
            reload_opencode_service(&state.paths, false).await;
            "Berkas konfigurasi dasar (0600/0700), env-loader.sh, dan sinkronisasi skill selesai disiapkan.".to_owned()
        }
        "install_shortcuts" => {
            let script = repo_dir.join("scripts/install-shortcuts.sh");
            if !script.is_file() {
                return Err(ApiError::bad_request(
                    "Skrip scripts/install-shortcuts.sh tidak ditemukan di direktori repo.",
                ));
            }
            let script_str = script.to_string_lossy().into_owned();
            let (rc, out, err) =
                run_cmd(&state.paths, &bash_bin, &[&script_str], None, 25, None).await;
            if rc != 0 {
                return Err(ApiError::internal(format!(
                    "Gagal memasang shortcut (rc={rc}): {}",
                    if err.trim().is_empty() { &out } else { &err }
                )));
            }
            "Layanan systemd, launcher CLI (vibe, vibe-web, ai-api-manager), dan shortcut Desktop berhasil diperbarui.".to_owned()
        }
        "connect_bridges" => {
            if state.paths.deskdive_bin.is_file() {
                let _ = run_cmd(
                    &state.paths,
                    &state.paths.deskdive_bin,
                    &["connect", "opencode"],
                    None,
                    10,
                    None,
                )
                .await;
            }
            let browse_bin = find_bin("browse", state.paths.home.join(".local/bin/browse"));
            if browse_bin.is_file() {
                let _ = run_cmd(
                    &state.paths,
                    &browse_bin,
                    &["install", "-y", "--no-wait"],
                    None,
                    20,
                    None,
                )
                .await;
            }
            reload_opencode_service(&state.paths, false).await;
            "Jembatan MCP DeskDive dan OpenCode Browse telah disinkronkan ke agen lokal.".to_owned()
        }
        "install_opencode" => {
            let cmd = "curl -fsSL https://opencode.ai/install | bash";
            let (rc, out, err) =
                run_cmd(&state.paths, &bash_bin, &["-c", cmd], None, 120, None).await;
            if rc != 0 {
                return Err(ApiError::internal(format!(
                    "Instalasi OpenCode gagal: {}",
                    if err.trim().is_empty() { &out } else { &err }
                )));
            }
            "OpenCode CLI berhasil diinstal.".to_owned()
        }
        "install_deskdive" => {
            let cmd = r#"set -euo pipefail
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) A="deskdive-x86_64-unknown-linux-gnu.tar.gz" ;;
  aarch64|arm64) A="deskdive-aarch64-unknown-linux-gnu.tar.gz" ;;
  *) echo "Arsitektur tidak didukung: $ARCH" >&2; exit 1 ;;
esac
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
cd "$T"
curl -fLO "https://github.com/lymvista/DeskDive/releases/download/v0.4.1/$A"
curl -fLO "https://github.com/lymvista/DeskDive/releases/download/v0.4.1/SHA256SUMS"
grep "$A" SHA256SUMS | sha256sum -c -
mkdir -p "$HOME/.local/bin"
tar -xzf "$A" -C "$HOME/.local/bin" deskdive
chmod +x "$HOME/.local/bin/deskdive"
"#;
            let (rc, out, err) =
                run_cmd(&state.paths, &bash_bin, &["-c", cmd], None, 120, None).await;
            if rc != 0 {
                return Err(ApiError::internal(format!(
                    "Instalasi DeskDive gagal: {}",
                    if err.trim().is_empty() { &out } else { &err }
                )));
            }
            "DeskDive v0.4.1 berhasil diunduh dan lolos verifikasi SHA-256.".to_owned()
        }
        "install_browse" => {
            let cmd = "curl -fsSL https://opencode.ai/browse/install | bash -s -- --no-setup && \"$HOME/.local/bin/browse\" install -y --no-wait";
            let (rc, out, err) =
                run_cmd(&state.paths, &bash_bin, &["-c", cmd], None, 120, None).await;
            if rc != 0 {
                return Err(ApiError::internal(format!(
                    "Instalasi OpenCode Browse gagal: {}",
                    if err.trim().is_empty() { &out } else { &err }
                )));
            }
            "OpenCode Browse berhasil diinstal dan didaftarkan ke MCP agen.".to_owned()
        }
        _ => {
            let _ = req.target;
            return Err(ApiError::bad_request(format!(
                "Aksi setup tidak dikenal: {action}"
            )));
        }
    };

    let status = build_setup_status_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": msg,
        "status": status,
    })))
}

pub async fn save_git_remote(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<GitRemoteRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let url = req.remote_url.as_deref().unwrap_or("").trim();
    if !is_valid_git_remote_url(url) {
        return Err(ApiError::bad_request(
            "URL remote Git harus diawali https://, ssh://, atau git@host:owner/repo.git tanpa spasi.",
        ));
    }

    let git_bin = find_bin("git", PathBuf::from("/usr/bin/git"));
    if !git_bin.is_file() {
        return Err(ApiError::bad_request("Binary git belum terpasang di sistem ini."));
    }

    let repo_dir = repo_root_dir(&state.paths);
    let dir_str = repo_dir.to_string_lossy().into_owned();
    if !repo_dir.join(".git").exists() {
        let (rc_init, _, err_init) =
            run_cmd(&state.paths, &git_bin, &["-C", &dir_str, "init"], None, 8, None).await;
        if rc_init != 0 {
            return Err(ApiError::internal(format!("git init gagal: {err_init}")));
        }
        let _ = run_cmd(
            &state.paths,
            &git_bin,
            &["-C", &dir_str, "branch", "-M", "main"],
            None,
            5,
            None,
        )
        .await;
    }

    let (rc_existing, _, _) = run_cmd(
        &state.paths,
        &git_bin,
        &["-C", &dir_str, "remote", "get-url", "origin"],
        None,
        5,
        None,
    )
    .await;

    let args: [&str; 6] = if rc_existing == 0 {
        ["-C", &dir_str, "remote", "set-url", "origin", url]
    } else {
        ["-C", &dir_str, "remote", "add", "origin", url]
    };
    let (rc_set, out_set, err_set) =
        run_cmd(&state.paths, &git_bin, &args, None, 8, None).await;
    if rc_set != 0 {
        return Err(ApiError::internal(format!(
            "Gagal menyimpan remote origin: {}",
            if err_set.trim().is_empty() { &out_set } else { &err_set }
        )));
    }

    let status = build_setup_status_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": format!("Remote origin berhasil disetel ke {url}."),
        "status": status,
    })))
}

fn collect_custom_skills_blocking(paths: &AppPaths) -> Vec<BlueprintSkillEntry> {
    let dir = opencode_skills_dir(paths);
    let Ok(rd) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut entries = Vec::new();
    for entry in rd.filter_map(Result::ok) {
        if entries.len() >= MAX_BLUEPRINT_TOTAL_SKILLS {
            break;
        }
        let path = entry.path();
        let Some(id) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !is_valid_skill_id(id) {
            continue;
        }
        let skill_md = path.join("SKILL.md");
        if !skill_md.is_file() {
            continue;
        }
        let meta_path = path.join(".ai-hub-origin.json");
        let origin_meta: Option<SkillOriginMeta> = std::fs::read_to_string(&meta_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok());

        let is_custom_or_url = match &origin_meta {
            Some(m) => m.source == "custom" || m.source == "url_import",
            None => true,
        };
        if !is_custom_or_url {
            continue;
        }
        let Ok(content) = std::fs::read_to_string(&skill_md) else {
            continue;
        };
        if content.len() > MAX_BLUEPRINT_SKILL_BYTES {
            continue;
        }
        entries.push(BlueprintSkillEntry {
            id: id.to_owned(),
            content,
            origin_url: origin_meta.and_then(|m| m.origin_path),
        });
    }
    entries.sort_by(|a, b| a.id.cmp(&b.id));
    entries
}

pub async fn export_blueprint(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    check_local_origin(&headers)?;
    let home_str = state.paths.home.to_string_lossy().into_owned();
    let oc_cfg = read_opencode_cfg(&state.paths).await;
    let raw_dd_toml = tokio::fs::read_to_string(&state.paths.deskdive_toml)
        .await
        .unwrap_or_default();

    let (sanitized_oc, mut aliases) = sanitize_opencode_for_blueprint(&oc_cfg, &home_str);
    let (sanitized_dd, dd_aliases) = sanitize_deskdive_toml(&raw_dd_toml, &home_str);
    aliases.extend(dd_aliases);

    let paths_clone = state.paths.clone();
    let custom_skills = tokio::task::spawn_blocking(move || collect_custom_skills_blocking(&paths_clone))
        .await
        .unwrap_or_default();

    let (rotator_cfg, _) = read_rotator_config(&state.paths).await;

    let blueprint = PortableBlueprint {
        schema_version: 1,
        exported_at: now_unix_secs(),
        required_key_aliases: aliases.into_iter().collect(),
        opencode_config: sanitized_oc,
        deskdive_toml: sanitized_dd,
        key_rotator_config: rotator_cfg,
        custom_skills,
    };

    let body = serde_json::to_string_pretty(&blueprint)
        .map_err(|e| ApiError::internal(format!("Gagal membuat JSON blueprint: {e}")))?;

    Ok((
        [
            (header::CONTENT_TYPE, "application/json; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"ai-hub-blueprint.json\"",
            ),
        ],
        body,
    )
        .into_response())
}

pub async fn import_blueprint(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(bp): Json<PortableBlueprint>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    if bp.schema_version != 1 {
        return Err(ApiError::bad_request(format!(
            "Versi schema blueprint tidak didukung: {} (diharapkan 1).",
            bp.schema_version
        )));
    }

    let home_str = state.paths.home.to_string_lossy().into_owned();
    let mut restored_providers = 0usize;

    if bp.opencode_config.is_object() {
        let (mut clean_oc, _) = sanitize_opencode_for_blueprint(&bp.opencode_config, "");
        normalize_home_in_value(&mut clean_oc, "$HOME", &home_str);
        restored_providers = clean_oc
            .get("provider")
            .or_else(|| clean_oc.get("providers"))
            .and_then(Value::as_object)
            .map_or(0, serde_json::Map::len);
        write_opencode_cfg(&state.paths, clean_oc)
            .await
            .map_err(|e| ApiError::internal(format!("Gagal menulis opencode.json: {e}")))?;
    }

    if !bp.deskdive_toml.trim().is_empty() {
        let (clean_dd, _) = sanitize_deskdive_toml(&bp.deskdive_toml, "");
        let hydrated_dd = clean_dd.replace("$HOME", &home_str);
        let dd_path = state.paths.deskdive_toml.clone();
        tokio::task::spawn_blocking(move || atomic_write_sync(&dd_path, &hydrated_dd, 0o600))
            .await
            .map_err(|e| ApiError::internal(format!("Task gagal: {e}")))?
            .map_err(|e| ApiError::internal(format!("Gagal menulis deskdive.toml: {e}")))?;
    }

    let mut restored_failover = false;
    if bp.key_rotator_config.is_object() {
        let clean_rotator = sanitize_rotator_config(&bp.key_rotator_config);
        let rendered_rotator = format!(
            "{}\n",
            serde_json::to_string_pretty(&clean_rotator)
                .map_err(|e| ApiError::internal(format!("Gagal serialisasi rotator: {e}")))?
        );
        let rot_path = key_rotator_path(&state.paths);
        tokio::task::spawn_blocking(move || atomic_write_sync(&rot_path, &rendered_rotator, 0o600))
            .await
            .map_err(|e| ApiError::internal(format!("Task rotator gagal: {e}")))?
            .map_err(|e| ApiError::internal(format!("Gagal menulis opencode-key-rotator.json: {e}")))?;
        let mut oc_cfg_mut = read_opencode_cfg(&state.paths).await;
        if !is_rotator_plugin_registered(&oc_cfg_mut) {
            ensure_rotator_plugin_in_opencode(&mut oc_cfg_mut);
            let _ = write_opencode_cfg(&state.paths, oc_cfg_mut).await;
        }
        restored_failover = true;
    }

    let skills_to_restore = bp.custom_skills;
    let paths_for_skills = state.paths.clone();
    let restored_skills = tokio::task::spawn_blocking(move || -> anyhow::Result<usize> {
        let base_dir = opencode_skills_dir(&paths_for_skills);
        std::fs::create_dir_all(&base_dir)?;
        let mut count = 0usize;
        for item in skills_to_restore.into_iter().take(MAX_BLUEPRINT_TOTAL_SKILLS) {
            if !is_valid_skill_id(&item.id)
                || item.content.trim().is_empty()
                || item.content.len() > MAX_BLUEPRINT_SKILL_BYTES
            {
                continue;
            }
            let target_dir = base_dir.join(&item.id);
            std::fs::create_dir_all(&target_dir)?;
            atomic_write_sync(&target_dir.join("SKILL.md"), &item.content, 0o644)?;
            let meta = SkillOriginMeta {
                source: if item.origin_url.is_some() {
                    "url_import".to_owned()
                } else {
                    "custom".to_owned()
                },
                plugin: None,
                origin_path: item.origin_url,
                synced_at: now_unix_secs(),
            };
            if let Ok(meta_json) = serde_json::to_string_pretty(&meta) {
                let _ = atomic_write_sync(&target_dir.join(".ai-hub-origin.json"), &meta_json, 0o644);
            }
            count += 1;
        }
        Ok(count)
    })
    .await
    .map_err(|e| ApiError::internal(format!("Task skill gagal: {e}")))?
    .map_err(|e| ApiError::internal(format!("Gagal memulihkan custom skill: {e}")))?;

    let _ = ensure_opencode_env_loader(&state.paths).await;
    reload_opencode_service(&state.paths, false).await;

    let status = build_setup_status_payload(&state.paths).await;
    let (missing_keys, _) = compute_missing_key_aliases(&state.paths).await;

    Ok(Json(json!({
        "ok": true,
        "restoredProviders": restored_providers,
        "restoredSkills": restored_skills,
        "restoredFailover": restored_failover,
        "missingKeyAliases": missing_keys,
        "message": format!(
            "Blueprint berhasil diterapkan: {restored_providers} provider, {restored_skills} custom skill{} dipulihkan.",
            if restored_failover { ", dan konfigurasi Auto-Failover" } else { "" }
        ),
        "status": status,
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn git_remote_validation_allows_https_and_ssh_and_blocks_injection() {
        assert!(is_valid_git_remote_url("https://github.com/Dimascndra/AI-HUB.git"));
        assert!(is_valid_git_remote_url("git@github.com:Dimascndra/AI-HUB.git"));
        assert!(is_valid_git_remote_url("ssh://git@github.com/Dimascndra/AI-HUB.git"));
        assert!(!is_valid_git_remote_url(""));
        assert!(!is_valid_git_remote_url("/tmp/local-path"));
        assert!(!is_valid_git_remote_url("https://github.com/a/b.git;rm -rf /"));
        assert!(!is_valid_git_remote_url("https://github.com/a/b.git $(whoami)"));
    }

    #[test]
    fn blueprint_sanitizer_scrubs_secrets_and_normalizes_home() {
        let raw = json!({
            "$schema": "https://opencode.ai/config.json",
            "provider": {
                "zai": {
                    "name": "Z.ai",
                    "options": {
                        "baseURL": "https://api.z.ai/api/paas/v4",
                        "apiKey": "sk-SUPER-SECRET-RAW-KEY",
                        "token": "leak"
                    }
                }
            },
            "mcp": {
                "browse": {
                    "command": ["/home/supernova/.local/bin/browse", "mcp"]
                }
            }
        });
        let (clean, aliases) = sanitize_opencode_for_blueprint(&raw, "/home/supernova");
        let serialized = serde_json::to_string(&clean).unwrap_or_default();
        assert!(!serialized.contains("SUPER-SECRET"));
        assert!(!serialized.contains("leak"));
        assert!(serialized.contains("{env:ZAI_API_KEY}"));
        assert!(serialized.contains("$HOME/.local/bin/browse"));
        assert!(aliases.contains("zai"));
    }

    #[test]
    fn deskdive_toml_sanitizer_strips_inline_api_keys_and_extracts_credentials() {
        let toml_in = r#"version = 1
[providers.nvidia]
kind = "openai-compat"
endpoint = "https://integrate.api.nvidia.com/v1"
credential_name = "nvidia"
api_key = "nvapi-RAW-SECRET"
"#;
        let (clean, aliases) = sanitize_deskdive_toml(toml_in, "/home/supernova");
        assert!(!clean.contains("nvapi-RAW-SECRET"));
        assert!(clean.contains("credential_name = \"nvidia\""));
        assert!(aliases.contains("nvidia"));
    }
}
