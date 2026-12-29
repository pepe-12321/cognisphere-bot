use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::ipc::Channel;

use crate::secrets;

const MAX_ACCOUNTS_PER_USER: usize = 12;
const MAX_MODELS_PER_ACCOUNT: usize = 24;
const MAX_STREAM_LINE_BYTES: usize = 512 * 1024;

// ── Almacén BYOK (claves de cualquier proveedor, por usuario) ────────────────

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ByokAccountRecord {
    id: String,
    name: String,
    provider_id: String,
    base_url: String,
    #[serde(default)]
    api_key: String,
    models: Vec<String>,
    enabled: bool,
    created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokAccountPublic {
    id: String,
    name: String,
    provider_id: String,
    base_url: String,
    models: Vec<String>,
    has_key: bool,
    key_hint: String,
    enabled: bool,
    created_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokAccountInput {
    id: Option<String>,
    name: String,
    provider_id: String,
    base_url: String,
    api_key: Option<String>,
    models: Vec<String>,
    enabled: Option<bool>,
}

#[derive(Serialize, Deserialize, Default)]
struct ByteStore {
    #[serde(default)]
    version: u8,
    #[serde(default)]
    users: HashMap<String, UserByok>,
}

#[derive(Serialize, Deserialize, Default)]
struct UserByok {
    #[serde(default)]
    accounts: Vec<ByokAccountRecord>,
}

fn now_secs() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs().to_string())
        .unwrap_or_else(|_| "0".to_string())
}

fn validate_user(user_id: &str) -> Result<(), String> {
    if user_id.trim().is_empty() || user_id.len() > 128 {
        return Err("Usuario local no válido.".to_string());
    }
    Ok(())
}

fn normalize_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/').to_string();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err("La URL base del proveedor no es válida.".to_string());
    }
    let parsed = tauri::Url::parse(&trimmed)
        .map_err(|_| "La URL base del proveedor no es válida.".to_string())?;
    match parsed.scheme() {
        "https" => {}
        "http" => {
            let host = parsed.host_str().unwrap_or("");
            if !matches!(host, "localhost" | "127.0.0.1" | "::1") {
                return Err(
                    "Solo se permite http:// para proveedores locales (localhost/127.0.0.1)."
                        .to_string(),
                );
            }
        }
        _ => return Err("La URL base debe usar https://.".to_string()),
    }
    if parsed.host_str().is_none() {
        return Err("La URL base no tiene host.".to_string());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("La URL base no debe incluir query ni fragmento.".to_string());
    }
    let without_endpoint = trimmed
        .trim_end_matches("/chat/completions")
        .trim_end_matches('/')
        .to_string();
    if without_endpoint.is_empty() {
        return Err("La URL base del proveedor no es válida.".to_string());
    }
    Ok(without_endpoint)
}

fn normalize_models(models: &[String]) -> Result<Vec<String>, String> {
    let mut clean = Vec::new();
    for raw in models {
        let value = raw.trim();
        if value.is_empty() {
            continue;
        }
        if value.len() > 160 || value.chars().any(|c| c.is_control()) {
            return Err("Uno de los modelos no tiene un identificador válido.".to_string());
        }
        if !clean.iter().any(|item| item == value) {
            clean.push(value.to_string());
        }
        if clean.len() > MAX_MODELS_PER_ACCOUNT {
            return Err(format!(
                "Máximo {MAX_MODELS_PER_ACCOUNT} modelos por proveedor."
            ));
        }
    }
    if clean.is_empty() {
        return Err("Añade al menos un modelo al proveedor.".to_string());
    }
    Ok(clean)
}

fn normalize_api_key(raw: Option<&str>, existing: &str) -> Result<String, String> {
    match raw {
        Some(value) => {
            let key = value.trim().to_string();
            if key.len() > 1024 || key.chars().any(|c| c == '\n' || c == '\r') {
                return Err("La clave del proveedor no es válida.".to_string());
            }
            if key.is_empty() {
                Ok(existing.to_string())
            } else {
                Ok(key)
            }
        }
        None => Ok(existing.to_string()),
    }
}

fn key_hint(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    if chars.is_empty() {
        return String::new();
    }
    let tail: String = chars[chars.len().saturating_sub(4)..].iter().collect();
    format!("••••{tail}")
}

fn public_account(record: &ByokAccountRecord) -> ByokAccountPublic {
    ByokAccountPublic {
        id: record.id.clone(),
        name: record.name.clone(),
        provider_id: record.provider_id.clone(),
        base_url: record.base_url.clone(),
        models: record.models.clone(),
        has_key: !record.api_key.is_empty(),
        key_hint: key_hint(&record.api_key),
        enabled: record.enabled,
        created_at: record.created_at.clone(),
    }
}

fn load_store(data_dir: &Path) -> Result<ByteStore, String> {
    let Some(raw) = secrets::load_byok_payload(data_dir)? else {
        return Ok(ByteStore {
            version: 1,
            users: HashMap::new(),
        });
    };
    let mut store: ByteStore = serde_json::from_str(&raw)
        .map_err(|_| "El almacén BYOK local está dañado.".to_string())?;
    if store.version == 0 {
        store.version = 1;
    }
    if store.version != 1 {
        return Err("Versión del almacén BYOK local no soportada.".to_string());
    }
    Ok(store)
}

fn save_store(data_dir: &Path, store: &ByteStore) -> Result<(), String> {
    let raw = serde_json::to_string(store)
        .map_err(|_| "No se pudo serializar el almacén BYOK.".to_string())?;
    secrets::save_byok_payload(data_dir, &raw)
}

pub fn load_accounts(data_dir: &Path, user_id: &str) -> Result<Vec<ByokAccountPublic>, String> {
    validate_user(user_id)?;
    let store = load_store(data_dir)?;
    let accounts = store
        .users
        .get(user_id)
        .map(|user| user.accounts.iter().map(public_account).collect())
        .unwrap_or_default();
    Ok(accounts)
}

pub fn save_account(
    data_dir: &Path,
    user_id: &str,
    input: ByokAccountInput,
) -> Result<ByokAccountPublic, String> {
    validate_user(user_id)?;
    let name = input.name.trim();
    if name.len() < 2 || name.len() > 80 {
        return Err("El nombre del proveedor debe tener entre 2 y 80 caracteres.".to_string());
    }
    let provider_id = {
        let value = input.provider_id.trim();
        if value.is_empty() || value.len() > 40 {
            "custom".to_string()
        } else {
            value.to_string()
        }
    };
    let base_url = normalize_base_url(&input.base_url)?;
    let models = normalize_models(&input.models)?;
    let mut store = load_store(data_dir)?;
    let user = store.users.entry(user_id.to_string()).or_default();

    if let Some(existing_id) = input.id.as_deref().map(str::trim).filter(|id| !id.is_empty()) {
        let Some(record) = user.accounts.iter_mut().find(|item| item.id == existing_id) else {
            return Err("El proveedor que intentas editar no existe.".to_string());
        };
        record.name = name.to_string();
        record.provider_id = provider_id;
        record.base_url = base_url;
        record.api_key = normalize_api_key(input.api_key.as_deref(), &record.api_key)?;
        record.models = models;
        if let Some(enabled) = input.enabled {
            record.enabled = enabled;
        }
        let result = public_account(record);
        save_store(data_dir, &store)?;
        return Ok(result);
    }

    if user.accounts.len() >= MAX_ACCOUNTS_PER_USER {
        return Err(format!(
            "Máximo {MAX_ACCOUNTS_PER_USER} proveedores BYOK por usuario."
        ));
    }
    let record = ByokAccountRecord {
        id: format!(
            "byok_{:016x}{:08x}",
            rand::random::<u64>(),
            rand::random::<u32>()
        ),
        name: name.to_string(),
        provider_id,
        base_url,
        api_key: normalize_api_key(input.api_key.as_deref(), "")?,
        models,
        enabled: input.enabled.unwrap_or(true),
        created_at: now_secs(),
    };
    let result = public_account(&record);
    user.accounts.push(record);
    save_store(data_dir, &store)?;
    Ok(result)
}

pub fn delete_account(data_dir: &Path, user_id: &str, account_id: &str) -> Result<(), String> {
    validate_user(user_id)?;
    let mut store = load_store(data_dir)?;
    let Some(user) = store.users.get_mut(user_id) else {
        return Err("No hay proveedores BYOK para este usuario.".to_string());
    };
    let before = user.accounts.len();
    user.accounts.retain(|account| account.id != account_id);
    if user.accounts.len() == before {
        return Err("El proveedor que intentas eliminar no existe.".to_string());
    }
    save_store(data_dir, &store)
}

// ── Cancelación de streams ──────────────────────────────────────────────────

static CANCELS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();

fn cancel_map() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    CANCELS.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn register_cancel(request_id: &str) -> Arc<AtomicBool> {
    let flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut map) = cancel_map().lock() {
        map.insert(request_id.to_string(), flag.clone());
    }
    flag
}

pub fn unregister_cancel(request_id: &str) {
    if let Ok(mut map) = cancel_map().lock() {
        map.remove(request_id);
    }
}

pub fn cancel_request(request_id: &str) {
    if let Ok(map) = cancel_map().lock() {
        if let Some(flag) = map.get(request_id) {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

// ── Chat completion (OpenAI-compatible: cualquier proveedor) ────────────────

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokChatOutcome {
    ok: bool,
    status: Option<u16>,
    error: Option<String>,
    content: String,
    tool_calls: Vec<Value>,
    model: String,
}

#[derive(Default)]
struct ToolAccumulator {
    id: String,
    name: String,
    arguments: String,
}

fn failure(status: Option<u16>, error: impl Into<String>, model: &str) -> ByokChatOutcome {
    ByokChatOutcome {
        ok: false,
        status,
        error: Some(error.into()),
        content: String::new(),
        tool_calls: Vec::new(),
        model: model.to_string(),
    }
}

fn extract_error_message(raw: &str) -> String {
    if let Ok(value) = serde_json::from_str::<Value>(raw) {
        if let Some(message) = value
            .get("error")
            .and_then(|error| error.get("message").or(Some(error)))
            .and_then(|value| value.as_str())
        {
            return message.chars().take(400).collect();
        }
        if let Some(message) = value.get("message").and_then(|value| value.as_str()) {
            return message.chars().take(400).collect();
        }
    }
    raw.trim().chars().take(400).collect()
}

fn process_sse_line(
    line: &str,
    channel: &Channel<Value>,
    content: &mut String,
    reasoning: &mut String,
    tool_calls: &mut BTreeMap<usize, ToolAccumulator>,
    finished: &mut bool,
) -> Result<(), String> {
    let line = line.trim();
    if !line.starts_with("data:") {
        return Ok(());
    }
    let payload_text = line[5..].trim();
    if payload_text.is_empty() {
        return Ok(());
    }
    if payload_text == "[DONE]" {
        *finished = true;
        return Ok(());
    }
    let payload: Value = match serde_json::from_str(payload_text) {
        Ok(value) => value,
        Err(_) => return Ok(()),
    };
    if let Some(error) = payload.get("error") {
        let message = error
            .get("message")
            .and_then(|value| value.as_str())
            .or_else(|| error.as_str())
            .unwrap_or("Error durante el streaming del proveedor.");
        return Err(message.chars().take(400).collect());
    }
    let Some(delta) = payload
        .get("choices")
        .and_then(|choices| choices.get(0))
        .and_then(|choice| choice.get("delta"))
    else {
        return Ok(());
    };
    if let Some(text) = delta.get("content").and_then(|value| value.as_str()) {
        if !text.is_empty() {
            content.push_str(text);
            let _ = channel.send(json!({ "type": "delta", "text": text }));
        }
    }
    if let Some(text) = delta.get("reasoning").and_then(|value| value.as_str()) {
        if !text.is_empty() {
            reasoning.push_str(text);
        }
    }
    if let Some(calls) = delta.get("tool_calls").and_then(|value| value.as_array()) {
        for part in calls {
            let index = part
                .get("index")
                .and_then(|value| value.as_u64())
                .unwrap_or(0) as usize;
            let entry = tool_calls.entry(index).or_default();
            if let Some(id) = part.get("id").and_then(|value| value.as_str()) {
                if !id.is_empty() {
                    entry.id = id.to_string();
                }
            }
            if let Some(function) = part.get("function") {
                if let Some(name) = function.get("name").and_then(|value| value.as_str()) {
                    entry.name.push_str(name);
                }
                if let Some(arguments) = function.get("arguments").and_then(|value| value.as_str()) {
                    entry.arguments.push_str(arguments);
                }
            }
        }
    }
    Ok(())
}

pub async fn chat_stream(
    data_dir: &Path,
    user_id: &str,
    account_id: &str,
    model: &str,
    messages: Vec<Value>,
    tools: Option<Vec<Value>>,
    first_token_timeout_secs: Option<u64>,
    channel: Channel<Value>,
    cancel: Arc<AtomicBool>,
) -> Result<ByokChatOutcome, String> {
    validate_user(user_id)?;
    let model = model.trim();
    if model.is_empty() || model.len() > 160 {
        return Ok(failure(None, "Modelo no válido.", model));
    }
    let store = load_store(data_dir)?;
    let account = store
        .users
        .get(user_id)
        .and_then(|user| user.accounts.iter().find(|item| item.id == account_id))
        .cloned()
        .ok_or_else(|| "El proveedor BYOK solicitado no existe.".to_string())?;
    if !account.enabled {
        return Ok(failure(None, "El proveedor BYOK está desactivado.", model));
    }
    let base_url = normalize_base_url(&account.base_url)?;
    let endpoint = format!("{}/chat/completions", base_url.trim_end_matches('/'));

    let mut body = json!({
        "model": model,
        "messages": messages,
        "stream": true,
    });
    if let Some(tools) = tools {
        if !tools.is_empty() {
            body["tools"] = Value::Array(tools);
            body["tool_choice"] = json!("auto");
        }
    }

    let first_token_limit = first_token_timeout_secs
        .map(|secs| Duration::from_secs(secs.clamp(1, 120)));
    let first_token_deadline = first_token_limit.map(|limit| tokio::time::Instant::now() + limit);

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(240))
        .build()
        .map_err(|error| format!("No se pudo inicializar el cliente HTTP: {error}"))?;

    let mut request = client
        .post(&endpoint)
        .header("Content-Type", "application/json")
        .header("Accept", "text/event-stream");
    if !account.api_key.is_empty() {
        request = request.header("Authorization", format!("Bearer {}", account.api_key));
    }
    if endpoint.contains("openrouter.ai") {
        request = request
            .header("HTTP-Referer", "https://cognisphere.app")
            .header("X-Title", "Cognisphere Bot");
    }

    let send_future = request.json(&body).send();
    let send_result = if let Some(deadline) = first_token_deadline {
        match tokio::time::timeout_at(deadline, send_future).await {
            Ok(result) => result,
            Err(_) => {
                return Ok(failure(
                    Some(408),
                    "El proveedor tardó demasiado en responder (modo rápido).",
                    model,
                ))
            }
        }
    } else {
        send_future.await
    };
    let mut response = match send_result {
        Ok(response) => response,
        Err(error) => {
            return Ok(failure(
                None,
                format!("No se pudo conectar con «{}»: {error}", account.name),
                model,
            ))
        }
    };

    let status = response.status();
    if !status.is_success() {
        let raw = response.text().await.unwrap_or_default();
        let message = extract_error_message(&raw);
        return Ok(failure(
            Some(status.as_u16()),
            if message.is_empty() {
                format!("El proveedor respondió con HTTP {}.", status.as_u16())
            } else {
                message
            },
            model,
        ));
    }

    let mut buffer = String::new();
    let mut content = String::new();
    let mut reasoning = String::new();
    let mut tool_map: BTreeMap<usize, ToolAccumulator> = BTreeMap::new();
    let mut finished = false;
    let mut cancelled = false;
    let mut stream_error: Option<String> = None;
    let mut got_first_token = false;

    while !finished {
        if cancel.load(Ordering::SeqCst) {
            cancelled = true;
            break;
        }
        let chunk_future = response.chunk();
        let chunk_result = if !got_first_token {
            if let Some(deadline) = first_token_deadline {
                match tokio::time::timeout_at(deadline, chunk_future).await {
                    Ok(result) => result,
                    Err(_) => {
                        stream_error = Some(
                            "El modelo tardó demasiado en empezar a responder (modo rápido)."
                                .to_string(),
                        );
                        break;
                    }
                }
            } else {
                chunk_future.await
            }
        } else {
            chunk_future.await
        };
        let chunk = match chunk_result {
            Ok(Some(chunk)) => chunk,
            Ok(None) => break,
            Err(error) => {
                stream_error = Some(format!("Se interrumpió la respuesta del proveedor: {error}"));
                break;
            }
        };
        buffer.push_str(&String::from_utf8_lossy(&chunk));
        if buffer.len() > MAX_STREAM_LINE_BYTES && !buffer.contains('\n') {
            stream_error = Some("El proveedor envió una línea de stream demasiado grande.".to_string());
            break;
        }
        while let Some(position) = buffer.find('\n') {
            let line = buffer[..position].to_string();
            buffer.drain(..=position);
            if let Err(error) = process_sse_line(
                &line,
                &channel,
                &mut content,
                &mut reasoning,
                &mut tool_map,
                &mut finished,
            ) {
                stream_error = Some(error);
                break;
            }
            if finished {
                break;
            }
        }
        if !content.is_empty() || !tool_map.is_empty() || finished {
            got_first_token = true;
        }
        if stream_error.is_some() {
            break;
        }
    }
    if !finished && !cancelled && stream_error.is_none() && !buffer.trim().is_empty() {
        if let Err(error) = process_sse_line(
            &buffer,
            &channel,
            &mut content,
            &mut reasoning,
            &mut tool_map,
            &mut finished,
        ) {
            stream_error = Some(error);
        }
    }

    if cancelled {
        return Ok(failure(None, "La generación fue cancelada.", model));
    }
    if let Some(error) = stream_error {
        return Ok(failure(None, error, model));
    }

    let tool_calls: Vec<Value> = tool_map
        .into_iter()
        .filter(|(_, call)| !call.name.is_empty())
        .map(|(index, call)| {
            json!({
                "id": if call.id.is_empty() {
                    format!("call_{}_{}", now_secs(), index)
                } else {
                    call.id
                },
                "type": "function",
                "function": {
                    "name": call.name,
                    "arguments": if call.arguments.is_empty() { "{}".to_string() } else { call.arguments },
                }
            })
        })
        .collect();

    if content.is_empty() && tool_calls.is_empty() {
        if !reasoning.trim().is_empty() {
            content = reasoning.trim().to_string();
            let _ = channel.send(json!({ "type": "delta", "text": content }));
        } else {
            return Ok(failure(None, "El modelo no devolvió texto.", model));
        }
    }

    Ok(ByokChatOutcome {
        ok: true,
        status: Some(status.as_u16()),
        error: None,
        content,
        tool_calls,
        model: model.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::{Arc, Mutex};
    use tauri::ipc::InvokeResponseBody;

    #[test]
    fn valida_urls_base_por_tipo_de_proveedor() {
        assert_eq!(
            normalize_base_url("https://api.openai.com/v1/").unwrap(),
            "https://api.openai.com/v1"
        );
        assert_eq!(
            normalize_base_url("http://localhost:11434/v1").unwrap(),
            "http://localhost:11434/v1"
        );
        assert!(normalize_base_url("http://api.openai.com/v1").is_err());
        assert!(normalize_base_url("ftp://example.com/v1").is_err());
        assert_eq!(
            normalize_base_url("https://openrouter.ai/api/v1/chat/completions").unwrap(),
            "https://openrouter.ai/api/v1"
        );
    }

    #[test]
    fn normaliza_modelos_y_rechaza_listas_vacias() {
        assert_eq!(
            normalize_models(&[
                " gpt-4o-mini ".to_string(),
                "".to_string(),
                "gpt-4o-mini".to_string(),
                "gpt-4o".to_string()
            ])
            .unwrap(),
            vec!["gpt-4o-mini", "gpt-4o"]
        );
        assert!(normalize_models(&[" ".to_string()]).is_err());
    }

    #[test]
    fn procesa_sse_texto_y_tool_calls_fragmentados() {
        let events: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let events_ref = events.clone();
        let channel = Channel::<Value>::new(move |body| {
            if let InvokeResponseBody::Json(text) = body {
                events_ref.lock().unwrap().push(text);
            }
            Ok(())
        });
        let mut content = String::new();
        let mut reasoning = String::new();
        let mut tool_calls = BTreeMap::new();
        let mut finished = false;
        let lines = [
            r#"data: {"choices":[{"delta":{"content":"Hola "}}]}"#,
            r#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_file","arguments":"{\"pa"}}]}}]}"#,
            r#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"th\":\"README.md\"}"}}]}}]}"#,
            r#"data: [DONE]"#,
        ];
        for line in lines {
            process_sse_line(
                line,
                &channel,
                &mut content,
                &mut reasoning,
                &mut tool_calls,
                &mut finished,
            )
            .unwrap();
        }
        assert!(finished);
        assert_eq!(content, "Hola ");
        let call = tool_calls.get(&0).unwrap();
        assert_eq!(call.id, "call_1");
        assert_eq!(call.name, "read_file");
        assert_eq!(call.arguments, r#"{"path":"README.md"}"#);
        let sent = events.lock().unwrap();
        assert_eq!(sent.len(), 1);
        assert!(sent[0].contains("Hola "));
    }

    #[test]
    fn guarda_cuentas_y_hace_streaming_http_byok() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::sync::atomic::AtomicBool;

        // Fuerza el fallback cifrado para no tocar el keychain real durante el test.
        std::env::set_var("COGNISPHERE_DISABLE_KEYCHAIN", "1");
        let dir = std::env::temp_dir().join(format!(
            "cognisphere-byok-test-{}-{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        fs::create_dir_all(&dir).unwrap();

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut raw = Vec::new();
            let mut buffer = [0u8; 2048];
            loop {
                let read = stream.read(&mut buffer).unwrap();
                if read == 0 {
                    break;
                }
                raw.extend_from_slice(&buffer[..read]);
                if let Some(index) = raw.windows(4).position(|window| window == b"\r\n\r\n") {
                    let headers = String::from_utf8_lossy(&raw[..index]).to_lowercase();
                    let content_length = headers
                        .lines()
                        .find_map(|line| line.strip_prefix("content-length:"))
                        .and_then(|value| value.trim().parse::<usize>().ok())
                        .unwrap_or(0);
                    while raw.len() < index + 4 + content_length {
                        let read = stream.read(&mut buffer).unwrap();
                        if read == 0 {
                            break;
                        }
                        raw.extend_from_slice(&buffer[..read]);
                    }
                    break;
                }
            }
            let text = String::from_utf8_lossy(&raw).to_string();
            assert!(text.to_lowercase().contains("authorization: bearer test-secret"));
            assert!(text.contains("\"model\":\"modelo-local\""));
            let body = concat!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n",
                "data: {\"choices\":[{\"delta\":{\"content\":\"Hola \"}}]}\n\n",
                "data: {\"choices\":[{\"delta\":{\"content\":\"BYOK\"}}]}\n\n",
                "data: [DONE]\n\n"
            );
            stream.write_all(body.as_bytes()).unwrap();
        });

        let saved = save_account(
            &dir,
            "user-test",
            ByokAccountInput {
                id: None,
                name: "Proveedor local".to_string(),
                provider_id: "custom".to_string(),
                base_url: format!("http://127.0.0.1:{port}/v1"),
                api_key: Some("test-secret".to_string()),
                models: vec!["modelo-local".to_string()],
                enabled: Some(true),
            },
        )
        .unwrap();
        assert!(saved.has_key);
        assert!(saved.key_hint.ends_with("cret"));
        let public_json = serde_json::to_string(&load_accounts(&dir, "user-test").unwrap()).unwrap();
        assert!(!public_json.contains("test-secret"));

        let events: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let events_ref = events.clone();
        let channel = Channel::<Value>::new(move |body| {
            if let InvokeResponseBody::Json(text) = body {
                events_ref.lock().unwrap().push(text);
            }
            Ok(())
        });
        let outcome = tauri::async_runtime::block_on(chat_stream(
            &dir,
            "user-test",
            &saved.id,
            "modelo-local",
            vec![json!({ "role": "user", "content": "Hola" })],
            None,
            None,
            channel,
            Arc::new(AtomicBool::new(false)),
        ))
        .unwrap();
        assert!(outcome.ok);
        assert_eq!(outcome.content, "Hola BYOK");
        server.join().unwrap();
        assert_eq!(events.lock().unwrap().len(), 2);

        delete_account(&dir, "user-test", &saved.id).unwrap();
        assert!(load_accounts(&dir, "user-test").unwrap().is_empty());
        let _ = fs::remove_dir_all(&dir);
    }
    #[test]
    fn corta_por_timeout_de_primer_token_en_modo_rapido() {
        use std::io::Read;
        use std::net::TcpListener;
        use std::sync::atomic::AtomicBool;

        std::env::set_var("COGNISPHERE_DISABLE_KEYCHAIN", "1");
        let dir = std::env::temp_dir().join(format!(
            "cognisphere-byok-fast-test-{}-{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        fs::create_dir_all(&dir).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buffer = [0u8; 2048];
            let _ = stream.read(&mut buffer);
            std::thread::sleep(std::time::Duration::from_millis(1400));
            drop(stream);
        });
        let saved = save_account(
            &dir,
            "user-fast-timeout",
            ByokAccountInput {
                id: None,
                name: "Local lento".to_string(),
                provider_id: "custom".to_string(),
                base_url: format!("http://127.0.0.1:{port}/v1"),
                api_key: Some("test-secret".to_string()),
                models: vec!["modelo-lento".to_string()],
                enabled: Some(true),
            },
        )
        .unwrap();
        let channel = Channel::<Value>::new(|_| Ok(()));
        let outcome = tauri::async_runtime::block_on(chat_stream(
            &dir,
            "user-fast-timeout",
            &saved.id,
            "modelo-lento",
            vec![json!({ "role": "user", "content": "Hola" })],
            None,
            Some(1),
            channel,
            Arc::new(AtomicBool::new(false)),
        ))
        .unwrap();
        assert!(!outcome.ok);
        assert_eq!(outcome.status, Some(408));
        assert!(outcome
            .error
            .unwrap_or_default()
            .contains("tardó demasiado"));
        let _ = server.join();
        delete_account(&dir, "user-fast-timeout", &saved.id).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

}
