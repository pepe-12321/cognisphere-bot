use std::time::Duration;

use serde_json::json;

const MAX_MESSAGE_CHARS: usize = 3500;

fn validate_https_url(raw: &str, label: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err(format!("{label} no es una URL válida."));
    }
    let parsed = tauri::Url::parse(trimmed)
        .map_err(|_| format!("{label} no es una URL válida."))?;
    match parsed.scheme() {
        "https" => Ok(trimmed.to_string()),
        "http" => {
            let host = parsed.host_str().unwrap_or("");
            if matches!(host, "localhost" | "127.0.0.1" | "::1") {
                Ok(trimmed.to_string())
            } else {
                Err(format!("{label} debe usar https://."))
            }
        }
        _ => Err(format!("{label} debe usar https://.")),
    }
}

fn validate_bot_token(raw: &str) -> Result<String, String> {
    let token = raw.trim();
    if token.is_empty()
        || token.len() > 200
        || !token
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '-'))
    {
        return Err("El token del bot de Telegram no es válido.".to_string());
    }
    Ok(token.to_string())
}

fn validate_chat_id(raw: &str) -> Result<String, String> {
    let value = raw.trim();
    if value.is_empty()
        || value.len() > 64
        || !value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '@' | '-' | '_'))
    {
        return Err("El chat id de Telegram no es válido.".to_string());
    }
    Ok(value.to_string())
}

pub async fn send(
    kind: &str,
    webhook_url: Option<&str>,
    bot_token: Option<&str>,
    chat_id: Option<&str>,
    message: &str,
) -> Result<(), String> {
    let text: String = message.trim().chars().take(MAX_MESSAGE_CHARS).collect();
    if text.is_empty() {
        return Err("El mensaje del conector está vacío.".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|error| format!("No se pudo preparar la petición: {error}"))?;
    let request = match kind {
        "slack" | "discord" => {
            let url = validate_https_url(webhook_url.unwrap_or(""), "El webhook")?;
            let body = if kind == "slack" {
                json!({ "text": text })
            } else {
                json!({ "content": text, "allowed_mentions": { "parse": [] } })
            };
            client.post(url).json(&body)
        }
        "telegram" => {
            let token = validate_bot_token(bot_token.unwrap_or(""))?;
            let chat = validate_chat_id(chat_id.unwrap_or(""))?;
            let url = format!("https://api.telegram.org/bot{token}/sendMessage");
            client.post(url).json(&json!({
                "chat_id": chat,
                "text": text,
                "disable_web_page_preview": true
            }))
        }
        other => return Err(format!("Tipo de conector no soportado: {other}")),
    };
    let response = request
        .send()
        .await
        .map_err(|error| format!("No se pudo enviar la notificación: {error}"))?;
    if response.status().is_success() {
        Ok(())
    } else {
        Err(format!(
            "El servicio de notificaciones respondió HTTP {}.",
            response.status().as_u16()
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valida_urls_y_tokens() {
        assert!(validate_https_url("https://hooks.slack.com/services/a/b/c", "webhook").is_ok());
        assert!(validate_https_url("http://localhost:8080/hook", "webhook").is_ok());
        assert!(validate_https_url("http://example.com/hook", "webhook").is_err());
        assert!(validate_https_url("file:///etc/passwd", "webhook").is_err());
        assert!(validate_bot_token("123456:ABC_def-ghi").is_ok());
        assert!(validate_bot_token("bad token/../").is_err());
        assert!(validate_chat_id("@mi_canal").is_ok());
        assert!(validate_chat_id("bad id").is_err());
    }
}
