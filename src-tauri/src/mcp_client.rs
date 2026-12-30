use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::secrets;

const MAX_SERVERS_PER_USER: usize = 16;
const MAX_TOOLS_PER_SERVER: usize = 200;
const MAX_TOOL_OUTPUT_CHARS: usize = 48_000;
const DEFAULT_TOOL_TIMEOUT_SECS: u64 = 180;
const INIT_TIMEOUT_SECS: u64 = 40;

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct McpServerRecord {
    id: String,
    name: String,
    #[serde(default)]
    preset_id: String,
    transport: String,
    #[serde(default)]
    command: Option<String>,
    #[serde(default)]
    args: Vec<String>,
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    env: HashMap<String, String>,
    #[serde(default)]
    headers: HashMap<String, String>,
    enabled: bool,
    #[serde(default = "default_approval_policy")]
    approval_policy: String,
    created_at: String,
}

fn default_approval_policy() -> String {
    "writes".to_string()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerPublic {
    id: String,
    name: String,
    preset_id: String,
    transport: String,
    command: Option<String>,
    args: Vec<String>,
    url: Option<String>,
    env_keys: Vec<String>,
    header_keys: Vec<String>,
    has_secrets: bool,
    enabled: bool,
    approval_policy: String,
    created_at: String,
}

impl McpServerPublic {
    pub(crate) fn server_name(&self) -> &str {
        &self.name
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerInput {
    pub(crate) id: Option<String>,
    pub(crate) name: String,
    pub(crate) preset_id: Option<String>,
    pub(crate) transport: String,
    pub(crate) command: Option<String>,
    pub(crate) args: Option<Vec<String>>,
    pub(crate) url: Option<String>,
    pub(crate) env: Option<HashMap<String, String>>,
    pub(crate) headers: Option<HashMap<String, String>>,
    pub(crate) enabled: Option<bool>,
    pub(crate) approval_policy: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct McpToolInfo {
    name: String,
    title: Option<String>,
    description: Option<String>,
    input_schema: Value,
    read_only_hint: bool,
    destructive_hint: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct McpRemoteTool {
    server_id: String,
    server_name: String,
    approval_policy: String,
    name: String,
    title: Option<String>,
    description: Option<String>,
    input_schema: Value,
    read_only_hint: bool,
    destructive_hint: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerError {
    server_id: String,
    server_name: String,
    error: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpToolsBundle {
    tools: Vec<McpRemoteTool>,
    errors: Vec<McpServerError>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct McpCallImage {
    mime_type: String,
    data_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    alt: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpCallResult {
    is_error: bool,
    text: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    images: Vec<McpCallImage>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct McpRuntimeServer {
    pub name: String,
    pub transport: String,
    pub command: Option<String>,
    pub args: Vec<String>,
    pub url: Option<String>,
    pub env: HashMap<String, String>,
    pub headers: HashMap<String, String>,
}

#[derive(Serialize, Deserialize, Default)]
struct McpStoreFile {
    #[serde(default)]
    version: u8,
    #[serde(default)]
    users: HashMap<String, UserMcpStore>,
}

#[derive(Serialize, Deserialize, Default)]
struct UserMcpStore {
    #[serde(default)]
    servers: Vec<McpServerRecord>,
}

fn now_secs() -> String {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs().to_string())
        .unwrap_or_else(|_| "0".to_string())
}

fn validate_user(user_id: &str) -> Result<(), String> {
    if user_id.trim().is_empty() || user_id.len() > 128 {
        return Err("Usuario local no válido.".to_string());
    }
    Ok(())
}

fn validate_env_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 128
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn normalize_map(
    input: Option<HashMap<String, String>>,
    label: &str,
) -> Result<Option<HashMap<String, String>>, String> {
    let Some(map) = input else { return Ok(None) };
    if map.is_empty() {
        // `Some({})` significa «borrar los secretos existentes»; `None` conserva.
        return Ok(Some(HashMap::new()));
    }
    if map.len() > 24 {
        return Err(format!("Demasiadas entradas en {label} (máximo 24)."));
    }
    let mut clean = HashMap::new();
    for (key, value) in map {
        let key = key.trim().to_string();
        if !validate_env_key(&key) {
            return Err(format!("Nombre de variable/cabecera no válido: {key}"));
        }
        let value = value.trim().to_string();
        if value.len() > 4096 || value.chars().any(|c| c.is_control()) {
            return Err(format!("Valor no válido para {key} en {label}."));
        }
        clean.insert(key, value);
    }
    Ok(Some(clean))
}

fn normalize_approval(raw: Option<&str>) -> String {
    match raw.unwrap_or("").trim() {
        "always" => "always".to_string(),
        "never" => "never".to_string(),
        _ => "writes".to_string(),
    }
}

fn validate_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/').to_string();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err("La URL del servidor MCP no es válida.".to_string());
    }
    let parsed = tauri::Url::parse(&trimmed)
        .map_err(|_| "La URL del servidor MCP no es válida.".to_string())?;
    match parsed.scheme() {
        "https" => {}
        "http" => {
            let host = parsed.host_str().unwrap_or("");
            if !matches!(host, "localhost" | "127.0.0.1" | "::1") {
                return Err(
                    "Solo se permite http:// para servidores MCP locales (localhost/127.0.0.1)."
                        .to_string(),
                );
            }
        }
        _ => return Err("La URL del servidor MCP debe usar https://.".to_string()),
    }
    if parsed.host_str().is_none() {
        return Err("La URL del servidor MCP no tiene host.".to_string());
    }
    Ok(trimmed)
}

fn public_server(record: &McpServerRecord) -> McpServerPublic {
    let mut env_keys: Vec<String> = record.env.keys().cloned().collect();
    env_keys.sort();
    let mut header_keys: Vec<String> = record.headers.keys().cloned().collect();
    header_keys.sort();
    McpServerPublic {
        id: record.id.clone(),
        name: record.name.clone(),
        preset_id: record.preset_id.clone(),
        transport: record.transport.clone(),
        command: record.command.clone(),
        args: record.args.clone(),
        url: record.url.clone(),
        env_keys,
        header_keys,
        has_secrets: !record.env.is_empty() || !record.headers.is_empty(),
        enabled: record.enabled,
        approval_policy: record.approval_policy.clone(),
        created_at: record.created_at.clone(),
    }
}

fn load_store(data_dir: &Path) -> Result<McpStoreFile, String> {
    let Some(raw) = secrets::load_mcp_payload(data_dir)? else {
        return Ok(McpStoreFile {
            version: 1,
            users: HashMap::new(),
        });
    };
    let mut store: McpStoreFile = serde_json::from_str(&raw)
        .map_err(|_| "El almacén de servidores MCP está dañado.".to_string())?;
    if store.version == 0 {
        store.version = 1;
    }
    if store.version != 1 {
        return Err("Versión del almacén MCP no soportada.".to_string());
    }
    Ok(store)
}

fn save_store(data_dir: &Path, store: &McpStoreFile) -> Result<(), String> {
    let raw = serde_json::to_string(store)
        .map_err(|_| "No se pudo serializar la configuración MCP.".to_string())?;
    secrets::save_mcp_payload(data_dir, &raw)
}

pub fn load_servers(data_dir: &Path, user_id: &str) -> Result<Vec<McpServerPublic>, String> {
    validate_user(user_id)?;
    let store = load_store(data_dir)?;
    Ok(store
        .users
        .get(user_id)
        .map(|user| user.servers.iter().map(public_server).collect())
        .unwrap_or_default())
}

/** Devuelve los servidores habilitados con secretos solo para consumo interno de Rust (p. ej. puente OpenCode). */
pub fn runtime_servers(data_dir: &Path, user_id: &str) -> Result<Vec<McpRuntimeServer>, String> {
    validate_user(user_id)?;
    let store = load_store(data_dir)?;
    Ok(store
        .users
        .get(user_id)
        .map(|user| {
            user.servers
                .iter()
                .filter(|server| server.enabled)
                .map(|server| McpRuntimeServer {
                    name: server.name.clone(),
                    transport: server.transport.clone(),
                    command: server.command.clone(),
                    args: server.args.clone(),
                    url: server.url.clone(),
                    env: server.env.clone(),
                    headers: server.headers.clone(),
                })
                .collect()
        })
        .unwrap_or_default())
}

pub fn save_server(
    data_dir: &Path,
    user_id: &str,
    input: McpServerInput,
) -> Result<McpServerPublic, String> {
    validate_user(user_id)?;
    let name = input.name.trim();
    if name.len() < 2 || name.len() > 80 {
        return Err("El nombre del servidor MCP debe tener entre 2 y 80 caracteres.".to_string());
    }
    let transport = input.transport.trim().to_lowercase();
    if transport != "stdio" && transport != "http" {
        return Err("Transporte MCP no soportado (usa stdio o http).".to_string());
    }
    let command = input
        .command
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    let args: Vec<String> = input
        .args
        .unwrap_or_default()
        .into_iter()
        .map(|arg| arg.trim().to_string())
        .filter(|arg| !arg.is_empty())
        .collect();
    if args.len() > 30 || args.iter().any(|arg| arg.len() > 1000) {
        return Err("Argumentos del servidor MCP no válidos.".to_string());
    }
    let url = input
        .url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(validate_url)
        .transpose()?;
    if transport == "stdio" && command.is_none() {
        return Err("Indica el comando para un servidor MCP stdio.".to_string());
    }
    if transport == "http" && url.is_none() {
        return Err("Indica la URL para un servidor MCP HTTP.".to_string());
    }
    let env = normalize_map(input.env, "variables de entorno")?;
    let headers = normalize_map(input.headers, "cabeceras")?;
    let approval_policy = normalize_approval(input.approval_policy.as_deref());
    let preset_id = input
        .preset_id
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .chars()
        .take(40)
        .collect::<String>();

    let mut store = load_store(data_dir)?;
    let user = store.users.entry(user_id.to_string()).or_default();

    if let Some(existing_id) = input.id.as_deref().map(str::trim).filter(|id| !id.is_empty()) {
        let Some(record) = user.servers.iter_mut().find(|item| item.id == existing_id) else {
            return Err("El servidor MCP que intentas editar no existe.".to_string());
        };
        record.name = name.to_string();
        record.preset_id = preset_id;
        record.transport = transport;
        record.command = command;
        record.args = args;
        record.url = url;
        if let Some(env) = env {
            record.env = env;
        }
        if let Some(headers) = headers {
            record.headers = headers;
        }
        if let Some(enabled) = input.enabled {
            record.enabled = enabled;
        }
        record.approval_policy = approval_policy;
        let result = public_server(record);
        save_store(data_dir, &store)?;
        invalidate_server(user_id, existing_id);
        return Ok(result);
    }

    if user.servers.len() >= MAX_SERVERS_PER_USER {
        return Err(format!("Máximo {MAX_SERVERS_PER_USER} servidores MCP por usuario."));
    }
    let record = McpServerRecord {
        id: format!("mcp_{:016x}{:08x}", rand::random::<u64>(), rand::random::<u32>()),
        name: name.to_string(),
        preset_id,
        transport,
        command,
        args,
        url,
        env: env.unwrap_or_default(),
        headers: headers.unwrap_or_default(),
        enabled: input.enabled.unwrap_or(true),
        approval_policy,
        created_at: now_secs(),
    };
    let result = public_server(&record);
    user.servers.push(record);
    save_store(data_dir, &store)?;
    Ok(result)
}

pub fn delete_server(data_dir: &Path, user_id: &str, server_id: &str) -> Result<(), String> {
    validate_user(user_id)?;
    let mut store = load_store(data_dir)?;
    let Some(user) = store.users.get_mut(user_id) else {
        return Err("No hay servidores MCP para este usuario.".to_string());
    };
    let before = user.servers.len();
    user.servers.retain(|server| server.id != server_id);
    if user.servers.len() == before {
        return Err("El servidor MCP que intentas eliminar no existe.".to_string());
    }
    save_store(data_dir, &store)?;
    invalidate_server(user_id, server_id);
    Ok(())
}

fn find_record(data_dir: &Path, user_id: &str, server_id: &str) -> Result<McpServerRecord, String> {
    let store = load_store(data_dir)?;
    store
        .users
        .get(user_id)
        .and_then(|user| user.servers.iter().find(|server| server.id == server_id))
        .cloned()
        .ok_or_else(|| "El servidor MCP solicitado no existe.".to_string())
}

// ── Cliente stdio persistente ───────────────────────────────────────────────

static STDIO_CLIENTS: OnceLock<Mutex<HashMap<String, Arc<StdioClient>>>> = OnceLock::new();
static HTTP_SESSIONS: OnceLock<Mutex<HashMap<String, HttpSession>>> = OnceLock::new();
static REQUEST_COUNTER: AtomicU64 = AtomicU64::new(1);

fn stdio_clients() -> &'static Mutex<HashMap<String, Arc<StdioClient>>> {
    STDIO_CLIENTS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn http_sessions() -> &'static Mutex<HashMap<String, HttpSession>> {
    HTTP_SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Clone, Default)]
struct HttpSession {
    session_id: Option<String>,
    initialized: bool,
}

struct StdioClient {
    stdin: Arc<Mutex<ChildStdin>>,
    pending: Arc<Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>>,
    next_id: AtomicU64,
    alive: Arc<AtomicBool>,
    initialized: AtomicBool,
    init_lock: Mutex<()>,
    child: Mutex<Option<Child>>,
}

fn invalidate_server(user_id: &str, server_id: &str) {
    let key = format!("{user_id}:{server_id}");
    if let Ok(mut map) = stdio_clients().lock() {
        if let Some(client) = map.remove(&key) {
            client.shutdown();
        }
    }
    if let Ok(mut sessions) = http_sessions().lock() {
        sessions.remove(&key);
    }
}

pub fn shutdown_all() {
    if let Ok(mut map) = stdio_clients().lock() {
        for (_, client) in map.drain() {
            client.shutdown();
        }
    }
}

impl StdioClient {
    fn shutdown(&self) {
        self.alive.store(false, Ordering::SeqCst);
        if let Ok(mut child) = self.child.lock() {
            if let Some(child) = child.as_mut() {
                #[cfg(target_os = "windows")]
                {
                    let pid = child.id().to_string();
                    let _ = std::process::Command::new("taskkill")
                        .args(["/PID", pid.as_str(), "/T", "/F"])
                        .stdout(std::process::Stdio::null())
                        .stderr(std::process::Stdio::null())
                        .status();
                }
                let _ = child.kill();
                let _ = child.wait();
            }
            *child = None;
        }
    }

    fn send_json(&self, value: &Value) -> Result<(), String> {
        let mut stdin = self.stdin.lock().unwrap();
        let mut line = serde_json::to_string(value)
            .map_err(|_| "No se pudo serializar el mensaje MCP.".to_string())?;
        line.push('\n');
        stdin
            .write_all(line.as_bytes())
            .and_then(|_| stdin.flush())
            .map_err(|error| format!("No se pudo escribir al servidor MCP: {error}"))
    }

    fn notify(&self, method: &str, params: Value) -> Result<(), String> {
        self.send_json(&json!({ "jsonrpc": "2.0", "method": method, "params": params }))
    }

    fn request(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, String> {
        if !self.alive.load(Ordering::SeqCst) {
            return Err("El servidor MCP no está en ejecución.".to_string());
        }
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let (sender, receiver) = mpsc::channel();
        self.pending.lock().unwrap().insert(id, sender);
        if let Err(error) = self.send_json(&json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        })) {
            self.pending.lock().unwrap().remove(&id);
            return Err(error);
        }
        match receiver.recv_timeout(timeout) {
            Ok(Ok(response)) => {
                if let Some(error) = response.get("error") {
                    let message = error
                        .get("message")
                        .and_then(|value| value.as_str())
                        .unwrap_or("Error JSON-RPC del servidor MCP.");
                    return Err(message.to_string());
                }
                Ok(response.get("result").cloned().unwrap_or(Value::Null))
            }
            Ok(Err(error)) => Err(error),
            Err(_) => {
                self.pending.lock().unwrap().remove(&id);
                Err(format!("Tiempo agotado esperando respuesta del servidor MCP ({method})."))
            }
        }
    }

    fn ensure_initialized(&self) -> Result<(), String> {
        if self.initialized.load(Ordering::SeqCst) {
            return Ok(());
        }
        let _guard = self.init_lock.lock().unwrap();
        if self.initialized.load(Ordering::SeqCst) {
            return Ok(());
        }
        let result = self.request(
            "initialize",
            json!({
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": { "name": "Cognisphere Bot", "version": "0.1.0" }
            }),
            Duration::from_secs(INIT_TIMEOUT_SECS),
        )?;
        if result.is_null() {
            return Err("El servidor MCP no respondió a initialize.".to_string());
        }
        self.notify("notifications/initialized", Value::Null)?;
        self.initialized.store(true, Ordering::SeqCst);
        Ok(())
    }

    fn list_tools(&self) -> Result<Vec<McpToolInfo>, String> {
        self.ensure_initialized()?;
        let mut tools = Vec::new();
        let mut cursor: Option<String> = None;
        for _ in 0..5 {
            let params = cursor
                .as_ref()
                .map(|cursor| json!({ "cursor": cursor }))
                .unwrap_or_else(|| json!({}));
            let result = self.request("tools/list", params, Duration::from_secs(30))?;
            if let Some(array) = result.get("tools").and_then(|value| value.as_array()) {
                for tool in array {
                    if let Some(info) = parse_tool_info(tool) {
                        tools.push(info);
                        if tools.len() >= MAX_TOOLS_PER_SERVER {
                            return Ok(tools);
                        }
                    }
                }
            }
            match result.get("nextCursor").and_then(|value| value.as_str()) {
                Some(next) if !next.is_empty() => cursor = Some(next.to_string()),
                _ => break,
            }
        }
        Ok(tools)
    }

    fn call_tool(&self, tool: &str, arguments: Value) -> Result<McpCallResult, String> {
        self.ensure_initialized()?;
        let result = self.request(
            "tools/call",
            json!({ "name": tool, "arguments": arguments }),
            Duration::from_secs(DEFAULT_TOOL_TIMEOUT_SECS),
        )?;
        Ok(parse_call_result(&result))
    }
}

fn spawn_stdio_client(record: &McpServerRecord) -> Result<Arc<StdioClient>, String> {
    let command_name = record
        .command
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "El servidor MCP stdio no tiene comando.".to_string())?;

    let mut command;
    #[cfg(target_os = "windows")]
    {
        let lower = command_name.to_lowercase();
        let needs_cmd = lower.ends_with(".cmd")
            || lower.ends_with(".bat")
            || matches!(lower.as_str(), "npx" | "npm" | "pnpm" | "yarn" | "uvx" | "uv");
        if needs_cmd {
            command = Command::new("cmd");
            command.arg("/C").arg(command_name);
        } else {
            command = Command::new(command_name);
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        command = Command::new(command_name);
    }
    command
        .args(&record.args)
        .envs(&record.env)
        .env("NO_COLOR", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = command
        .spawn()
        .map_err(|error| format!("No se pudo iniciar el servidor MCP «{}»: {error}", record.name))?;
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "No se pudo abrir stdin del servidor MCP.".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "No se pudo abrir stdout del servidor MCP.".to_string())?;
    let stderr = child.stderr.take();

    if let Some(stderr) = stderr {
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stderr);
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap_or(0) > 0 {
                line.clear();
            }
        });
    }

    let stdin_arc = Arc::new(Mutex::new(stdin));
    let pending: Arc<Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>> =
        Arc::new(Mutex::new(HashMap::new()));
    let alive = Arc::new(AtomicBool::new(true));
    let reader_pending = pending.clone();
    let reader_alive = alive.clone();
    let reader_stdin = stdin_arc.clone();
    std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines() {
            let Ok(line) = line else { break };
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            let Ok(message) = serde_json::from_str::<Value>(line) else {
                continue;
            };
            if let Some(id) = message.get("id") {
                if let Some(method) = message.get("method").and_then(|value| value.as_str()) {
                    // El servidor nos envía una petición (roots/ping/sampling…).
                    let reply = match method {
                        "ping" => json!({ "jsonrpc": "2.0", "id": id, "result": {} }),
                        "roots/list" => {
                            json!({ "jsonrpc": "2.0", "id": id, "result": { "roots": [] } })
                        }
                        _ => json!({
                            "jsonrpc": "2.0",
                            "id": id,
                            "error": { "code": -32601, "message": "Método no soportado por el cliente" }
                        }),
                    };
                    if let Ok(mut stdin) = reader_stdin.lock() {
                        let mut text = reply.to_string();
                        text.push('\n');
                        let _ = stdin.write_all(text.as_bytes());
                        let _ = stdin.flush();
                    }
                    continue;
                }
                let id_num = id
                    .as_u64()
                    .or_else(|| id.as_str().and_then(|value| value.parse::<u64>().ok()));
                if let Some(id_num) = id_num {
                    if let Some(sender) = reader_pending.lock().unwrap().remove(&id_num) {
                        let _ = sender.send(Ok(message));
                    }
                }
            }
        }
        reader_alive.store(false, Ordering::SeqCst);
        let mut pending = reader_pending.lock().unwrap();
        for (_, sender) in pending.drain() {
            let _ = sender.send(Err("El servidor MCP cerró la conexión.".to_string()));
        }
    });

    let client = Arc::new(StdioClient {
        stdin: stdin_arc,
        pending,
        next_id: AtomicU64::new(1),
        alive,
        initialized: AtomicBool::new(false),
        init_lock: Mutex::new(()),
        child: Mutex::new(Some(child)),
    });
    Ok(client)
}

fn get_stdio_client(
    user_id: &str,
    record: &McpServerRecord,
) -> Result<Arc<StdioClient>, String> {
    let key = format!("{user_id}:{}", record.id);
    {
        let map = stdio_clients().lock().unwrap();
        if let Some(client) = map.get(&key) {
            if client.alive.load(Ordering::SeqCst) {
                return Ok(client.clone());
            }
        }
    }
    invalidate_server(user_id, &record.id);
    let client = spawn_stdio_client(record)?;
    if let Err(error) = client.ensure_initialized() {
        client.shutdown();
        return Err(error);
    }
    stdio_clients()
        .lock()
        .unwrap()
        .insert(key, client.clone());
    Ok(client)
}

fn parse_tool_info(tool: &Value) -> Option<McpToolInfo> {
    let name = tool.get("name").and_then(|value| value.as_str())?.to_string();
    let title = tool
        .get("title")
        .and_then(|value| value.as_str())
        .or_else(|| {
            tool.get("annotations")
                .and_then(|annotations| annotations.get("title"))
                .and_then(|value| value.as_str())
        })
        .map(str::to_string);
    let description = tool
        .get("description")
        .and_then(|value| value.as_str())
        .map(str::to_string);
    let input_schema = tool
        .get("inputSchema")
        .cloned()
        .filter(|value| value.is_object())
        .unwrap_or_else(|| json!({ "type": "object", "properties": {} }));
    let annotations = tool.get("annotations");
    let read_only_hint = annotations
        .and_then(|value| value.get("readOnlyHint"))
        .and_then(|value| value.as_bool())
        .unwrap_or(false);
    let destructive_hint = annotations
        .and_then(|value| value.get("destructiveHint"))
        .and_then(|value| value.as_bool())
        .unwrap_or(false);
    Some(McpToolInfo {
        name,
        title,
        description,
        input_schema,
        read_only_hint,
        destructive_hint,
    })
}

fn parse_call_result(result: &Value) -> McpCallResult {
    let is_error = result
        .get("isError")
        .and_then(|value| value.as_bool())
        .unwrap_or(false);
    let mut parts: Vec<String> = Vec::new();
    let mut images: Vec<McpCallImage> = Vec::new();
    if let Some(content) = result.get("content").and_then(|value| value.as_array()) {
        for item in content {
            let kind = item.get("type").and_then(|value| value.as_str()).unwrap_or("");
            match kind {
                "text" => {
                    if let Some(text) = item.get("text").and_then(|value| value.as_str()) {
                        parts.push(text.to_string());
                    }
                }
                "resource" => {
                    if let Some(text) = item
                        .get("resource")
                        .and_then(|resource| resource.get("text"))
                        .and_then(|value| value.as_str())
                    {
                        parts.push(text.to_string());
                    }
                }
                "image" => {
                    let mime = item
                        .get("mimeType")
                        .and_then(|value| value.as_str())
                        .unwrap_or("image/png")
                        .trim()
                        .to_lowercase();
                    let data = item.get("data").and_then(|value| value.as_str()).unwrap_or("");
                    let allowed = matches!(
                        mime.as_str(),
                        "image/png" | "image/jpeg" | "image/jpg" | "image/webp" | "image/gif"
                    );
                    if allowed
                        && !data.is_empty()
                        && data.len() <= 12 * 1024 * 1024
                        && data.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '/' | '=' | '-' | '_'))
                    {
                        images.push(McpCallImage {
                            mime_type: mime.clone(),
                            data_url: format!("data:{mime};base64,{data}"),
                            alt: item
                                .get("alt")
                                .and_then(|value| value.as_str())
                                .map(|value| value.chars().take(200).collect()),
                        });
                        parts.push(format!("[imagen MCP adjunta: {mime}]"));
                    } else {
                        parts.push("[imagen MCP omitida]".to_string());
                    }
                }
                "audio" => parts.push("[audio MCP omitido]".to_string()),
                _ => {
                    if let Some(text) = item.get("text").and_then(|value| value.as_str()) {
                        parts.push(text.to_string());
                    }
                }
            }
        }
    }
    if parts.is_empty() {
        if let Some(structured) = result.get("structuredContent") {
            parts.push(serde_json::to_string_pretty(structured).unwrap_or_default());
        } else if !result.is_null() {
            parts.push(serde_json::to_string_pretty(result).unwrap_or_default());
        }
    }
    let mut text = parts.join("\n").trim().to_string();
    if text.chars().count() > MAX_TOOL_OUTPUT_CHARS {
        let mut truncated: String = text.chars().take(MAX_TOOL_OUTPUT_CHARS).collect();
        truncated.push_str("\n… (salida MCP truncada)");
        text = truncated;
    }
    McpCallResult { is_error, text, images }
}

// ── Cliente HTTP Streamable MCP ─────────────────────────────────────────────

async fn http_exchange(
    record: &McpServerRecord,
    session_id: Option<&str>,
    message: &Value,
    expect_response: bool,
) -> Result<(Option<Value>, Option<String>), String> {
    let url = record
        .url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "El servidor MCP HTTP no tiene URL.".to_string())?;
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(DEFAULT_TOOL_TIMEOUT_SECS))
        .build()
        .map_err(|error| format!("No se pudo inicializar el cliente HTTP MCP: {error}"))?;
    let mut request = client
        .post(url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json, text/event-stream");
    for (key, value) in &record.headers {
        request = request.header(key.as_str(), value.as_str());
    }
    if let Some(session) = session_id {
        request = request.header("Mcp-Session-Id", session);
    }
    let response = request
        .json(message)
        .send()
        .await
        .map_err(|error| format!("No se pudo conectar con el servidor MCP «{}»: {error}", record.name))?;
    let status = response.status();
    let new_session = response
        .headers()
        .get("mcp-session-id")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        let message = text.trim().chars().take(300).collect::<String>();
        return Err(format!(
            "El servidor MCP respondió HTTP {}{}",
            status.as_u16(),
            if message.is_empty() {
                String::new()
            } else {
                format!(": {message}")
            }
        ));
    }
    if !expect_response || status.as_u16() == 202 {
        let _ = response.text().await;
        return Ok((None, new_session));
    }
    let is_sse = response
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .map(|value| value.to_lowercase().contains("text/event-stream"))
        .unwrap_or(false);
    if !is_sse {
        let text = response
            .text()
            .await
            .map_err(|error| format!("No se pudo leer la respuesta MCP: {error}"))?;
        if text.trim().is_empty() {
            return Ok((None, new_session));
        }
        let value: Value = serde_json::from_str(&text)
            .map_err(|_| "El servidor MCP devolvió una respuesta JSON no válida.".to_string())?;
        return Ok((Some(resolve_message(value)), new_session));
    }

    let mut response = response;
    let mut buffer = String::new();
    let expected_id = message.get("id").cloned();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| format!("Se interrumpió el stream MCP: {error}"))?
    {
        buffer.push_str(&String::from_utf8_lossy(&chunk));
        while let Some(position) = buffer.find('\n') {
            let line = buffer[..position].trim().to_string();
            buffer.drain(..=position);
            let Some(data) = line.strip_prefix("data:") else { continue };
            let data = data.trim();
            if data.is_empty() {
                continue;
            }
            let Ok(value) = serde_json::from_str::<Value>(data) else {
                continue;
            };
            let value = resolve_message(value);
            if expected_id.is_none()
                || value.get("id") == expected_id.as_ref()
                || value.get("result").is_some()
                || value.get("error").is_some()
            {
                return Ok((Some(value), new_session));
            }
        }
    }
    if !buffer.trim().is_empty() {
        if let Some(data) = buffer.trim().strip_prefix("data:") {
            if let Ok(value) = serde_json::from_str::<Value>(data.trim()) {
                return Ok((Some(resolve_message(value)), new_session));
            }
        }
    }
    Ok((None, new_session))
}

fn resolve_message(value: Value) -> Value {
    if let Some(array) = value.as_array() {
        return array
            .iter()
            .find(|item| item.get("result").is_some() || item.get("error").is_some())
            .cloned()
            .unwrap_or_else(|| value.clone());
    }
    value
}

fn rpc_error_to_string(value: &Value) -> Result<Value, String> {
    if let Some(error) = value.get("error") {
        let message = error
            .get("message")
            .and_then(|item| item.as_str())
            .unwrap_or("Error JSON-RPC del servidor MCP.");
        return Err(message.to_string());
    }
    Ok(value.get("result").cloned().unwrap_or(Value::Null))
}

async fn ensure_http_initialized(
    key: &str,
    record: &McpServerRecord,
) -> Result<HttpSession, String> {
    let existing = http_sessions().lock().unwrap().get(key).cloned();
    if let Some(session) = existing {
        if session.initialized {
            return Ok(session);
        }
    }
    let id = REQUEST_COUNTER.fetch_add(1, Ordering::SeqCst);
    let (response, session_id) = http_exchange(
        record,
        None,
        &json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": "initialize",
            "params": {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": { "name": "Cognisphere Bot", "version": "0.1.0" }
            }
        }),
        true,
    )
    .await?;
    if let Some(response) = response {
        rpc_error_to_string(&response)?;
    }
    let _ = http_exchange(
        record,
        session_id.as_deref(),
        &json!({ "jsonrpc": "2.0", "method": "notifications/initialized", "params": null }),
        false,
    )
    .await;
    let session = HttpSession {
        session_id,
        initialized: true,
    };
    http_sessions()
        .lock()
        .unwrap()
        .insert(key.to_string(), session.clone());
    Ok(session)
}

async fn http_request(
    key: &str,
    record: &McpServerRecord,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    for attempt in 0..2 {
        let session = ensure_http_initialized(key, record).await?;
        let id = REQUEST_COUNTER.fetch_add(1, Ordering::SeqCst);
        match http_exchange(
            record,
            session.session_id.as_deref(),
            &json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }),
            true,
        )
        .await
        {
            Ok((Some(response), new_session)) => {
                if new_session.is_some() {
                    if let Ok(mut sessions) = http_sessions().lock() {
                        sessions.insert(
                            key.to_string(),
                            HttpSession {
                                session_id: new_session,
                                initialized: true,
                            },
                        );
                    }
                }
                return rpc_error_to_string(&response);
            }
            Ok((None, _)) => {
                return Err("El servidor MCP no devolvió respuesta.".to_string());
            }
            Err(error) => {
                if attempt == 0 && error.contains("404") {
                    http_sessions().lock().unwrap().remove(key);
                    continue;
                }
                return Err(error);
            }
        }
    }
    Err("No se pudo completar la petición al servidor MCP.".to_string())
}

fn remote_tool_from_info(record: &McpServerRecord, tool: McpToolInfo) -> McpRemoteTool {
    McpRemoteTool {
        server_id: record.id.clone(),
        server_name: record.name.clone(),
        approval_policy: record.approval_policy.clone(),
        name: tool.name,
        title: tool.title,
        description: tool.description,
        input_schema: tool.input_schema,
        read_only_hint: tool.read_only_hint,
        destructive_hint: tool.destructive_hint,
    }
}

pub async fn server_tools(
    data_dir: &Path,
    user_id: &str,
    server_id: &str,
) -> Result<Vec<McpToolInfo>, String> {
    validate_user(user_id)?;
    let record = find_record(data_dir, user_id, server_id)?;
    match record.transport.as_str() {
        "stdio" => {
            let user_id = user_id.to_string();
            let record_clone = record.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let client = get_stdio_client(&user_id, &record_clone)?;
                client.list_tools()
            })
            .await
            .map_err(|error| format!("Error ejecutando el servidor MCP: {error}"))?
        }
        "http" => {
            let key = format!("{user_id}:{}", record.id);
            let result = http_request(&key, &record, "tools/list", json!({})).await?;
            let mut tools = Vec::new();
            if let Some(array) = result.get("tools").and_then(|value| value.as_array()) {
                for tool in array {
                    if let Some(info) = parse_tool_info(tool) {
                        tools.push(info);
                        if tools.len() >= MAX_TOOLS_PER_SERVER {
                            break;
                        }
                    }
                }
            }
            Ok(tools)
        }
        other => Err(format!("Transporte MCP no soportado: {other}")),
    }
}

pub async fn list_all_tools(data_dir: &Path, user_id: &str) -> Result<McpToolsBundle, String> {
    validate_user(user_id)?;
    let store = load_store(data_dir)?;
    let servers = store
        .users
        .get(user_id)
        .map(|user| user.servers.clone())
        .unwrap_or_default();
    let mut tools = Vec::new();
    let mut errors = Vec::new();
    for record in servers.into_iter().filter(|server| server.enabled) {
        match server_tools(data_dir, user_id, &record.id).await {
            Ok(list) => {
                for tool in list {
                    tools.push(remote_tool_from_info(&record, tool));
                }
            }
            Err(error) => errors.push(McpServerError {
                server_id: record.id.clone(),
                server_name: record.name.clone(),
                error,
            }),
        }
    }
    Ok(McpToolsBundle { tools, errors })
}

pub async fn call_tool(
    data_dir: &Path,
    user_id: &str,
    server_id: &str,
    tool: &str,
    arguments: Value,
) -> Result<McpCallResult, String> {
    validate_user(user_id)?;
    let tool = tool.trim();
    if tool.is_empty() || tool.len() > 200 {
        return Err("Nombre de herramienta MCP no válido.".to_string());
    }
    let arguments = if arguments.is_object() {
        arguments
    } else {
        json!({})
    };
    let record = find_record(data_dir, user_id, server_id)?;
    if !record.enabled {
        return Err("El servidor MCP está desactivado.".to_string());
    }
    match record.transport.as_str() {
        "stdio" => {
            let user_id = user_id.to_string();
            let tool = tool.to_string();
            let record_clone = record.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let client = get_stdio_client(&user_id, &record_clone)?;
                client.call_tool(&tool, arguments)
            })
            .await
            .map_err(|error| format!("Error ejecutando el servidor MCP: {error}"))?
        }
        "http" => {
            let key = format!("{user_id}:{}", record.id);
            let result = http_request(
                &key,
                &record,
                "tools/call",
                json!({ "name": tool, "arguments": arguments }),
            )
            .await?;
            Ok(parse_call_result(&result))
        }
        other => Err(format!("Transporte MCP no soportado: {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_map_distingue_conservar_y_borrar_secretos() {
        assert!(normalize_map(None, "cabeceras").unwrap().is_none());
        assert_eq!(
            normalize_map(Some(HashMap::new()), "cabeceras").unwrap(),
            Some(HashMap::new())
        );
        let mut headers = HashMap::new();
        headers.insert("Authorization".to_string(), "Bearer token".to_string());
        let cleaned = normalize_map(Some(headers), "cabeceras").unwrap().unwrap();
        assert_eq!(cleaned.get("Authorization").map(String::as_str), Some("Bearer token"));
    }

    #[test]
    fn valida_configuracion_y_parsea_herramientas_mcp() {
        assert!(validate_url("https://api.githubcopilot.com/mcp/").is_ok());
        assert!(validate_url("http://localhost:8931/mcp").is_ok());
        assert!(validate_url("http://example.com/mcp").is_err());
        assert!(validate_url("ftp://example.com").is_err());

        let tool = parse_tool_info(&json!({
            "name": "browser_navigate",
            "description": "Navega a una URL",
            "inputSchema": { "type": "object", "properties": { "url": { "type": "string" } } },
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "title": "Navegar" }
        }))
        .unwrap();
        assert_eq!(tool.name, "browser_navigate");
        assert_eq!(tool.title.as_deref(), Some("Navegar"));
        assert!(tool.destructive_hint);
    }

    #[test]
    fn convierte_resultado_tools_call_en_texto() {
        let result = parse_call_result(&json!({
            "content": [
                { "type": "text", "text": "Archivo leído" },
                { "type": "image", "data": "abc", "mimeType": "image/png" }
            ],
            "isError": false
        }));
        assert!(!result.is_error);
        assert!(result.text.contains("Archivo leído"));
        assert!(result.text.contains("imagen MCP adjunta"));
        assert_eq!(result.images.len(), 1);
        assert_eq!(result.images[0].mime_type, "image/png");
        assert!(result.images[0].data_url.starts_with("data:image/png;base64,abc"));
    }

    #[test]
    fn omite_imagenes_mcp_invalidas_o_peligrosas() {
        let result = parse_call_result(&json!({
            "content": [
                { "type": "image", "data": "<script>", "mimeType": "image/svg+xml" },
                { "type": "image", "data": "abc", "mimeType": "text/html" }
            ],
            "isError": false
        }));
        assert!(result.images.is_empty());
        assert!(result.text.contains("imagen MCP omitida"));
    }

    #[cfg(unix)]
    #[test]
    fn cliente_stdio_lista_y_ejecuta_herramientas() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;

        std::env::set_var("COGNISPHERE_DISABLE_KEYCHAIN", "1");
        let dir = std::env::temp_dir().join(format!(
            "cognisphere-mcp-test-{}-{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        fs::create_dir_all(&dir).unwrap();
        let script = dir.join("fake-mcp.py");
        fs::write(
            &script,
            r#"#!/usr/bin/env python3
import sys, json
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    msg = json.loads(line)
    method = msg.get("method")
    mid = msg.get("id")
    if mid is None:
        continue
    if method == "initialize":
        resp = {"jsonrpc":"2.0","id":mid,"result":{"protocolVersion":"2024-11-05","capabilities":{"tools":{}},"serverInfo":{"name":"fake","version":"1.0"}}}
    elif method == "tools/list":
        resp = {"jsonrpc":"2.0","id":mid,"result":{"tools":[{"name":"echo","description":"Eco","inputSchema":{"type":"object","properties":{"text":{"type":"string"}},"required":["text"]},"annotations":{"readOnlyHint":True,"title":"Eco"}}]}}
    elif method == "tools/call":
        args = msg.get("params", {}).get("arguments", {})
        resp = {"jsonrpc":"2.0","id":mid,"result":{"content":[{"type":"text","text":"echo:" + str(args.get("text", ""))}],"isError":False}}
    else:
        resp = {"jsonrpc":"2.0","id":mid,"error":{"code":-32601,"message":"unknown"}}
    print(json.dumps(resp), flush=True)
"#,
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        let python = if Path::new("/usr/bin/python3").exists() {
            "/usr/bin/python3"
        } else {
            "python3"
        };

        let saved = save_server(
            &dir,
            "user-mcp",
            McpServerInput {
                id: None,
                name: "Fake MCP".to_string(),
                preset_id: Some("custom".to_string()),
                transport: "stdio".to_string(),
                command: Some(python.to_string()),
                args: Some(vec![script.to_string_lossy().to_string()]),
                url: None,
                env: None,
                headers: None,
                enabled: Some(true),
                approval_policy: Some("writes".to_string()),
            },
        )
        .unwrap();
        assert_eq!(saved.transport, "stdio");
        assert!(saved.enabled);

        let tools = tauri::async_runtime::block_on(server_tools(&dir, "user-mcp", &saved.id))
            .unwrap();
        assert_eq!(tools.len(), 1);
        assert_eq!(tools[0].name, "echo");
        assert!(tools[0].read_only_hint);

        let result = tauri::async_runtime::block_on(call_tool(
            &dir,
            "user-mcp",
            &saved.id,
            "echo",
            json!({ "text": "hola" }),
        ))
        .unwrap();
        assert!(!result.is_error);
        assert_eq!(result.text, "echo:hola");

        delete_server(&dir, "user-mcp", &saved.id).unwrap();
        assert!(load_servers(&dir, "user-mcp").unwrap().is_empty());
        let _ = fs::remove_dir_all(&dir);
    }
}
