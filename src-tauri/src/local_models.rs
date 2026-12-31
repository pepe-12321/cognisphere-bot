use std::time::Duration;

use serde::Serialize;

const OLLAMA_URL: &str = "http://127.0.0.1:11434";
const LM_STUDIO_URL: &str = "http://127.0.0.1:1234";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalModel {
    id: String,
    name: String,
    size_bytes: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalServer {
    available: bool,
    base_url: String,
    models: Vec<LocalModel>,
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareInfo {
    cpu_cores: u32,
    total_memory_mb: u64,
    platform: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalModelsReport {
    ollama: LocalServer,
    lm_studio: LocalServer,
    hardware: HardwareInfo,
}

fn parse_ollama_models(payload: &serde_json::Value) -> Vec<LocalModel> {
    payload
        .get("models")
        .and_then(|value| value.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    let name = item.get("name").and_then(|v| v.as_str())?.trim();
                    if name.is_empty() {
                        return None;
                    }
                    Some(LocalModel {
                        id: name.to_string(),
                        name: name.to_string(),
                        size_bytes: item.get("size").and_then(|v| v.as_u64()),
                    })
                })
                .take(40)
                .collect()
        })
        .unwrap_or_default()
}

fn parse_openai_models(payload: &serde_json::Value) -> Vec<LocalModel> {
    payload
        .get("data")
        .and_then(|value| value.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    let id = item.get("id").and_then(|v| v.as_str())?.trim();
                    if id.is_empty() {
                        return None;
                    }
                    Some(LocalModel {
                        id: id.to_string(),
                        name: id.to_string(),
                        size_bytes: None,
                    })
                })
                .take(40)
                .collect()
        })
        .unwrap_or_default()
}

async fn probe(
    client: &reqwest::Client,
    base_url: &str,
    path: &str,
    parser: fn(&serde_json::Value) -> Vec<LocalModel>,
) -> LocalServer {
    let url = format!("{base_url}{path}");
    match client.get(&url).send().await {
        Ok(response) if response.status().is_success() => match response.json::<serde_json::Value>().await {
            Ok(payload) => LocalServer {
                available: true,
                base_url: base_url.to_string(),
                models: parser(&payload),
                error: None,
            },
            Err(error) => LocalServer {
                available: false,
                base_url: base_url.to_string(),
                models: Vec::new(),
                error: Some(format!("Respuesta local no válida: {error}")),
            },
        },
        Ok(response) => LocalServer {
            available: false,
            base_url: base_url.to_string(),
            models: Vec::new(),
            error: Some(format!("HTTP {}", response.status())),
        },
        Err(_) => LocalServer {
            available: false,
            base_url: base_url.to_string(),
            models: Vec::new(),
            error: Some("No está en ejecución o no responde en localhost.".to_string()),
        },
    }
}

fn hardware_info() -> HardwareInfo {
    let cpu_cores = std::thread::available_parallelism()
        .map(|value| value.get() as u32)
        .unwrap_or(1);
    #[cfg(target_os = "linux")]
    let mut total_memory_mb = 0u64;
    #[cfg(not(target_os = "linux"))]
    let total_memory_mb = 0u64;
    #[cfg(target_os = "linux")]
    {
        if let Ok(contents) = std::fs::read_to_string("/proc/meminfo") {
            if let Some(line) = contents.lines().find(|line| line.starts_with("MemTotal:")) {
                if let Some(kb) = line
                    .split_whitespace()
                    .nth(1)
                    .and_then(|value| value.parse::<u64>().ok())
                {
                    total_memory_mb = kb / 1024;
                }
            }
        }
    }
    HardwareInfo {
        cpu_cores,
        total_memory_mb,
        platform: std::env::consts::OS.to_string(),
    }
}

pub async fn detect() -> LocalModelsReport {
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_millis(1500))
        .build()
    {
        Ok(client) => client,
        Err(_) => {
            return LocalModelsReport {
                ollama: LocalServer {
                    available: false,
                    base_url: OLLAMA_URL.to_string(),
                    models: Vec::new(),
                    error: Some("No se pudo crear el cliente HTTP.".to_string()),
                },
                lm_studio: LocalServer {
                    available: false,
                    base_url: LM_STUDIO_URL.to_string(),
                    models: Vec::new(),
                    error: Some("No se pudo crear el cliente HTTP.".to_string()),
                },
                hardware: hardware_info(),
            }
        }
    };
    let ollama = probe(&client, OLLAMA_URL, "/api/tags", parse_ollama_models).await;
    let lm_studio = probe(&client, LM_STUDIO_URL, "/v1/models", parse_openai_models).await;
    LocalModelsReport {
        ollama,
        lm_studio,
        hardware: hardware_info(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parsea_modelos_de_ollama_y_lm_studio() {
        let ollama = parse_ollama_models(&json!({
            "models": [
                { "name": "qwen2.5-coder:7b", "size": 4683087332u64 },
                { "name": "  " },
                { "name": "llama3.2:3b" }
            ]
        }));
        assert_eq!(ollama.len(), 2);
        assert_eq!(ollama[0].id, "qwen2.5-coder:7b");
        assert_eq!(ollama[0].size_bytes, Some(4683087332));

        let lm = parse_openai_models(&json!({
            "data": [
                { "id": "lmstudio-community/qwen" },
                { "id": "" }
            ]
        }));
        assert_eq!(lm.len(), 1);
        assert_eq!(lm[0].id, "lmstudio-community/qwen");
    }

    #[test]
    fn informa_hardware_basico() {
        let info = hardware_info();
        assert!(info.cpu_cores >= 1);
        assert!(!info.platform.is_empty());
    }
}
