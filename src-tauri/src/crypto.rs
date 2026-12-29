use std::fs;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::Argon2;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};

const KEYCHAIN_SERVICE: &str = "com.cognisphere.bot";
const MASTER_KEY_ACCOUNT: &str = "local-master-key";
const MASTER_KEY_FILE: &str = "cognisphere-master.key";
const ENVELOPE_MARKER: &str = "cognisphere_encrypted";

static MASTER_KEY_CACHE: OnceLock<Mutex<Option<(std::path::PathBuf, [u8; 32])>>> = OnceLock::new();

#[derive(Serialize, Deserialize)]
struct EncryptedEnvelope {
    cognisphere_encrypted: bool,
    v: u8,
    alg: String,
    nonce: String,
    data: String,
}

#[derive(Serialize, Deserialize)]
struct BackupEnvelope {
    format: String,
    version: u8,
    kdf: String,
    salt: String,
    iv: String,
    ciphertext: String,
}

// ── Keychain del sistema operativo ──────────────────────────────────────────

/// Permite forzar el fallback cifrado en entornos sin keychain (tests/headless).
fn keychain_disabled() -> bool {
    std::env::var_os("COGNISPHERE_DISABLE_KEYCHAIN").is_some()
}

#[cfg(any(target_os = "linux", target_os = "windows", target_os = "macos"))]
pub fn keychain_get(account: &str) -> Option<String> {
    if keychain_disabled() {
        return None;
    }
    let entry = keyring::Entry::new(KEYCHAIN_SERVICE, account).ok()?;
    entry.get_password().ok()
}

#[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
pub fn keychain_get(_account: &str) -> Option<String> {
    None
}

#[cfg(any(target_os = "linux", target_os = "windows", target_os = "macos"))]
pub fn keychain_set(account: &str, value: &str) -> bool {
    if keychain_disabled() {
        return false;
    }
    match keyring::Entry::new(KEYCHAIN_SERVICE, account) {
        Ok(entry) => entry.set_password(value).is_ok(),
        Err(_) => false,
    }
}

#[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
pub fn keychain_set(_account: &str, _value: &str) -> bool {
    false
}

#[cfg(any(target_os = "linux", target_os = "windows", target_os = "macos"))]
pub fn keychain_delete(account: &str) {
    if keychain_disabled() {
        return;
    }
    if let Ok(entry) = keyring::Entry::new(KEYCHAIN_SERVICE, account) {
        let _ = entry.delete_credential();
    }
}

#[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
pub fn keychain_delete(_account: &str) {}

// ── Cifrado simétrico local (AES-256-GCM) ───────────────────────────────────

pub fn random_bytes<const N: usize>() -> [u8; N] {
    let mut bytes = [0u8; N];
    OsRng.fill_bytes(&mut bytes);
    bytes
}

fn parse_key(raw: &str) -> Option<[u8; 32]> {
    let decoded = B64.decode(raw.trim()).ok()?;
    if decoded.len() != 32 {
        return None;
    }
    let mut key = [0u8; 32];
    key.copy_from_slice(&decoded);
    Some(key)
}

fn write_key_file(path: &Path, contents: &str) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Ruta de clave local inválida.".to_string())?;
    let tmp = parent.join(format!(
        ".{}.tmp",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("key")
    ));
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let mut file = fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .mode(0o600)
            .open(&tmp)
            .map_err(|error| format!("No se pudo crear la clave local: {error}"))?;
        file.write_all(contents.as_bytes())
            .map_err(|error| format!("No se pudo escribir la clave local: {error}"))?;
        file.sync_all()
            .map_err(|error| format!("No se pudo sincronizar la clave local: {error}"))?;
        let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    {
        fs::write(&tmp, contents.as_bytes())
            .map_err(|error| format!("No se pudo escribir la clave local: {error}"))?;
    }
    if fs::rename(&tmp, path).is_err() {
        let _ = fs::remove_file(path);
        fs::rename(&tmp, path).map_err(|error| format!("No se pudo guardar la clave local: {error}"))?;
    }
    Ok(())
}

/// Obtiene (o crea) la clave maestra local de 32 bytes.
/// Prioriza el Keychain/Secret Service/Credential Manager; si no está
/// disponible usa `cognisphere-master.key` con permisos 0600.
pub fn master_key(data_dir: &Path) -> Result<[u8; 32], String> {
    let cache = MASTER_KEY_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((cached_dir, key)) = guard.as_ref() {
            if cached_dir == data_dir {
                return Ok(*key);
            }
        }
    }

    if let Some(raw) = keychain_get(MASTER_KEY_ACCOUNT) {
        if let Some(key) = parse_key(&raw) {
            if let Ok(mut guard) = cache.lock() {
                *guard = Some((data_dir.to_path_buf(), key));
            }
            return Ok(key);
        }
    }

    let key_path = data_dir.join(MASTER_KEY_FILE);
    if let Ok(raw) = fs::read_to_string(&key_path) {
        if let Some(key) = parse_key(&raw) {
            let _ = keychain_set(MASTER_KEY_ACCOUNT, &raw);
            if let Ok(mut guard) = cache.lock() {
                *guard = Some((data_dir.to_path_buf(), key));
            }
            return Ok(key);
        }
    }

    let key = random_bytes::<32>();
    let encoded = B64.encode(key);
    if !keychain_set(MASTER_KEY_ACCOUNT, &encoded) {
        write_key_file(&key_path, &encoded)?;
    }
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((data_dir.to_path_buf(), key));
    }
    Ok(key)
}

/// Indica dónde se guarda la clave maestra: `keychain`, `archivo` o `pendiente`.
pub fn master_key_backend(data_dir: &Path) -> &'static str {
    if keychain_get(MASTER_KEY_ACCOUNT).is_some() {
        "keychain"
    } else if data_dir.join(MASTER_KEY_FILE).exists() {
        "archivo"
    } else {
        "pendiente"
    }
}

pub fn encrypt_with_key(plaintext: &str, key: &[u8; 32]) -> Result<String, String> {
    let cipher = Aes256Gcm::new_from_slice(key)
        .map_err(|_| "No se pudo inicializar el cifrado local.".to_string())?;
    let nonce_bytes = random_bytes::<12>();
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce_bytes), plaintext.as_bytes())
        .map_err(|_| "No se pudo cifrar el archivo local.".to_string())?;
    let envelope = EncryptedEnvelope {
        cognisphere_encrypted: true,
        v: 1,
        alg: "aes-256-gcm".to_string(),
        nonce: B64.encode(nonce_bytes),
        data: B64.encode(ciphertext),
    };
    serde_json::to_string(&envelope)
        .map_err(|_| "No se pudo serializar el archivo cifrado.".to_string())
}

pub fn decrypt_with_key(envelope: &str, key: &[u8; 32]) -> Result<String, String> {
    let parsed: EncryptedEnvelope = serde_json::from_str(envelope)
        .map_err(|_| "El archivo cifrado local no es válido.".to_string())?;
    if !parsed.cognisphere_encrypted || parsed.v != 1 || parsed.alg != "aes-256-gcm" {
        return Err("Formato de archivo cifrado local no soportado.".to_string());
    }
    let nonce_bytes = B64
        .decode(parsed.nonce.trim())
        .map_err(|_| "Nonce local inválido.".to_string())?;
    if nonce_bytes.len() != 12 {
        return Err("Nonce local inválido.".to_string());
    }
    let ciphertext = B64
        .decode(parsed.data.trim())
        .map_err(|_| "Contenido cifrado local inválido.".to_string())?;
    let cipher = Aes256Gcm::new_from_slice(key)
        .map_err(|_| "No se pudo inicializar el descifrado local.".to_string())?;
    let plaintext = cipher
        .decrypt(Nonce::from_slice(&nonce_bytes), ciphertext.as_ref())
        .map_err(|_| "No se pudo descifrar el archivo local (clave incorrecta o archivo dañado).".to_string())?;
    String::from_utf8(plaintext).map_err(|_| "El archivo descifrado no es texto UTF-8 válido.".to_string())
}

/// Detecta si un texto es un sobre cifrado por la app.
pub fn is_encrypted_envelope(raw: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(raw)
        .ok()
        .and_then(|value| value.get(ENVELOPE_MARKER).and_then(|v| v.as_bool()))
        .unwrap_or(false)
}

// ── Copias de seguridad cifradas con contraseña (Argon2id + AES-GCM) ─────────

const MAX_BACKUP_BYTES: usize = 40 * 1024 * 1024;

fn derive_backup_key(passphrase: &str, salt: &[u8]) -> Result<[u8; 32], String> {
    if passphrase.chars().count() < 8 {
        return Err("La contraseña de la copia debe tener al menos 8 caracteres.".to_string());
    }
    let mut key = [0u8; 32];
    Argon2::default()
        .hash_password_into(passphrase.as_bytes(), salt, &mut key)
        .map_err(|_| "No se pudo derivar la clave de la copia.".to_string())?;
    Ok(key)
}

pub fn encrypt_backup(passphrase: &str, payload: &str) -> Result<String, String> {
    if payload.len() > MAX_BACKUP_BYTES {
        return Err("La copia de seguridad excede el tamaño máximo permitido.".to_string());
    }
    let salt = random_bytes::<16>();
    let key = derive_backup_key(passphrase, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| "No se pudo inicializar el cifrado de la copia.".to_string())?;
    let iv = random_bytes::<12>();
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&iv), payload.as_bytes())
        .map_err(|_| "No se pudo cifrar la copia de seguridad.".to_string())?;
    let envelope = BackupEnvelope {
        format: "cognisphere-backup".to_string(),
        version: 1,
        kdf: "argon2id".to_string(),
        salt: B64.encode(salt),
        iv: B64.encode(iv),
        ciphertext: B64.encode(ciphertext),
    };
    serde_json::to_string_pretty(&envelope)
        .map_err(|_| "No se pudo serializar la copia de seguridad.".to_string())
}

pub fn decrypt_backup(passphrase: &str, raw: &str) -> Result<String, String> {
    if raw.len() > MAX_BACKUP_BYTES * 2 {
        return Err("La copia de seguridad excede el tamaño máximo permitido.".to_string());
    }
    let envelope: BackupEnvelope = serde_json::from_str(raw)
        .map_err(|_| "El archivo no parece una copia de seguridad de Cognisphere.".to_string())?;
    if envelope.format != "cognisphere-backup" || envelope.version != 1 || envelope.kdf != "argon2id" {
        return Err("Formato de copia de seguridad no soportado.".to_string());
    }
    let salt = B64
        .decode(envelope.salt.trim())
        .map_err(|_| "Sal de la copia inválida.".to_string())?;
    let iv = B64
        .decode(envelope.iv.trim())
        .map_err(|_| "IV de la copia inválido.".to_string())?;
    if iv.len() != 12 {
        return Err("IV de la copia inválido.".to_string());
    }
    let ciphertext = B64
        .decode(envelope.ciphertext.trim())
        .map_err(|_| "Contenido de la copia inválido.".to_string())?;
    let key = derive_backup_key(passphrase, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| "No se pudo inicializar el descifrado de la copia.".to_string())?;
    let plaintext = cipher
        .decrypt(Nonce::from_slice(&iv), ciphertext.as_ref())
        .map_err(|_| "No se pudo descifrar la copia. Revisa la contraseña e inténtalo de nuevo.".to_string())?;
    String::from_utf8(plaintext).map_err(|_| "La copia descifrada no es texto UTF-8 válido.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cifra_y_descifra_con_clave_simetrica() {
        let key = [7u8; 32];
        let encrypted = encrypt_with_key("hola mundo", &key).unwrap();
        assert!(is_encrypted_envelope(&encrypted));
        assert_eq!(decrypt_with_key(&encrypted, &key).unwrap(), "hola mundo");
        assert!(decrypt_with_key(&encrypted, &[8u8; 32]).is_err());
    }

    #[test]
    fn cifra_y_descifra_copia_con_contrasena() {
        let payload = r#"{"format":"cognisphere-backup","data":"prueba"}"#;
        let envelope = encrypt_backup("secreto-fuerte", payload).unwrap();
        assert_eq!(decrypt_backup("secreto-fuerte", &envelope).unwrap(), payload);
        assert!(decrypt_backup("otra-contrasena", &envelope).is_err());
        assert!(encrypt_backup("corta", payload).is_err());
    }

    #[test]
    #[ignore]
    fn keychain_roundtrip() {
        let account = "cognisphere-test-keyring";
        assert!(keychain_set(account, "prueba-keychain"));
        assert_eq!(keychain_get(account).as_deref(), Some("prueba-keychain"));
        keychain_delete(account);
        assert!(keychain_get(account).is_none());
    }
}
