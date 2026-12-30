use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use serde::Serialize;
use wait_timeout::ChildExt;

#[cfg(unix)]
use std::os::unix::process::CommandExt;

const IGNORED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "dist-ssr",
    "build",
    ".next",
    ".nuxt",
    ".venv",
    "venv",
    "__pycache__",
    ".idea",
    ".vscode",
    ".cache",
];

const MAX_LIST_ENTRIES: usize = 300;
const MAX_READ_BYTES: u64 = 200 * 1024;
const MAX_WRITE_BYTES: usize = 512 * 1024;
const MAX_OUTPUT_BYTES: u64 = 64 * 1024;
const MAX_SEARCH_FILES: usize = 400;
const COMMAND_TIMEOUT_SECS: u64 = 30;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFolder {
    pub path: String,
    pub name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFile {
    pub path: String,
    pub content: String,
    pub truncated: bool,
    pub size: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteResult {
    pub path: String,
    pub bytes: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub line: u32,
    pub text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandResult {
    pub command: String,
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub truncated: bool,
}

pub fn validate_folder(path: &str) -> Result<ProjectFolder, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed.len() > 4096 {
        return Err("La ruta de la carpeta no es válida.".to_string());
    }
    let canonical = dunce::canonicalize(trimmed)
        .map_err(|_| "La carpeta seleccionada no existe o no es accesible.".to_string())?;
    if !canonical.is_dir() {
        return Err("La ruta seleccionada no es una carpeta.".to_string());
    }
    let name = canonical
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .unwrap_or("Proyecto")
        .to_string();
    Ok(ProjectFolder {
        path: canonical.to_string_lossy().replace('\\', "/"),
        name,
    })
}

fn canonical_root(root: &str) -> Result<PathBuf, String> {
    let canonical = dunce::canonicalize(root.trim())
        .map_err(|_| "La carpeta del proyecto no está disponible.".to_string())?;
    if !canonical.is_dir() {
        return Err("La ruta del proyecto no es una carpeta.".to_string());
    }
    Ok(canonical)
}

fn safe_relative(relative: &str) -> Result<PathBuf, String> {
    let normalized = relative.trim().replace('\\', "/");
    if normalized.is_empty() || normalized.len() > 512 {
        return Err("Ruta relativa no válida.".to_string());
    }
    if normalized.contains('\0') || normalized.starts_with('/') {
        return Err("Ruta fuera del proyecto no permitida.".to_string());
    }
    let path = PathBuf::from(&normalized);
    for component in path.components() {
        match component {
            Component::Normal(_) => {}
            Component::CurDir => {}
            _ => return Err("Ruta fuera del proyecto no permitida.".to_string()),
        }
    }
    Ok(path)
}

fn resolve_existing(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let rel = safe_relative(relative)?;
    let joined = root.join(rel);
    let canonical = dunce::canonicalize(&joined)
        .map_err(|_| "El archivo o carpeta no existe dentro del proyecto.".to_string())?;
    if !canonical.starts_with(root) {
        return Err("Ruta fuera del proyecto no permitida.".to_string());
    }
    Ok(canonical)
}

fn resolve_for_write(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let rel = safe_relative(relative)?;
    let mut current = root.to_path_buf();
    let components: Vec<_> = rel
        .components()
        .filter_map(|component| match component {
            Component::Normal(part) => Some(part.to_os_string()),
            _ => None,
        })
        .collect();
    if components.is_empty() {
        return Err("Ruta relativa no válida.".to_string());
    }
    let (file_name, parents) = components.split_last().unwrap();
    for part in parents {
        current.push(part);
        if current.exists() {
            let canonical = dunce::canonicalize(&current)
                .map_err(|_| "No se pudo resolver la ruta del proyecto.".to_string())?;
            if !canonical.starts_with(root) {
                return Err("Ruta fuera del proyecto no permitida.".to_string());
            }
            current = canonical;
        } else {
            fs::create_dir(&current)
                .map_err(|error| format!("No se pudo crear la carpeta del proyecto: {error}"))?;
        }
    }
    let target = current.join(file_name);
    if target.exists() {
        let canonical = dunce::canonicalize(&target)
            .map_err(|_| "No se pudo resolver el archivo del proyecto.".to_string())?;
        if !canonical.starts_with(root) {
            return Err("Ruta fuera del proyecto no permitida.".to_string());
        }
        return Ok(canonical);
    }
    Ok(target)
}

fn is_ignored_dir(name: &str) -> bool {
    IGNORED_DIRS.contains(&name)
}

fn relation_path(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

pub fn list_files(root: &str, depth: Option<u32>) -> Result<Vec<String>, String> {
    let root = canonical_root(root)?;
    let max_depth = depth.unwrap_or(3).clamp(1, 6) as usize;
    let mut files = Vec::new();
    fn walk(
        root: &Path,
        dir: &Path,
        current_depth: usize,
        max_depth: usize,
        files: &mut Vec<String>,
    ) {
        if files.len() >= MAX_LIST_ENTRIES || current_depth > max_depth {
            return;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        let mut entries: Vec<_> = entries.filter_map(Result::ok).collect();
        entries.sort_by_key(|entry| entry.file_name());
        for entry in entries {
            if files.len() >= MAX_LIST_ENTRIES {
                break;
            }
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with('.') && name != ".env.example" {
                continue;
            }
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_dir() {
                if is_ignored_dir(&name) || file_type.is_symlink() {
                    continue;
                }
                walk(root, &path, current_depth + 1, max_depth, files);
            } else if file_type.is_file() {
                files.push(relation_path(root, &path));
            }
        }
    }
    walk(&root, &root, 1, max_depth, &mut files);
    Ok(files)
}

pub fn read_file(root: &str, relative: &str) -> Result<ProjectFile, String> {
    let root = canonical_root(root)?;
    let path = resolve_existing(&root, relative)?;
    if !path.is_file() {
        return Err("La ruta indicada no es un archivo.".to_string());
    }
    let size = fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
    let file = fs::File::open(&path)
        .map_err(|error| format!("No se pudo abrir el archivo: {error}"))?;
    let mut buffer = Vec::new();
    file.take(MAX_READ_BYTES + 1)
        .read_to_end(&mut buffer)
        .map_err(|error| format!("No se pudo leer el archivo: {error}"))?;
    let truncated = buffer.len() as u64 > MAX_READ_BYTES;
    if truncated {
        buffer.truncate(MAX_READ_BYTES as usize);
    }
    if buffer.iter().take(8000).any(|byte| *byte == 0) {
        return Err("El archivo parece ser binario y no se puede leer como texto.".to_string());
    }
    Ok(ProjectFile {
        path: relation_path(&root, &path),
        content: String::from_utf8_lossy(&buffer).to_string(),
        truncated,
        size,
    })
}

pub fn write_file(root: &str, relative: &str, content: &str) -> Result<WriteResult, String> {
    if content.len() > MAX_WRITE_BYTES {
        return Err("El contenido excede el límite de 512 KB para escritura.".to_string());
    }
    let root = canonical_root(root)?;
    let target = resolve_for_write(&root, relative)?;
    let parent = target
        .parent()
        .ok_or_else(|| "Ruta de archivo no válida.".to_string())?;
    let file_name = target
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "Nombre de archivo no válido.".to_string())?;
    let temp = parent.join(format!(".{file_name}.cognisphere.tmp"));
    fs::write(&temp, content.as_bytes())
        .map_err(|error| format!("No se pudo escribir el archivo: {error}"))?;
    if fs::rename(&temp, &target).is_err() {
        let _ = fs::remove_file(&target);
        fs::rename(&temp, &target)
            .map_err(|error| format!("No se pudo guardar el archivo: {error}"))?;
    }
    Ok(WriteResult {
        path: relation_path(&root, &target),
        bytes: content.len(),
    })
}

pub fn search_text(root: &str, query: &str, max_results: Option<u32>) -> Result<Vec<SearchHit>, String> {
    let query = query.trim();
    if query.is_empty() || query.len() > 200 {
        return Err("La búsqueda debe tener entre 1 y 200 caracteres.".to_string());
    }
    let root = canonical_root(root)?;
    let limit = max_results.unwrap_or(20).clamp(1, 50) as usize;
    let files = list_files(&root.to_string_lossy(), Some(5))?;
    let needle = query.to_lowercase();
    let mut hits = Vec::new();
    let mut scanned = 0;
    for relative in files {
        if hits.len() >= limit || scanned >= MAX_SEARCH_FILES {
            break;
        }
        let path = root.join(&relative);
        let Ok(metadata) = fs::metadata(&path) else {
            continue;
        };
        if metadata.len() > MAX_READ_BYTES || !metadata.is_file() {
            continue;
        }
        let Ok(bytes) = fs::read(&path) else {
            continue;
        };
        if bytes.iter().take(8000).any(|byte| *byte == 0) {
            continue;
        }
        scanned += 1;
        let text = String::from_utf8_lossy(&bytes);
        for (line_index, line) in text.lines().enumerate() {
            if line.to_lowercase().contains(&needle) {
                hits.push(SearchHit {
                    path: relative.clone(),
                    line: (line_index + 1) as u32,
                    text: line.trim().chars().take(220).collect(),
                });
                if hits.len() >= limit {
                    break;
                }
            }
        }
    }
    Ok(hits)
}

fn terminate_child_tree(child: &mut Child) {
    #[cfg(unix)]
    unsafe {
        // El proceso se lanzó con process_group(0): el PGID coincide con su PID.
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

fn run_shell(root: &Path, command_text: &str, timeout_secs: u64) -> Result<CommandResult, String> {
    if command_text.trim().is_empty() || command_text.len() > 2000 {
        return Err("El comando debe tener entre 1 y 2000 caracteres.".to_string());
    }
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("cmd");
        command.arg("/C").arg(command_text);
        command
    };
    #[cfg(not(target_os = "windows"))]
    let mut command = {
        let mut command = Command::new("sh");
        command.arg("-c").arg(command_text);
        command
    };
    #[cfg(unix)]
    {
        // Grupo de procesos propio para poder detener también a los hijos.
        command.process_group(0);
    }
    command
        .current_dir(root)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|error| format!("No se pudo iniciar el comando: {error}"))?;
    let status = match child
        .wait_timeout(Duration::from_secs(timeout_secs))
        .map_err(|error| format!("Error esperando al comando: {error}"))?
    {
        Some(status) => status,
        None => {
            terminate_child_tree(&mut child);
            let _ = child.wait();
            return Err(format!(
                "El comando excedió el tiempo límite de {timeout_secs} segundos."
            ));
        }
    };
    let mut stdout_bytes = Vec::new();
    let mut stderr_bytes = Vec::new();
    let mut truncated = false;
    if let Some(stdout) = child.stdout.take() {
        let mut limited = stdout.take(MAX_OUTPUT_BYTES + 1);
        let _ = limited.read_to_end(&mut stdout_bytes);
        if stdout_bytes.len() as u64 > MAX_OUTPUT_BYTES {
            stdout_bytes.truncate(MAX_OUTPUT_BYTES as usize);
            truncated = true;
        }
    }
    if let Some(stderr) = child.stderr.take() {
        let mut limited = stderr.take(MAX_OUTPUT_BYTES + 1);
        let _ = limited.read_to_end(&mut stderr_bytes);
        if stderr_bytes.len() as u64 > MAX_OUTPUT_BYTES {
            stderr_bytes.truncate(MAX_OUTPUT_BYTES as usize);
            truncated = true;
        }
    }
    Ok(CommandResult {
        command: command_text.to_string(),
        exit_code: status.code().unwrap_or(-1),
        stdout: String::from_utf8_lossy(&stdout_bytes).to_string(),
        stderr: String::from_utf8_lossy(&stderr_bytes).to_string(),
        truncated,
    })
}

pub fn run_command(root: &str, command: &str) -> Result<CommandResult, String> {
    let root = canonical_root(root)?;
    run_shell(&root, command, COMMAND_TIMEOUT_SECS)
}

pub fn git_status(root: &str) -> Result<String, String> {
    let root = canonical_root(root)?;
    let result = run_shell(&root, "git status --short --branch", 10)?;
    if result.exit_code != 0 {
        let message = result.stderr.trim();
        return Err(if message.is_empty() {
            "No se pudo obtener el estado de Git (¿es un repositorio?).".to_string()
        } else {
            message.chars().take(400).collect()
        });
    }
    let mut output = result.stdout;
    if result.truncated {
        output.push_str("\n… salida truncada");
    }
    Ok(output.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_project() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "cognisphere-test-{}-{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("hola.txt"), "Hola mundo\nSegunda linea\n").unwrap();
        dir
    }

    #[test]
    fn valida_rutas_y_lee_escribe_dentro_del_proyecto() {
        let dir = temp_project();
        let root = dir.to_string_lossy().to_string();
        let files = list_files(&root, Some(2)).unwrap();
        assert!(files.contains(&"hola.txt".to_string()));
        let file = read_file(&root, "hola.txt").unwrap();
        assert!(file.content.contains("Hola mundo"));
        let written = write_file(&root, "sub/nuevo.txt", "contenido").unwrap();
        assert_eq!(written.path, "sub/nuevo.txt");
        assert_eq!(read_file(&root, "sub/nuevo.txt").unwrap().content, "contenido");
        assert!(read_file(&root, "../etc/passwd").is_err());
        assert!(write_file(&root, "../fuera.txt", "x").is_err());
        let hits = search_text(&root, "segunda", Some(5)).unwrap();
        assert_eq!(hits.len(), 1);
        #[cfg(target_os = "windows")]
        let command = "echo hola";
        #[cfg(not(target_os = "windows"))]
        let command = "printf hola";
        let result = run_command(&root, command).unwrap();
        assert_eq!(result.exit_code, 0);
        assert_eq!(result.stdout.trim_end(), "hola");
        let _ = fs::remove_dir_all(&dir);
    }
}
