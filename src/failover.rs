//! Cross-provider failover and rate-limit key rotation management for OpenCode.
//!
//! Manages `~/.config/opencode/opencode-key-rotator.json` (`0600`), registers
//! `@calvinti12/opencode-key-rotator` non-destructively in `opencode.json`,
//! inspects live cooldowns from `cross-provider-failover-state.json`, and
//! tails sanitized entries from `rotation.log.jsonl`.

use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::Json;
use axum::extract::State;
use axum::http::HeaderMap;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{
    ApiError, AppPaths, AppState, atomic_write_sync, check_csrf, check_local_origin,
    read_opencode_cfg, reload_opencode_service, run_cmd, write_opencode_cfg,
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

fn now_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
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

pub fn ensure_rotator_plugin_in_opencode(cfg: &mut Value) {
    let Some(root) = cfg.as_object_mut() else {
        return;
    };
    let plugins = root
        .entry("plugins")
        .or_insert_with(|| Value::Array(Vec::new()));
    if let Some(arr) = plugins.as_array_mut() {
        let exists = arr
            .iter()
            .any(|v| v.as_str() == Some(ROTATOR_PLUGIN_ID));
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
    list.sort_by(|a, b| b.remaining_secs.cmp(&a.remaining_secs).then_with(|| a.provider.cmp(&b.provider)));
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

async fn collect_available_models(paths: &AppPaths, oc_cfg: &Value) -> Vec<String> {
    let mut set = std::collections::BTreeSet::new();
    if paths.opencode_bin.is_file() {
        let (rc, out, _) = run_cmd(
            paths,
            &paths.opencode_bin,
            &["models"],
            None,
            10,
            None,
        )
        .await;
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

pub async fn build_failover_status_payload(paths: &AppPaths) -> Value {
    let (
        (config, config_exists),
        oc_cfg,
        state_txt,
        log_txt,
    ) = tokio::join!(
        read_rotator_config(paths),
        read_opencode_cfg(paths),
        tokio::fs::read_to_string(failover_state_path(paths)),
        tokio::fs::read_to_string(rotation_log_path(paths)),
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

    let logs = log_txt
        .map(|t| parse_rotation_log(&t))
        .unwrap_or_default();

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
    let patterns = req.patterns.unwrap_or_else(|| {
        sanitize_string_list(current.pointer("/rotation/patterns"), false)
    });
    let raw_prefs = req.preferences.unwrap_or_else(|| {
        sanitize_string_list(current.pointer("/failover/preferences"), true)
    });
    let raw_avoid = req.avoid.unwrap_or_else(|| {
        sanitize_string_list(current.pointer("/failover/avoid"), true)
    });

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

    let merged = sanitize_rotator_config(&json!({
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
    }));

    let rendered = format!(
        "{}\n",
        serde_json::to_string_pretty(&merged)
            .map_err(|e| ApiError::internal(format!("Gagal serialisasi JSON: {e}")))?
    );
    let target = key_rotator_path(&state.paths);
    tokio::task::spawn_blocking(move || atomic_write_sync(&target, &rendered, 0o600))
        .await
        .map_err(|e| ApiError::internal(format!("Task gagal: {e}")))?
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_provider_model_refs() {
        assert!(is_valid_provider_model_ref("groq/openai/gpt-oss-120b"));
        assert!(is_valid_provider_model_ref("nvidia/qwen/qwen4-35b-a3b"));
        assert!(is_valid_provider_model_ref("openrouter/openrouter/free"));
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
        assert_eq!(clean["failover"]["agentPreferences"]["build"], json!(["nvidia/qwen/qwen4-35b-a3b"]));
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
}
