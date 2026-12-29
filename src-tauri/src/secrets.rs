use std::fs;
use std::path::Path;

use crate::crypto;

/// Cuenta del keychain donde se guarda el almacén BYOK (claves de cualquier proveedor).
pub const BYOK_ACCOUNT: &str = "byok-accounts";
pub const BYOK_FILE: &str = "cognisphere-byok.json";
/// Cuenta del keychain donde se guarda la configuración de servidores MCP externos.
pub const MCP_ACCOUNT: &str = "mcp-servers";
pub const MCP_FILE: &str = "cognisphere-mcp.json";
/// Entrada heredada de la versión solo-OpenRouter; se elimina al arrancar.
const LEGACY_OPENROUTER_ACCOUNT: &str = "openrouter-keys";
const LEGACY_SECRETS_FILE: &str = "cognisphere-secrets.json";
const MAX_SECRETS_BYTES: usize = 512 * 1024;

fn keychain_account_disabled() -> bool {
    std::env::var_os("COGNISPHERE_DISABLE_KEYCHAIN").is_some()
}

fn validate_payload(contents: &str, label: &str) -> Result<(), String> {
    if contents.len() > MAX_SECRETS_BYTES {
        return Err(format!("El almacén {label} excede el tamaño máximo permitido."));
    }
    let parsed: serde_json::Value = serde_json::from_str(contents)
        .map_err(|_| format!("El almacén {label} no es un JSON válido."))?;
    if !parsed.is_object() {
        return Err(format!("El almacén {label} debe ser un objeto JSON."));
    }
    Ok(())
}

fn load_payload(
    data_dir: &Path,
    account: &str,
    file_name: &str,
    label: &str,
) -> Result<Option<String>, String> {
    if let Some(raw) = crypto::keychain_get(account) {
        if validate_payload(&raw, label).is_ok() {
            return Ok(Some(raw));
        }
    }

    let path = data_dir.join(file_name);
    let raw = match fs::read_to_string(&path) {
        Ok(value) => value,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("No se pudo leer el almacén {label}: {error}")),
    };
    if raw.len() > MAX_SECRETS_BYTES * 2 {
        return Err(format!("El archivo {label} excede el tamaño permitido."));
    }
    let plaintext = if crypto::is_encrypted_envelope(&raw) {
        let key = crypto::master_key(data_dir)?;
        crypto::decrypt_with_key(&raw, &key)?
    } else {
        raw.clone()
    };
    validate_payload(&plaintext, label)?;

    if crypto::keychain_set(account, &plaintext) {
        let _ = fs::remove_file(&path);
    } else {
        let key = crypto::master_key(data_dir)?;
        let encrypted = crypto::encrypt_with_key(&plaintext, &key)?;
        crate::write_private_atomic(&path, &encrypted)?;
    }
    Ok(Some(plaintext))
}

fn save_payload(
    data_dir: &Path,
    account: &str,
    file_name: &str,
    label: &str,
    contents: &str,
) -> Result<(), String> {
    validate_payload(contents, label)?;
    let path = data_dir.join(file_name);
    if crypto::keychain_set(account, contents) {
        let _ = fs::remove_file(&path);
        return Ok(());
    }
    let key = crypto::master_key(data_dir)?;
    let encrypted = crypto::encrypt_with_key(contents, &key)?;
    crate::write_private_atomic(&path, &encrypted)
}

pub fn load_byok_payload(data_dir: &Path) -> Result<Option<String>, String> {
    load_payload(data_dir, BYOK_ACCOUNT, BYOK_FILE, "BYOK")
}

pub fn save_byok_payload(data_dir: &Path, contents: &str) -> Result<(), String> {
    save_payload(data_dir, BYOK_ACCOUNT, BYOK_FILE, "BYOK", contents)
}

pub fn load_mcp_payload(data_dir: &Path) -> Result<Option<String>, String> {
    load_payload(data_dir, MCP_ACCOUNT, MCP_FILE, "MCP")
}

pub fn save_mcp_payload(data_dir: &Path, contents: &str) -> Result<(), String> {
    save_payload(data_dir, MCP_ACCOUNT, MCP_FILE, "MCP", contents)
}

/// Devuelve `keychain`, `archivo_cifrado` o `ninguno` según dónde esté el almacén BYOK.
pub fn backend(data_dir: &Path) -> &'static str {
    if keychain_account_disabled() {
        return if data_dir.join(BYOK_FILE).exists() {
            "archivo_cifrado"
        } else {
            "ninguno"
        };
    }
    if crypto::keychain_get(BYOK_ACCOUNT).is_some() {
        "keychain"
    } else if data_dir.join(BYOK_FILE).exists() {
        "archivo_cifrado"
    } else {
        "ninguno"
    }
}

/// Elimina las claves de la versión anterior (solo OpenRouter) para que la app
/// funcione literalmente como BYOK: sin credenciales preconfiguradas.
pub fn cleanup_legacy(data_dir: &Path) {
    crypto::keychain_delete(LEGACY_OPENROUTER_ACCOUNT);
    let legacy_file = data_dir.join(LEGACY_SECRETS_FILE);
    if legacy_file.exists() {
        let _ = fs::remove_file(legacy_file);
    }
}
