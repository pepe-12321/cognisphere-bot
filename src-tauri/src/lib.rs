mod byok;
mod connectors;
mod crypto;
mod local_models;
mod mcp;
mod mcp_client;
mod opencode;
mod opencode_mcp;
mod remote_approval;
mod secrets;

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

/// Límite del archivo JSON que contiene agentes y conversaciones locales.
const MAX_STORE_BYTES: usize = 25 * 1024 * 1024;
/// Límite del archivo que contiene la sesión de Supabase (incluye verificador PKCE).
const MAX_SESSION_BYTES: usize = 256 * 1024;
/// Límite de una copia de seguridad cifrada exportada/importada.
const MAX_BACKUP_FILE_BYTES: usize = 60 * 1024 * 1024;

const STORE_FILE: &str = "cognisphere-store.json";
const STORE_BACKUP_FILE: &str = "cognisphere-store.backup.json";
const SESSION_FILE: &str = "cognisphere-session.json";

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("No se pudo resolver el directorio de datos: {error}"))?;
    fs::create_dir_all(&dir)
        .map_err(|error| format!("No se pudo crear el directorio de datos: {error}"))?;

    // La carpeta de datos solo debe ser accesible por el usuario actual.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
    }

    Ok(dir)
}

fn file_path(app: &AppHandle, file_name: &str) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join(file_name))
}

fn read_limited(path: &Path, max_bytes: usize) -> Result<Option<String>, String> {
    let metadata = match fs::metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("No se pudo leer el archivo local: {error}")),
    };

    if metadata.len() as usize > max_bytes {
        return Err("El archivo local excede el tamaño máximo permitido.".to_string());
    }

    match fs::read_to_string(path) {
        Ok(contents) => Ok(Some(contents)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("No se pudo leer el archivo local: {error}")),
    }
}

pub(crate) fn write_private_atomic(path: &Path, contents: &str) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Ruta de archivo local inválida.".to_string())?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "Nombre de archivo local inválido.".to_string())?;
    let temporary_path = parent.join(format!(".{file_name}.tmp"));

    #[cfg(unix)]
    {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let mut file = fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .mode(0o600)
            .open(&temporary_path)
            .map_err(|error| format!("No se pudo abrir el archivo temporal: {error}"))?;
        file.write_all(contents.as_bytes())
            .map_err(|error| format!("No se pudo escribir el archivo local: {error}"))?;
        file.sync_all()
            .map_err(|error| format!("No se pudo sincronizar el archivo local: {error}"))?;
        fs::set_permissions(&temporary_path, fs::Permissions::from_mode(0o600))
            .map_err(|error| format!("No se pudieron ajustar los permisos del archivo: {error}"))?;
    }

    #[cfg(not(unix))]
    {
        fs::write(&temporary_path, contents.as_bytes())
            .map_err(|error| format!("No se pudo escribir el archivo local: {error}"))?;
        // En Windows marcar como oculto no es necesario; la carpeta de datos de la app
        // ya está bajo el perfil del usuario.
    }

    if let Err(first_error) = fs::rename(&temporary_path, path) {
        // En Windows el rename puede fallar si el destino ya existe.
        if path.exists() {
            let _ = fs::remove_file(path);
            fs::rename(&temporary_path, path)
                .map_err(|error| format!("No se pudo guardar el archivo local: {error}"))?;
        } else {
            let _ = fs::remove_file(&temporary_path);
            return Err(format!("No se pudo guardar el archivo local: {first_error}"));
        }
    }

    Ok(())
}

// ── Cifrado en reposo (AES-256-GCM con clave maestra local) ──────────────────

fn read_encrypted(
    app: &AppHandle,
    file_name: &str,
    max_bytes: usize,
) -> Result<Option<String>, String> {
    let path = file_path(app, file_name)?;
    let raw_limit = max_bytes.saturating_mul(2).saturating_add(4096);
    let Some(raw) = read_limited(&path, raw_limit)? else {
        return Ok(None);
    };
    let dir = data_dir(app)?;
    if crypto::is_encrypted_envelope(&raw) {
        let key = crypto::master_key(&dir)?;
        let plaintext = crypto::decrypt_with_key(&raw, &key)?;
        return Ok(Some(plaintext));
    }
    // Migración automática de archivos heredados en texto plano.
    let key = crypto::master_key(&dir)?;
    if let Ok(encrypted) = crypto::encrypt_with_key(&raw, &key) {
        let _ = write_private_atomic(&path, &encrypted);
    }
    Ok(Some(raw))
}

fn write_encrypted(app: &AppHandle, file_name: &str, contents: &str) -> Result<(), String> {
    let dir = data_dir(app)?;
    let key = crypto::master_key(&dir)?;
    let encrypted = crypto::encrypt_with_key(contents, &key)?;
    write_private_atomic(&file_path(app, file_name)?, &encrypted)
}

fn rotate_store_backup(app: &AppHandle) -> Result<(), String> {
    let path = file_path(app, STORE_FILE)?;
    if !path.exists() {
        return Ok(());
    }
    let backup = file_path(app, STORE_BACKUP_FILE)?;
    fs::copy(&path, &backup)
        .map_err(|error| format!("No se pudo crear la copia automática local: {error}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&backup, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

// ── Almacenamiento local cifrado (agentes + conversaciones) ──────────────────

#[tauri::command]
fn load_local_store(app: AppHandle) -> Result<Option<String>, String> {
    read_encrypted(&app, STORE_FILE, MAX_STORE_BYTES)
}

#[tauri::command]
fn save_local_store(app: AppHandle, contents: String) -> Result<(), String> {
    if contents.len() > MAX_STORE_BYTES {
        return Err("El almacenamiento local excede el límite de 25 MB.".to_string());
    }
    let parsed: serde_json::Value = serde_json::from_str(&contents)
        .map_err(|_| "El almacenamiento local no es un JSON válido.".to_string())?;
    if !parsed.is_object() {
        return Err("El almacenamiento local debe ser un objeto JSON.".to_string());
    }
    rotate_store_backup(&app)?;
    write_encrypted(&app, STORE_FILE, &contents)
}

#[tauri::command]
fn load_local_store_backup(app: AppHandle) -> Result<Option<String>, String> {
    read_encrypted(&app, STORE_BACKUP_FILE, MAX_STORE_BYTES)
}

#[tauri::command]
fn clear_local_store(app: AppHandle) -> Result<(), String> {
    for name in [STORE_FILE, STORE_BACKUP_FILE] {
        let path = file_path(&app, name)?;
        match fs::remove_file(&path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => {
                return Err(format!("No se pudo limpiar el almacenamiento local: {error}"))
            }
        }
    }
    Ok(())
}

// ── Sesión de Supabase Auth cifrada ─────────────────────────────────────────

#[tauri::command]
fn load_auth_session(app: AppHandle) -> Result<Option<String>, String> {
    read_encrypted(&app, SESSION_FILE, MAX_SESSION_BYTES)
}

#[tauri::command]
fn save_auth_session(app: AppHandle, contents: String) -> Result<(), String> {
    if contents.len() > MAX_SESSION_BYTES {
        return Err("La sesión local excede el tamaño máximo permitido.".to_string());
    }
    let parsed: serde_json::Value = serde_json::from_str(&contents)
        .map_err(|_| "La sesión local no es un JSON válido.".to_string())?;
    if !parsed.is_object() {
        return Err("La sesión local debe ser un objeto JSON.".to_string());
    }
    write_encrypted(&app, SESSION_FILE, &contents)
}

// ── BYOK: claves y proveedores de cada usuario (keychain del SO / cifrado) ──

#[tauri::command]
fn load_byok_accounts(
    app: AppHandle,
    user_id: String,
) -> Result<Vec<byok::ByokAccountPublic>, String> {
    let dir = data_dir(&app)?;
    byok::load_accounts(&dir, &user_id)
}

#[tauri::command]
fn save_byok_account(
    app: AppHandle,
    user_id: String,
    account: byok::ByokAccountInput,
) -> Result<byok::ByokAccountPublic, String> {
    let dir = data_dir(&app)?;
    byok::save_account(&dir, &user_id, account)
}

#[tauri::command]
fn delete_byok_account(
    app: AppHandle,
    user_id: String,
    account_id: String,
) -> Result<(), String> {
    let dir = data_dir(&app)?;
    byok::delete_account(&dir, &user_id, &account_id)
}

#[tauri::command]
async fn byok_chat(
    app: AppHandle,
    user_id: String,
    account_id: String,
    model: String,
    messages: Vec<serde_json::Value>,
    tools: Option<Vec<serde_json::Value>>,
    first_token_timeout_secs: Option<u64>,
    request_id: String,
    channel: tauri::ipc::Channel<serde_json::Value>,
) -> Result<byok::ByokChatOutcome, String> {
    let request_id = request_id.trim().to_string();
    if request_id.is_empty() || request_id.len() > 128 {
        return Err("Identificador de petición no válido.".to_string());
    }
    let dir = data_dir(&app)?;
    let cancel = byok::register_cancel(&request_id);
    let result = byok::chat_stream(
        &dir,
        &user_id,
        &account_id,
        &model,
        messages,
        tools,
        first_token_timeout_secs,
        channel,
        cancel,
    )
    .await;
    byok::unregister_cancel(&request_id);
    result
}

#[tauri::command]
fn byok_cancel(request_id: String) {
    byok::cancel_request(&request_id);
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SecurityStatus {
    secret_backend: String,
    master_key_backend: String,
    encryption: String,
    automatic_backup: bool,
}

#[tauri::command]
fn security_status(app: AppHandle) -> Result<SecurityStatus, String> {
    let dir = data_dir(&app)?;
    // Asegura que la clave maestra exista antes de informar dónde vive.
    let _ = crypto::master_key(&dir);
    Ok(SecurityStatus {
        secret_backend: secrets::backend(&dir).to_string(),
        master_key_backend: crypto::master_key_backend(&dir).to_string(),
        encryption: "aes-256-gcm".to_string(),
        automatic_backup: true,
    })
}

// ── Copias de seguridad cifradas (contraseña → Argon2id + AES-GCM) ───────────

#[tauri::command]
fn encrypt_backup_data(passphrase: String, payload: String) -> Result<String, String> {
    crypto::encrypt_backup(&passphrase, &payload)
}

#[tauri::command]
fn decrypt_backup_data(passphrase: String, envelope: String) -> Result<String, String> {
    crypto::decrypt_backup(&passphrase, &envelope)
}

#[tauri::command]
async fn save_backup_file(
    app: AppHandle,
    contents: String,
    filename: String,
) -> Result<Option<String>, String> {
    if contents.len() > MAX_BACKUP_FILE_BYTES {
        return Err("La copia de seguridad excede el tamaño máximo permitido.".to_string());
    }
    let safe_name = if filename.trim().is_empty() {
        "cognisphere-backup.cogni".to_string()
    } else {
        filename.trim().chars().take(80).collect::<String>()
    };
    let app_handle = app.clone();
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        app_handle
            .dialog()
            .file()
            .add_filter("Cognisphere Backup", &["cogni"])
            .set_file_name(safe_name)
            .blocking_save_file()
    })
    .await
    .map_err(|error| format!("No se pudo abrir el diálogo de guardado: {error}"))?;
    let Some(file_path) = chosen else {
        return Ok(None);
    };
    let path = file_path
        .into_path()
        .map_err(|_| "La ruta de destino no es válida.".to_string())?;
    fs::write(&path, contents.as_bytes())
        .map_err(|error| format!("No se pudo guardar la copia de seguridad: {error}"))?;
    Ok(Some(path.to_string_lossy().replace('\\', "/")))
}

#[tauri::command]
async fn open_backup_file(app: AppHandle) -> Result<Option<String>, String> {
    let app_handle = app.clone();
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        app_handle
            .dialog()
            .file()
            .add_filter("Cognisphere Backup", &["cogni"])
            .blocking_pick_file()
    })
    .await
    .map_err(|error| format!("No se pudo abrir el diálogo de selección: {error}"))?;
    let Some(file_path) = chosen else {
        return Ok(None);
    };
    let path = file_path
        .into_path()
        .map_err(|_| "La ruta seleccionada no es válida.".to_string())?;
    let metadata = fs::metadata(&path)
        .map_err(|error| format!("No se pudo leer la copia de seguridad: {error}"))?;
    if metadata.len() as usize > MAX_BACKUP_FILE_BYTES {
        return Err("La copia de seguridad excede el tamaño máximo permitido.".to_string());
    }
    fs::read_to_string(&path)
        .map(Some)
        .map_err(|error| format!("No se pudo leer la copia de seguridad: {error}"))
}

// ── Proyectos locales + herramientas MCP integradas en el código ────────────

#[tauri::command]
fn validate_project_folder(path: String) -> Result<mcp::ProjectFolder, String> {
    mcp::validate_folder(&path)
}

#[tauri::command]
async fn pick_project_folder(app: AppHandle) -> Result<Option<mcp::ProjectFolder>, String> {
    let app_handle = app.clone();
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        app_handle.dialog().file().blocking_pick_folder()
    })
    .await
    .map_err(|error| format!("No se pudo abrir el selector de carpetas: {error}"))?;
    let Some(file_path) = chosen else {
        return Ok(None);
    };
    let path = file_path
        .into_path()
        .map_err(|_| "La carpeta seleccionada no es válida.".to_string())?;
    Ok(Some(mcp::validate_folder(&path.to_string_lossy())?))
}

#[tauri::command]
fn project_list_files(root: String, depth: Option<u32>) -> Result<Vec<String>, String> {
    mcp::list_files(&root, depth)
}

#[tauri::command]
fn project_read_file(root: String, path: String) -> Result<mcp::ProjectFile, String> {
    mcp::read_file(&root, &path)
}

#[tauri::command]
fn project_write_file(root: String, path: String, content: String) -> Result<mcp::WriteResult, String> {
    mcp::write_file(&root, &path, &content)
}

#[tauri::command]
fn project_search_text(
    root: String,
    query: String,
    max: Option<u32>,
) -> Result<Vec<mcp::SearchHit>, String> {
    mcp::search_text(&root, &query, max)
}

#[tauri::command]
fn project_run_command(root: String, command: String) -> Result<mcp::CommandResult, String> {
    mcp::run_command(&root, &command)
}

#[tauri::command]
fn project_git_status(root: String) -> Result<String, String> {
    mcp::git_status(&root)
}

// ── Cliente MCP genérico (servidores externos stdio / HTTP) ─────────────────

#[tauri::command]
fn mcp_list_servers(
    app: AppHandle,
    user_id: String,
) -> Result<Vec<mcp_client::McpServerPublic>, String> {
    let dir = data_dir(&app)?;
    mcp_client::load_servers(&dir, &user_id)
}

#[tauri::command]
fn mcp_save_server(
    app: AppHandle,
    user_id: String,
    server: mcp_client::McpServerInput,
) -> Result<mcp_client::McpServerPublic, String> {
    let dir = data_dir(&app)?;
    mcp_client::save_server(&dir, &user_id, server)
}

#[tauri::command]
fn mcp_delete_server(app: AppHandle, user_id: String, server_id: String) -> Result<(), String> {
    let dir = data_dir(&app)?;
    mcp_client::delete_server(&dir, &user_id, &server_id)
}

#[tauri::command]
async fn mcp_server_tools(
    app: AppHandle,
    user_id: String,
    server_id: String,
) -> Result<Vec<mcp_client::McpToolInfo>, String> {
    let dir = data_dir(&app)?;
    mcp_client::server_tools(&dir, &user_id, &server_id).await
}

#[tauri::command]
async fn mcp_list_all_tools(
    app: AppHandle,
    user_id: String,
) -> Result<mcp_client::McpToolsBundle, String> {
    let dir = data_dir(&app)?;
    mcp_client::list_all_tools(&dir, &user_id).await
}

#[tauri::command]
async fn mcp_call_tool(
    app: AppHandle,
    user_id: String,
    server_id: String,
    tool: String,
    arguments: serde_json::Value,
) -> Result<mcp_client::McpCallResult, String> {
    let dir = data_dir(&app)?;
    mcp_client::call_tool(&dir, &user_id, &server_id, &tool, arguments).await
}

// ── Cliente OpenCode (delegar programación al agente OpenCode local) ────────

#[tauri::command]
fn opencode_status() -> opencode::OpenCodeStatus {
    opencode::status()
}

#[tauri::command]
async fn opencode_run(
    app: AppHandle,
    project_root: String,
    prompt: String,
    session_id: Option<String>,
    model: Option<String>,
    request_id: String,
    user_id: Option<String>,
    share_mcp: Option<bool>,
    channel: tauri::ipc::Channel<serde_json::Value>,
) -> Result<opencode::OpenCodeOutcome, String> {
    let request_id = request_id.trim().to_string();
    if request_id.is_empty() || request_id.len() > 128 {
        return Err("Identificador de petición no válido.".to_string());
    }
    let bridge_path = if share_mcp.unwrap_or(false) {
        if let Some(uid) = user_id.as_deref().map(str::trim).filter(|value| !value.is_empty()) {
            let dir = data_dir(&app)?;
            opencode_mcp::write_bridge_config(&dir, uid, &request_id, Some(&project_root))?
        } else {
            None
        }
    } else {
        None
    };
    let cancel = opencode::register_cancel(&request_id);
    let cancel_id = request_id.clone();
    let bridge_for_task = bridge_path.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        opencode::run_blocking(
            &project_root,
            &prompt,
            session_id.as_deref(),
            model.as_deref(),
            &request_id,
            &cancel,
            &channel,
            bridge_for_task.as_deref(),
        )
    })
    .await;
    opencode::unregister_cancel(&cancel_id);
    opencode_mcp::cleanup_bridge_config(bridge_path.as_deref());
    let result = joined.map_err(|error| format!("No se pudo ejecutar OpenCode: {error}"))?;
    result
}

#[tauri::command]
fn opencode_mcp_status(project_root: Option<String>) -> opencode_mcp::OpenCodeMcpStatus {
    opencode_mcp::status(project_root.as_deref())
}

#[tauri::command]
fn opencode_import_mcp_servers(
    app: AppHandle,
    user_id: String,
    project_root: Option<String>,
) -> Result<opencode_mcp::OpenCodeImportSummary, String> {
    let dir = data_dir(&app)?;
    opencode_mcp::import_to_cognisphere(&dir, &user_id, project_root.as_deref())
}

#[tauri::command]
fn opencode_cancel(request_id: String) {
    opencode::cancel_request(&request_id);
}

// ── Apertura del navegador para OAuth (solo URLs de autorización) ────────────

const MAX_AUTH_URL_BYTES: usize = 4096;

/// Valida que la URL que se abrirá en el navegador sea una autorización OAuth
/// de Supabase para uno de los proveedores permitidos.
fn validate_auth_authorize_url(raw_url: &str) -> Result<(), &'static str> {
    if raw_url.is_empty() || raw_url.len() > MAX_AUTH_URL_BYTES {
        return Err("La URL de autorización tiene un tamaño no válido.");
    }
    let parsed =
        tauri::Url::parse(raw_url).map_err(|_| "La URL de autorización no es válida.")?;
    if parsed.scheme() != "https" {
        return Err("La URL de autorización debe usar https.");
    }
    let Some(host) = parsed.host_str() else {
        return Err("La URL de autorización no tiene host.");
    };
    if !host.ends_with(".supabase.co") {
        return Err("El host de autorización no está permitido.");
    }
    if parsed.path() != "/auth/v1/authorize" {
        return Err("La ruta de autorización no está permitida.");
    }
    let provider = parsed
        .query_pairs()
        .find(|(key, _)| key == "provider")
        .map(|(_, value)| value.into_owned());
    match provider.as_deref() {
        Some("google" | "github") => Ok(()),
        _ => Err("El proveedor de autorización no está permitido."),
    }
}

#[tauri::command]
fn open_auth_url(app: AppHandle, url: String) -> Result<(), String> {
    validate_auth_authorize_url(&url).map_err(str::to_string)?;

    #[cfg(target_os = "linux")]
    {
        // En Wayland con COSMIC, Firefox 153 puede iniciar el proceso sin llegar
        // a mostrar la ventana. Si hay XWayland (DISPLAY disponible), forzamos
        // el backend X11 solo para este navegador lanzado; así la ventana de
        // autorización aparece de forma fiable. No afecta al resto de la app.
        let mut command = std::process::Command::new("xdg-open");
        command
            .arg(&url)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        if std::env::var_os("DISPLAY").is_some() {
            command.env("MOZ_ENABLE_WAYLAND", "0");
        }
        if let Ok(mut child) = command.spawn() {
            // xdg-open espera al navegador; lo reapeamos en segundo plano para
            // no bloquear el comando ni dejar un proceso zombie.
            std::thread::spawn(move || {
                let _ = child.wait();
            });
            return Ok(());
        }
    }

    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| format!("No se pudo abrir el navegador: {error}"))
}

// ── Registro de deep link en Linux (compatibilidad con xdg-open genérico) ────

/// El plugin de deep-link escribe `Exec="ruta" %u`. El backend genérico de
/// `xdg-open` (usado por escritorios como COSMIC) no quita las comillas y no
/// encuentra el ejecutable. Si la ruta no contiene caracteres reservados,
/// dejamos `Exec=/ruta %u` sin comillas, que es válido según la especificación
/// de archivos .desktop.
#[cfg(target_os = "linux")]
fn unquote_deep_link_exec(contents: &str, exe_path: &str) -> Option<String> {
    let safe = exe_path.starts_with('/')
        && exe_path
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '_' | '-' | '+'));
    if !safe {
        return None;
    }
    let desired = format!("Exec={exe_path} %u");
    let mut changed = false;
    let mut lines: Vec<String> = Vec::new();
    for line in contents.lines() {
        if line.starts_with("Exec=") {
            if line != desired {
                changed = true;
            }
            lines.push(desired.clone());
        } else {
            lines.push(line.to_string());
        }
    }
    if !changed {
        return None;
    }
    let mut output = lines.join("\n");
    if contents.ends_with('\n') {
        output.push('\n');
    }
    Some(output)
}

#[cfg(target_os = "linux")]
fn normalize_deep_link_desktop_entry(app: &tauri::App) {
    let Ok(data_dir) = app.path().data_dir() else {
        return;
    };
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let Some(exe_name) = exe.file_name().and_then(|name| name.to_str()) else {
        return;
    };
    let desktop_path = data_dir
        .join("applications")
        .join(format!("{exe_name}-handler.desktop"));
    let Ok(contents) = fs::read_to_string(&desktop_path) else {
        return;
    };
    let exe_string = exe.to_string_lossy().replace('\\', "/");
    if let Some(updated) = unquote_deep_link_exec(&contents, &exe_string) {
        let _ = fs::write(&desktop_path, updated);
    }
}

#[cfg(test)]
mod tests {
    use super::validate_auth_authorize_url;

    #[cfg(target_os = "linux")]
    use super::unquote_deep_link_exec;

    #[cfg(target_os = "linux")]
    #[test]
    fn desentrecomilla_exec_si_la_ruta_no_tiene_caracteres_reservados() {
        let original = "[Desktop Entry]\nType=Application\nExec=\"/home/ada/.local/bin/cognisphere-bot\" %u\n";
        let updated = unquote_deep_link_exec(original, "/home/ada/.local/bin/cognisphere-bot").unwrap();
        assert_eq!(
            updated,
            "[Desktop Entry]\nType=Application\nExec=/home/ada/.local/bin/cognisphere-bot %u\n"
        );
        // Ya sin comillas: no hay cambios que escribir.
        assert!(unquote_deep_link_exec(&updated, "/home/ada/.local/bin/cognisphere-bot").is_none());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn mantiene_comillas_si_la_ruta_tiene_espacios() {
        let original = "[Desktop Entry]\nExec=\"/home/ada/Default Project/cognisphere-bot\" %u\n";
        assert!(unquote_deep_link_exec(original, "/home/ada/Default Project/cognisphere-bot").is_none());
    }

    #[test]
    fn acepta_urls_de_autorizacion_supabase_validas() {
        for provider in ["google", "github"] {
            let url = format!(
                "https://demo.supabase.co/auth/v1/authorize?provider={provider}&redirect_to=cognisphere%3A%2F%2Fauth%2Fcallback"
            );
            assert!(validate_auth_authorize_url(&url).is_ok());
        }
    }

    #[test]
    fn rechaza_urls_peligrosas_o_ajenas() {
        assert!(validate_auth_authorize_url("").is_err());
        assert!(validate_auth_authorize_url("http://demo.supabase.co/auth/v1/authorize?provider=github").is_err());
        assert!(validate_auth_authorize_url("https://evil.example/auth/v1/authorize?provider=github").is_err());
        assert!(validate_auth_authorize_url("https://demo.supabase.co/other?provider=github").is_err());
        assert!(validate_auth_authorize_url("https://demo.supabase.co/auth/v1/authorize?provider=evil").is_err());
        assert!(validate_auth_authorize_url("https://demo.supabase.co/auth/v1/authorize").is_err());
        let long_url = format!(
            "https://demo.supabase.co/auth/v1/authorize?provider=github&x={}",
            "a".repeat(5000)
        );
        assert!(validate_auth_authorize_url(&long_url).is_err());
    }
}

#[tauri::command]
async fn detect_local_models() -> local_models::LocalModelsReport {
    local_models::detect().await
}

#[tauri::command]
async fn connector_send(
    kind: String,
    webhook_url: Option<String>,
    bot_token: Option<String>,
    chat_id: Option<String>,
    message: String,
) -> Result<(), String> {
    connectors::send(
        &kind,
        webhook_url.as_deref(),
        bot_token.as_deref(),
        chat_id.as_deref(),
        &message,
    )
    .await
}

#[tauri::command]
fn remote_approval_start(
    payload: String,
    ttl_secs: Option<u64>,
) -> Result<remote_approval::RemoteApprovalStart, String> {
    remote_approval::start(payload, ttl_secs)
}

#[tauri::command]
fn remote_approval_poll(token: String) -> Result<Option<String>, String> {
    remote_approval::poll(&token)
}

#[tauri::command]
fn remote_approval_stop(token: String) {
    remote_approval::stop(&token);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // Debe registrarse antes que deep-link para reenviar URLs a la instancia
        // existente en Windows/Linux.
        .plugin(tauri_plugin_single_instance::init(|_app, _argv, _cwd| {}))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            load_local_store,
            save_local_store,
            load_local_store_backup,
            clear_local_store,
            load_auth_session,
            save_auth_session,
            load_byok_accounts,
            save_byok_account,
            delete_byok_account,
            byok_chat,
            byok_cancel,
            security_status,
            encrypt_backup_data,
            decrypt_backup_data,
            save_backup_file,
            open_backup_file,
            validate_project_folder,
            pick_project_folder,
            project_list_files,
            project_read_file,
            project_write_file,
            project_search_text,
            project_run_command,
            project_git_status,
            mcp_list_servers,
            mcp_save_server,
            mcp_delete_server,
            mcp_server_tools,
            mcp_list_all_tools,
            mcp_call_tool,
            opencode_status,
            opencode_run,
            opencode_cancel,
            opencode_mcp_status,
            opencode_import_mcp_servers,
            open_auth_url,
            detect_local_models,
            connector_send,
            remote_approval_start,
            remote_approval_poll,
            remote_approval_stop,
        ])
        .setup(|app| {
            // Prepara la clave maestra local y elimina las credenciales
            // heredadas de la versión anterior (la app es estrictamente BYOK).
            if let Ok(dir) = data_dir(app.handle()) {
                let _ = crypto::master_key(&dir);
                secrets::cleanup_legacy(&dir);
            }

            // En Linux (y en builds de desarrollo en Windows) el esquema se
            // registra en tiempo de ejecución. En macOS/Windows empaquetados lo
            // hace el propio bundle definido en tauri.conf.json.
            #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                if let Err(error) = app.deep_link().register_all() {
                    eprintln!("[Cognisphere] No se pudo registrar el deep link: {error}");
                }
                #[cfg(target_os = "linux")]
                normalize_deep_link_desktop_entry(app);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error al iniciar Cognisphere Bot");
    app.run(|_app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            mcp_client::shutdown_all();
        }
    });
}
