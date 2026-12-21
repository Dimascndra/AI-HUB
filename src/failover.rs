//! Cross-provider failover, dynamic Smart-Rank latency probing, and multi-key rotation
//! management for OpenCode.
//!
//! Manages `~/.config/opencode/opencode-key-rotator.json` (`0600`), registers
//! `@calvinti12/opencode-key-rotator` non-destructively in `opencode.json`,
//! executes gentle sequential-per-provider Smart-Rank probes (with an optional
//! background scheduler), and wraps native `opencode auth` for multi-key accounts
//! without ever exposing or persisting raw API keys in Git or Blueprint exports.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::Json;
use axum::extract::State;
use axum::http::HeaderMap;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::Mutex;

use crate::{
    ApiError, AppPaths, AppState, PRESETS, atomic_write_sync, check_csrf, check_local_origin,
    probe_chat_model, read_env_map, read_opencode_cfg, reload_opencode_service, run_cmd,
    write_opencode_cfg,
};

pub const ROTATOR_PLUGIN_ID: &str = "@calvinti12/opencode-key-rotator";

const DEFAULT_PATTERNS: &[&str] = &[
    "\\b429\\b",
    "rate\\s*limit",
    "quota",
    "resource exhausted",
    "usage limit",
    "insufficient quota",
];

const DEFAULT_MAX_RETRIES: u64 = 5;
const DEFAULT_DELAY_MS: u64 = 30_000;
const MAX_LIST_ITEMS: usize = 64;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CooldownEntry {
    pub provider: String,
    pub until_ms: i64,
    pub remaining_secs: i64,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RotationLogEntry {
    pub timestamp: String,
    pub provider: String,
    pub decision: String,
    pub failure_kind: String,
    pub previous_alias: String,
    pub active_alias: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyAccountSummary {
    pub id: String,
    pub integration_id: String,
    pub label: String,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartRankResult {
    pub model_ref: String,
    pub provider: String,
    pub model: String,
    pub ok: bool,
    pub http_status: u16,
    pub latency_ms: u64,
    pub error: String,
    pub checked_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartRankState {
    #[serde(default)]
    pub auto_probe_minutes: u64,
    #[serde(default)]
    pub last_probe_at: Option<u64>,
    #[serde(default)]
    pub last_summary: String,
    #[serde(default)]
    pub results: Vec<SmartRankResult>,
}

impl Default for SmartRankState {
    fn default() -> Self {
        Self {
            auto_probe_minutes: 0,
            last_probe_at: None,
            last_summary: String::new(),
            results: Vec::new(),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveFailoverRequest {
    pub enabled: Option<bool>,
    pub patterns: Option<Vec<String>>,
    pub preferences: Option<Vec<String>>,
    pub avoid: Option<Vec<String>>,
    pub max_retries: Option<u64>,
    pub delay_ms: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoProbeRequest {
    pub auto_probe_minutes: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddKeyAccountRequest {
    pub provider: Option<String>,
    pub label: Option<String>,
    pub api_key: Option<String>,
    #[serde(default)]
    pub set_active: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwitchKeyAccountRequest {
    pub provider: Option<String>,
    pub credential_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoveKeyAccountRequest {
    pub provider: Option<String>,
    pub credential_id: Option<String>,
}

pub fn key_rotator_path(paths: &AppPaths) -> PathBuf {
    paths.home.join(".config/opencode/opencode-key-rotator.json")
}

pub fn failover_state_path(paths: &AppPaths) -> PathBuf {
    paths
        .home
        .join(".local/share/opencode/cross-provider-failover-state.json")
}

pub fn rotation_log_path(paths: &AppPaths) -> PathBuf {
    paths
        .home
        .join(".local/share/opencode/keys/rotation.log.jsonl")
}

pub fn smart_rank_state_path(paths: &AppPaths) -> PathBuf {
    paths.home.join(".local/state/ai-hub/smart-rank.json")
}

fn now_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn probe_mutex() -> Arc<Mutex<()>> {
    static LOCK: std::sync::OnceLock<Arc<Mutex<()>>> = std::sync::OnceLock::new();
    LOCK.get_or_init(|| Arc::new(Mutex::new(()))).clone()
}

pub fn is_valid_provider_model_ref(raw: &str) -> bool {
    let s = raw.trim();
    if s.is_empty() || s.len() > 160 {
        return false;
    }
    if s.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    let Some((prov, model)) = s.split_once('/') else {
        return false;
    };
    !prov.is_empty() && !model.is_empty()
}

fn is_valid_provider_id(raw: &str) -> bool {
    let s = raw.trim();
    !s.is_empty()
        && s.len() <= 48
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn is_valid_cred_id(raw: &str) -> bool {
    let s = raw.trim();
    !s.is_empty()
        && s.len() <= 80
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

pub fn default_rotator_config() -> Value {
    json!({
        "rotation": {
            "enabled": true,
            "patterns": DEFAULT_PATTERNS,
        },
        "failover": {
            "preferences": [
                "nvidia/qwen/qwen4-35b-a3b",
                "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b",
                "nvidia/nvidia/nemotron-3.5-lightning-30b-a3b",
                "groq/openai/gpt-oss-120b",
                "groq/qwen/qwen3.8-27b",
                "zro-moonmath-ai/deepseek-v4.1-flash",
                "openrouter/nvidia/nemotron-3.5-super-vl:free",
                "openrouter/openrouter/free"
            ],
            "agentPreferences": {},
            "avoid": []
        },
        "overload": {
            "maxRetries": DEFAULT_MAX_RETRIES,
            "delayMs": DEFAULT_DELAY_MS
        }
    })
}

fn sanitize_string_list(raw: Option<&Value>, filter_model_ref: bool) -> Vec<String> {
    let Some(arr) = raw.and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in arr {
        let Some(s) = item.as_str() else { continue };
        let trimmed = s.trim();
        if trimmed.is_empty() || trimmed.len() > 200 {
            continue;
        }
        if filter_model_ref && !is_valid_provider_model_ref(trimmed) {
            continue;
        }
        if !out.iter().any(|x: &String| x == trimmed) {
            out.push(trimmed.to_owned());
        }
        if out.len() >= MAX_LIST_ITEMS {
            break;
        }
    }
    out
}

/// Normalizes an `opencode-key-rotator.json` document into strictly safe config fields,
/// preventing arbitrary or secret fields from entering blueprints or disk writes.
pub fn sanitize_rotator_config(raw: &Value) -> Value {
    let enabled = raw
        .pointer("/rotation/enabled")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let mut patterns = sanitize_string_list(raw.pointer("/rotation/patterns"), false);
    if patterns.is_empty() {
        patterns = DEFAULT_PATTERNS.iter().map(|s| (*s).to_owned()).collect();
    }
    let preferences = sanitize_string_list(raw.pointer("/failover/preferences"), true);
    let avoid = sanitize_string_list(raw.pointer("/failover/avoid"), true);

    let mut clean_agent_prefs = serde_json::Map::new();
    if let Some(ap) = raw
        .pointer("/failover/agentPreferences")
        .and_then(Value::as_object)
    {
        for (agent, list_val) in ap {
            let trimmed_agent = agent.trim();
            if trimmed_agent.is_empty() || trimmed_agent.len() > 48 {
                continue;
            }
            let cleaned = sanitize_string_list(Some(list_val), true);
            if !cleaned.is_empty() {
                clean_agent_prefs.insert(
                    trimmed_agent.to_owned(),
                    Value::Array(cleaned.into_iter().map(Value::String).collect()),
                );
            }
        }
    }

    let max_retries = raw
        .pointer("/overload/maxRetries")
        .and_then(Value::as_u64)
        .unwrap_or(DEFAULT_MAX_RETRIES)
        .clamp(0, 20);
    let delay_ms = raw
        .pointer("/overload/delayMs")
        .and_then(Value::as_u64)
        .unwrap_or(DEFAULT_DELAY_MS)
        .clamp(1_000, 300_000);

    json!({
        "rotation": {
            "enabled": enabled,
            "patterns": patterns,
        },
        "failover": {
            "preferences": preferences,
            "agentPreferences": Value::Object(clean_agent_prefs),
            "avoid": avoid,
        },
        "overload": {
            "maxRetries": max_retries,
            "delayMs": delay_ms,
        }
    })
}

pub async fn read_rotator_config(paths: &AppPaths) -> (Value, bool) {
    let path = key_rotator_path(paths);
    match tokio::fs::read_to_string(&path).await {
        Ok(txt) => match serde_json::from_str::<Value>(&txt) {
            Ok(v) => (sanitize_rotator_config(&v), true),
            Err(_) => (default_rotator_config(), true),
        },
        Err(_) => (default_rotator_config(), false),
    }
}

async fn write_rotator_config(paths: &AppPaths, cfg: &Value) -> anyhow::Result<()> {
    let clean = sanitize_rotator_config(cfg);
    let rendered = format!("{}\n", serde_json::to_string_pretty(&clean)?);
    let target = key_rotator_path(paths);
    tokio::task::spawn_blocking(move || atomic_write_sync(&target, &rendered, 0o600)).await??;
    Ok(())
}

async fn read_smart_rank_state(paths: &AppPaths) -> SmartRankState {
    let path = smart_rank_state_path(paths);
    match tokio::fs::read_to_string(&path).await {
        Ok(txt) => serde_json::from_str::<SmartRankState>(&txt).unwrap_or_default(),
        Err(_) => SmartRankState::default(),
    }
}

async fn write_smart_rank_state(paths: &AppPaths, st: &SmartRankState) -> anyhow::Result<()> {
    let rendered = format!("{}\n", serde_json::to_string_pretty(st)?);
    let path = smart_rank_state_path(paths);
    tokio::task::spawn_blocking(move || atomic_write_sync(&path, &rendered, 0o600)).await??;
    Ok(())
}

pub fn ensure_rotator_plugin_in_opencode(cfg: &mut Value) {
    let Some(root) = cfg.as_object_mut() else {
        return;
    };
    let plugins = root
        .entry("plugins")
        .or_insert_with(|| Value::Array(Vec::new()));
    if let Some(arr) = plugins.as_array_mut() {
        let exists = arr.iter().any(|v| v.as_str() == Some(ROTATOR_PLUGIN_ID));
        if !exists {
            arr.push(Value::String(ROTATOR_PLUGIN_ID.to_owned()));
        }
    }
}

pub fn is_rotator_plugin_registered(cfg: &Value) -> bool {
    cfg.get("plugins")
        .and_then(Value::as_array)
        .is_some_and(|arr| arr.iter().any(|v| v.as_str() == Some(ROTATOR_PLUGIN_ID)))
}

fn parse_cooldowns(state_val: &Value, now_ms: i64) -> Vec<CooldownEntry> {
    let Some(map) = state_val.get("cooldowns").and_then(Value::as_object) else {
        return Vec::new();
    };
    let mut list = Vec::new();
    for (prov, v) in map {
        let Some(until_f) = v.as_f64() else { continue };
        let until_ms = until_f.round() as i64;
        let remaining_ms = until_ms - now_ms;
        let active = remaining_ms > 0;
        let remaining_secs = if active {
            (remaining_ms + 999) / 1000
        } else {
            0
        };
        list.push(CooldownEntry {
            provider: prov.clone(),
            until_ms,
            remaining_secs,
            active,
        });
    }
    list.sort_by(|a, b| {
        b.remaining_secs
            .cmp(&a.remaining_secs)
            .then_with(|| a.provider.cmp(&b.provider))
    });
    list
}

fn parse_rotation_log(text: &str) -> Vec<RotationLogEntry> {
    let mut rows = Vec::new();
    for raw in text.lines().rev() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        let Ok(v) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        let get_str = |k: &str| {
            v.get(k)
                .and_then(Value::as_str)
                .unwrap_or("")
                .chars()
                .take(180)
                .collect::<String>()
        };
        rows.push(RotationLogEntry {
            timestamp: get_str("timestamp"),
            provider: get_str("providerID"),
            decision: get_str("decision"),
            failure_kind: get_str("failureKind"),
            previous_alias: get_str("previousAlias"),
            active_alias: get_str("activeAlias"),
            reason: get_str("reason"),
        });
        if rows.len() >= 30 {
            break;
        }
    }
    rows
}

/// Calls `opencode auth export`, immediately strips secret values in memory,
/// and returns safe account summaries (plus optional active-key lookup strictly in memory).
async fn load_auth_accounts(
    paths: &AppPaths,
) -> (Vec<KeyAccountSummary>, BTreeMap<String, String>) {
    if !paths.opencode_bin.is_file() {
        return (Vec::new(), BTreeMap::new());
    }
    let (rc, out, _) = run_cmd(
        paths,
        &paths.opencode_bin,
        &["auth", "export"],
        None,
        10,
        None,
    )
    .await;
    if rc != 0 || out.trim().is_empty() {
        return (Vec::new(), BTreeMap::new());
    }
    let Ok(Value::Array(items)) = serde_json::from_str::<Value>(&out) else {
        return (Vec::new(), BTreeMap::new());
    };
    let mut summaries = Vec::with_capacity(items.len());
    let mut active_keys = BTreeMap::new();
    for item in items {
        let id = item
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        let integration_id = item
            .get("integrationID")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        let label = item
            .get("label")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        let active = item
            .get("active")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if id.is_empty() || integration_id.is_empty() {
            continue;
        }
        if active {
            if let Some(key_val) = item
                .pointer("/value/key")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
            {
                active_keys.insert(integration_id.clone(), key_val.to_owned());
            }
        }
        summaries.push(KeyAccountSummary {
            id,
            integration_id,
            label,
            active,
        });
    }
    summaries.sort_by(|a, b| {
        a.integration_id
            .cmp(&b.integration_id)
            .then_with(|| b.active.cmp(&a.active))
            .then_with(|| a.label.cmp(&b.label))
    });
    (summaries, active_keys)
}

fn parse_deskdive_endpoints(toml_text: &str) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    let mut cur_provider: Option<String> = None;
    for raw in toml_text.lines() {
        let line = raw.trim();
        if line.starts_with('[') && line.ends_with(']') {
            let section = &line[1..line.len() - 1];
            cur_provider = section
                .strip_prefix("providers.")
                .map(|s| s.trim().to_owned());
            continue;
        }
        if let Some(ref prov) = cur_provider
            && let Some(rest) = line.strip_prefix("endpoint")
            && let Some(eq) = rest.trim_start().strip_prefix('=')
        {
            let url = eq.trim().trim_matches('"').trim_matches('\'');
            if !url.is_empty() {
                out.insert(prov.clone(), url.trim_end_matches('/').to_owned());
            }
        }
    }
    out
}

fn resolve_provider_endpoint(
    provider: &str,
    oc_cfg: &Value,
    dd_endpoints: &BTreeMap<String, String>,
) -> Option<String> {
    for root_key in ["providers", "provider"] {
        if let Some(url) = oc_cfg
            .get(root_key)
            .and_then(|m| m.get(provider))
            .and_then(|p| {
                p.pointer("/settings/baseURL")
                    .or_else(|| p.pointer("/options/baseURL"))
            })
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
        {
            return Some(url.trim().trim_end_matches('/').to_owned());
        }
    }
    if let Some(url) = dd_endpoints.get(provider) {
        return Some(url.clone());
    }
    if provider == "zro-moonmath-ai" {
        return Some("https://zro.moonmath.ai/v1".to_owned());
    }
    PRESETS
        .iter()
        .find(|p| p.id == provider && !p.base_url.is_empty())
        .map(|p| p.base_url.trim_end_matches('/').to_owned())
}

/// Pure reordering logic: healthy models sorted ascending by latency (tie keeps original order),
/// failed models demoted temporarily to the bottom (never deleted or moved to `avoid`).
pub fn rank_preferences_by_probe(
    original_prefs: &[String],
    results: &[SmartRankResult],
) -> Vec<String> {
    let result_map: BTreeMap<&str, &SmartRankResult> = results
        .iter()
        .map(|r| (r.model_ref.as_str(), r))
        .collect();

    let mut healthy: Vec<(u64, usize, String)> = Vec::new();
    let mut untested: Vec<(usize, String)> = Vec::new();
    let mut failed: Vec<(usize, String)> = Vec::new();

    for (idx, model_ref) in original_prefs.iter().enumerate() {
        match result_map.get(model_ref.as_str()) {
            Some(r) if r.ok => healthy.push((r.latency_ms, idx, model_ref.clone())),
            Some(_) => failed.push((idx, model_ref.clone())),
            None => untested.push((idx, model_ref.clone())),
        }
    }

    healthy.sort_by_key(|(lat, idx, _)| (*lat, *idx));
    untested.sort_by_key(|(idx, _)| *idx);
    failed.sort_by_key(|(idx, _)| *idx);

    let mut out = Vec::with_capacity(original_prefs.len());
    out.extend(healthy.into_iter().map(|(_, _, m)| m));
    out.extend(untested.into_iter().map(|(_, m)| m));
    out.extend(failed.into_iter().map(|(_, m)| m));
    out
}

async fn collect_available_models(paths: &AppPaths, oc_cfg: &Value) -> Vec<String> {
    let mut set = BTreeSet::new();
    if paths.opencode_bin.is_file() {
        let (rc, out, _) =
            run_cmd(paths, &paths.opencode_bin, &["models"], None, 10, None).await;
        if rc == 0 {
            for line in out.lines() {
                let m = line.trim();
                if is_valid_provider_model_ref(m) {
                    set.insert(m.to_owned());
                }
            }
        }
    }
    if let Some(provs) = oc_cfg
        .get("providers")
        .or_else(|| oc_cfg.get("provider"))
        .and_then(Value::as_object)
    {
        for (prov, pval) in provs {
            if let Some(models) = pval.get("models").and_then(Value::as_object) {
                for (mid, mval) in models {
                    let disabled = mval
                        .get("disabled")
                        .and_then(Value::as_bool)
                        .unwrap_or(false);
                    if !disabled {
                        let full = format!("{prov}/{mid}");
                        if is_valid_provider_model_ref(&full) {
                            set.insert(full);
                        }
                    }
                }
            }
        }
    }
    set.into_iter().collect()
}

pub async fn run_smart_rank_internal(state: &AppState) -> Result<(SmartRankState, bool, String), ApiError> {
    let lock = probe_mutex();
    let _guard = lock
        .try_lock()
        .map_err(|_| ApiError::bad_request("Probe Smart-Rank sedang berjalan, tunggu sebentar."))?;

    let (mut cfg, _) = read_rotator_config(&state.paths).await;
    let prefs = sanitize_string_list(cfg.pointer("/failover/preferences"), true);
    if prefs.is_empty() {
        return Err(ApiError::bad_request(
            "Daftar failover.preferences masih kosong. Tambahkan minimal 1 model terlebih dahulu.",
        ));
    }

    let (oc_cfg, dd_toml, env_map, (_, auth_keys)) = tokio::join!(
        read_opencode_cfg(&state.paths),
        tokio::fs::read_to_string(&state.paths.deskdive_toml),
        read_env_map(&state.paths),
        load_auth_accounts(&state.paths),
    );
    let dd_endpoints = parse_deskdive_endpoints(&dd_toml.unwrap_or_default());

    // Group preferences by provider so probes run sequentially inside each provider
    // (avoiding free-tier concurrency 429s) while running different providers in parallel.
    let mut by_provider: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for model_ref in &prefs {
        if let Some((prov, _)) = model_ref.split_once('/') {
            by_provider
                .entry(prov.to_owned())
                .or_default()
                .push(model_ref.clone());
        }
    }

    let mut handles = Vec::new();
    let checked_at = now_unix_secs();

    for (prov, refs) in by_provider {
        let http = state.http.clone();
        let endpoint = resolve_provider_endpoint(&prov, &oc_cfg, &dd_endpoints);
        let api_key = env_map
            .get(&prov)
            .filter(|s| !s.is_empty())
            .cloned()
            .or_else(|| auth_keys.get(&prov).cloned())
            .unwrap_or_default();

        handles.push(tokio::spawn(async move {
            let mut results = Vec::with_capacity(refs.len());
            for model_ref in refs {
                let model_id = model_ref
                    .split_once('/')
                    .map(|(_, m)| m.to_owned())
                    .unwrap_or_default();
                let Some(ref base_url) = endpoint else {
                    results.push(SmartRankResult {
                        model_ref,
                        provider: prov.clone(),
                        model: model_id,
                        ok: false,
                        http_status: 0,
                        latency_ms: 0,
                        error: format!("Endpoint untuk provider '{prov}' belum ditemukan"),
                        checked_at,
                    });
                    continue;
                };
                if api_key.is_empty() {
                    results.push(SmartRankResult {
                        model_ref,
                        provider: prov.clone(),
                        model: model_id,
                        ok: false,
                        http_status: 0,
                        latency_ms: 0,
                        error: format!("API key untuk provider '{prov}' belum tersimpan"),
                        checked_at,
                    });
                    continue;
                }
                match probe_chat_model(&http, base_url, &api_key, &model_id, 14).await {
                    Ok((code, latency_ms, _)) => {
                        results.push(SmartRankResult {
                            model_ref,
                            provider: prov.clone(),
                            model: model_id,
                            ok: true,
                            http_status: code,
                            latency_ms: latency_ms as u64,
                            error: String::new(),
                            checked_at,
                        });
                    }
                    Err(err_msg) => {
                        let status_code = err_msg
                            .strip_prefix("HTTP ")
                            .and_then(|s| s.split(':').next())
                            .and_then(|n| n.trim().parse::<u16>().ok())
                            .unwrap_or(0);
                        results.push(SmartRankResult {
                            model_ref,
                            provider: prov.clone(),
                            model: model_id,
                            ok: false,
                            http_status: status_code,
                            latency_ms: 0,
                            error: err_msg.chars().take(160).collect(),
                            checked_at,
                        });
                    }
                }
                // Gentle gap between probes on the same provider
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
            results
        }));
    }

    let mut all_results = Vec::new();
    for handle in handles {
        if let Ok(group) = handle.await {
            all_results.extend(group);
        }
    }

    let reordered = rank_preferences_by_probe(&prefs, &all_results);
    let changed = reordered != prefs;

    // Sort results to match the final preference order for easy reading
    let order_index: BTreeMap<&str, usize> = reordered
        .iter()
        .enumerate()
        .map(|(i, m)| (m.as_str(), i))
        .collect();
    all_results.sort_by_key(|r| {
        order_index
            .get(r.model_ref.as_str())
            .copied()
            .unwrap_or(usize::MAX)
    });

    if changed {
        if let Some(failover_obj) = cfg.get_mut("failover").and_then(Value::as_object_mut) {
            failover_obj.insert(
                "preferences".to_owned(),
                Value::Array(reordered.into_iter().map(Value::String).collect()),
            );
        }
        write_rotator_config(&state.paths, &cfg)
            .await
            .map_err(|e| ApiError::internal(format!("Gagal menyimpan urutan baru: {e}")))?;
        reload_opencode_service(&state.paths, false).await;
    }

    let ok_count = all_results.iter().filter(|r| r.ok).count();
    let fail_count = all_results.len().saturating_sub(ok_count);
    let summary = if changed {
        format!(
            "Smart-Rank selesai: {ok_count} model sehat, {fail_count} gagal/diturunkan. Urutan prioritas diperbarui otomatis."
        )
    } else {
        format!(
            "Smart-Rank selesai: {ok_count} model sehat, {fail_count} gagal. Urutan prioritas sudah optimal."
        )
    };

    let mut sr_state = read_smart_rank_state(&state.paths).await;
    sr_state.last_probe_at = Some(checked_at);
    sr_state.last_summary = summary.clone();
    sr_state.results = all_results;
    write_smart_rank_state(&state.paths, &sr_state)
        .await
        .map_err(|e| ApiError::internal(format!("Gagal menyimpan hasil Smart-Rank: {e}")))?;

    Ok((sr_state, changed, summary))
}

pub fn spawn_smart_rank_scheduler(state: AppState) {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(60));
        ticker.tick().await; // skip immediate tick on startup
        loop {
            ticker.tick().await;
            let sr = read_smart_rank_state(&state.paths).await;
            if sr.auto_probe_minutes == 0 {
                continue;
            }
            let due_secs = sr.auto_probe_minutes.saturating_mul(60);
            let now = now_unix_secs();
            let last = sr.last_probe_at.unwrap_or(0);
            if now.saturating_sub(last) >= due_secs {
                let _ = run_smart_rank_internal(&state).await;
            }
        }
    });
}

pub async fn build_failover_status_payload(paths: &AppPaths) -> Value {
    let ((config, config_exists), oc_cfg, state_txt, log_txt, smart_rank, (key_accounts, _)) =
        tokio::join!(
            read_rotator_config(paths),
            read_opencode_cfg(paths),
            tokio::fs::read_to_string(failover_state_path(paths)),
            tokio::fs::read_to_string(rotation_log_path(paths)),
            read_smart_rank_state(paths),
            load_auth_accounts(paths),
        );

    let available_models = collect_available_models(paths, &oc_cfg).await;
    let state_val: Value = state_txt
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| json!({}));
    let now_ms = now_unix_ms();
    let cooldowns = parse_cooldowns(&state_val, now_ms);
    let active_cooldown_count = cooldowns.iter().filter(|c| c.active).count();

    let attempts_total: u64 = state_val
        .get("attempts")
        .and_then(Value::as_object)
        .map(|m| m.values().filter_map(Value::as_u64).sum())
        .unwrap_or(0);
    let recoveries_total: u64 = state_val
        .get("recoveries")
        .and_then(Value::as_object)
        .map(|m| m.values().filter_map(Value::as_u64).sum())
        .unwrap_or(0);

    let logs = log_txt.map(|t| parse_rotation_log(&t)).unwrap_or_default();

    let disabled_providers: Vec<String> = oc_cfg
        .get("disabled_providers")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(ToOwned::to_owned)
                .collect()
        })
        .unwrap_or_default();

    let default_model = oc_cfg
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();

    let plugin_registered = is_rotator_plugin_registered(&oc_cfg);

    json!({
        "ok": true,
        "pluginId": ROTATOR_PLUGIN_ID,
        "pluginRegistered": plugin_registered,
        "configPath": key_rotator_path(paths).display().to_string(),
        "configExists": config_exists,
        "statePath": failover_state_path(paths).display().to_string(),
        "logPath": rotation_log_path(paths).display().to_string(),
        "defaultModel": default_model,
        "disabledProviders": disabled_providers,
        "config": config,
        "cooldowns": cooldowns,
        "activeCooldownCount": active_cooldown_count,
        "attemptsTotal": attempts_total,
        "recoveriesTotal": recoveries_total,
        "logs": logs,
        "availableModels": available_models,
        "keyAccounts": key_accounts,
        "smartRank": smart_rank,
    })
}

pub async fn get_failover_status(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    check_local_origin(&headers)?;
    Ok(Json(build_failover_status_payload(&state.paths).await))
}

pub async fn save_failover_config(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SaveFailoverRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;

    let (current, _) = read_rotator_config(&state.paths).await;
    let enabled = req.enabled.unwrap_or_else(|| {
        current
            .pointer("/rotation/enabled")
            .and_then(Value::as_bool)
            .unwrap_or(true)
    });
    let patterns = req
        .patterns
        .unwrap_or_else(|| sanitize_string_list(current.pointer("/rotation/patterns"), false));
    let raw_prefs = req
        .preferences
        .unwrap_or_else(|| sanitize_string_list(current.pointer("/failover/preferences"), true));
    let raw_avoid = req
        .avoid
        .unwrap_or_else(|| sanitize_string_list(current.pointer("/failover/avoid"), true));

    for item in &raw_prefs {
        if !is_valid_provider_model_ref(item) {
            return Err(ApiError::bad_request(format!(
                "Format model preferensi tidak valid: '{item}'. Gunakan format provider/model."
            )));
        }
    }
    for item in &raw_avoid {
        if !is_valid_provider_model_ref(item) {
            return Err(ApiError::bad_request(format!(
                "Format model avoid tidak valid: '{item}'. Gunakan format provider/model."
            )));
        }
    }

    let max_retries = req
        .max_retries
        .unwrap_or_else(|| {
            current
                .pointer("/overload/maxRetries")
                .and_then(Value::as_u64)
                .unwrap_or(DEFAULT_MAX_RETRIES)
        })
        .clamp(0, 20);
    let delay_ms = req
        .delay_ms
        .unwrap_or_else(|| {
            current
                .pointer("/overload/delayMs")
                .and_then(Value::as_u64)
                .unwrap_or(DEFAULT_DELAY_MS)
        })
        .clamp(1_000, 300_000);

    let agent_prefs = current
        .pointer("/failover/agentPreferences")
        .cloned()
        .unwrap_or_else(|| json!({}));

    let merged = json!({
        "rotation": {
            "enabled": enabled,
            "patterns": patterns,
        },
        "failover": {
            "preferences": raw_prefs,
            "agentPreferences": agent_prefs,
            "avoid": raw_avoid,
        },
        "overload": {
            "maxRetries": max_retries,
            "delayMs": delay_ms,
        }
    });

    write_rotator_config(&state.paths, &merged)
        .await
        .map_err(|e| ApiError::internal(format!("Gagal menulis opencode-key-rotator.json: {e}")))?;

    if enabled {
        let mut oc_cfg = read_opencode_cfg(&state.paths).await;
        if !is_rotator_plugin_registered(&oc_cfg) {
            ensure_rotator_plugin_in_opencode(&mut oc_cfg);
            write_opencode_cfg(&state.paths, oc_cfg)
                .await
                .map_err(|e| ApiError::internal(format!("Gagal memperbarui opencode.json: {e}")))?;
        }
    }

    reload_opencode_service(&state.paths, false).await;

    let status = build_failover_status_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": "Konfigurasi Auto-Failover disimpan ke opencode-key-rotator.json (0600) dan OpenCode dimuat ulang.",
        "status": status,
    })))
}

pub async fn reset_failover_cooldowns(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let path = failover_state_path(&state.paths);
    let mut parsed: Value = match tokio::fs::read_to_string(&path).await {
        Ok(txt) => serde_json::from_str(&txt).unwrap_or_else(|_| json!({})),
        Err(_) => json!({}),
    };
    if let Some(obj) = parsed.as_object_mut() {
        obj.insert("cooldowns".to_owned(), json!({}));
    } else {
        parsed = json!({ "cooldowns": {}, "attempts": {}, "recoveries": {} });
    }
    let rendered = format!(
        "{}\n",
        serde_json::to_string_pretty(&parsed)
            .map_err(|e| ApiError::internal(format!("Gagal serialisasi state: {e}")))?
    );
    tokio::task::spawn_blocking(move || atomic_write_sync(&path, &rendered, 0o600))
        .await
        .map_err(|e| ApiError::internal(format!("Task gagal: {e}")))?
        .map_err(|e| ApiError::internal(format!("Gagal mereset cooldown: {e}")))?;

    let status = build_failover_status_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": "Seluruh status cooldown provider telah direset. Semua provider sehat kembali dapat dipilih.",
        "status": status,
    })))
}

pub async fn run_smart_rank_endpoint(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let (_sr, reordered, summary) = run_smart_rank_internal(&state).await?;
    let status = build_failover_status_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "reordered": reordered,
        "message": summary,
        "status": status,
    })))
}

pub async fn save_auto_probe_schedule(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<AutoProbeRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let mins = req.auto_probe_minutes.unwrap_or(0);
    if !matches!(mins, 0 | 15 | 30 | 60) {
        return Err(ApiError::bad_request(
            "Interval auto-probe harus salah satu dari: 0 (manual), 15, 30, atau 60 menit.",
        ));
    }
    let mut sr = read_smart_rank_state(&state.paths).await;
    sr.auto_probe_minutes = mins;
    write_smart_rank_state(&state.paths, &sr)
        .await
        .map_err(|e| ApiError::internal(format!("Gagal menyimpan jadwal auto-probe: {e}")))?;
    let msg = if mins == 0 {
        "Auto-probe dinonaktifkan. Smart-Rank hanya berjalan saat Anda klik manual.".to_owned()
    } else {
        format!("Auto-probe diaktifkan setiap {mins} menit.")
    };
    let status = build_failover_status_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": msg,
        "status": status,
    })))
}

fn generate_credential_id() -> anyhow::Result<String> {
    let mut bytes = [0u8; 8];
    let mut f = std::fs::File::open("/dev/urandom")?;
    std::io::Read::read_exact(&mut f, &mut bytes)?;
    let mut hex = String::with_capacity(16);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{b:02x}");
    }
    Ok(format!("cred_{:x}{hex}", now_unix_ms()))
}

pub async fn add_key_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<AddKeyAccountRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let provider = req.provider.as_deref().unwrap_or("").trim();
    if !is_valid_provider_id(provider) {
        return Err(ApiError::bad_request("Alias provider tidak valid."));
    }
    let label = req.label.as_deref().unwrap_or("").trim();
    if label.is_empty() || label.len() > 64 {
        return Err(ApiError::bad_request(
            "Label API key wajib diisi (maksimal 64 karakter).",
        ));
    }
    let api_key = req.api_key.as_deref().unwrap_or("").trim();
    if api_key.len() < 8 {
        return Err(ApiError::bad_request(
            "API key terlalu pendek atau masih kosong.",
        ));
    }

    let cred_id = generate_credential_id()
        .map_err(|e| ApiError::internal(format!("Gagal membuat ID kredensial: {e}")))?;

    let payload = serde_json::to_string(&json!([{
        "id": cred_id,
        "integrationID": provider,
        "label": label,
        "active": req.set_active,
        "value": {
            "type": "key",
            "key": api_key
        }
    }]))
    .map_err(|e| ApiError::internal(format!("Gagal serialisasi kredensial: {e}")))?;

    let (rc, out, err) = run_cmd(
        &state.paths,
        &state.paths.opencode_bin,
        &["auth", "import"],
        Some(&payload),
        12,
        None,
    )
    .await;
    if rc != 0 {
        return Err(ApiError::internal(format!(
            "Gagal menambahkan kredensial via opencode auth import: {}",
            if err.trim().is_empty() { &out } else { &err }
        )));
    }

    if req.set_active {
        let _ = run_cmd(
            &state.paths,
            &state.paths.opencode_bin,
            &["auth", "switch", provider, &cred_id],
            None,
            10,
            None,
        )
        .await;
    }

    let status = build_failover_status_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": format!("API key '{label}' ditambahkan ke pool rotasi '{provider}'."),
        "status": status,
    })))
}

pub async fn switch_key_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SwitchKeyAccountRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let provider = req.provider.as_deref().unwrap_or("").trim();
    let cred_id = req.credential_id.as_deref().unwrap_or("").trim();
    if !is_valid_provider_id(provider) || !is_valid_cred_id(cred_id) {
        return Err(ApiError::bad_request(
            "Provider atau ID kredensial tidak valid.",
        ));
    }
    let (rc, out, err) = run_cmd(
        &state.paths,
        &state.paths.opencode_bin,
        &["auth", "switch", provider, cred_id],
        None,
        10,
        None,
    )
    .await;
    if rc != 0 {
        return Err(ApiError::internal(format!(
            "Gagal mengganti key aktif: {}",
            if err.trim().is_empty() { &out } else { &err }
        )));
    }
    let status = build_failover_status_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": format!("Koneksi aktif untuk '{provider}' berhasil diganti."),
        "status": status,
    })))
}

pub async fn remove_key_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<RemoveKeyAccountRequest>,
) -> Result<Json<Value>, ApiError> {
    check_csrf(&state, &headers)?;
    let provider = req.provider.as_deref().unwrap_or("").trim();
    let cred_id = req.credential_id.as_deref().unwrap_or("").trim();
    if !is_valid_provider_id(provider) || !is_valid_cred_id(cred_id) {
        return Err(ApiError::bad_request(
            "Provider atau ID kredensial tidak valid.",
        ));
    }
    let (rc, out, err) = run_cmd(
        &state.paths,
        &state.paths.opencode_bin,
        &["auth", "logout", provider, cred_id],
        None,
        10,
        None,
    )
    .await;
    if rc != 0 {
        return Err(ApiError::internal(format!(
            "Gagal menghapus key dari pool OpenCode: {}",
            if err.trim().is_empty() { &out } else { &err }
        )));
    }
    let status = build_failover_status_payload(&state.paths).await;
    Ok(Json(json!({
        "ok": true,
        "message": format!("Kredensial dihapus dari pool '{provider}'."),
        "status": status,
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_provider_model_refs() {
        assert!(is_valid_provider_model_ref("groq/openai/gpt-oss-120b"));
        assert!(is_valid_provider_model_ref("nvidia/qwen/qwen4-35b-a3b"));
        assert!(is_valid_provider_model_ref("zro-moonmath-ai/deepseek-v4.1-flash"));
        assert!(!is_valid_provider_model_ref(""));
        assert!(!is_valid_provider_model_ref("groq/"));
        assert!(!is_valid_provider_model_ref("/gpt-4"));
        assert!(!is_valid_provider_model_ref("no-slash-model"));
        assert!(!is_valid_provider_model_ref("groq/bad model"));
    }

    #[test]
    fn sanitizes_rotator_config_and_drops_extra_fields() {
        let raw = json!({
            "rotation": {
                "enabled": true,
                "patterns": ["\\b429\\b", "   "],
                "apiKey": "SECRET-LEAK"
            },
            "failover": {
                "preferences": ["groq/openai/gpt-oss-120b", "invalid", "groq/openai/gpt-oss-120b"],
                "avoid": ["groq/allam-2-7b"],
                "agentPreferences": {
                    "build": ["nvidia/qwen/qwen4-35b-a3b", "bad"]
                }
            },
            "overload": {
                "maxRetries": 99,
                "delayMs": 100
            },
            "secret": "drop-me"
        });
        let clean = sanitize_rotator_config(&raw);
        let s = serde_json::to_string(&clean).unwrap_or_default();
        assert!(!s.contains("SECRET-LEAK"));
        assert!(!s.contains("drop-me"));
        assert_eq!(clean["failover"]["preferences"], json!(["groq/openai/gpt-oss-120b"]));
        assert_eq!(clean["failover"]["avoid"], json!(["groq/allam-2-7b"]));
        assert_eq!(
            clean["failover"]["agentPreferences"]["build"],
            json!(["nvidia/qwen/qwen4-35b-a3b"])
        );
        assert_eq!(clean["overload"]["maxRetries"], json!(20));
        assert_eq!(clean["overload"]["delayMs"], json!(1000));
    }

    #[test]
    fn ensures_plugin_is_registered_without_duplicating() {
        let mut cfg = json!({ "plugins": ["other-plugin"] });
        ensure_rotator_plugin_in_opencode(&mut cfg);
        ensure_rotator_plugin_in_opencode(&mut cfg);
        assert_eq!(
            cfg["plugins"],
            json!(["other-plugin", "@calvinti12/opencode-key-rotator"])
        );
        assert!(is_rotator_plugin_registered(&cfg));
    }

    #[test]
    fn parses_cooldown_remaining_seconds_accurately() {
        let now_ms = 1_000_000;
        let state = json!({
            "cooldowns": {
                "nvidia": 1_045_100,
                "groq": 990_000
            }
        });
        let parsed = parse_cooldowns(&state, now_ms);
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].provider, "nvidia");
        assert!(parsed[0].active);
        assert_eq!(parsed[0].remaining_secs, 46);
        assert_eq!(parsed[1].provider, "groq");
        assert!(!parsed[1].active);
        assert_eq!(parsed[1].remaining_secs, 0);
    }

    #[test]
    fn smart_rank_sorts_healthy_by_latency_and_demotes_failures() {
        let original = vec![
            "a/slow".to_owned(),
            "b/broken".to_owned(),
            "c/fast".to_owned(),
            "d/untested".to_owned(),
        ];
        let results = vec![
            SmartRankResult {
                model_ref: "a/slow".to_owned(),
                provider: "a".to_owned(),
                model: "slow".to_owned(),
                ok: true,
                http_status: 200,
                latency_ms: 920,
                error: String::new(),
                checked_at: 1,
            },
            SmartRankResult {
                model_ref: "b/broken".to_owned(),
                provider: "b".to_owned(),
                model: "broken".to_owned(),
                ok: false,
                http_status: 429,
                latency_ms: 0,
                error: "HTTP 429".to_owned(),
                checked_at: 1,
            },
            SmartRankResult {
                model_ref: "c/fast".to_owned(),
                provider: "c".to_owned(),
                model: "fast".to_owned(),
                ok: true,
                http_status: 200,
                latency_ms: 280,
                error: String::new(),
                checked_at: 1,
            },
        ];
        let ranked = rank_preferences_by_probe(&original, &results);
        assert_eq!(ranked, vec!["c/fast", "a/slow", "d/untested", "b/broken"]);
    }

    #[test]
    fn parses_deskdive_toml_endpoints() {
        let txt = r#"version = 1
[providers.zro-moonmath-ai]
endpoint = "https://zro.moonmath.ai/v1/"
model = "deepseek-v4.1-flash"
[providers.nvidia]
endpoint = "https://integrate.api.nvidia.com/v1"
"#;
        let map = parse_deskdive_endpoints(txt);
        assert_eq!(map.get("zro-moonmath-ai").map(String::as_str), Some("https://zro.moonmath.ai/v1"));
        assert_eq!(map.get("nvidia").map(String::as_str), Some("https://integrate.api.nvidia.com/v1"));
    }
}
