use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream, UdpSocket};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;

const MAX_PAYLOAD_CHARS: usize = 32_768;
const MAX_DECISION_BYTES: usize = 8_192;
const DEFAULT_TTL_SECS: u64 = 600;

struct SessionState {
    payload: String,
    decision: Option<String>,
    expires_at: Instant,
    closed: bool,
}

type SharedSession = Arc<Mutex<SessionState>>;

fn sessions() -> &'static Mutex<HashMap<String, SharedSession>> {
    static SESSIONS: OnceLock<Mutex<HashMap<String, SharedSession>>> = OnceLock::new();
    SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteApprovalStart {
    token: String,
    url: String,
    expires_in_secs: u64,
}

fn valid_payload(payload: &str) -> bool {
    !payload.is_empty()
        && payload.len() <= MAX_PAYLOAD_CHARS
        && payload
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

fn new_token() -> String {
    format!(
        "{:016x}{:016x}",
        rand::random::<u64>(),
        rand::random::<u64>()
    )
}

fn local_ip() -> String {
    if let Ok(socket) = UdpSocket::bind("0.0.0.0:0") {
        if socket.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = socket.local_addr() {
                let ip = addr.ip().to_string();
                if ip != "0.0.0.0" {
                    return ip;
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

fn approval_page(payload: &str, token: &str) -> String {
    format!(
        r##"<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cognisphere · Aprobación remota</title>
<style>
:root {{ color-scheme: dark; }}
body {{ margin:0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background:#111; color:#f4f1ea; display:flex; min-height:100vh; align-items:center; justify-content:center; padding:20px; box-sizing:border-box; }}
main {{ width:100%; max-width:520px; background:#1a1a1a; border:1px solid #333; border-radius:16px; padding:22px; }}
.pill {{ display:inline-flex; align-items:center; gap:6px; font-size:11px; letter-spacing:.08em; text-transform:uppercase; color:#e3a36a; border:1px solid #4a3524; background:rgba(227,163,106,.12); border-radius:99px; padding:4px 10px; }}
h1 {{ font-size:19px; margin:14px 0 6px; }}
p {{ font-size:13px; line-height:1.55; color:#c9c5bd; margin:0 0 10px; white-space:pre-wrap; }}
pre {{ max-height:180px; overflow:auto; background:#141414; border:1px solid #2c2c2c; border-radius:10px; padding:10px; font-size:11px; color:#97938c; white-space:pre-wrap; word-break:break-word; }}
.actions {{ display:flex; gap:10px; margin-top:18px; }}
button {{ flex:1; height:42px; border-radius:10px; border:1px solid #3a3a3a; background:#242424; color:#f4f1ea; font-size:13px; font-weight:600; cursor:pointer; }}
button.approve {{ background:#e3a36a; color:#151515; border-color:#e3a36a; }}
button:disabled {{ opacity:.5; cursor:not-allowed; }}
.status {{ margin-top:14px; font-size:12px; color:#9fe0b6; min-height:18px; }}
.status.error {{ color:#f2b0a8; }}
</style>
</head>
<body>
<main>
  <span class="pill">Cognisphere · Aprobación remota E2EE</span>
  <h1 id="title">Descifrando solicitud…</h1>
  <p id="description"></p>
  <pre id="input" hidden></pre>
  <div class="actions">
    <button id="reject" type="button" disabled>Rechazar</button>
    <button id="approve" class="approve" type="button" disabled>Aprobar</button>
  </div>
  <div id="status" class="status" role="status"></div>
</main>
<script>
const PAYLOAD = "{payload}";
const TOKEN = "{token}";
const enc = new TextEncoder();
const dec = new TextDecoder();
function b64urlToBytes(value) {{
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}}
function bytesToB64url(bytes) {{
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}}
async function importKey(raw) {{
  return crypto.subtle.importKey('raw', raw, {{ name: 'AES-GCM' }}, false, ['decrypt', 'encrypt']);
}}
async function decryptJson(cipher, key) {{
  const [ivPart, dataPart] = cipher.split('.');
  if (!ivPart || !dataPart) throw new Error('formato');
  const plain = await crypto.subtle.decrypt(
    {{ name: 'AES-GCM', iv: b64urlToBytes(ivPart) }},
    key,
    b64urlToBytes(dataPart),
  );
  return JSON.parse(dec.decode(plain));
}}
async function encryptJson(value, key) {{
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    {{ name: 'AES-GCM', iv }},
    key,
    enc.encode(JSON.stringify(value)),
  );
  return bytesToB64url(iv) + '.' + bytesToB64url(new Uint8Array(cipher));
}}
const statusEl = document.getElementById('status');
const titleEl = document.getElementById('title');
const descEl = document.getElementById('description');
const inputEl = document.getElementById('input');
const approveBtn = document.getElementById('approve');
const rejectBtn = document.getElementById('reject');
let key = null;
async function init() {{
  const match = location.hash.match(/(?:^#|&)k=([A-Za-z0-9_-]+)/);
  if (!match) {{
    statusEl.textContent = 'Enlace incompleto: falta la clave de cifrado en el fragmento.';
    statusEl.className = 'status error';
    return;
  }}
  try {{
    key = await importKey(b64urlToBytes(match[1]));
    const data = await decryptJson(PAYLOAD, key);
    titleEl.textContent = data.title || 'Solicitud de aprobación';
    descEl.textContent = data.description || '';
    if (data.inputPreview) {{
      inputEl.hidden = false;
      inputEl.textContent = data.inputPreview;
    }}
    approveBtn.disabled = false;
    rejectBtn.disabled = false;
    const exp = Number(data.exp || 0);
    if (exp) {{
      const minutes = Math.max(1, Math.round((exp - Date.now()) / 60000));
      statusEl.textContent = 'Caduca en ~' + minutes + ' min.';
    }}
  }} catch (error) {{
    statusEl.textContent = 'No se pudo descifrar la solicitud. ¿El enlace está completo?';
    statusEl.className = 'status error';
  }}
}}
async function decide(decision) {{
  if (!key) return;
  approveBtn.disabled = true;
  rejectBtn.disabled = true;
  try {{
    const cipher = await encryptJson({{ decision, at: Date.now() }}, key);
    const response = await fetch('/d/' + TOKEN, {{ method: 'POST', headers: {{ 'content-type': 'text/plain' }}, body: cipher }});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    statusEl.textContent = decision === 'approved' ? 'Aprobado. Ya puedes cerrar esta página.' : 'Rechazado. Ya puedes cerrar esta página.';
    statusEl.className = 'status';
  }} catch (error) {{
    statusEl.textContent = 'No se pudo enviar la decisión. ¿Sigue en la misma red que el equipo?';
    statusEl.className = 'status error';
    approveBtn.disabled = false;
    rejectBtn.disabled = false;
  }}
}}
approveBtn.addEventListener('click', () => decide('approved'));
rejectBtn.addEventListener('click', () => decide('rejected'));
init();
</script>
</body>
</html>"##,
        payload = payload,
        token = token
    )
}

fn send_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Write);
}

fn read_request(stream: &mut TcpStream) -> Option<(String, String, String)> {
    // En macOS el socket aceptado puede heredar O_NONBLOCK del listener; lo
    // forzamos a bloqueante con timeout para no cerrar antes de leer la petición.
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let deadline = Instant::now() + Duration::from_secs(4);
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 2048];
    let mut header_end = None;
    loop {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                buffer.extend_from_slice(&chunk[..n]);
                if buffer.len() > 24_000 {
                    break;
                }
                if let Some(pos) = buffer.windows(4).position(|w| w == b"\r\n\r\n") {
                    header_end = Some(pos + 4);
                    break;
                }
            }
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                if Instant::now() >= deadline {
                    break;
                }
                continue;
            }
            Err(_) => break,
        }
    }
    let header_end = header_end?;
    let header_text = String::from_utf8_lossy(&buffer[..header_end]).to_string();
    let mut lines = header_text.split("\r\n");
    let request_line = lines.next()?.to_string();
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_string();
    let path = parts.next()?.to_string();
    let mut content_length = 0usize;
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                content_length = value.trim().parse::<usize>().unwrap_or(0);
            }
        }
    }
    let mut body = buffer[header_end..].to_vec();
    while body.len() < content_length && body.len() <= MAX_DECISION_BYTES {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => body.extend_from_slice(&chunk[..n]),
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                if Instant::now() >= deadline {
                    break;
                }
                continue;
            }
            Err(_) => break,
        }
    }
    if body.len() > content_length {
        body.truncate(content_length);
    }
    Some((
        method,
        path,
        String::from_utf8_lossy(&body).to_string(),
    ))
}

fn handle_connection(mut stream: TcpStream, token: &str, shared: &SharedSession) {
    let _ = stream.set_nonblocking(false);
    let Some((method, path, body)) = read_request(&mut stream) else {
        return;
    };
    if method == "GET" && path == format!("/a/{token}") {
        let payload = shared
            .lock()
            .map(|state| state.payload.clone())
            .unwrap_or_default();
        let html = approval_page(&payload, token);
        send_response(&mut stream, "200 OK", "text/html; charset=utf-8", &html);
        return;
    }
    if method == "POST" && path == format!("/d/{token}") {
        let clean = body.trim().to_string();
        let valid = !clean.is_empty()
            && clean.len() <= MAX_DECISION_BYTES
            && clean
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
        if !valid {
            send_response(&mut stream, "400 Bad Request", "text/plain; charset=utf-8", "invalid");
            return;
        }
        let stored = if let Ok(mut state) = shared.lock() {
            if state.decision.is_some() || state.closed || Instant::now() >= state.expires_at {
                false
            } else {
                state.decision = Some(clean);
                true
            }
        } else {
            false
        };
        if stored {
            send_response(&mut stream, "200 OK", "text/plain; charset=utf-8", "ok");
        } else {
            send_response(&mut stream, "409 Conflict", "text/plain; charset=utf-8", "closed");
        }
        return;
    }
    send_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", "not found");
}

pub fn start(payload: String, ttl_secs: Option<u64>) -> Result<RemoteApprovalStart, String> {
    if !valid_payload(&payload) {
        return Err("La solicitud cifrada de aprobación no es válida.".to_string());
    }
    let ttl = ttl_secs.unwrap_or(DEFAULT_TTL_SECS).clamp(60, 3600);
    let listener = TcpListener::bind(("0.0.0.0", 0))
        .map_err(|error| format!("No se pudo abrir el servidor local de aprobaciones: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("No se pudo obtener el puerto local: {error}"))?
        .port();
    let _ = listener.set_nonblocking(true);
    let token = new_token();
    let shared: SharedSession = Arc::new(Mutex::new(SessionState {
        payload,
        decision: None,
        expires_at: Instant::now() + Duration::from_secs(ttl),
        closed: false,
    }));
    sessions()
        .lock()
        .map_err(|_| "No se pudo registrar la sesión de aprobación.".to_string())?
        .insert(token.clone(), shared.clone());
    let thread_token = token.clone();
    thread::spawn(move || {
        loop {
            let (closed, expired) = match shared.lock() {
                Ok(state) => (state.closed, Instant::now() >= state.expires_at),
                Err(_) => (true, true),
            };
            if closed || expired {
                break;
            }
            match listener.accept() {
                Ok((stream, _)) => handle_connection(stream, &thread_token, &shared),
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(80));
                }
                Err(_) => thread::sleep(Duration::from_millis(120)),
            }
        }
        if let Ok(mut map) = sessions().lock() {
            map.remove(&thread_token);
        }
    });
    let url = format!("http://{}:{}/a/{}", local_ip(), port, token);
    Ok(RemoteApprovalStart {
        token,
        url,
        expires_in_secs: ttl,
    })
}

pub fn poll(token: &str) -> Result<Option<String>, String> {
    let token = token.trim();
    if token.is_empty() || token.len() > 80 {
        return Err("Token de aprobación no válido.".to_string());
    }
    let mut map = sessions()
        .lock()
        .map_err(|_| "No se pudo consultar la aprobación remota.".to_string())?;
    let Some(shared) = map.get(token).cloned() else {
        return Ok(None);
    };
    let mut state = shared
        .lock()
        .map_err(|_| "No se pudo consultar la aprobación remota.".to_string())?;
    if Instant::now() >= state.expires_at || state.closed {
        drop(state);
        map.remove(token);
        return Ok(None);
    }
    if let Some(cipher) = state.decision.take() {
        state.closed = true;
        drop(state);
        map.remove(token);
        return Ok(Some(cipher));
    }
    Ok(None)
}

pub fn stop(token: &str) {
    if let Ok(mut map) = sessions().lock() {
        if let Some(shared) = map.remove(token) {
            if let Ok(mut state) = shared.lock() {
                state.closed = true;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valida_payload_cifrado() {
        assert!(valid_payload("abcDEF123-_.xyz"));
        assert!(!valid_payload(""));
        assert!(!valid_payload("con espacios"));
        assert!(!valid_payload("con<script>"));
        assert!(!valid_payload(&"a".repeat(MAX_PAYLOAD_CHARS + 1)));
    }

    #[test]
    fn genera_pagina_con_payload_y_token() {
        let html = approval_page("payload123.abc", "tok123");
        assert!(html.contains("const PAYLOAD = \"payload123.abc\""));
        assert!(html.contains("const TOKEN = \"tok123\""));
        assert!(html.contains("AES-GCM"));
        assert!(html.contains("/d/"));
    }

    #[test]
    fn servidor_local_acepta_y_entrega_decision() {
        let started = start("cifrado.prueba-123".to_string(), Some(60)).unwrap();
        let addr = started
            .url
            .trim_start_matches("http://")
            .split('/')
            .next()
            .unwrap()
            .to_string();
        let port: u16 = addr.rsplit(':').next().unwrap().parse().unwrap();
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let request = format!(
            "GET /a/{} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
            started.token
        );
        stream.write_all(request.as_bytes()).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 200 OK"));
        assert!(response.contains("AES-GCM"));

        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let body = "iv.cipher_text-1";
        let post = format!(
            "POST /d/{} HTTP/1.1\r\nHost: localhost\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            started.token,
            body.len(),
            body
        );
        stream.write_all(post.as_bytes()).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 200 OK"));

        let decision = poll(&started.token).unwrap();
        assert_eq!(decision.as_deref(), Some(body));
        assert_eq!(poll(&started.token).unwrap(), None);
    }
}
