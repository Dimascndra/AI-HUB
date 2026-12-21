//! Rust Editorial Admin Dashboard backend for OpenCode and DeskDive.
//!
//! Serves real telemetry, model catalogs, provider CRUD, live HTTP latency probes,
//! X11 diagnostics, and the compiled React SPA strictly on `127.0.0.1`.

mod failover;
mod setup;
mod skills;

use std::collections::{BTreeMap, BTreeSet};
use std::io::Write;
use std::net::SocketAddr;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::extract::{DefaultBodyLimit, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use subtle::ConstantTimeEq;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tower_http::services::{ServeDir, ServeFile};

const HOST: &str = "127.0.0.1";
const DEFAULT_PORT: u16 = 18787;
const MAX_BODY_BYTES: usize = 256 * 1024;
const DEFAULT_FALLBACK_MODEL: &str = "opencode/deepseek-v4.1-flash-free";

#[derive(Clone)]
pub(crate) struct AppState {
    csrf_token: Arc<str>,
    pub(crate) http: reqwest::Client,
    pub(crate) paths: AppPaths,
}

#[derive(Clone)]
pub(crate) struct AppPaths {
    pub(crate) home: PathBuf,
    pub(crate) dist_dir: PathBuf,
    pub(crate) deskdive_bin: PathBuf,
    pub(crate) opencode_bin: PathBuf,
    pub(crate) deskdive_env: PathBuf,
    pub(crate) deskdive_toml: PathBuf,
    pub(crate) opencode_json: PathBuf,
    pub(crate) opencode_env_loader: PathBuf,
    pub(crate) bashrc: PathBuf,
}

impl AppPaths {
    fn discover() -> anyhow::Result<Self> {
        let home = std::env::var_os("HOME")
            .map(PathBuf::from)
            .ok_or_else(|| anyhow::anyhow!("HOME environment variable is unset"))?;
        let dist_dir = std::env::var_os("AI_API_MANAGER_DIST")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join("WebProject/AI-HUB/frontend/dist"));
        let deskdive_bin = find_bin("deskdive", home.join(".local/bin/deskdive"));
        let opencode_bin = find_bin("opencode", home.join(".opencode/bin/opencode"));
        Ok(Self {
            deskdive_env: home.join(".config/deskdive/env"),
            deskdive_toml: home.join(".config/deskdive/deskdive.toml"),
            opencode_json: home.join(".config/opencode/opencode.json"),
            opencode_env_loader: home.join(".config/opencode/env-loader.sh"),
            bashrc: home.join(".bashrc"),
            home,
            dist_dir,
            deskdive_bin,
            opencode_bin,
        })
    }

    fn path_env(&self) -> String {
        let base = std::env::var("PATH").unwrap_or_default();
        format!(
            "{}:{}:{base}",
            self.home.join(".opencode/bin").display(),
            self.home.join(".local/bin").display()
        )
    }
}

pub(crate) fn find_bin(name: &str, fallback: PathBuf) -> PathBuf {
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return candidate;
            }
        }
    }
    fallback
}

#[derive(Serialize)]
pub(crate) struct Preset {
    pub(crate) id: &'static str,
    label: &'static str,
    #[serde(rename = "baseURL")]
    pub(crate) base_url: &'static str,
    models: &'static str,
    note: &'static str,
}

pub(crate) const PRESETS: &[Preset] = &[
    Preset {
        id: "zai",
        label: "Z.ai (Free Flash)",
        base_url: "https://api.z.ai/api/paas/v4",
        models: "glm-4.5-flash, glm-4.6v-flash",
        note: "glm-4.5-flash (coding teks) & glm-4.6v-flash (vision). Gratis; kadang HTTP 429 kode 1305 saat trafik padat.",
    },
    Preset {
        id: "openrouter",
        label: "OpenRouter (:free)",
        base_url: "https://openrouter.ai/api/v1",
        models: "openrouter/free, nvidia/nemotron-3.5-super-vl:free",
        note: "Satu key untuk banyak model :free (teks & vision) tanpa kartu kredit.",
    },
    Preset {
        id: "nvidia",
        label: "NVIDIA NIM",
        base_url: "https://integrate.api.nvidia.com/v1",
        models: "nvidia/llama-3.1-nemotron-ultra-253b-v1",
        note: "Gratis rate-limited untuk prototyping di build.nvidia.com (non-komersial).",
    },
    Preset {
        id: "groq",
        label: "Groq",
        base_url: "https://api.groq.com/openai/v1",
        models: "llama-3.3-70b-versatile",
        note: "Free tier latensi rendah tanpa kartu kredit di console.groq.com.",
    },
    Preset {
        id: "github",
        label: "GitHub Models",
        base_url: "https://models.inference.ai.azure.com",
        models: "gpt-4o-mini",
        note: "Memakai GitHub Personal Access Token (gratis rate-limited).",
    },
    Preset {
        id: "mistral",
        label: "Mistral",
        base_url: "https://api.mistral.ai/v1",
        models: "mistral-small-latest",
        note: "Experiment Plan gratis dengan verifikasi nomor telepon.",
    },
    Preset {
        id: "deepseek",
        label: "DeepSeek",
        base_url: "https://api.deepseek.com",
        models: "deepseek-chat, deepseek-reasoner",
        note: "Pay-as-you-go hemat biaya untuk coding dan penalaran.",
    },
    Preset {
        id: "cohere",
        label: "Cohere (Trial)",
        base_url: "https://api.cohere.ai/compatibility/v1",
        models: "command-a-vision-07-2025",
        note: "Trial key sekitar 1.000 permintaan/bulan gratis untuk evaluasi non-komersial.",
    },
    Preset {
        id: "custom",
        label: "Custom OpenAI-compatible",
        base_url: "",
        models: "",
        note: "Endpoint OpenAI-compatible mana pun (tanpa akhiran /chat/completions).",
    },
];

pub(crate) struct ApiError {
    status: StatusCode,
    message: String,
}

impl ApiError {
    pub(crate) fn bad_request(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            message: msg.into(),
        }
    }

    pub(crate) fn forbidden(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::FORBIDDEN,
            message: msg.into(),
        }
    }

    pub(crate) fn internal(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            message: msg.into(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.status,
            Json(json!({ "ok": false, "message": self.message })),
        )
            .into_response()
    }
}

#[derive(Deserialize)]
struct TelemetryQuery {
    days: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TestRequest {
    alias: Option<String>,
    #[serde(rename = "baseURL")]
    base_url: Option<String>,
    model: Option<String>,
    prompt: Option<String>,
    api_key: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FetchModelsRequest {
    alias: Option<String>,
    #[serde(rename = "baseURL")]
    base_url: Option<String>,
    api_key: Option<String>,
    #[serde(default)]
    verify_chat: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PruneModelsRequest {
    alias: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoveModelRequest {
    provider: Option<String>,
    model: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveProviderRequest {
    alias: Option<String>,
    name: Option<String>,
    #[serde(rename = "baseURL")]
    base_url: Option<String>,
    models: Option<String>,
    deskdive_model: Option<String>,
    api_key: Option<String>,
    #[serde(default = "default_true")]
    save_open_code: bool,
    #[serde(default = "default_true")]
    save_desk_dive: bool,
    #[serde(default)]
    set_open_code_default: bool,
    #[serde(default)]
    set_desk_dive_brain: bool,
}

const fn default_true() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteProviderRequest {
    alias: Option<String>,
    target: Option<String>,
    #[serde(default)]
    remove_credential: bool,
}

#[derive(Deserialize)]
struct RouteBrainRequest {
    alias: Option<String>,
}

#[derive(Deserialize)]
struct DeskDiveUseModelRequest {
    alias: Option<String>,
    model: Option<String>,
}

#[derive(Deserialize)]
struct ExecutionModeRequest {
    mode: Option<String>,
}

#[derive(Deserialize)]
struct OpenCodeDefaultRequest {
    model: Option<String>,
}

#[derive(Deserialize)]
struct ServiceActionRequest {
    action: Option<String>,
}

fn load_or_create_csrf_token(home: &Path) -> anyhow::Result<String> {
    let token_path = home.join("WebProject/AI-HUB/csrf.token");
    if let Ok(existing) = std::fs::read_to_string(&token_path) {
        let trimmed = existing.trim();
        if trimmed.len() >= 32 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
            return Ok(trimmed.to_owned());
        }
    }
    let mut bytes = [0u8; 24];
    let mut file = std::fs::File::open("/dev/urandom")?;
    std::io::Read::read_exact(&mut file, &mut bytes)?;
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    let _ = atomic_write_sync(&token_path, &out, 0o600);
    Ok(out)
}

fn is_valid_alias(alias: &str) -> bool {
    let mut chars = alias.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_ascii_alphanumeric() || alias.len() > 48 {
        return false;
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn validate_url(raw: &str) -> Result<String, ApiError> {
    let trimmed = raw.trim().trim_end_matches('/');
    let rest = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .ok_or_else(|| {
            ApiError::bad_request("Base URL harus diawali http:// atau https:// dan valid.")
        })?;
    let host_part = rest.split('/').next().unwrap_or("");
    if host_part.is_empty() || host_part.starts_with(':') || host_part.contains(char::is_whitespace)
    {
        return Err(ApiError::bad_request(
            "Base URL harus diawali http:// atau https:// dan valid.",
        ));
    }
    Ok(trimmed.to_owned())
}

pub(crate) fn env_var_name_for_alias(alias: &str) -> String {
    if alias == "zai" {
        return "ZAI_API_KEY".to_owned();
    }
    let mut out = String::with_capacity(alias.len() + 8);
    for c in alias.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_uppercase());
        } else {
            out.push('_');
        }
    }
    out.push_str("_API_KEY");
    out
}

fn mask_key(val: &str) -> String {
    if val.is_empty() {
        return String::new();
    }
    let char_count = val.chars().count();
    if char_count <= 8 {
        return format!("saved ({char_count} chars)");
    }
    let head: String = val.chars().take(4).collect();
    let tail: String = val.chars().skip(char_count - 4).collect();
    format!("{head}...{tail} ({char_count} chars)")
}

fn parse_env_map(content: &str) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    for raw in content.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        let key = k.trim();
        let mut val = v.trim();
        if val.len() >= 2
            && ((val.starts_with('\'') && val.ends_with('\''))
                || (val.starts_with('"') && val.ends_with('"')))
        {
            val = &val[1..val.len() - 1];
        }
        if !key.is_empty() {
            map.insert(key.to_owned(), val.to_owned());
        }
    }
    map
}

pub(crate) fn shell_single_quote(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('\'');
    for ch in value.chars() {
        if ch == '\'' {
            out.push_str("'\\''");
        } else {
            out.push(ch);
        }
    }
    out.push('\'');
    out
}

pub(crate) fn atomic_write_sync(path: &Path, content: &str, mode: u32) -> std::io::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidInput, "missing parent"))?;
    std::fs::create_dir_all(parent)?;
    let tmp_name = format!(
        ".{}.tmp.{}",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("file"),
        std::process::id()
    );
    let tmp_path = parent.join(tmp_name);
    let write_res = (|| -> std::io::Result<()> {
        let mut file = std::fs::File::create(&tmp_path)?;
        file.write_all(content.as_bytes())?;
        file.sync_all()?;
        std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(mode))?;
        std::fs::rename(&tmp_path, path)?;
        Ok(())
    })();
    if write_res.is_err() {
        let _ = std::fs::remove_file(&tmp_path);
    }
    write_res
}

pub(crate) async fn read_env_map(paths: &AppPaths) -> BTreeMap<String, String> {
    match tokio::fs::read_to_string(&paths.deskdive_env).await {
        Ok(text) => parse_env_map(&text),
        Err(_) => BTreeMap::new(),
    }
}

pub(crate) async fn ensure_opencode_env_loader(paths: &AppPaths) -> anyhow::Result<()> {
    let env_map = read_env_map(paths).await;
    let mut script = String::from(
        "#!/usr/bin/env bash\n# Auto-generated by AI API Manager (Rust). Owner-only (chmod 700).\n",
    );
    for (k, v) in env_map {
        if v.is_empty() {
            continue;
        }
        let ek = env_var_name_for_alias(&k);
        use std::fmt::Write as _;
        let _ = writeln!(&mut script, "export {ek}={}", shell_single_quote(&v));
    }

    let loader_path = paths.opencode_env_loader.clone();
    let bashrc_path = paths.bashrc.clone();
    tokio::task::spawn_blocking(move || -> std::io::Result<()> {
        atomic_write_sync(&loader_path, &script, 0o700)?;
        let marker = "# ai-api-manager-env-loader";
        let src_line =
            "[ -r \"$HOME/.config/opencode/env-loader.sh\" ] && source \"$HOME/.config/opencode/env-loader.sh\"";
        let existing = std::fs::read_to_string(&bashrc_path).unwrap_or_default();
        if !existing.contains(marker) {
            let updated = format!("{existing}\n{marker}\n{src_line}\n");
            atomic_write_sync(&bashrc_path, &updated, 0o644)?;
        }
        Ok(())
    })
    .await??;
    Ok(())
}

pub(crate) async fn run_cmd(
    paths: &AppPaths,
    bin: &Path,
    args: &[&str],
    stdin_text: Option<&str>,
    timeout_secs: u64,
    extra_env: Option<&BTreeMap<String, String>>,
) -> (i32, String, String) {
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .env("PATH", paths.path_env())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if std::env::var_os("DISPLAY").is_none() && Path::new("/tmp/.X11-unix/X0").exists() {
        cmd.env("DISPLAY", ":0");
    }
    if stdin_text.is_some() {
        cmd.stdin(Stdio::piped());
    } else {
        cmd.stdin(Stdio::null());
    }
    if let Some(env_map) = extra_env {
        for (k, v) in env_map {
            cmd.env(k, v);
        }
    }

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => return (127, String::new(), err.to_string()),
    };

    if let Some(text) = stdin_text
        && let Some(mut stdin) = child.stdin.take()
    {
        let _ = stdin.write_all(text.as_bytes()).await;
        drop(stdin);
    }

    match tokio::time::timeout(Duration::from_secs(timeout_secs), child.wait_with_output()).await {
        Ok(Ok(out)) => (
            out.status.code().unwrap_or(-1),
            String::from_utf8_lossy(&out.stdout).trim().to_owned(),
            String::from_utf8_lossy(&out.stderr).trim().to_owned(),
        ),
        Ok(Err(err)) => (1, String::new(), err.to_string()),
        Err(_) => (124, String::new(), "command timed out".to_owned()),
    }
}

async fn opencode_env_overrides(paths: &AppPaths) -> BTreeMap<String, String> {
    read_env_map(paths)
        .await
        .into_iter()
        .filter(|(_, v)| !v.is_empty())
        .map(|(k, v)| (env_var_name_for_alias(&k), v))
        .collect()
}

pub(crate) async fn read_opencode_cfg(paths: &AppPaths) -> Value {
    match tokio::fs::read_to_string(&paths.opencode_json).await {
        Ok(txt) => serde_json::from_str(&txt)
            .unwrap_or_else(|_| json!({ "$schema": "https://opencode.ai/config.json" })),
        Err(_) => json!({ "$schema": "https://opencode.ai/config.json" }),
    }
}

pub(crate) async fn write_opencode_cfg(paths: &AppPaths, mut cfg: Value) -> anyhow::Result<()> {
    if let Some(obj) = cfg.as_object_mut() {
        obj.entry("$schema")
            .or_insert_with(|| Value::String("https://opencode.ai/config.json".to_owned()));
    }
    let rendered = format!("{}\n", serde_json::to_string_pretty(&cfg)?);
    let path = paths.opencode_json.clone();
    tokio::task::spawn_blocking(move || atomic_write_sync(&path, &rendered, 0o600)).await??;
    Ok(())
}

pub(crate) async fn reload_opencode_service(paths: &AppPaths, restart: bool) {
    let extra = opencode_env_overrides(paths).await;
    if restart {
        let _ = run_cmd(paths, &paths.opencode_bin, &["service", "stop"], None, 10, Some(&extra)).await;
        let _ = run_cmd(paths, &paths.opencode_bin, &["service", "start"], None, 15, Some(&extra)).await;
        for _ in 0..6 {
            let (rc, out, _) =
                run_cmd(paths, &paths.opencode_bin, &["mcp", "list"], None, 5, Some(&extra)).await;
            if rc == 0 && out.to_ascii_lowercase().contains("connected") {
                break;
            }
            tokio::time::sleep(Duration::from_millis(220)).await;
        }
    } else {
        let _ = run_cmd(paths, &paths.opencode_bin, &["reload"], None, 10, Some(&extra)).await;
    }
}

fn parse_execution_mode(toml_text: &str) -> Option<String> {
    for line in toml_text.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("execution_mode")
            && let Some(eq) = rest.trim_start().strip_prefix('=')
        {
            let val = eq.trim().trim_matches('"');
            if !val.is_empty() {
                return Some(val.to_owned());
            }
        }
    }
    None
}

fn update_execution_mode_toml(toml_text: &str, mode: &str) -> String {
    let mut found = false;
    let mut out = String::with_capacity(toml_text.len() + 32);
    for line in toml_text.lines() {
        let trimmed = line.trim();
        if !found
            && trimmed.starts_with("execution_mode")
            && trimmed["execution_mode".len()..].trim_start().starts_with('=')
        {
            out.push_str(&format!("execution_mode = \"{mode}\"\n"));
            found = true;
        } else {
            out.push_str(line);
            out.push('\n');
        }
    }
    if !found {
        if let Some(idx) = out.find("[control]\n") {
            let insert_at = idx + "[control]\n".len();
            out.insert_str(insert_at, &format!("execution_mode = \"{mode}\"\n"));
        } else {
            out.push_str(&format!("\n[control]\nexecution_mode = \"{mode}\"\n"));
        }
    }
    out
}

fn infer_vision_capability(model_id: &str) -> bool {
    let lower = model_id.to_ascii_lowercase();
    lower.contains("-vl")
        || lower.contains("vision")
        || lower.contains("4.6v")
        || lower.contains("4.5v")
        || lower.contains("omni")
        || lower.contains("pixtral")
        || lower.contains("gpt-4o")
        || lower.contains("scout")
        || lower.contains("maverick")
}

/// Identifies STT, TTS, embeddings, rerankers, moderation/prompt-guard classifiers,
/// and pure image/video generators that cannot be used as promptable chat/coding LLMs.
fn is_non_chat_model_id(model_id: &str) -> bool {
    let lower = model_id.to_ascii_lowercase();
    const NON_CHAT_PATTERNS: &[&str] = &[
        "whisper",
        "orpheus",
        "playai-tts",
        "tts-1",
        "-tts",
        "speech-to-text",
        "kokoro",
        "cosyvoice",
        "embed",
        "bge-",
        "rerank",
        "prompt-guard",
        "llama-guard",
        "shieldgemma",
        "moderation",
        "dall-e",
        "imagen-",
        "veo-",
        "stable-diffusion",
        "sdxl",
        "robotics-er",
    ];
    NON_CHAT_PATTERNS.iter().any(|pat| lower.contains(pat))
}

/// Detects raw probability score outputs returned by safety/injection classifiers
/// (e.g. `llama-prompt-guard-2-*` returning `"0.0007623170968145132"` or `"LABEL_0"`).
fn is_classifier_score_reply(reply: &str, expect_word_ok: bool) -> bool {
    let t = reply.trim();
    if t.is_empty() {
        return false;
    }
    if t.starts_with("LABEL_") || t.eq_ignore_ascii_case("safe") && t.len() == 4 && !expect_word_ok {
        return true;
    }
    if let Ok(val) = t.parse::<f64>() {
        if expect_word_ok {
            return true;
        }
        if t.contains('.') && t.len() >= 8 && (0.0..=1.0).contains(&val) {
            return true;
        }
    }
    false
}

pub(crate) async fn probe_chat_model(
    http: &reqwest::Client,
    base_url: &str,
    api_key: &str,
    model: &str,
    timeout_secs: u64,
) -> Result<(u16, u128, String), String> {
    if is_non_chat_model_id(model) {
        return Err("Model non-chat (audio/embedding/guardrail)".to_owned());
    }
    let url = format!("{}/chat/completions", base_url.trim_end_matches('/'));
    let mut builder = http
        .post(&url)
        .timeout(Duration::from_secs(timeout_secs))
        .header("User-Agent", "AI-API-Manager/0.3-rs")
        .json(&json!({
            "model": model,
            "messages": [{ "role": "user", "content": "Balas satu kata saja: OK" }],
            "max_tokens": 128
        }));
    if !api_key.is_empty() {
        builder = builder.bearer_auth(api_key);
    }

    let t0 = Instant::now();
    let resp = builder
        .send()
        .await
        .map_err(|e| format!("Koneksi gagal: {e}"))?;
    let status = resp.status();
    let latency_ms = t0.elapsed().as_millis();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        let snippet: String = body.chars().take(180).collect();
        return Err(format!("HTTP {}: {snippet}", status.as_u16()));
    }
    let parsed: Value = serde_json::from_str(&body)
        .map_err(|e| format!("JSON tidak valid: {e}"))?;
    let reply = parsed
        .pointer("/choices/0/message")
        .and_then(|msg| {
            msg.get("content")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .or_else(|| {
                    msg.get("reasoning_content")
                        .and_then(Value::as_str)
                        .filter(|s| !s.trim().is_empty())
                })
                .or_else(|| {
                    msg.get("reasoning")
                        .and_then(Value::as_str)
                        .filter(|s| !s.trim().is_empty())
                })
        })
        .map(|s| s.trim().to_owned())
        .unwrap_or_default();
    if reply.is_empty() {
        return Err("Respons model kosong".to_owned());
    }
    if is_classifier_score_reply(&reply, true) {
        return Err(format!("Output classifier non-percakapan ({reply})"));
    }
    Ok((status.as_u16(), latency_ms, reply))
}

async fn build_state_payload(paths: &AppPaths) -> Value {
    let dd_exists = paths.deskdive_bin.is_file();
    let oc_exists = paths.opencode_bin.is_file();

    let (
        env_map,
        dd_providers_res,
        dd_creds_res,
        dd_toml_res,
        oc_cfg,
        oc_status_res,
        oc_mcp_res,
        oc_models_res,
    ) = tokio::join!(
        read_env_map(paths),
        async {
            if dd_exists {
                run_cmd(paths, &paths.deskdive_bin, &["provider", "list", "--json"], None, 10, None).await
            } else {
                (127, String::new(), String::new())
            }
        },
        async {
            if dd_exists {
                run_cmd(paths, &paths.deskdive_bin, &["credential", "list", "--json"], None, 10, None).await
            } else {
                (127, String::new(), String::new())
            }
        },
        tokio::fs::read_to_string(&paths.deskdive_toml),
        read_opencode_cfg(paths),
        async {
            if oc_exists {
                run_cmd(paths, &paths.opencode_bin, &["service", "status"], None, 8, None).await
            } else {
                (127, String::new(), String::new())
            }
        },
        async {
            if oc_exists {
                run_cmd(paths, &paths.opencode_bin, &["mcp", "list"], None, 10, None).await
            } else {
                (127, String::new(), String::new())
            }
        },
        async {
            if oc_exists {
                run_cmd(paths, &paths.opencode_bin, &["models"], None, 12, None).await
            } else {
                (127, String::new(), String::new())
            }
        },
    );

    let masked_keys: BTreeMap<String, String> = env_map
        .iter()
        .map(|(k, v)| (k.clone(), mask_key(v)))
        .collect();

    let (dd_providers, dd_roles) = if dd_providers_res.0 == 0 && !dd_providers_res.1.is_empty() {
        let parsed: Value = serde_json::from_str(&dd_providers_res.1).unwrap_or_else(|_| json!({}));
        let provs = parsed.get("providers").cloned().unwrap_or_else(|| json!({}));
        let roles = parsed
            .get("roles")
            .or_else(|| parsed.get("routing"))
            .cloned()
            .unwrap_or_else(|| json!({}));
        (provs, roles)
    } else {
        (json!({}), json!({}))
    };

    let dd_creds: Value = if dd_creds_res.0 == 0 && !dd_creds_res.1.is_empty() {
        match serde_json::from_str::<Value>(&dd_creds_res.1) {
            Ok(Value::Array(arr)) => Value::Array(arr),
            Ok(Value::Object(obj)) => obj
                .get("credentials")
                .or_else(|| obj.get("names"))
                .cloned()
                .unwrap_or_else(|| json!([])),
            _ => json!([]),
        }
    } else {
        json!([])
    };

    let execution_mode = dd_toml_res.ok().and_then(|txt| parse_execution_mode(&txt));

    let default_model = match oc_cfg.get("model") {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Object(obj)) => {
            let pid = obj.get("providerID").and_then(Value::as_str).unwrap_or("");
            let mid = obj.get("model").and_then(Value::as_str).unwrap_or("");
            if pid.is_empty() {
                mid.to_owned()
            } else {
                format!("{pid}/{mid}")
            }
        }
        _ => String::new(),
    };

    let service_url = if oc_status_res.0 == 0 {
        oc_status_res.1.lines().next().unwrap_or("").trim().to_owned()
    } else {
        String::new()
    };

    let mcp_status = if oc_mcp_res.0 == 0 {
        oc_mcp_res
            .1
            .lines()
            .find(|line| line.to_ascii_lowercase().contains("deskdive"))
            .map(|line| {
                if line.to_ascii_lowercase().contains("connected") {
                    "connected".to_owned()
                } else {
                    line.trim().to_owned()
                }
            })
            .unwrap_or_else(|| "not configured".to_owned())
    } else {
        "unknown".to_owned()
    };

    let disabled_provs: BTreeSet<String> = oc_cfg
        .get("disabled_providers")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();

    // Strip disabled models and stub-only provider overrides before sending to UI
    let mut clean_oc_providers = serde_json::Map::new();
    let mut disabled_full_models = BTreeSet::new();
    let mut explicit_custom_allowed: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();

    if let Some(raw_provs) = oc_cfg.get("providers").and_then(Value::as_object) {
        for (palias, pval) in raw_provs {
            if disabled_provs.contains(palias) {
                continue;
            }
            let Some(pobj) = pval.as_object() else { continue };
            let is_custom_provider = pobj.contains_key("package") || pobj.contains_key("settings");
            let mut pclone = pobj.clone();
            let mut active_set = BTreeSet::new();
            if let Some(models_obj) = pclone.get_mut("models").and_then(Value::as_object_mut) {
                let keys: Vec<String> = models_obj.keys().cloned().collect();
                for mk in keys {
                    let is_dis = models_obj
                        .get(&mk)
                        .and_then(|v| v.get("disabled"))
                        .and_then(Value::as_bool)
                        .unwrap_or(false);
                    if is_dis || is_non_chat_model_id(&mk) {
                        models_obj.remove(&mk);
                        disabled_full_models.insert(format!("{palias}/{mk}"));
                    } else {
                        active_set.insert(mk);
                    }
                }
            }
            if is_custom_provider {
                explicit_custom_allowed.insert(palias.clone(), active_set);
                clean_oc_providers.insert(palias.clone(), Value::Object(pclone));
            }
        }
    }

    let all_oc_models: Vec<String> = if oc_models_res.0 == 0 {
        oc_models_res
            .1
            .lines()
            .map(str::trim)
            .filter(|line| {
                let Some((prov, mid)) = line.split_once('/') else {
                    return false;
                };
                if disabled_provs.contains(prov)
                    || disabled_full_models.contains(*line)
                    || is_non_chat_model_id(mid)
                {
                    return false;
                }
                if let Some(allowed) = explicit_custom_allowed.get(prov) {
                    return allowed.contains(mid);
                }
                true
            })
            .map(str::to_owned)
            .collect()
    } else {
        Vec::new()
    };

    let free_models: Vec<String> = all_oc_models
        .iter()
        .filter(|line| line.starts_with("opencode/"))
        .cloned()
        .collect();

    let oc_providers = Value::Object(clean_oc_providers);

    json!({
        "presets": PRESETS,
        "keys": masked_keys,
        "deskdive": {
            "installed": dd_exists,
            "providers": dd_providers,
            "roles": dd_roles,
            "execution_mode": execution_mode,
            "credentials": dd_creds,
        },
        "opencode": {
            "installed": oc_exists,
            "default_model": default_model,
            "providers": oc_providers,
            "mcp_deskdive": mcp_status,
            "free_models": free_models,
            "all_models": all_oc_models,
            "service_url": service_url,
        }
    })
}

pub(crate) fn check_local_origin(headers: &HeaderMap) -> Result<(), ApiError> {
    if let Some(origin) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) {
        let host = origin
            .strip_prefix("http://")
            .or_else(|| origin.strip_prefix("https://"))
            .and_then(|rest| rest.split('/').next())
            .and_then(|hp| hp.split(':').next())
            .unwrap_or("");
        if host != "127.0.0.1" && host != "localhost" {
            return Err(ApiError::forbidden("Origin ditolak."));
        }
    }
    if let Some(host_hdr) = headers.get(header::HOST).and_then(|v| v.to_str().ok()) {
        let host = host_hdr.split(':').next().unwrap_or("");
        if host != "127.0.0.1" && host != "localhost" {
            return Err(ApiError::forbidden("Host ditolak."));
        }
    }
    Ok(())
}

pub(crate) fn check_csrf(state: &AppState, headers: &HeaderMap) -> Result<(), ApiError> {
    check_local_origin(headers)?;
    let supplied = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let ok: bool = supplied.as_bytes().ct_eq(state.csrf_token.as_bytes()).into();
    if !ok {
        return Err(ApiError::forbidden("CSRF token tidak valid."));
    }
    Ok(())
}

async fn resolve_key(paths: &AppPaths, typed: Option<&str>, alias: Option<&str>) -> String {
    if let Some(k) = typed.map(str::trim).filter(|s| !s.is_empty()) {
        return k.to_owned();
    }
    if let Some(a) = alias.map(str::trim).filter(|s| !s.is_empty()) {
        return read_env_map(paths).await.remove(a).unwrap_or_default();
    }
    String::new()
}

async fn health() -> Json<Value> {
    Json(json!({ "ok": true, "runtime": "rust", "version": "0.3.0" }))
}

async fn get_csrf(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    check_local_origin(&headers)?;
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "ok": true, "csrf": &*state.csrf_token })),
    )
        .into_response())
}

async fn get_state(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    check_local_origin(&headers)?;
    let payload = build_state_payload(&state.paths).await;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(payload)).into_response())
}

async fn get_telemetry(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<TelemetryQuery>,
) -> Result<Response, ApiError> {
    check_local_origin(&headers)?;
    let range = q.days.as_deref().unwrap_or("all");
    let oc_args: Vec<&str> = match range {
        "1" | "0" => vec!["stats", "--days", "0", "--full", "--json"],
        "7" => vec!["stats", "--days", "7", "--full", "--json"],
        "30" => vec!["stats", "--days", "30", "--full", "--json"],
        _ => vec!["stats", "--all", "--full", "--json"],
    };

    let dd_exists = state.paths.deskdive_bin.is_file();
    let oc_exists = state.paths.opencode_bin.is_file();

    let (oc_res, dd_usage_res, dd_hist_res) = tokio::join!(
        async {
            if oc_exists {
                run_cmd(&state.paths, &state.paths.opencode_bin, &oc_args, None, 15, None).await
            } else {
                (127, String::new(), String::new())
            }
        },
        async {
            if dd_exists {
                run_cmd(&state.paths, &state.paths.deskdive_bin, &["usage", "--json"], None, 10, None).await
            } else {
                (127, String::new(), String::new())
            }
        },
        async {
            if dd_exists {
                run_cmd(&state.paths, &state.paths.deskdive_bin, &["history", "--json"], None, 10, None).await
            } else {
                (127, String::new(), String::new())
            }
        }
    );

    let opencode_stats: Value = if oc_res.0 == 0 && !oc_res.1.is_empty() {
        serde_json::from_str(&oc_res.1).unwrap_or_else(|_| json!(null))
    } else {
        json!(null)
    };

    let deskdive_usage: Value = if dd_usage_res.0 == 0 && !dd_usage_res.1.is_empty() {
        serde_json::from_str(&dd_usage_res.1).unwrap_or_else(|_| json!(null))
    } else {
        json!(null)
    };

    let deskdive_history: Value = if dd_hist_res.0 == 0 && !dd_hist_res.1.is_empty() {
        serde_json::from_str(&dd_hist_res.1).unwrap_or_else(|_| json!([]))
    } else {
        json!([])
    };

    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({
            "ok": true,
            "range": range,
            "opencode": opencode_stats,
            "deskdive_usage": deskdive_usage,
            "deskdive_history": deskdive_history,
        })),
    )
        .into_response())
}

async fn get_catalog(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    check_local_origin(&headers)?;
    let (base_state, oc_stats_res) = tokio::join!(
        build_state_payload(&state.paths),
        async {
            if state.paths.opencode_bin.is_file() {
                run_cmd(
                    &state.paths,
                    &state.paths.opencode_bin,
                    &["stats", "--all", "--models", "--json"],
                    None,
                    15,
                    None,
                )
                .await
            } else {
                (127, String::new(), String::new())
            }
        }
    );

    let mut usage_by_full_id: BTreeMap<String, (u64, u64, f64)> = BTreeMap::new();
    if oc_stats_res.0 == 0
        && !oc_stats_res.1.is_empty()
        && let Ok(parsed) = serde_json::from_str::<Value>(&oc_stats_res.1)
        && let Some(models_arr) = parsed.get("models").and_then(Value::as_array)
    {
        for entry in models_arr {
            let pid = entry
                .pointer("/model/providerID")
                .and_then(Value::as_str)
                .unwrap_or("");
            let mid = entry
                .pointer("/model/id")
                .and_then(Value::as_str)
                .unwrap_or("");
            if pid.is_empty() || mid.is_empty() {
                continue;
            }
            let steps = entry.get("steps").and_then(Value::as_u64).unwrap_or(0);
            let in_tok = entry.pointer("/tokens/input").and_then(Value::as_u64).unwrap_or(0);
            let out_tok = entry.pointer("/tokens/output").and_then(Value::as_u64).unwrap_or(0);
            let cache_tok = entry
                .pointer("/tokens/cache/read")
                .and_then(Value::as_u64)
                .unwrap_or(0);
            let cost = entry.get("cost").and_then(Value::as_f64).unwrap_or(0.0);
            let full = format!("{pid}/{mid}");
            let cur = usage_by_full_id.entry(full).or_insert((0, 0, 0.0));
            cur.0 += steps;
            cur.1 += in_tok + out_tok + cache_tok;
            cur.2 += cost;
        }
    }

    let oc_default = base_state
        .pointer("/opencode/default_model")
        .and_then(Value::as_str)
        .unwrap_or("");
    let dd_brain_alias = base_state
        .pointer("/deskdive/roles/brain")
        .and_then(Value::as_str)
        .unwrap_or("disabled");
    let dd_providers = base_state
        .pointer("/deskdive/providers")
        .and_then(Value::as_object);
    let oc_providers = base_state
        .pointer("/opencode/providers")
        .and_then(Value::as_object);

    let mut seen = BTreeSet::new();
    let mut items = Vec::new();

    if let Some(arr) = base_state
        .pointer("/opencode/all_models")
        .and_then(Value::as_array)
    {
        for raw in arr.iter().filter_map(Value::as_str) {
            let Some((prov, mid)) = raw.split_once('/') else {
                continue;
            };
            seen.insert(raw.to_owned());
            let is_builtin_free = prov == "opencode";
            let in_oc_custom = oc_providers.is_some_and(|m| m.contains_key(prov));
            let dd_prov_model = dd_providers
                .and_then(|m| m.get(prov))
                .and_then(|p| p.get("model"))
                .and_then(Value::as_str);
            let in_dd = dd_providers.is_some_and(|m| m.contains_key(prov));
            let is_dd_brain = dd_brain_alias == prov && dd_prov_model == Some(mid);
            let (steps, tokens, cost) = usage_by_full_id.get(raw).copied().unwrap_or((0, 0, 0.0));

            items.push(json!({
                "id": raw,
                "provider": prov,
                "model": mid,
                "source": if is_builtin_free { "opencode_free" } else if in_oc_custom { "custom_provider" } else { "opencode_catalog" },
                "inOpenCode": true,
                "inDeskDive": in_dd,
                "isDeskDiveAssigned": dd_prov_model == Some(mid),
                "isOpenCodeDefault": oc_default == raw,
                "isDeskDiveBrain": is_dd_brain,
                "modality": if infer_vision_capability(mid) { "vision" } else { "text" },
                "steps": steps,
                "tokens": tokens,
                "cost": cost,
            }));
        }
    }

    if let Some(dd_map) = dd_providers {
        for (prov, pval) in dd_map {
            let mid = pval.get("model").and_then(Value::as_str).unwrap_or("");
            if mid.is_empty() {
                continue;
            }
            let full = format!("{prov}/{mid}");
            if seen.contains(&full) {
                continue;
            }
            let (steps, tokens, cost) = usage_by_full_id.get(&full).copied().unwrap_or((0, 0, 0.0));
            items.push(json!({
                "id": full,
                "provider": prov,
                "model": mid,
                "source": "deskdive_only",
                "inOpenCode": false,
                "inDeskDive": true,
                "isDeskDiveAssigned": true,
                "isOpenCodeDefault": false,
                "isDeskDiveBrain": dd_brain_alias == prov,
                "modality": if infer_vision_capability(mid) { "vision" } else { "text" },
                "steps": steps,
                "tokens": tokens,
                "cost": cost,
            }));
        }
    }

    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "ok": true, "models": items })),
    )
        .into_response())
}

fn inspect_file_info(path: &Path) -> Value {
    match std::fs::metadata(path) {
        Ok(meta) => {
            let mode = meta.permissions().mode() & 0o777;
            json!({
                "path": path.display().to_string(),
                "exists": true,
                "mode": format!("0{mode:03o}"),
                "size_bytes": meta.len(),
            })
        }
        Err(_) => json!({
            "path": path.display().to_string(),
            "exists": false,
            "mode": null,
            "size_bytes": 0,
        }),
    }
}

async fn get_diagnostics(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    check_local_origin(&headers)?;
    let dd_exists = state.paths.deskdive_bin.is_file();
    let oc_exists = state.paths.opencode_bin.is_file();

    let (doctor_res, dd_ver_res, oc_ver_res) = tokio::join!(
        async {
            if dd_exists {
                run_cmd(&state.paths, &state.paths.deskdive_bin, &["doctor", "--json"], None, 15, None).await
            } else {
                (127, String::new(), String::new())
            }
        },
        async {
            if dd_exists {
                run_cmd(&state.paths, &state.paths.deskdive_bin, &["--version"], None, 5, None).await
            } else {
                (127, String::new(), String::new())
            }
        },
        async {
            if oc_exists {
                run_cmd(&state.paths, &state.paths.opencode_bin, &["--version"], None, 5, None).await
            } else {
                (127, String::new(), String::new())
            }
        },
    );

    let doctor: Value = if !doctor_res.1.is_empty() {
        serde_json::from_str(&doctor_res.1).unwrap_or_else(|_| json!(null))
    } else {
        json!(null)
    };

    let files = vec![
        inspect_file_info(&state.paths.opencode_json),
        inspect_file_info(&state.paths.deskdive_toml),
        inspect_file_info(&state.paths.deskdive_env),
        inspect_file_info(&state.paths.opencode_env_loader),
    ];

    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({
            "ok": true,
            "doctor": doctor,
            "versions": {
                "deskdive": if dd_ver_res.0 == 0 { dd_ver_res.1 } else { String::new() },
                "opencode": if oc_ver_res.0 == 0 { oc_ver_res.1 } else { String::new() },
                "manager": "ai-api-manager 0.3.0 (Rust Axum 0.8)"
            },
            "files": files,
        })),
    )
        .into_response())
}

async fn test_connection(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<TestRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let base_url = validate_url(req.base_url.as_deref().unwrap_or(""))?;
    let model = req.model.as_deref().unwrap_or("").trim();
    if model.is_empty() {
        return Err(ApiError::bad_request("Model ID wajib diisi untuk uji koneksi."));
    }
    if is_non_chat_model_id(model) {
        return Ok(Json(json!({
            "ok": false,
            "http_status": 422,
            "latency_ms": 0,
            "message": format!("Model '{model}' adalah model non-chat (audio/embedding/guardrail) dan tidak bisa di-prompt.")
        })));
    }
    let expect_ok_word = req.prompt.as_deref().map(str::trim).unwrap_or("").is_empty();
    let prompt = req
        .prompt
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Balas satu kata saja: OK");
    let api_key = resolve_key(&state.paths, req.api_key.as_deref(), req.alias.as_deref()).await;
    let url = format!("{base_url}/chat/completions");

    let mut builder = state
        .http
        .post(&url)
        .header("User-Agent", "AI-API-Manager/0.3-rs")
        .json(&json!({
            "model": model,
            "messages": [{ "role": "user", "content": prompt }],
            "max_tokens": 192
        }));
    if !api_key.is_empty() {
        builder = builder.bearer_auth(api_key);
    }

    let t0 = Instant::now();
    match builder.send().await {
        Ok(resp) => {
            let status = resp.status();
            let latency_ms = t0.elapsed().as_millis();
            let body = resp.text().await.unwrap_or_default();
            if status.is_success() {
                let parsed_json = serde_json::from_str::<Value>(&body).ok();
                let reply = parsed_json
                    .as_ref()
                    .and_then(|v| {
                        let msg = v.pointer("/choices/0/message")?;
                        msg.get("content")
                            .and_then(Value::as_str)
                            .filter(|s| !s.trim().is_empty())
                            .or_else(|| msg.get("reasoning_content").and_then(Value::as_str))
                            .map(|s| s.trim().chars().take(600).collect::<String>())
                    })
                    .unwrap_or_else(|| "(respons kosong)".to_owned());
                let usage = parsed_json
                    .as_ref()
                    .and_then(|v| v.get("usage").cloned())
                    .unwrap_or_else(|| json!(null));
                if is_classifier_score_reply(&reply, expect_ok_word) {
                    return Ok(Json(json!({
                        "ok": false,
                        "http_status": 422,
                        "latency_ms": latency_ms,
                        "reply": reply,
                        "usage": usage,
                        "message": format!("Model '{model}' mengembalikan skor probabilitas classifier ({reply}), bukan respons percakapan.")
                    })));
                }
                Ok(Json(json!({
                    "ok": true,
                    "http_status": status.as_u16(),
                    "latency_ms": latency_ms,
                    "reply": reply,
                    "usage": usage,
                    "message": format!("HTTP {} OK ({latency_ms} ms)", status.as_u16())
                })))
            } else {
                let snippet: String = body.chars().take(400).collect();
                Ok(Json(json!({
                    "ok": false,
                    "http_status": status.as_u16(),
                    "latency_ms": latency_ms,
                    "message": format!("HTTP {} ({latency_ms} ms): {snippet}", status.as_u16())
                })))
            }
        }
        Err(err) => {
            let latency_ms = t0.elapsed().as_millis();
            Ok(Json(json!({
                "ok": false,
                "http_status": 0,
                "latency_ms": latency_ms,
                "message": format!("Koneksi gagal ({latency_ms} ms): {err}")
            })))
        }
    }
}

async fn fetch_models(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<FetchModelsRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let base_url = validate_url(req.base_url.as_deref().unwrap_or(""))?;
    let api_key = resolve_key(&state.paths, req.api_key.as_deref(), req.alias.as_deref()).await;
    let url = format!("{base_url}/models");

    let mut builder = state
        .http
        .get(&url)
        .timeout(Duration::from_secs(15))
        .header("User-Agent", "AI-API-Manager/0.3-rs");
    if !api_key.is_empty() {
        builder = builder.bearer_auth(&api_key);
    }

    match builder.send().await {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                let snippet: String = text.chars().take(260).collect();
                return Ok(Json(json!({
                    "ok": false,
                    "message": format!("HTTP {}: {snippet}", status.as_u16())
                })));
            }
            let parsed: Value = serde_json::from_str(&text)
                .map_err(|e| ApiError::internal(format!("response JSON tidak valid: {e}")))?;
            let mut ids = BTreeSet::new();
            let mut filtered_non_chat = 0usize;
            if let Some(arr) = parsed.get("data").and_then(Value::as_array) {
                for item in arr {
                    if let Some(id) = item.get("id").and_then(Value::as_str) {
                        if is_non_chat_model_id(id) {
                            filtered_non_chat += 1;
                        } else {
                            ids.insert(id.to_owned());
                        }
                    }
                }
            }

            let candidates: Vec<String> = ids.into_iter().take(200).collect();
            if !req.verify_chat {
                let total = candidates.len();
                return Ok(Json(json!({
                    "ok": true,
                    "models": candidates,
                    "total": total,
                    "filteredNonChat": filtered_non_chat
                })));
            }

            // Probe candidate models with gentle concurrency (2) so free-tier gateways don't 429 on parallel bursts
            let sem = Arc::new(tokio::sync::Semaphore::new(2));
            let mut set = tokio::task::JoinSet::new();
            for candidate in candidates.into_iter().take(30) {
                let sem_c = Arc::clone(&sem);
                let http_c = state.http.clone();
                let url_c = base_url.clone();
                let key_c = api_key.clone();
                set.spawn(async move {
                    let _permit = sem_c.acquire_owned().await;
                    let ok = probe_chat_model(&http_c, &url_c, &key_c, &candidate, 10)
                        .await
                        .is_ok();
                    (candidate, ok)
                });
            }
            let mut verified = BTreeSet::new();
            let mut failed_probe = 0usize;
            while let Some(joined) = set.join_next().await {
                if let Ok((mid, true)) = joined {
                    verified.insert(mid);
                } else {
                    failed_probe += 1;
                }
            }
            let total = verified.len();
            let models: Vec<String> = verified.into_iter().collect();
            Ok(Json(json!({
                "ok": true,
                "models": models,
                "total": total,
                "filteredNonChat": filtered_non_chat,
                "failedProbe": failed_probe,
            })))
        }
        Err(err) => Ok(Json(json!({ "ok": false, "message": err.to_string() }))),
    }
}

async fn save_provider(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SaveProviderRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let alias = req.alias.as_deref().unwrap_or("").trim();
    if !is_valid_alias(alias) {
        return Err(ApiError::bad_request(
            "Alias hanya boleh huruf, angka, '-', '_' (maks 48 karakter).",
        ));
    }
    let name = req
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(alias);
    let base_url = validate_url(req.base_url.as_deref().unwrap_or(""))?;
    let models: Vec<&str> = req
        .models
        .as_deref()
        .unwrap_or("")
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    if models.is_empty() {
        return Err(ApiError::bad_request("Isi minimal 1 Model ID."));
    }
    if !req.save_open_code && !req.save_desk_dive {
        return Err(ApiError::bad_request(
            "Pilih minimal satu target: OpenCode atau DeskDive.",
        ));
    }

    let typed_key = req.api_key.as_deref().unwrap_or("").trim();
    let existing_key = read_env_map(&state.paths).await.remove(alias).unwrap_or_default();
    let key_changed = !typed_key.is_empty();
    let mut logs = Vec::new();

    if key_changed {
        let stdin_val = format!("{typed_key}\n");
        let (rc, _, err) = run_cmd(
            &state.paths,
            &state.paths.deskdive_bin,
            &["credential", "set", alias],
            Some(&stdin_val),
            10,
            None,
        )
        .await;
        if rc != 0 {
            return Err(ApiError::internal(format!(
                "Gagal menyimpan credential '{alias}': {err}"
            )));
        }
        logs.push(format!("Credential '{alias}' disimpan aman."));
    } else if existing_key.is_empty() {
        return Err(ApiError::bad_request(
            "API key wajib diisi untuk provider baru.",
        ));
    }

    if req.save_desk_dive {
        let dd_model = req
            .deskdive_model
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(models[0]);
        let _ = run_cmd(
            &state.paths,
            &state.paths.deskdive_bin,
            &["provider", "remove", alias],
            None,
            10,
            None,
        )
        .await;
        let (rc, _, err) = run_cmd(
            &state.paths,
            &state.paths.deskdive_bin,
            &[
                "provider",
                "add",
                alias,
                "--kind",
                "openai-compat",
                "--endpoint",
                &base_url,
                "--model",
                dd_model,
                "--credential-name",
                alias,
            ],
            None,
            10,
            None,
        )
        .await;
        if rc != 0 {
            return Err(ApiError::internal(format!(
                "Gagal mendaftarkan ke DeskDive: {err}"
            )));
        }
        logs.push(format!(
            "DeskDive provider '{alias}' diset ke model '{dd_model}'."
        ));
        if req.set_desk_dive_brain {
            let (rc_r, _, err_r) = run_cmd(
                &state.paths,
                &state.paths.deskdive_bin,
                &["provider", "route", "brain", alias],
                None,
                10,
                None,
            )
            .await;
            if rc_r != 0 {
                return Err(ApiError::internal(format!(
                    "Gagal mengatur DeskDive brain: {err_r}"
                )));
            }
            logs.push(format!("DeskDive role 'brain' diarahkan ke '{alias}'."));
        }
    }

    if req.save_open_code {
        ensure_opencode_env_loader(&state.paths)
            .await
            .map_err(|e| ApiError::internal(format!("gagal membuat env loader: {e}")))?;
        let env_name = env_var_name_for_alias(alias);
        let mut cfg = read_opencode_cfg(&state.paths).await;
        let models_map: serde_json::Map<String, Value> = models
            .iter()
            .map(|m| ((*m).to_owned(), json!({ "name": *m })))
            .collect();
        let entry = json!({
            "name": name,
            "package": "@ai-sdk/openai-compatible",
            "env": [env_name],
            "settings": {
                "baseURL": base_url,
                "apiKey": format!("{{env:{env_name}}}")
            },
            "models": Value::Object(models_map)
        });
        if let Some(root) = cfg.as_object_mut() {
            let providers = root
                .entry("providers")
                .or_insert_with(|| Value::Object(serde_json::Map::new()));
            if let Some(pmap) = providers.as_object_mut() {
                pmap.insert(alias.to_owned(), entry);
            }
            if req.set_open_code_default {
                root.insert("model".to_owned(), Value::String(format!("{alias}/{}", models[0])));
            }
        }
        write_opencode_cfg(&state.paths, cfg)
            .await
            .map_err(|e| ApiError::internal(format!("gagal menulis opencode.json: {e}")))?;
        reload_opencode_service(&state.paths, key_changed || existing_key.is_empty()).await;
        logs.push(format!(
            "OpenCode provider '{alias}' disimpan ({} model).",
            models.len()
        ));
        if req.set_open_code_default {
            logs.push(format!(
                "Model default OpenCode diset ke '{alias}/{}'.",
                models[0]
            ));
        }
    }

    let next_state = build_state_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": logs.join(" "),
        "state": next_state
    })))
}

async fn delete_provider(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<DeleteProviderRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let alias = req.alias.as_deref().unwrap_or("").trim();
    if !is_valid_alias(alias) {
        return Err(ApiError::bad_request("Alias tidak valid."));
    }
    let target = req.target.as_deref().unwrap_or("both");
    let mut logs = Vec::new();

    if target == "deskdive" || target == "both" {
        let (rc, _, _) = run_cmd(
            &state.paths,
            &state.paths.deskdive_bin,
            &["provider", "remove", alias],
            None,
            10,
            None,
        )
        .await;
        if rc == 0 {
            logs.push(format!("Dihapus dari DeskDive: '{alias}'."));
        }
    }

    if target == "opencode" || target == "both" {
        let mut cfg = read_opencode_cfg(&state.paths).await;
        let removed = cfg
            .get_mut("providers")
            .and_then(Value::as_object_mut)
            .and_then(|map| map.remove(alias))
            .is_some();
        if removed {
            let prefix = format!("{alias}/");
            if cfg
                .get("model")
                .and_then(Value::as_str)
                .is_some_and(|m| m.starts_with(&prefix))
                && let Some(root) = cfg.as_object_mut()
            {
                root.insert(
                    "model".to_owned(),
                    Value::String(DEFAULT_FALLBACK_MODEL.to_owned()),
                );
            }
            write_opencode_cfg(&state.paths, cfg)
                .await
                .map_err(|e| ApiError::internal(format!("gagal menulis opencode.json: {e}")))?;
            reload_opencode_service(&state.paths, false).await;
            logs.push(format!("Dihapus dari OpenCode: '{alias}'."));
        }
    }

    if req.remove_credential {
        let (rc, _, _) = run_cmd(
            &state.paths,
            &state.paths.deskdive_bin,
            &["credential", "remove", alias],
            None,
            10,
            None,
        )
        .await;
        if rc == 0 {
            let _ = ensure_opencode_env_loader(&state.paths).await;
            logs.push(format!("Credential '{alias}' dihapus."));
        }
    }

    let message = if logs.is_empty() {
        "Tidak ada perubahan.".to_owned()
    } else {
        logs.join(" ")
    };
    let next_state = build_state_payload(&state.paths).await;
    Ok(Json(json!({ "ok": true, "message": message, "state": next_state })))
}

async fn route_brain(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<RouteBrainRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let alias = req.alias.as_deref().unwrap_or("").trim();
    if !is_valid_alias(alias) {
        return Err(ApiError::bad_request("Alias tidak valid."));
    }
    let (rc, _, err) = run_cmd(
        &state.paths,
        &state.paths.deskdive_bin,
        &["provider", "route", "brain", alias],
        None,
        10,
        None,
    )
    .await;
    if rc != 0 {
        return Err(ApiError::internal(format!(
            "Gagal mengarahkan brain: {err}"
        )));
    }
    let next_state = build_state_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": format!("DeskDive role 'brain' sekarang memakai '{alias}'."),
        "state": next_state
    })))
}

async fn deskdive_use_model(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<DeskDiveUseModelRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let alias = req.alias.as_deref().unwrap_or("").trim();
    let model = req.model.as_deref().unwrap_or("").trim();
    if !is_valid_alias(alias) || model.is_empty() {
        return Err(ApiError::bad_request("Alias dan model wajib valid."));
    }

    let (rc_l, out_l, _) = run_cmd(
        &state.paths,
        &state.paths.deskdive_bin,
        &["provider", "list", "--json"],
        None,
        10,
        None,
    )
    .await;
    let endpoint = if rc_l == 0 {
        serde_json::from_str::<Value>(&out_l)
            .ok()
            .and_then(|v| {
                v.get("providers")?
                    .get(alias)?
                    .get("endpoint")?
                    .as_str()
                    .map(str::to_owned)
            })
    } else {
        None
    };

    let endpoint = match endpoint {
        Some(ep) if !ep.is_empty() => ep,
        _ => {
            let oc_cfg = read_opencode_cfg(&state.paths).await;
            oc_cfg
                .get("providers")
                .and_then(|p| p.get(alias))
                .and_then(|p| p.pointer("/settings/baseURL"))
                .and_then(Value::as_str)
                .map(str::to_owned)
                .ok_or_else(|| {
                    ApiError::bad_request(format!(
                        "Endpoint untuk provider '{alias}' tidak ditemukan."
                    ))
                })?
        }
    };

    let _ = run_cmd(
        &state.paths,
        &state.paths.deskdive_bin,
        &["provider", "remove", alias],
        None,
        10,
        None,
    )
    .await;
    let (rc_a, _, err_a) = run_cmd(
        &state.paths,
        &state.paths.deskdive_bin,
        &[
            "provider",
            "add",
            alias,
            "--kind",
            "openai-compat",
            "--endpoint",
            &endpoint,
            "--model",
            model,
            "--credential-name",
            alias,
        ],
        None,
        10,
        None,
    )
    .await;
    if rc_a != 0 {
        return Err(ApiError::internal(format!(
            "Gagal memperbarui model DeskDive: {err_a}"
        )));
    }
    let (rc_r, _, err_r) = run_cmd(
        &state.paths,
        &state.paths.deskdive_bin,
        &["provider", "route", "brain", alias],
        None,
        10,
        None,
    )
    .await;
    if rc_r != 0 {
        return Err(ApiError::internal(format!(
            "Gagal merutekan Brain DeskDive: {err_r}"
        )));
    }

    let next_state = build_state_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": format!("Brain DeskDive diarahkan ke '{alias}' dengan model '{model}'."),
        "state": next_state
    })))
}

async fn set_execution_mode(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ExecutionModeRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let mode = req.mode.as_deref().unwrap_or("").trim();
    if !matches!(mode, "dry_run" | "confirm_all" | "standard") {
        return Err(ApiError::bad_request("Mode tidak valid."));
    }
    let txt = tokio::fs::read_to_string(&state.paths.deskdive_toml)
        .await
        .map_err(|_| ApiError::bad_request("deskdive.toml tidak ditemukan."))?;
    let updated = update_execution_mode_toml(&txt, mode);
    let path = state.paths.deskdive_toml.clone();
    tokio::task::spawn_blocking(move || atomic_write_sync(&path, &updated, 0o600))
        .await
        .map_err(|e| ApiError::internal(e.to_string()))?
        .map_err(|e| ApiError::internal(e.to_string()))?;

    let next_state = build_state_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": format!("DeskDive execution_mode diubah ke '{mode}'."),
        "state": next_state
    })))
}

async fn set_opencode_default(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<OpenCodeDefaultRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let model = req.model.as_deref().unwrap_or("").trim();
    if model.is_empty() || !model.contains('/') {
        return Err(ApiError::bad_request("Format model harus provider/model-id."));
    }
    let mut cfg = read_opencode_cfg(&state.paths).await;
    if let Some(root) = cfg.as_object_mut() {
        root.insert("model".to_owned(), Value::String(model.to_owned()));
    }
    write_opencode_cfg(&state.paths, cfg)
        .await
        .map_err(|e| ApiError::internal(format!("gagal menulis opencode.json: {e}")))?;
    reload_opencode_service(&state.paths, false).await;

    let next_state = build_state_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": format!("Model default OpenCode diubah ke '{model}'."),
        "state": next_state
    })))
}

async fn opencode_pair(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let (rc, out, err) = run_cmd(
        &state.paths,
        &state.paths.opencode_bin,
        &["pair"],
        None,
        10,
        None,
    )
    .await;
    if rc != 0 {
        return Err(ApiError::internal(format!(
            "Gagal membuat link pairing: {err}"
        )));
    }
    let url = out
        .split_whitespace()
        .find(|tok| {
            (tok.starts_with("http://") || tok.starts_with("https://"))
                && tok.contains("/auth/connect/")
        })
        .ok_or_else(|| ApiError::internal("Link pairing tidak ditemukan di output opencode pair."))?;
    Ok(Json(json!({ "ok": true, "url": url })))
}

async fn service_action(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ServiceActionRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let action = req.action.as_deref().unwrap_or("").trim();
    let msg = match action {
        "reload" => {
            reload_opencode_service(&state.paths, false).await;
            "Konfigurasi OpenCode dimuat ulang."
        }
        "restart" => {
            reload_opencode_service(&state.paths, true).await;
            "Background service OpenCode berhasil di-restart."
        }
        "connect_mcp" => {
            let (rc, _, err) = run_cmd(
                &state.paths,
                &state.paths.deskdive_bin,
                &["connect", "opencode"],
                None,
                10,
                None,
            )
            .await;
            if rc != 0 {
                return Err(ApiError::internal(format!(
                    "Gagal menyambungkan MCP DeskDive: {err}"
                )));
            }
            reload_opencode_service(&state.paths, false).await;
            "Server MCP DeskDive didaftarkan ke OpenCode."
        }
        _ => return Err(ApiError::bad_request("Aksi service tidak dikenal.")),
    };
    let next_state = build_state_payload(&state.paths).await;
    Ok(Json(json!({ "ok": true, "message": msg, "state": next_state })))
}

async fn remove_single_model(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<RemoveModelRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let provider = req.provider.as_deref().unwrap_or("").trim();
    let model = req.model.as_deref().unwrap_or("").trim();
    if !is_valid_alias(provider) || model.is_empty() {
        return Err(ApiError::bad_request("Provider dan ID model wajib diisi."));
    }

    let mut cfg = read_opencode_cfg(&state.paths).await;
    let full_id = format!("{provider}/{model}");
    if let Some(root) = cfg.as_object_mut() {
        let providers = root
            .entry("providers")
            .or_insert_with(|| Value::Object(serde_json::Map::new()));
        if let Some(pmap) = providers.as_object_mut() {
            let pentry = pmap
                .entry(provider.to_owned())
                .or_insert_with(|| Value::Object(serde_json::Map::new()));
            if let Some(pobj) = pentry.as_object_mut() {
                let is_custom = pobj.contains_key("package") || pobj.contains_key("settings");
                let models_obj = pobj
                    .entry("models")
                    .or_insert_with(|| Value::Object(serde_json::Map::new()));
                if let Some(mmap) = models_obj.as_object_mut() {
                    if is_custom {
                        mmap.remove(model);
                        // Also mark disabled so canonical OpenCode providers (e.g. zai, groq) don't re-expose it
                        mmap.insert(model.to_owned(), json!({ "disabled": true }));
                    } else {
                        mmap.insert(model.to_owned(), json!({ "disabled": true }));
                    }
                }
            }
        }
        if root.get("model").and_then(Value::as_str) == Some(&full_id) {
            root.insert(
                "model".to_owned(),
                Value::String(DEFAULT_FALLBACK_MODEL.to_owned()),
            );
        }
    }

    write_opencode_cfg(&state.paths, cfg)
        .await
        .map_err(|e| ApiError::internal(format!("Gagal menyimpan opencode.json: {e}")))?;
    reload_opencode_service(&state.paths, false).await;

    let next_state = build_state_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": format!("Model '{full_id}' dihapus dari daftar aktif."),
        "state": next_state
    })))
}

async fn prune_broken_models(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<PruneModelsRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let target_alias = req
        .alias
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all");

    let env_map = read_env_map(&state.paths).await;
    let mut cfg = read_opencode_cfg(&state.paths).await;

    // Group models per provider: run providers in parallel, but serialize within each provider
    // so free-tier gateways with 1-request concurrency limits (e.g. ZRO) never false-429.
    let mut jobs_by_prov: BTreeMap<String, (String, String, Vec<String>)> = BTreeMap::new();
    if let Some(pmap) = cfg.get("providers").and_then(Value::as_object) {
        for (alias, pval) in pmap {
            if let Some(only) = target_alias
                && alias != only
            {
                continue;
            }
            let Some(pobj) = pval.as_object() else { continue };
            let is_custom = pobj.contains_key("package") || pobj.contains_key("settings");
            if !is_custom {
                continue;
            }
            let base_url = pobj
                .get("settings")
                .and_then(|s| s.get("baseURL"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned();
            if base_url.is_empty() {
                continue;
            }
            let key = env_map.get(alias).cloned().unwrap_or_default();
            let mut mids = Vec::new();
            if let Some(mmap) = pobj.get("models").and_then(Value::as_object) {
                for (mid, mval) in mmap {
                    let is_dis = mval
                        .get("disabled")
                        .and_then(Value::as_bool)
                        .unwrap_or(false);
                    if !is_dis {
                        mids.push(mid.clone());
                    }
                }
            }
            jobs_by_prov.insert(alias.clone(), (base_url, key, mids));
        }
    }

    let mut join_set = tokio::task::JoinSet::new();
    for (alias, (base_url, key, mids)) in jobs_by_prov {
        let http_c = state.http.clone();
        join_set.spawn(async move {
            let mut results = Vec::with_capacity(mids.len());
            for mid in mids {
                let res = probe_chat_model(&http_c, &base_url, &key, &mid, 14).await;
                results.push((mid, res));
            }
            (alias, results)
        });
    }

    let mut kept_by_prov: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut removed_list: Vec<Value> = Vec::new();

    while let Some(joined) = join_set.join_next().await {
        let Ok((alias, results)) = joined else { continue };
        let entry = kept_by_prov.entry(alias.clone()).or_default();
        for (mid, res) in results {
            match res {
                Ok(_) => entry.push(mid),
                Err(reason) => {
                    removed_list.push(json!({
                        "id": format!("{alias}/{mid}"),
                        "provider": alias,
                        "model": mid,
                        "reason": reason,
                    }));
                }
            }
        }
    }

    // Also inspect `opencode models` so we can disable unconfigured canonical slugs (e.g. paid zai/*)
    // and auto-loaded providers whose credentials error out (e.g. google/* without billing).
    let (_, raw_oc_models, _) = if state.paths.opencode_bin.is_file() {
        run_cmd(&state.paths, &state.paths.opencode_bin, &["models"], None, 10, None).await
    } else {
        (127, String::new(), String::new())
    };
    let oc_lines: Vec<String> = raw_oc_models
        .lines()
        .map(str::trim)
        .filter(|l| l.contains('/'))
        .map(str::to_owned)
        .collect();

    let mut disable_google = false;
    if target_alias.is_none() || target_alias == Some("google") {
        let has_google = oc_lines.iter().any(|l| l.starts_with("google/"));
        if has_google && state.paths.opencode_bin.is_file() {
            let test_google = oc_lines
                .iter()
                .find(|l| *l == "google/gemini-2.5-flash-lite" || *l == "google/gemini-flash-latest")
                .or_else(|| oc_lines.iter().find(|l| l.starts_with("google/")))
                .cloned();
            if let Some(gm) = test_google {
                let extra = opencode_env_overrides(&state.paths).await;
                let (rc, out, err) = run_cmd(
                    &state.paths,
                    &state.paths.opencode_bin,
                    &["run", "--model", &gm, "Balas satu kata: OK"],
                    None,
                    12,
                    Some(&extra),
                )
                .await;
                let combined = format!("{out}\n{err}");
                if rc != 0
                    || combined.contains("Error:")
                    || combined.contains("not available for this project")
                    || combined.contains("API key not valid")
                {
                    disable_google = true;
                    let count = oc_lines.iter().filter(|l| l.starts_with("google/")).count();
                    removed_list.push(json!({
                        "id": format!("google/* ({count} model)"),
                        "provider": "google",
                        "model": "*",
                        "reason": "Project Gemini API belum mengaktifkan tier/billing yang valid",
                    }));
                }
            }
        }
    }

    // Apply updates to opencode.json
    let mut first_working_full: Option<String> = None;
    for (prov, mids) in &kept_by_prov {
        let mut sorted = mids.clone();
        sorted.sort();
        if first_working_full.is_none()
            && let Some(first) = sorted.first()
        {
            first_working_full = Some(format!("{prov}/{first}"));
        }
    }

    if let Some(root) = cfg.as_object_mut() {
        if disable_google {
            let mut dis: BTreeSet<String> = root
                .get("disabled_providers")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(Value::as_str).map(str::to_owned).collect())
                .unwrap_or_default();
            dis.insert("google".to_owned());
            root.insert(
                "disabled_providers".to_owned(),
                Value::Array(dis.into_iter().map(Value::String).collect()),
            );
        }

        if let Some(pmap) = root.get_mut("providers").and_then(Value::as_object_mut) {
            for (prov, kept_mids) in &kept_by_prov {
                let Some(pobj) = pmap.get_mut(prov).and_then(Value::as_object_mut) else {
                    continue;
                };
                let kept_set: BTreeSet<&str> = kept_mids.iter().map(String::as_str).collect();
                let mut new_models = serde_json::Map::new();
                if let Some(old_models) = pobj.get("models").and_then(Value::as_object) {
                    for (mid, mval) in old_models {
                        if kept_set.contains(mid.as_str()) {
                            new_models.insert(mid.clone(), mval.clone());
                        } else {
                            new_models.insert(mid.clone(), json!({ "disabled": true }));
                        }
                    }
                }
                // Also disable any unconfigured built-in OpenCode slugs under this same provider alias
                let prefix = format!("{prov}/");
                for line in &oc_lines {
                    if let Some(mid) = line.strip_prefix(&prefix)
                        && !kept_set.contains(mid)
                        && !new_models.contains_key(mid)
                    {
                        new_models.insert(mid.to_owned(), json!({ "disabled": true }));
                    }
                }
                pobj.insert("models".to_owned(), Value::Object(new_models));
            }
        }

        // Check if active default model in opencode.json is broken/disabled
        let cur_default = root
            .get("model")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        let default_broken = cur_default.is_empty()
            || (disable_google && cur_default.starts_with("google/"))
            || cur_default.split_once('/').is_some_and(|(p, m)| {
                is_non_chat_model_id(m)
                    || kept_by_prov
                        .get(p)
                        .is_some_and(|kept| !kept.iter().any(|k| k == m))
            });
        if default_broken {
            let fallback = first_working_full
                .clone()
                .unwrap_or_else(|| DEFAULT_FALLBACK_MODEL.to_owned());
            root.insert("model".to_owned(), Value::String(fallback));
        }
    }

    write_opencode_cfg(&state.paths, cfg)
        .await
        .map_err(|e| ApiError::internal(format!("Gagal menyimpan opencode.json: {e}")))?;
    reload_opencode_service(&state.paths, false).await;

    // Repair DeskDive provider models & brain route if pointing to a broken model
    if state.paths.deskdive_bin.is_file() {
        let (rc_dd, out_dd, _) = run_cmd(
            &state.paths,
            &state.paths.deskdive_bin,
            &["provider", "list", "--json"],
            None,
            10,
            None,
        )
        .await;
        if rc_dd == 0
            && let Ok(dd_json) = serde_json::from_str::<Value>(&out_dd)
        {
            let brain_alias = dd_json
                .pointer("/routing/brain")
                .or_else(|| dd_json.pointer("/roles/brain"))
                .and_then(Value::as_str)
                .unwrap_or("disabled")
                .to_owned();

            if let Some(dd_provs) = dd_json.get("providers").and_then(Value::as_object) {
                for (prov, pinfo) in dd_provs {
                    let Some(kept) = kept_by_prov.get(prov) else { continue };
                    let cur_dd_model = pinfo.get("model").and_then(Value::as_str).unwrap_or("");
                    let endpoint = pinfo.get("endpoint").and_then(Value::as_str).unwrap_or("");
                    if !kept.is_empty() && !kept.iter().any(|k| k == cur_dd_model) && !endpoint.is_empty() {
                        let best = kept
                            .iter()
                            .find(|m| infer_vision_capability(m))
                            .or_else(|| kept.first())
                            .cloned()
                            .unwrap_or_default();
                        if !best.is_empty() {
                            let _ = run_cmd(
                                &state.paths,
                                &state.paths.deskdive_bin,
                                &["provider", "remove", prov],
                                None,
                                10,
                                None,
                            )
                            .await;
                            let _ = run_cmd(
                                &state.paths,
                                &state.paths.deskdive_bin,
                                &[
                                    "provider",
                                    "add",
                                    prov,
                                    "--kind",
                                    "openai-compat",
                                    "--endpoint",
                                    endpoint,
                                    "--model",
                                    &best,
                                    "--credential-name",
                                    prov,
                                ],
                                None,
                                10,
                                None,
                            )
                            .await;
                        }
                    } else if kept.is_empty() && brain_alias == *prov {
                        if let Some((healthy_prov, _)) =
                            kept_by_prov.iter().find(|(_, list)| !list.is_empty())
                        {
                            let _ = run_cmd(
                                &state.paths,
                                &state.paths.deskdive_bin,
                                &["provider", "route", "brain", healthy_prov],
                                None,
                                10,
                                None,
                            )
                            .await;
                        }
                    }
                }
            }
        }
    }

    let total_kept: usize = kept_by_prov.values().map(Vec::len).sum();
    let removed_count = removed_list.len();
    let next_state = build_state_payload(&state.paths).await;

    Ok(Json(json!({
        "ok": true,
        "keptCount": total_kept,
        "removedCount": removed_count,
        "removed": removed_list,
        "message": if removed_count == 0 {
            format!("Seluruh {total_kept} model kustom lolos verifikasi prompt dan tidak ada model error.")
        } else {
            format!("Dibersihkan {removed_count} model non-chat/error; tersisa {total_kept} model kustom yang lolos uji prompt.")
        },
        "state": next_state
    })))
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    let mut term = match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
        Ok(s) => Some(s),
        Err(_) => None,
    };
    tokio::select! {
        () = ctrl_c => {}
        () = async {
            if let Some(ref mut sig) = term {
                sig.recv().await;
            } else {
                std::future::pending::<()>().await;
            }
        } => {}
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let port = std::env::var("AI_API_MANAGER_PORT")
        .ok()
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(DEFAULT_PORT);
    let paths = AppPaths::discover()?;
    if let Err(err) = skills::sync_all_agy_skills_blocking(&paths.home, false) {
        eprintln!("Initial skill sync warning: {err}");
    }
    let csrf_token = Arc::<str>::from(load_or_create_csrf_token(&paths.home)?);
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(25))
        .pool_max_idle_per_host(4)
        .build()?;

    let index_file = paths.dist_dir.join("index.html");
    let spa_service = ServeDir::new(&paths.dist_dir).fallback(ServeFile::new(index_file));

    let state = AppState {
        csrf_token,
        http,
        paths,
    };

    failover::spawn_smart_rank_scheduler(state.clone());

    let app = Router::new()
        .route("/health", get(health))
        .route("/api/csrf", get(get_csrf))
        .route("/api/state", get(get_state))
        .route("/api/telemetry", get(get_telemetry))
        .route("/api/catalog", get(get_catalog))
        .route("/api/diagnostics", get(get_diagnostics))
        .route("/api/test", post(test_connection))
        .route("/api/fetch-models", post(fetch_models))
        .route("/api/provider/save", post(save_provider))
        .route("/api/provider/delete", post(delete_provider))
        .route("/api/deskdive/route-brain", post(route_brain))
        .route("/api/deskdive/use-model", post(deskdive_use_model))
        .route("/api/deskdive/execution-mode", post(set_execution_mode))
        .route("/api/opencode/default-model", post(set_opencode_default))
        .route("/api/opencode/pair", post(opencode_pair))
        .route("/api/opencode/service", post(service_action))
        .route("/api/models/prune", post(prune_broken_models))
        .route("/api/models/remove", post(remove_single_model))
        .route("/api/skills", get(skills::list_skills))
        .route("/api/skills/detail", get(skills::get_skill_detail))
        .route("/api/skills/sync", post(skills::sync_skills))
        .route("/api/skills/save", post(skills::save_skill))
        .route("/api/skills/import-url", post(skills::import_skill_from_url))
        .route("/api/skills/permission", post(skills::set_skill_permission))
        .route("/api/skills/delete", post(skills::delete_skill))
        .route("/api/deskdive/memory", post(skills::manage_deskdive_memory))
        .route("/api/setup/status", get(setup::get_setup_status))
        .route("/api/setup/run-action", post(setup::run_setup_action))
        .route("/api/setup/git-remote", post(setup::save_git_remote))
        .route("/api/setup/export-blueprint", get(setup::export_blueprint))
        .route("/api/setup/import-blueprint", post(setup::import_blueprint))
        .route("/api/failover/status", get(failover::get_failover_status))
        .route("/api/failover/save", post(failover::save_failover_config))
        .route("/api/failover/reset-cooldowns", post(failover::reset_failover_cooldowns))
        .route("/api/failover/smart-rank", post(failover::run_smart_rank_endpoint))
        .route("/api/failover/auto-probe", post(failover::save_auto_probe_schedule))
        .route("/api/failover/keys/add", post(failover::add_key_account))
        .route("/api/failover/keys/switch", post(failover::switch_key_account))
        .route("/api/failover/keys/remove", post(failover::remove_key_account))
        .fallback_service(spa_service)
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .with_state(state);

    let addr: SocketAddr = format!("{HOST}:{port}").parse()?;
    let listener = tokio::net::TcpListener::bind(addr).await?;
    println!("AI API Manager (Rust Editorial Dashboard) running on http://{addr}");
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alias_validation_accepts_expected_and_rejects_bad() {
        assert!(is_valid_alias("zai"));
        assert!(is_valid_alias("openrouter-free_1"));
        assert!(!is_valid_alias(""));
        assert!(!is_valid_alias("-bad"));
        assert!(!is_valid_alias("a/b"));
        assert!(!is_valid_alias("foo bar"));
    }

    #[test]
    fn url_validation_strips_trailing_slash() {
        assert_eq!(
            validate_url("https://api.z.ai/api/paas/v4/").ok().as_deref(),
            Some("https://api.z.ai/api/paas/v4")
        );
        assert!(validate_url("ftp://example.com").is_err());
        assert!(validate_url("https://").is_err());
    }

    #[test]
    fn env_parsing_and_quoting_round_trip() {
        let parsed = parse_env_map("zai='abc.123'\n# comment\nfoo=\"bar baz\"\n");
        assert_eq!(parsed.get("zai").map(String::as_str), Some("abc.123"));
        assert_eq!(parsed.get("foo").map(String::as_str), Some("bar baz"));
        assert_eq!(shell_single_quote("it's"), "'it'\\''s'");
    }

    #[test]
    fn mask_key_never_exposes_middle() {
        assert_eq!(mask_key("1234567890abcdef"), "1234...cdef (16 chars)");
        assert_eq!(mask_key("short"), "saved (5 chars)");
    }

    #[test]
    fn toml_execution_mode_update_replaces_in_place() {
        let input = "[control]\nexecution_mode = \"dry_run\"\npacing = \"standard\"\n";
        let out = update_execution_mode_toml(input, "standard");
        assert!(out.contains("execution_mode = \"standard\""));
        assert!(!out.contains("dry_run"));
        assert_eq!(parse_execution_mode(&out).as_deref(), Some("standard"));
    }

    #[test]
    fn vision_inference_detects_multimodal_models() {
        assert!(infer_vision_capability("glm-4.6v-flash"));
        assert!(infer_vision_capability("nemotron-3.5-super-vl-free"));
        assert!(!infer_vision_capability("deepseek-v4.1-flash-free"));
    }

    #[test]
    fn non_chat_and_classifier_detection_catches_unpromptable_models() {
        assert!(is_non_chat_model_id("whisper-large-v3-turbo"));
        assert!(is_non_chat_model_id("canopylabs/orpheus-v1-english"));
        assert!(is_non_chat_model_id("meta-llama/llama-prompt-guard-2-86m"));
        assert!(!is_non_chat_model_id("openai/gpt-oss-120b"));
        assert!(!is_non_chat_model_id("openai/gpt-oss-safeguard-20b"));
        assert!(is_classifier_score_reply("0.0007623170968145132", true));
        assert!(is_classifier_score_reply("0.0007623170968145132", false));
        assert!(!is_classifier_score_reply("4", false));
        assert!(!is_classifier_score_reply("OK", true));
    }
}
