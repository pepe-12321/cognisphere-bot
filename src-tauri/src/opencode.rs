use std::collections::{HashMap, HashSet};
use std::env;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::ipc::Channel;
use wait_timeout::ChildExt;

#[cfg(unix)]
use std::os::unix::process::CommandExt;

const MAX_PROMPT_CHARS: usize = 24_000;
const MAX_EVENT_TEXT_CHARS: usize = 16_000;
const MAX_TOOL_OUTPUT_CHARS: usize = 8_000;
const MAX_STDERR_CHARS: usize = 4_000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodeStatus {
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub message: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodeOutcome {
    pub ok: bool,
    pub exit_code: Option<i32>,
    pub session_id: Option<String>,
    pub text: String,
    pub tools: Vec<Value>,
    pub error: Option<String>,
}

struct Running {
    child: Option<Child>,
    cancel: Arc<AtomicBool>,
}

static PROCESSES: OnceLock<Mutex<HashMap<String, Arc<Mutex<Running>>>>> = OnceLock::new();

fn processes() -> &'static Mutex<HashMap<String, Arc<Mutex<Running>>>> {
    PROCESSES.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Busca el ejecutable de OpenCode en PATH y en ubicaciones habituales.
pub fn find_binary() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(explicit) = env::var_os("COGNISPHERE_OPENCODE_BIN") {
        candidates.push(PathBuf::from(explicit));
    }
    if let Some(paths) = env::var_os("PATH") {
        let names: &[&str] = if cfg!(target_os = "windows") {
            &["opencode.exe", "opencode.cmd", "opencode.bat", "opencode"]
        } else {
            &["opencode"]
        };
        for dir in env::split_paths(&paths) {
            for name in names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    candidates.push(candidate);
                }
            }
        }
    }
    if let Some(home) = env::var_os("HOME").or_else(|| env::var_os("USERPROFILE")) {
        let home = PathBuf::from(home);
        let names: &[&str] = if cfg!(target_os = "windows") {
            &["opencode.exe", "opencode.cmd"]
        } else {
            &["opencode"]
        };
        for rel in [".opencode/bin", ".local/bin", "bin"] {
            for name in names {
                let candidate = home.join(rel).join(name);
                if candidate.is_file() {
                    candidates.push(candidate);
                }
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        for base in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
            let candidate = Path::new(base).join("opencode");
            if candidate.is_file() {
                candidates.push(candidate);
            }
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for base in ["/usr/local/bin", "/usr/bin"] {
            let candidate = Path::new(base).join("opencode");
            if candidate.is_file() {
                candidates.push(candidate);
            }
        }
    }
    candidates.into_iter().find(|path| path.is_file())
}

fn version_of(binary: &Path) -> Option<String> {
    let mut child = Command::new(binary)
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let status = match child.wait_timeout(Duration::from_secs(5)).ok()? {
        Some(status) => status,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
    };
    if !status.success() {
        return None;
    }
    let stdout = child.stdout.take()?;
    let mut buffer = Vec::new();
    let _ = stdout.take(1024).read_to_end(&mut buffer);
    let text = String::from_utf8_lossy(&buffer).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(text.lines().next().unwrap_or("").chars().take(120).collect())
    }
}

pub fn status() -> OpenCodeStatus {
    match find_binary() {
        Some(binary) => {
            let path = binary.to_string_lossy().replace('\\', "/");
            let version = version_of(&binary);
            OpenCodeStatus {
                available: true,
                path: Some(path),
                version,
                message: None,
            }
        }
        None => OpenCodeStatus {
            available: false,
            path: None,
            version: None,
            message: Some(
                "No se encontró el CLI de OpenCode. Instálalo o añádelo al PATH para delegar tareas de programación."
                    .to_string(),
            ),
        },
    }
}

pub fn register_cancel(request_id: &str) -> Arc<AtomicBool> {
    let cancel = Arc::new(AtomicBool::new(false));
    // El proceso se registra después de arrancarlo; si llega un cancel antes,
    // se comprobará esta bandera.
    if let Ok(mut map) = processes().lock() {
        // El hueco se reemplaza cuando se conoce el Child; guardamos la bandera
        // en una entrada temporal con child None.
        map.insert(
            request_id.to_string(),
            Arc::new(Mutex::new(Running {
                child: None,
                cancel: cancel.clone(),
            })),
        );
    }
    cancel
}

pub fn cancel_request(request_id: &str) {
    if let Ok(map) = processes().lock() {
        if let Some(entry) = map.get(request_id) {
            if let Ok(mut running) = entry.lock() {
                running.cancel.store(true, Ordering::SeqCst);
                if let Some(child) = running.child.as_mut() {
                    terminate_child_tree(child);
                }
            }
        }
    }
}

pub fn unregister_cancel(request_id: &str) {
    if let Ok(mut map) = processes().lock() {
        map.remove(request_id);
    }
}

fn terminate_child_tree(child: &mut Child) {
    #[cfg(unix)]
    unsafe {
        // OpenCode se lanza en su propio grupo para detener también a sus hijos.
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    #[cfg(target_os = "windows")]
    {
        let pid = child.id().to_string();
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", pid.as_str(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    let _ = child.kill();
}

fn truncate_text(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let mut truncated: String = text.chars().take(max_chars).collect();
    truncated.push_str("\n… (truncado)");
    truncated
}

fn extract_error(payload: &Value) -> Option<String> {
    let error = payload.get("error")?;
    if let Some(message) = error
        .get("data")
        .and_then(|data| data.get("message"))
        .and_then(|value| value.as_str())
    {
        return Some(message.to_string());
    }
    if let Some(message) = error.get("message").and_then(|value| value.as_str()) {
        return Some(message.to_string());
    }
    if let Some(message) = error.as_str() {
        return Some(message.to_string());
    }
    error
        .get("name")
        .and_then(|value| value.as_str())
        .map(|name| format!("Error de OpenCode: {name}"))
}

fn process_event(
    payload: &Value,
    channel: &Channel<Value>,
    session_id: &mut Option<String>,
    session_announced: &mut bool,
    seen_text_parts: &mut HashSet<String>,
    text: &mut String,
    tools: &mut Vec<Value>,
    last_error: &mut Option<String>,
    fatal_connection: &mut bool,
) {
    if let Some(id) = payload.get("sessionID").and_then(|value| value.as_str()) {
        if !id.is_empty() && session_id.is_none() {
            *session_id = Some(id.to_string());
        }
    }
    if let Some(id) = session_id.as_deref() {
        if !*session_announced {
            *session_announced = true;
            let _ = channel.send(json!({ "type": "session", "sessionId": id }));
        }
    }

    let kind = payload.get("type").and_then(|value| value.as_str()).unwrap_or("");
    match kind {
        "text" => {
            let part = payload.get("part");
            let id = part
                .and_then(|part| part.get("id"))
                .and_then(|value| value.as_str())
                .unwrap_or("")
                .to_string();
            if !id.is_empty() && !seen_text_parts.insert(id) {
                return;
            }
            if let Some(chunk) = part
                .and_then(|part| part.get("text"))
                .and_then(|value| value.as_str())
            {
                if !chunk.is_empty() {
                    text.push_str(chunk);
                    let _ = channel.send(json!({
                        "type": "delta",
                        "text": truncate_text(chunk, MAX_EVENT_TEXT_CHARS),
                    }));
                }
            }
        }
        "tool_use" => {
            let part = payload.get("part");
            let Some(part) = part else { return };
            let tool = part
                .get("tool")
                .and_then(|value| value.as_str())
                .unwrap_or("tool")
                .to_string();
            let call_id = part
                .get("callID")
                .and_then(|value| value.as_str())
                .map(str::to_string)
                .unwrap_or_else(|| format!("oc_{}", tools.len() + 1));
            let state = part.get("state");
            let status = state
                .and_then(|state| state.get("status"))
                .and_then(|value| value.as_str())
                .unwrap_or("completed")
                .to_string();
            let title = state
                .and_then(|state| state.get("title"))
                .and_then(|value| value.as_str())
                .map(str::to_string);
            let input = state
                .and_then(|state| state.get("input"))
                .cloned()
                .unwrap_or(Value::Null);
            let output = state
                .and_then(|state| state.get("output"))
                .and_then(|value| value.as_str())
                .map(|value| truncate_text(value, MAX_TOOL_OUTPUT_CHARS));
            let event = json!({
                "type": "tool",
                "id": call_id,
                "tool": tool,
                "title": title,
                "status": status,
                "input": input,
                "output": output,
            });
            let _ = channel.send(event);
            tools.push(json!({
                "id": call_id,
                "tool": tool,
                "title": title.unwrap_or_else(|| tool.clone()),
                "status": status,
                "output": output.unwrap_or_default(),
            }));
        }
        "error" => {
            if let Some(message) = extract_error(payload) {
                *last_error = Some(message.clone());
                let _ = channel.send(json!({
                    "type": "error",
                    "message": truncate_text(&message, 1_000),
                }));
            }
        }
        "retry" => {
            if let Some(message) = extract_error(payload) {
                if is_connection_error(&message) {
                    // OpenCode reintenta errores de transporte con backoff durante
                    // minutos; si es un ECONNREFUSED lo cortamos para hacer fallback.
                    *fatal_connection = true;
                }
                *last_error = Some(message);
            }
        }
        _ => {}
    }
}

const FALLBACK_OPENROUTER_MODELS: &[&str] = &[
    "openrouter/nvidia/nemotron-3.5-lightning:free",
    "openrouter/liquid/lfm-3-1.7b:free",
];

fn is_connection_error(message: &str) -> bool {
    let lower = message.to_lowercase();
    [
        "econnrefused",
        "unable to connect",
        "cannot connect to api",
        "connection refused",
        "failed to connect",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

/// Comprueba si OpenCode tiene credenciales de OpenRouter sin exponer la clave.
fn opencode_auth_has_openrouter() -> bool {
    let mut paths: Vec<PathBuf> = Vec::new();
    if let Some(xdg) = env::var_os("XDG_DATA_HOME") {
        paths.push(PathBuf::from(xdg).join("opencode").join("auth.json"));
    }
    if let Some(home) = env::var_os("HOME").or_else(|| env::var_os("USERPROFILE")) {
        let home = PathBuf::from(home);
        paths.push(
            home.join(".local")
                .join("share")
                .join("opencode")
                .join("auth.json"),
        );
        #[cfg(target_os = "macos")]
        paths.push(
            home.join("Library")
                .join("Application Support")
                .join("opencode")
                .join("auth.json"),
        );
    }
    if let Some(appdata) = env::var_os("APPDATA") {
        paths.push(PathBuf::from(appdata).join("opencode").join("auth.json"));
    }
    for path in paths {
        let Ok(raw) = std::fs::read_to_string(&path) else {
            continue;
        };
        let Ok(value) = serde_json::from_str::<Value>(&raw) else {
            continue;
        };
        let has_key = value
            .get("openrouter")
            .and_then(|entry| entry.get("key"))
            .and_then(|key| key.as_str())
            .map(|key| !key.trim().is_empty())
            .unwrap_or(false);
        if has_key {
            return true;
        }
    }
    false
}

fn fallback_models() -> Vec<String> {
    if let Ok(explicit) = env::var("COGNISPHERE_OPENCODE_FALLBACK_MODELS") {
        let models: Vec<String> = explicit
            .split(',')
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .collect();
        if !models.is_empty() {
            return models;
        }
    }
    if let Ok(explicit) = env::var("COGNISPHERE_OPENCODE_FALLBACK_MODEL") {
        let clean = explicit.trim();
        if !clean.is_empty() {
            return vec![clean.to_string()];
        }
    }
    if opencode_auth_has_openrouter() {
        FALLBACK_OPENROUTER_MODELS
            .iter()
            .map(|model| model.to_string())
            .collect()
    } else {
        Vec::new()
    }
}

#[allow(clippy::too_many_arguments)]
fn run_once(
    binary: &Path,
    root: &Path,
    prompt: &str,
    session_id: Option<&str>,
    model: Option<&str>,
    request_id: &str,
    cancel: &Arc<AtomicBool>,
    channel: &Channel<Value>,
    bridge_config: Option<&Path>,
) -> Result<OpenCodeOutcome, String> {
    let mut command = Command::new(binary);
    command
        .arg("run")
        .arg("--format")
        .arg("json")
        .arg("--standalone")
        .arg("--auto")
        .arg("--title")
        .arg("Cognisphere Bot");
    if let Some(model) = model.map(str::trim).filter(|value| !value.is_empty()) {
        if model.len() <= 180 && !model.chars().any(|c| c.is_control()) {
            command.arg("--model").arg(model);
        }
    }
    if let Some(session) = session_id.map(str::trim).filter(|value| !value.is_empty()) {
        if session.len() <= 128 {
            command.arg("--session").arg(session);
        }
    }
    #[cfg(unix)]
    {
        command.process_group(0);
    }
    command
        .arg("--")
        .arg(prompt)
        .current_dir(root)
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(config_path) = bridge_config {
        command.env("OPENCODE_CONFIG", config_path);
    }

    let mut child = command
        .spawn()
        .map_err(|error| format!("No se pudo iniciar OpenCode: {error}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    // Guarda el proceso real en la entrada compartida para permitir cancelación.
    if let Ok(map) = processes().lock() {
        if let Some(entry) = map.get(request_id) {
            if let Ok(mut running) = entry.lock() {
                if running.cancel.load(Ordering::SeqCst) {
                    terminate_child_tree(&mut child);
                }
                running.child = Some(child);
            }
        }
    }

    let stderr_buffer = Arc::new(Mutex::new(String::new()));
    let stderr_thread = stderr.map(|stderr| {
        let buffer = stderr_buffer.clone();
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stderr);
            let mut collected = String::new();
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap_or(0) > 0 {
                collected.push_str(&line);
                if collected.chars().count() > MAX_STDERR_CHARS {
                    collected = collected.chars().take(MAX_STDERR_CHARS).collect();
                    break;
                }
                line.clear();
            }
            if let Ok(mut guard) = buffer.lock() {
                *guard = collected;
            }
        })
    });

    let mut session_id: Option<String> = None;
    let mut session_announced = false;
    let mut seen_text_parts = HashSet::new();
    let mut text = String::new();
    let mut tools: Vec<Value> = Vec::new();
    let mut last_error: Option<String> = None;
    let mut fatal_connection = false;

    if let Some(stdout) = stdout {
        let reader = BufReader::new(stdout);
        for line in reader.lines() {
            if cancel.load(Ordering::SeqCst) {
                break;
            }
            let Ok(line) = line else { break };
            process_text_line(
                &line,
                channel,
                &mut session_id,
                &mut session_announced,
                &mut seen_text_parts,
                &mut text,
                &mut tools,
                &mut last_error,
                &mut fatal_connection,
            );
            if fatal_connection {
                break;
            }
        }
    }

    let exit_code = {
        let entry = processes()
            .lock()
            .ok()
            .and_then(|map| map.get(request_id).cloned());
        if let Some(entry) = entry {
            let mut running = entry.lock().unwrap();
            let cancelled = running.cancel.load(Ordering::SeqCst);
            let abort_child = cancelled || fatal_connection;
            if let Some(mut child) = running.child.take() {
                if abort_child {
                    terminate_child_tree(&mut child);
                }
                child.wait().ok().and_then(|status| status.code())
            } else {
                None
            }
        } else {
            None
        }
    };

    if !fatal_connection {
        if let Some(handle) = stderr_thread {
            let _ = handle.join();
        }
    }
    let stderr_text = stderr_buffer
        .lock()
        .map(|guard| guard.clone())
        .unwrap_or_default();

    if cancel.load(Ordering::SeqCst) {
        return Ok(OpenCodeOutcome {
            ok: false,
            exit_code,
            session_id,
            text,
            tools,
            error: Some("La generación fue cancelada.".to_string()),
        });
    }

    let success = exit_code == Some(0) && last_error.is_none();
    if !success {
        let message = last_error
            .or_else(|| {
                let trimmed = stderr_text.trim();
                if trimmed.is_empty() {
                    None
                } else {
                    Some(truncate_text(trimmed, 800))
                }
            })
            .unwrap_or_else(|| {
                format!(
                    "OpenCode terminó con código {}.",
                    exit_code
                        .map(|code| code.to_string())
                        .unwrap_or_else(|| "desconocido".to_string())
                )
            });
        return Ok(OpenCodeOutcome {
            ok: false,
            exit_code,
            session_id,
            text,
            tools,
            error: Some(message),
        });
    }

    if text.trim().is_empty() {
        text = "OpenCode completó la tarea en el proyecto (sin texto final).".to_string();
        let _ = channel.send(json!({ "type": "delta", "text": text }));
    }

    Ok(OpenCodeOutcome {
        ok: true,
        exit_code,
        session_id,
        text,
        tools,
        error: None,
    })
}

pub fn run_blocking(
    project_root: &str,
    prompt: &str,
    session_id: Option<&str>,
    model: Option<&str>,
    request_id: &str,
    cancel: &Arc<AtomicBool>,
    channel: &Channel<Value>,
    bridge_config: Option<&Path>,
) -> Result<OpenCodeOutcome, String> {
    let prompt = prompt.trim();
    if prompt.is_empty() || prompt.chars().count() > MAX_PROMPT_CHARS {
        return Err("El prompt para OpenCode está vacío o excede el tamaño máximo.".to_string());
    }
    let root = dunce::canonicalize(project_root.trim())
        .map_err(|_| "La carpeta del proyecto no está disponible para OpenCode.".to_string())?;
    if !root.is_dir() {
        return Err("La ruta del proyecto no es una carpeta.".to_string());
    }
    let binary = find_binary().ok_or_else(|| {
        "OpenCode no está instalado o no se encontró en el PATH. Instálalo para delegar tareas de programación."
            .to_string()
    })?;
    if cancel.load(Ordering::SeqCst) {
        return Ok(OpenCodeOutcome {
            ok: false,
            exit_code: None,
            session_id: None,
            text: String::new(),
            tools: Vec::new(),
            error: Some("La generación fue cancelada.".to_string()),
        });
    }

    let explicit_model = model.map(str::trim).filter(|value| !value.is_empty());
    let outcome = run_once(
        &binary,
        &root,
        prompt,
        session_id,
        explicit_model,
        request_id,
        cancel,
        channel,
        bridge_config,
    )?;
    if explicit_model.is_some()
        || outcome.ok
        || !outcome.text.trim().is_empty()
        || !outcome.tools.is_empty()
        || cancel.load(Ordering::SeqCst)
    {
        return Ok(outcome);
    }

    // Si el modelo por defecto de OpenCode apunta a un servidor local apagado
    // (ECONNREFUSED), reintenta con un modelo gratuito de OpenRouter cuando
    // OpenCode tiene esa integración configurada.
    let connection_error = outcome
        .error
        .as_deref()
        .map(is_connection_error)
        .unwrap_or(false);
    if !connection_error {
        return Ok(outcome);
    }
    let fallback_models = fallback_models();
    if fallback_models.is_empty() {
        return Ok(outcome);
    }
    let original = outcome
        .error
        .clone()
        .unwrap_or_else(|| "error de conexión".to_string());
    let mut last_retry: Option<OpenCodeOutcome> = None;
    let mut tried: Vec<String> = Vec::new();
    for fallback in fallback_models.into_iter().take(2) {
        if cancel.load(Ordering::SeqCst) {
            return Ok(outcome);
        }
        tried.push(fallback.clone());
        let retry = run_once(
            &binary,
            &root,
            prompt,
            None,
            Some(&fallback),
            request_id,
            cancel,
            channel,
            bridge_config,
        )?;
        if retry.ok {
            return Ok(retry);
        }
        last_retry = Some(retry);
        if last_retry
            .as_ref()
            .and_then(|item| item.error.as_deref())
            .map(is_connection_error)
            .unwrap_or(false)
        {
            continue;
        }
        break;
    }
    let mut retry = last_retry.unwrap_or(outcome);
    let retry_error = retry
        .error
        .take()
        .unwrap_or_else(|| "error desconocido".to_string());
    retry.ok = false;
    retry.error = Some(format!(
        "El modelo configurado en OpenCode no pudo conectar ({original}). Probé el/los modelos alternativos [{}] y también falló: {retry_error}",
        tried.join(", ")
    ));
    Ok(retry)
}

fn process_text_line(
    line: &str,
    channel: &Channel<Value>,
    session_id: &mut Option<String>,
    session_announced: &mut bool,
    seen_text_parts: &mut HashSet<String>,
    text: &mut String,
    tools: &mut Vec<Value>,
    last_error: &mut Option<String>,
    fatal_connection: &mut bool,
) {
    let line = line.trim();
    if line.is_empty() || !line.starts_with('{') {
        return;
    }
    let Ok(payload) = serde_json::from_str::<Value>(line) else {
        return;
    };
    process_event(
        &payload,
        channel,
        session_id,
        session_announced,
        seen_text_parts,
        text,
        tools,
        last_error,
        fatal_connection,
    );
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::sync::{Arc, Mutex};
    use tauri::ipc::InvokeResponseBody;

    #[test]
    fn detecta_y_ejecuta_opencode_parseando_jsonl() {
        let dir = std::env::temp_dir().join(format!(
            "cognisphere-opencode-test-{}-{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        fs::create_dir_all(&dir).unwrap();
        let script = dir.join("fake-opencode");
        let script_body = r#"#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "opencode test 9.9.9"
  exit 0
fi
echo '{"type":"step_start","sessionID":"ses_test","part":{"id":"prt_1","type":"step-start"}}'
echo '{"type":"text","sessionID":"ses_test","part":{"id":"prt_text","text":"Hola desde OpenCode"}}'
echo '{"type":"tool_use","sessionID":"ses_test","part":{"callID":"call_1","tool":"read","state":{"status":"completed","title":"Leer README","input":{"path":"README.md"},"output":"contenido"}}}'
echo '{"type":"step_finish","sessionID":"ses_test","part":{"reason":"stop"}}'
exit 0
"#;
        fs::write(&script, script_body).unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        std::env::set_var("COGNISPHERE_OPENCODE_BIN", &script);

        let status = status();
        assert!(status.available);
        assert_eq!(status.version.as_deref(), Some("opencode test 9.9.9"));

        let project = dir.join("project");
        fs::create_dir_all(&project).unwrap();
        let events: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let events_ref = events.clone();
        let channel = Channel::<Value>::new(move |body| {
            if let InvokeResponseBody::Json(text) = body {
                events_ref.lock().unwrap().push(text);
            }
            Ok(())
        });
        let request_id = format!("oc_test_{}", rand::random::<u32>());
        let cancel = register_cancel(&request_id);
        let outcome = run_blocking(
            &project.to_string_lossy(),
            "Haz algo",
            None,
            None,
            &request_id,
            &cancel,
            &channel,
            None,
        )
        .unwrap();
        unregister_cancel(&request_id);
        assert!(outcome.ok, "{:?}", outcome.error);
        assert_eq!(outcome.session_id.as_deref(), Some("ses_test"));
        assert_eq!(outcome.text, "Hola desde OpenCode");
        assert_eq!(outcome.tools.len(), 1);
        let sent = events.lock().unwrap();
        assert!(sent.iter().any(|event| event.contains("Hola desde OpenCode")));
        assert!(sent.iter().any(|event| event.contains("tool")));
        assert!(sent.iter().any(|event| event.contains("ses_test")));
        drop(sent);

        // Fallback cuando el modelo configurado en OpenCode no puede conectar.
        let fallback_script = dir.join("fake-opencode-fallback");
        let fallback_body = r#"#!/bin/sh
case " $* " in
  *" --model fake/fallback "*)
    echo '{"type":"text","sessionID":"ses_fb","part":{"id":"prt_fb","text":"Hola desde el fallback"}}'
    exit 0
    ;;
esac
echo '{"type":"retry","sessionID":"ses_fail","error":{"message":"ECONNREFUSED: Unable to connect. Is the computer able to access the url?"}}'
sleep 5
exit 1
"#;
        fs::write(&fallback_script, fallback_body).unwrap();
        fs::set_permissions(&fallback_script, fs::Permissions::from_mode(0o755)).unwrap();
        std::env::set_var("COGNISPHERE_OPENCODE_BIN", &fallback_script);
        std::env::set_var("COGNISPHERE_OPENCODE_FALLBACK_MODEL", "fake/fallback");
        let request_id = format!("oc_fallback_{}", rand::random::<u32>());
        let cancel = register_cancel(&request_id);
        let fallback_outcome = run_blocking(
            &project.to_string_lossy(),
            "Haz algo",
            None,
            None,
            &request_id,
            &cancel,
            &channel,
            None,
        )
        .unwrap();
        unregister_cancel(&request_id);
        assert!(fallback_outcome.ok, "{:?}", fallback_outcome.error);
        assert_eq!(fallback_outcome.text, "Hola desde el fallback");
        assert_eq!(fallback_outcome.session_id.as_deref(), Some("ses_fb"));

        let _ = fs::remove_dir_all(&dir);
        std::env::remove_var("COGNISPHERE_OPENCODE_BIN");
        std::env::remove_var("COGNISPHERE_OPENCODE_FALLBACK_MODEL");
    }
}
