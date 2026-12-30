use std::collections::{BTreeMap, HashMap};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{Map, Value};

use crate::mcp_client::{self, McpRuntimeServer, McpServerInput};

const MAX_CONFIG_BYTES: usize = 512 * 1024;
const MAX_SERVERS: usize = 80;
const BRIDGE_PREFIX: &str = "cognisphere-";

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodeMcpServerInfo {
    pub name: String,
    pub transport: String,
    pub enabled: bool,
    pub command_display: Option<String>,
    pub url_host: Option<String>,
    pub env_keys: Vec<String>,
    pub header_keys: Vec<String>,
    pub source: String,
    pub status: String,
    pub status_detail: Option<String>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodeMcpStatus {
    pub config_files: Vec<String>,
    pub servers: Vec<OpenCodeMcpServerInfo>,
    pub warnings: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodeImportSummary {
    pub imported: usize,
    pub skipped: usize,
    pub errors: Vec<String>,
    pub status: OpenCodeMcpStatus,
}

#[derive(Clone, Debug)]
struct RawMcpServer {
    name: String,
    raw: Value,
    source: String,
}

/// Elimina comentarios `//`, `/* */` y comas finales de un JSONC de forma
/// consciente de las cadenas, para poder leer `opencode.jsonc` sin dependencias.
fn strip_jsonc(input: &str) -> String {
    let chars: Vec<char> = input.chars().collect();
    let mut without_comments = String::with_capacity(input.len());
    let mut index = 0;
    let mut in_string = false;
    let mut escaped = false;
    while index < chars.len() {
        let current = chars[index];
        if in_string {
            without_comments.push(current);
            if escaped {
                escaped = false;
            } else if current == '\\' {
                escaped = true;
            } else if current == '"' {
                in_string = false;
            }
            index += 1;
            continue;
        }
        if current == '"' {
            in_string = true;
            without_comments.push(current);
            index += 1;
            continue;
        }
        if current == '/' && index + 1 < chars.len() && chars[index + 1] == '/' {
            index += 2;
            while index < chars.len() && chars[index] != '\n' {
                index += 1;
            }
            continue;
        }
        if current == '/' && index + 1 < chars.len() && chars[index + 1] == '*' {
            index += 2;
            while index + 1 < chars.len() && !(chars[index] == '*' && chars[index + 1] == '/') {
                index += 1;
            }
            index = (index + 2).min(chars.len());
            continue;
        }
        without_comments.push(current);
        index += 1;
    }

    let cleaned: Vec<char> = without_comments.chars().collect();
    let mut output = String::with_capacity(without_comments.len());
    let mut in_string = false;
    let mut escaped = false;
    for (idx, &current) in cleaned.iter().enumerate() {
        if !in_string && current == ',' {
            let mut next = idx + 1;
            while next < cleaned.len() && cleaned[next].is_whitespace() {
                next += 1;
            }
            if next < cleaned.len() && matches!(cleaned[next], '}' | ']') {
                continue;
            }
        }
        output.push(current);
        if in_string {
            if escaped {
                escaped = false;
            } else if current == '\\' {
                escaped = true;
            } else if current == '"' {
                in_string = false;
            }
        } else if current == '"' {
            in_string = true;
        }
    }
    output
}

fn parse_jsonc(raw: &str) -> Result<Value, String> {
    let stripped = strip_jsonc(raw);
    serde_json::from_str(&stripped).map_err(|error| format!("JSON inválido: {error}"))
}

fn deep_merge(target: &mut Value, incoming: &Value) {
    match (target, incoming) {
        (Value::Object(target_map), Value::Object(incoming_map)) => {
            for (key, value) in incoming_map {
                match target_map.get_mut(key) {
                    Some(existing) => deep_merge(existing, value),
                    None => {
                        target_map.insert(key.clone(), value.clone());
                    }
                }
            }
        }
        (target_slot, incoming_value) => {
            *target_slot = incoming_value.clone();
        }
    }
}

fn config_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(explicit) = env::var_os("OPENCODE_CONFIG_DIR") {
        dirs.push(PathBuf::from(explicit));
    } else {
        if let Some(xdg) = env::var_os("XDG_CONFIG_HOME") {
            dirs.push(PathBuf::from(xdg).join("opencode"));
        }
        if let Some(home) = env::var_os("HOME").or_else(|| env::var_os("USERPROFILE")) {
            let home = PathBuf::from(home);
            dirs.push(home.join(".config").join("opencode"));
            #[cfg(target_os = "macos")]
            dirs.push(
                home.join("Library")
                    .join("Application Support")
                    .join("opencode"),
            );
        }
        if let Some(appdata) = env::var_os("APPDATA") {
            dirs.push(PathBuf::from(appdata).join("opencode"));
        }
    }
    dirs
}

fn config_files(project_root: Option<&str>) -> Vec<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(explicit) = env::var_os("OPENCODE_CONFIG") {
        let path = PathBuf::from(explicit);
        if path.is_file() {
            candidates.push(path);
        }
    }
    for dir in config_dirs() {
        candidates.push(dir.join("opencode.json"));
        candidates.push(dir.join("opencode.jsonc"));
    }
    if let Some(root) = project_root.map(str::trim).filter(|value| !value.is_empty()) {
        let root = dunce::canonicalize(root).unwrap_or_else(|_| PathBuf::from(root));
        if root.is_dir() {
            candidates.push(root.join("opencode.json"));
            candidates.push(root.join("opencode.jsonc"));
            candidates.push(root.join(".opencode").join("opencode.json"));
            candidates.push(root.join(".opencode").join("opencode.jsonc"));
        }
    }
    let mut seen: Vec<String> = Vec::new();
    let mut files: Vec<PathBuf> = Vec::new();
    for path in candidates {
        if !path.is_file() {
            continue;
        }
        let key = path.to_string_lossy().to_string();
        if seen.contains(&key) {
            continue;
        }
        seen.push(key);
        files.push(path);
    }
    files
}

fn is_server_entry(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let kind = object.get("type").and_then(Value::as_str).unwrap_or("");
    matches!(kind, "local" | "remote") || object.contains_key("command") || object.contains_key("url")
}

fn extract_servers(config: &Value, source: &str) -> Vec<RawMcpServer> {
    let Some(mcp) = config.get("mcp").and_then(Value::as_object) else {
        return Vec::new();
    };
    let mut entries: BTreeMap<String, Value> = BTreeMap::new();
    if let Some(servers) = mcp.get("servers").and_then(Value::as_object) {
        for (name, value) in servers {
            if is_server_entry(value) {
                entries.insert(name.clone(), value.clone());
            }
        }
    }
    for (name, value) in mcp {
        if name == "servers" || name == "timeout" {
            continue;
        }
        if is_server_entry(value) {
            entries.insert(name.clone(), value.clone());
        }
    }
    entries
        .into_iter()
        .map(|(name, raw)| RawMcpServer {
            name,
            raw,
            source: source.to_string(),
        })
        .collect()
}

fn load_config_documents(project_root: Option<&str>) -> (Vec<(PathBuf, Value)>, Vec<String>, Vec<String>) {
    let mut documents = Vec::new();
    let mut files = Vec::new();
    let mut warnings = Vec::new();
    for path in config_files(project_root) {
        let display = path.to_string_lossy().replace('\\', "/");
        files.push(display.clone());
        let metadata = match fs::metadata(&path) {
            Ok(metadata) => metadata,
            Err(error) => {
                warnings.push(format!("{display}: {error}"));
                continue;
            }
        };
        if metadata.len() as usize > MAX_CONFIG_BYTES {
            warnings.push(format!("{display}: archivo demasiado grande, omitido."));
            continue;
        }
        match fs::read_to_string(&path) {
            Ok(raw) => match parse_jsonc(&raw) {
                Ok(value) => documents.push((path, value)),
                Err(error) => warnings.push(format!("{display}: {error}")),
            },
            Err(error) => warnings.push(format!("{display}: {error}")),
        }
    }
    (documents, files, warnings)
}

fn collect_servers(documents: &[(PathBuf, Value)]) -> BTreeMap<String, RawMcpServer> {
    let mut servers: BTreeMap<String, RawMcpServer> = BTreeMap::new();
    for (path, config) in documents {
        let source = path.to_string_lossy().replace('\\', "/");
        for server in extract_servers(config, &source) {
            servers.insert(server.name.clone(), server);
        }
    }
    servers
}

fn string_list(value: Option<&Value>) -> Vec<String> {
    let mut keys: Vec<String> = value
        .and_then(Value::as_object)
        .map(|map| map.keys().cloned().collect())
        .unwrap_or_default();
    keys.sort();
    keys.truncate(40);
    keys
}

fn string_map(value: Option<&Value>) -> HashMap<String, String> {
    let mut result = HashMap::new();
    if let Some(map) = value.and_then(Value::as_object) {
        for (key, item) in map.iter().take(24) {
            if let Some(text) = item.as_str() {
                result.insert(key.clone(), text.to_string());
            }
        }
    }
    result
}

fn local_command(raw: &Value) -> (Option<String>, Vec<String>) {
    match raw.get("command") {
        Some(Value::Array(items)) => {
            let mut parts: Vec<String> = items
                .iter()
                .filter_map(|item| item.as_str().map(|value| value.trim().to_string()))
                .filter(|value| !value.is_empty())
                .collect();
            if parts.is_empty() {
                return (None, Vec::new());
            }
            let command = parts.remove(0);
            (Some(command), parts)
        }
        Some(Value::String(text)) => {
            let mut parts = text.split_whitespace().map(str::to_string);
            let command = parts.next();
            (command, parts.collect())
        }
        _ => (None, Vec::new()),
    }
}

fn sanitize_command(command: &str, args: &[String]) -> String {
    let mut parts: Vec<String> = vec![command.to_string()];
    let mut mask_next = false;
    for arg in args.iter().take(8) {
        let lower = arg.to_lowercase();
        let sensitive_flag = lower.starts_with("--") || lower.starts_with('-');
        let sensitive_value = mask_next
            || lower.contains("token=")
            || lower.contains("key=")
            || lower.contains("secret=")
            || lower.contains("authorization")
            || arg.len() > 48;
        if sensitive_value {
            parts.push("<redacted>".to_string());
        } else {
            let mut display = arg.clone();
            if display.len() > 60 {
                display = format!("{}…", display.chars().take(57).collect::<String>());
            }
            parts.push(display);
        }
        mask_next = sensitive_flag
            && (lower.contains("token")
                || lower.contains("key")
                || lower.contains("secret")
                || lower.contains("auth")
                || lower.contains("header")
                || lower.contains("password"));
    }
    let display = parts.join(" ");
    if display.chars().count() > 120 {
        format!("{}…", display.chars().take(117).collect::<String>())
    } else {
        display
    }
}

fn command_available(command: &str) -> bool {
    let cleaned = command.trim();
    if cleaned.is_empty() {
        return false;
    }
    if cleaned.contains('/') || cleaned.contains('\\') {
        return Path::new(cleaned).is_file();
    }
    let Some(paths) = env::var_os("PATH") else {
        return false;
    };
    let names: Vec<String> = if cfg!(target_os = "windows") {
        vec![
            format!("{cleaned}.exe"),
            format!("{cleaned}.cmd"),
            format!("{cleaned}.bat"),
            cleaned.to_string(),
        ]
    } else {
        vec![cleaned.to_string()]
    };
    for dir in env::split_paths(&paths) {
        for name in &names {
            if dir.join(name).is_file() {
                return true;
            }
        }
    }
    false
}

fn url_host(raw: &str) -> Option<String> {
    let parsed = tauri::Url::parse(raw.trim()).ok()?;
    let host = parsed.host_str()?;
    let scheme = parsed.scheme();
    let port = parsed
        .port()
        .map(|port| format!(":{port}"))
        .unwrap_or_default();
    Some(format!("{scheme}://{host}{port}{}", parsed.path().trim_end_matches('/')))
}

fn describe_server(server: &RawMcpServer) -> OpenCodeMcpServerInfo {
    let kind = server
        .raw
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or_else(|| {
            if server.raw.get("command").is_some() {
                "local"
            } else {
                "remote"
            }
        })
        .to_string();
    let enabled = server
        .raw
        .get("enabled")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let env_value = server
        .raw
        .get("environment")
        .or_else(|| server.raw.get("env"));
    let header_value = server.raw.get("headers");
    let env_keys = string_list(env_value);
    let header_keys = string_list(header_value);

    if kind == "remote" {
        let raw_url = server
            .raw
            .get("url")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        let host = url_host(raw_url);
        let valid_url = tauri::Url::parse(raw_url)
            .ok()
            .map(|parsed| {
                parsed.scheme() == "https"
                    || (parsed.scheme() == "http"
                        && matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "::1")))
            })
            .unwrap_or(false);
        let (status, detail) = if !enabled {
            ("disabled", None)
        } else if valid_url {
            ("ready", None)
        } else if raw_url.is_empty() {
            ("invalid", Some("Falta la URL del servidor MCP remoto.".to_string()))
        } else {
            ("invalid", Some("La URL debe usar https:// (o http:// en localhost).".to_string()))
        };
        return OpenCodeMcpServerInfo {
            name: server.name.clone(),
            transport: "remote".to_string(),
            enabled,
            command_display: None,
            url_host: host,
            env_keys,
            header_keys,
            source: server.source.clone(),
            status: status.to_string(),
            status_detail: detail,
        };
    }

    let (command, args) = local_command(&server.raw);
    let command_display = command.as_deref().map(|cmd| sanitize_command(cmd, &args));
    let available = command.as_deref().map(command_available).unwrap_or(false);
    let (status, detail) = if !enabled {
        ("disabled", None)
    } else if command.is_none() {
        ("invalid", Some("Falta el comando del servidor MCP local.".to_string()))
    } else if available {
        ("ready", None)
    } else {
        (
            "missing-command",
            Some(format!(
                "No se encontró «{}» en el PATH de este equipo.",
                command.unwrap_or_default()
            )),
        )
    };
    OpenCodeMcpServerInfo {
        name: server.name.clone(),
        transport: "local".to_string(),
        enabled,
        command_display,
        url_host: None,
        env_keys,
        header_keys,
        source: server.source.clone(),
        status: status.to_string(),
        status_detail: detail,
    }
}

pub fn status(project_root: Option<&str>) -> OpenCodeMcpStatus {
    let (documents, files, warnings) = load_config_documents(project_root);
    let servers = collect_servers(&documents);
    let mut info: Vec<OpenCodeMcpServerInfo> = servers.values().map(describe_server).collect();
    info.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    info.truncate(MAX_SERVERS);
    OpenCodeMcpStatus {
        config_files: files,
        servers: info,
        warnings,
    }
}

fn slugify(value: &str) -> String {
    let mut slug = String::new();
    let mut last_dash = false;
    for ch in value.to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            last_dash = false;
        } else if !last_dash && !slug.is_empty() {
            slug.push('-');
            last_dash = true;
        }
        if slug.len() >= 40 {
            break;
        }
    }
    slug.trim_matches('-').to_string()
}

fn bridge_entry(server: &McpRuntimeServer) -> Option<(String, Value)> {
    let name = format!("{BRIDGE_PREFIX}{}", {
        let raw = slugify(&server.name);
        if raw.is_empty() {
            format!("server-{}", rand::random::<u32>() % 100_000)
        } else {
            raw
        }
    });
    match server.transport.as_str() {
        "stdio" => {
            let command = server.command.as_deref()?.trim();
            if command.is_empty() {
                return None;
            }
            let mut args: Vec<Value> = vec![Value::String(command.to_string())];
            for arg in &server.args {
                args.push(Value::String(arg.clone()));
            }
            let mut entry = Map::new();
            entry.insert("type".to_string(), Value::String("local".to_string()));
            entry.insert("command".to_string(), Value::Array(args));
            entry.insert("enabled".to_string(), Value::Bool(true));
            if !server.env.is_empty() {
                entry.insert(
                    "environment".to_string(),
                    Value::Object(
                        server
                            .env
                            .iter()
                            .map(|(key, value)| (key.clone(), Value::String(value.clone())))
                            .collect(),
                    ),
                );
            }
            Some((name, Value::Object(entry)))
        }
        "http" => {
            let url = server.url.as_deref()?.trim();
            if url.is_empty() {
                return None;
            }
            let mut entry = Map::new();
            entry.insert("type".to_string(), Value::String("remote".to_string()));
            entry.insert("url".to_string(), Value::String(url.to_string()));
            entry.insert("enabled".to_string(), Value::Bool(true));
            if !server.headers.is_empty() {
                entry.insert(
                    "headers".to_string(),
                    Value::Object(
                        server
                            .headers
                            .iter()
                            .map(|(key, value)| (key.clone(), Value::String(value.clone())))
                            .collect(),
                    ),
                );
            }
            Some((name, Value::Object(entry)))
        }
        _ => None,
    }
}

fn build_merged_config(
    documents: &[(PathBuf, Value)],
    runtime_servers: &[McpRuntimeServer],
) -> (Value, usize) {
    let mut merged = Value::Object(Map::new());
    for (_, document) in documents {
        deep_merge(&mut merged, document);
    }
    let existing = collect_servers(documents);
    let mut servers_map = Map::new();
    for (name, server) in &existing {
        if server.raw.get("type").and_then(Value::as_str).is_none() {
            let mut normalized = server.raw.clone();
            if let Some(object) = normalized.as_object_mut() {
                let kind = if object.contains_key("command") {
                    "local"
                } else {
                    "remote"
                };
                object.insert("type".to_string(), Value::String(kind.to_string()));
            }
            servers_map.insert(name.clone(), normalized);
        } else {
            servers_map.insert(name.clone(), server.raw.clone());
        }
    }
    let mut bridged = 0usize;
    for server in runtime_servers {
        if let Some((name, entry)) = bridge_entry(server) {
            servers_map.insert(name, entry);
            bridged += 1;
        }
    }
    let timeout = merged
        .get("mcp")
        .and_then(|mcp| mcp.get("timeout"))
        .cloned();
    let mut mcp_map = Map::new();
    if let Some(timeout) = timeout {
        mcp_map.insert("timeout".to_string(), timeout);
    }
    mcp_map.insert("servers".to_string(), Value::Object(servers_map));
    if let Some(root) = merged.as_object_mut() {
        root.insert("mcp".to_string(), Value::Object(mcp_map));
    }
    (merged, bridged)
}

/// Escribe una configuración temporal (0600, en el directorio de datos de la
/// app) que fusiona la configuración de OpenCode del usuario con los servidores
/// MCP habilitados en Cognisphere. Devuelve `None` si no hay nada que compartir.
pub fn write_bridge_config(
    data_dir: &Path,
    user_id: &str,
    request_id: &str,
    project_root: Option<&str>,
) -> Result<Option<PathBuf>, String> {
    let runtime_servers = mcp_client::runtime_servers(data_dir, user_id)?;
    if runtime_servers.is_empty() {
        return Ok(None);
    }
    let (documents, _, _) = load_config_documents(project_root);
    let (merged, bridged) = build_merged_config(&documents, &runtime_servers);
    if bridged == 0 {
        return Ok(None);
    }
    let safe_request: String = request_id
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_'))
        .take(80)
        .collect();
    if safe_request.is_empty() {
        return Err("Identificador de petición no válido para el puente MCP.".to_string());
    }
    let path = data_dir.join(format!("opencode-bridge-{safe_request}.json"));
    let contents = serde_json::to_string(&merged)
        .map_err(|error| format!("No se pudo serializar la configuración de OpenCode: {error}"))?;
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let mut file = fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .mode(0o600)
            .open(&path)
            .map_err(|error| format!("No se pudo crear la configuración temporal de OpenCode: {error}"))?;
        file.write_all(contents.as_bytes())
            .map_err(|error| format!("No se pudo escribir la configuración temporal de OpenCode: {error}"))?;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    {
        fs::write(&path, contents.as_bytes())
            .map_err(|error| format!("No se pudo escribir la configuración temporal de OpenCode: {error}"))?;
    }
    Ok(Some(path))
}

pub fn cleanup_bridge_config(path: Option<&Path>) {
    if let Some(path) = path {
        let _ = fs::remove_file(path);
    }
}

pub fn import_to_cognisphere(
    data_dir: &Path,
    user_id: &str,
    project_root: Option<&str>,
) -> Result<OpenCodeImportSummary, String> {
    let (documents, _, _) = load_config_documents(project_root);
    let servers = collect_servers(&documents);
    let existing = mcp_client::load_servers(data_dir, user_id)?;
    let existing_names: Vec<String> = existing
        .iter()
        .map(|server| server.server_name().trim().to_lowercase())
        .collect();
    let mut imported = 0usize;
    let mut skipped = 0usize;
    let mut errors: Vec<String> = Vec::new();
    for (name, server) in servers {
        let display_name = format!("OpenCode · {}", name.chars().take(60).collect::<String>());
        if existing_names.contains(&display_name.to_lowercase()) {
            skipped += 1;
            continue;
        }
        let kind = server
            .raw
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or_else(|| {
                if server.raw.get("command").is_some() {
                    "local"
                } else {
                    "remote"
                }
            });
        let enabled = server
            .raw
            .get("enabled")
            .and_then(Value::as_bool)
            .unwrap_or(true);
        let input = if kind == "remote" {
            let url = server
                .raw
                .get("url")
                .and_then(Value::as_str)
                .map(str::to_string);
            let headers = server.raw.get("headers").and_then(Value::as_object).map(|_| {
                string_map(server.raw.get("headers"))
            });
            McpServerInput {
                id: None,
                name: display_name.clone(),
                preset_id: Some("opencode-import".to_string()),
                transport: "http".to_string(),
                command: None,
                args: Some(Vec::new()),
                url,
                env: Some(HashMap::new()),
                headers,
                enabled: Some(enabled),
                approval_policy: Some("writes".to_string()),
            }
        } else {
            let (command, args) = local_command(&server.raw);
            let env_value = server
                .raw
                .get("environment")
                .or_else(|| server.raw.get("env"));
            let env = env_value.and_then(Value::as_object).map(|_| string_map(env_value));
            McpServerInput {
                id: None,
                name: display_name.clone(),
                preset_id: Some("opencode-import".to_string()),
                transport: "stdio".to_string(),
                command,
                args: Some(args),
                url: None,
                env,
                headers: Some(HashMap::new()),
                enabled: Some(enabled),
                approval_policy: Some("writes".to_string()),
            }
        };
        match mcp_client::save_server(data_dir, user_id, input) {
            Ok(_) => imported += 1,
            Err(error) => errors.push(format!("{name}: {error}")),
        }
    }
    Ok(OpenCodeImportSummary {
        imported,
        skipped,
        errors,
        status: status(project_root),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn runtime_server(name: &str, transport: &str) -> McpRuntimeServer {
        McpRuntimeServer {
            name: name.to_string(),
            transport: transport.to_string(),
            command: if transport == "stdio" {
                Some("npx".to_string())
            } else {
                None
            },
            args: if transport == "stdio" {
                vec!["-y".to_string(), "@modelcontextprotocol/server-memory".to_string()]
            } else {
                Vec::new()
            },
            url: if transport == "http" {
                Some("https://mcp.example.com/mcp".to_string())
            } else {
                None
            },
            env: if transport == "stdio" {
                HashMap::from([("MEMORY_FILE".to_string(), "/tmp/memory.json".to_string())])
            } else {
                HashMap::new()
            },
            headers: if transport == "http" {
                HashMap::from([("Authorization".to_string(), "Bearer secret".to_string())])
            } else {
                HashMap::new()
            },
        }
    }

    #[test]
    fn parsea_jsonc_con_comentarios_y_comas_finales() {
        let raw = r#"{
            // comentario de línea
            "mcp": {
                /* bloque */
                "servers": {
                    "demo": {
                        "type": "local",
                        "command": ["npx", "-y", "demo",],
                        "environment": { "TOKEN": "abc", },
                    },
                },
            },
            "note": "no // tocar /* esto */",
        }"#;
        let parsed = parse_jsonc(raw).unwrap();
        assert_eq!(parsed["mcp"]["servers"]["demo"]["type"], "local");
        assert_eq!(parsed["note"], "no // tocar /* esto */");
        assert_eq!(parsed["mcp"]["servers"]["demo"]["command"][2], "demo");
    }

    #[test]
    fn extrae_servidores_de_ambos_formatos_y_sanea_salidas() {
        let config_a = json!({
            "mcp": {
                "servers": {
                    "producthunt": { "type": "remote", "url": "https://mcp.producthunt.com/mcp" }
                }
            }
        });
        let config_b = json!({
            "mcp": {
                "rea": { "type": "local", "command": ["npx", "server-rea"], "enabled": true },
                "desktop": {
                    "type": "local",
                    "command": ["/bin/echo", "--token", "super-secret-token"],
                    "environment": { "DISPLAY": ":0", "API_KEY": "hidden" }
                }
            }
        });
        let mut servers = collect_servers(&[
            (PathBuf::from("opencode.json"), config_a),
            (PathBuf::from("opencode.jsonc"), config_b),
        ]);
        assert_eq!(servers.len(), 3);
        let desktop = describe_server(&servers.remove("desktop").unwrap());
        assert_eq!(desktop.transport, "local");
        assert!(desktop.command_display.as_ref().unwrap().contains("<redacted>"));
        assert_eq!(desktop.env_keys, vec!["API_KEY".to_string(), "DISPLAY".to_string()]);
        assert!(!serde_json::to_string(&desktop).unwrap().contains("super-secret"));
        let producthunt = describe_server(&servers.remove("producthunt").unwrap());
        assert_eq!(producthunt.status, "ready");
        assert_eq!(producthunt.url_host.as_deref(), Some("https://mcp.producthunt.com/mcp"));
    }

    #[test]
    fn fusiona_configuracion_existente_con_puente_sin_perder_servidores() {
        let existing = json!({
            "$schema": "https://opencode.ai/config.json",
            "model": { "providerID": "omniroute", "model": "auto" },
            "mcp": {
                "servers": {
                    "producthunt": { "type": "remote", "url": "https://mcp.producthunt.com/mcp" }
                }
            }
        });
        let documents = vec![(PathBuf::from("opencode.json"), existing)];
        let bridged = vec![runtime_server("Playwright MCP", "stdio"), runtime_server("GitHub", "http")];
        let (merged, count) = build_merged_config(&documents, &bridged);
        assert_eq!(count, 2);
        assert_eq!(merged["model"]["model"], "auto");
        let servers = merged["mcp"]["servers"].as_object().unwrap();
        assert!(servers.contains_key("producthunt"));
        let playwright = servers.get("cognisphere-playwright-mcp").unwrap();
        assert_eq!(playwright["type"], "local");
        assert_eq!(playwright["command"][0], "npx");
        assert_eq!(playwright["environment"]["MEMORY_FILE"], "/tmp/memory.json");
        let github = servers.get("cognisphere-github").unwrap();
        assert_eq!(github["type"], "remote");
        assert_eq!(github["headers"]["Authorization"], "Bearer secret");
        assert!(merged["mcp"].get("servers").is_some());
        assert!(merged["mcp"].get("producthunt").is_none());
    }

    #[cfg(unix)]
    #[test]
    fn detecta_proyecto_e_importa_servidores_de_opencode() {
        std::env::set_var("COGNISPHERE_DISABLE_KEYCHAIN", "1");
        let root = std::env::temp_dir().join(format!(
            "cognisphere-oc-proj-{}-{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        let data = root.join("data");
        let project = root.join("project");
        fs::create_dir_all(&project).unwrap();
        fs::create_dir_all(&data).unwrap();
        let config = r#"{
            // config de prueba
            "mcp": {
                "servers": {
                    "local-probe": {
                        "type": "local",
                        "command": ["sh", "-c", "echo hola"],
                        "environment": { "PROBE_ENV": "valor", "PROBE_SECRET": "secreto-123" },
                        "enabled": true,
                    },
                    "remote-probe": {
                        "type": "remote",
                        "url": "https://example.com/mcp",
                        "headers": { "Authorization": "Bearer secreto-remoto-123" }
                    },
                    "disabled-probe": {
                        "type": "local",
                        "command": ["sh", "-c", "true"],
                        "enabled": false
                    },
                    "missing-probe": {
                        "type": "local",
                        "command": ["binario-que-no-existe-cognisphere-xyz"]
                    }
                }
            }
        }"#;
        fs::write(project.join("opencode.jsonc"), config).unwrap();
        let status = status(Some(&project.to_string_lossy()));
        assert!(status.warnings.is_empty(), "{:?}", status.warnings);
        let find = |name: &str| {
            status
                .servers
                .iter()
                .find(|server| server.name == name)
                .unwrap_or_else(|| panic!("missing {name}"))
        };
        let local = find("local-probe");
        assert_eq!(local.status, "ready");
        assert!(local.command_display.as_deref().unwrap().contains("sh"));
        assert!(!serde_json::to_string(local).unwrap().contains("secreto-123"));
        assert!(local.env_keys.iter().any(|key| key == "PROBE_SECRET"));
        assert_eq!(find("remote-probe").status, "ready");
        assert_eq!(find("disabled-probe").status, "disabled");
        assert_eq!(find("missing-probe").status, "missing-command");

        let summary = import_to_cognisphere(&data, "import-user", Some(&project.to_string_lossy())).unwrap();
        assert!(summary.imported >= 3, "imported={} errors={:?}", summary.imported, summary.errors);
        let stored = mcp_client::load_servers(&data, "import-user").unwrap();
        let names: Vec<String> = stored.iter().map(|server| server.server_name().to_string()).collect();
        assert!(names.iter().any(|name| name == "OpenCode · local-probe"), "{names:?}");
        assert!(names.iter().any(|name| name == "OpenCode · remote-probe"), "{names:?}");
        assert!(!serde_json::to_string(&stored).unwrap().contains("secreto-123"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn escribe_y_limpia_configuracion_puente_con_permisos_privados() {
        std::env::set_var("COGNISPHERE_DISABLE_KEYCHAIN", "1");
        let dir = std::env::temp_dir().join(format!(
            "cognisphere-bridge-test-{}-{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        fs::create_dir_all(&dir).unwrap();
        let _saved = mcp_client::save_server(
            &dir,
            "bridge-user",
            McpServerInput {
                id: None,
                name: "Playwright MCP".to_string(),
                preset_id: Some("playwright".to_string()),
                transport: "stdio".to_string(),
                command: Some("npx".to_string()),
                args: Some(vec!["-y".to_string(), "@playwright/mcp@latest".to_string()]),
                url: None,
                env: None,
                headers: None,
                enabled: Some(true),
                approval_policy: Some("writes".to_string()),
            },
        )
        .unwrap();
        let path = write_bridge_config(&dir, "bridge-user", "req_test_1", None).unwrap().unwrap();
        let raw = fs::read_to_string(&path).unwrap();
        let parsed: Value = serde_json::from_str(&raw).unwrap();
        assert!(parsed["mcp"]["servers"]["cognisphere-playwright-mcp"].is_object());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }
        cleanup_bridge_config(Some(&path));
        assert!(!path.exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
