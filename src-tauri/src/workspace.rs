use serde::Serialize;
use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::State;
use tokio::io::AsyncReadExt;
const LIMIT: usize = 256 * 1024;
#[derive(Default)]
pub struct WorkspaceInbox(pub Mutex<VecDeque<PathBuf>>);
#[derive(Serialize)]
pub struct WorkspaceFile {
    name: String,
    content: String,
}
fn source_url(value: &str) -> Result<url::Url, String> {
    let url = url::Url::parse(value).map_err(|_| "Enter a valid configuration URL.")?;
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err("Configuration URLs cannot contain usernames, passwords, or fragments.".into());
    }
    if url.scheme() != "https" && !(url.scheme() == "http" && loopback) {
        return Err("Use HTTPS for configuration APIs. HTTP is supported only on loopback for local testing.".into());
    }
    Ok(url)
}
async fn fetch(url: url::Url, bearer_token: &str) -> Result<String, String> {
    if bearer_token.len() > 8192 || bearer_token.chars().any(|c| c.is_control()) {
        return Err("Invalid bearer token.".into());
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|_| "Could not create the configuration client.")?;
    let mut request = client
        .get(url)
        .header(
            "Accept",
            "application/json, application/yaml, text/yaml, text/plain",
        )
        .header("Cache-Control", "no-store");
    if !bearer_token.is_empty() {
        request = request.bearer_auth(bearer_token);
    }
    let mut response = request.send().await.map_err(|_| {
        "Could not fetch configuration. Check the URL, network connection, and TLS certificate."
    })?;
    if response.status().is_redirection() {
        return Err("The API redirected the request. Enter the final HTTPS URL directly; tokens are never forwarded to redirects.".into());
    }
    if !response.status().is_success() {
        return Err(format!(
            "Configuration API returned HTTP {}. Check the URL and access token.",
            response.status().as_u16()
        ));
    }
    if response.content_length().is_some_and(|n| n > LIMIT as u64) {
        return Err("Configuration exceeds 256 KB.".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Could not read the configuration response.")?
    {
        if bytes.len() + chunk.len() > LIMIT {
            return Err("Configuration exceeds 256 KB.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes).map_err(|_| "Configuration must be UTF-8 JSON or YAML.".into())
}
#[tauri::command]
pub async fn fetch_workspace_config(url: String, bearer_token: String) -> Result<String, String> {
    fetch(source_url(&url)?, &bearer_token).await
}
async fn read_config(path: &Path) -> Result<WorkspaceFile, String> {
    if !path.is_file() {
        return Err("Choose a regular workspace file.".into());
    }
    let mut bytes = Vec::new();
    tokio::fs::File::open(path)
        .await
        .map_err(|_| "Could not open the workspace file.")?
        .take((LIMIT + 1) as u64)
        .read_to_end(&mut bytes)
        .await
        .map_err(|_| "Could not read the workspace file.")?;
    if bytes.len() > LIMIT {
        return Err("Configuration exceeds 256 KB.".into());
    }
    let content =
        String::from_utf8(bytes).map_err(|_| "Configuration must be UTF-8 JSON or YAML.")?;
    Ok(WorkspaceFile {
        name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into(),
        content,
    })
}
#[tauri::command]
pub async fn take_opened_workspace(
    state: State<'_, WorkspaceInbox>,
) -> Result<Option<WorkspaceFile>, String> {
    let next = state
        .0
        .lock()
        .map_err(|_| "Workspace inbox unavailable")?
        .pop_front();
    match next {
        Some(path) => read_config(&path).await.map(Some),
        None => Ok(None),
    }
}
pub fn queue_opened_file(state: &WorkspaceInbox, path: PathBuf) {
    if path
        .extension()
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case("3am"))
    {
        if let Ok(mut queue) = state.0.lock() {
            if queue.len() < 8 {
                queue.push_back(path);
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_configuration_origins() {
        for url in [
            "http://example.com/config",
            "file:///tmp/config",
            "https://user:secret@example.com/a",
            "https://example.com/#fragment",
            "http://localhost.example.com",
        ] {
            assert!(source_url(url).is_err());
        }
        for url in [
            "https://example.com/api/workspace?ticket=opaque",
            "http://127.0.0.1:5198/config",
            "http://[::1]:5198/config",
        ] {
            assert!(source_url(url).is_ok());
        }
    }
    #[test]
    fn bounded_file_import_and_extension_queue() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let path = std::env::temp_dir().join(format!("dock-{}.3am", uuid::Uuid::new_v4()));
            std::fs::write(&path, b"kind: 3am.dock.workspace").unwrap();
            assert_eq!(
                read_config(&path).await.unwrap().content,
                "kind: 3am.dock.workspace"
            );
            std::fs::write(&path, vec![0; LIMIT + 1]).unwrap();
            assert!(read_config(&path).await.is_err());
            std::fs::write(&path, [0xff, 0xff]).unwrap();
            assert!(read_config(&path).await.is_err());
            let inbox = WorkspaceInbox::default();
            queue_opened_file(&inbox, path.clone());
            queue_opened_file(&inbox, PathBuf::from("/tmp/ignore.txt"));
            assert_eq!(inbox.0.lock().unwrap().len(), 1);
            std::fs::remove_file(path).unwrap();
        });
    }
    fn response_server(response: Vec<u8>) -> (String, std::thread::JoinHandle<String>) {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let task = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut request = Vec::new();
            let mut byte = [0u8; 1];
            while !request.ends_with(b"\r\n\r\n") && request.len() < 16384 {
                if socket.read(&mut byte).unwrap() == 0 {
                    break;
                }
                request.push(byte[0]);
            }
            let _ = socket.write_all(&response);
            String::from_utf8(request).unwrap()
        });
        (format!("http://{addr}/config?ticket=do-not-echo"), task)
    }
    #[test]
    fn authenticated_fetch_and_safe_failures() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let body=b"kind: 3am.dock.workspace";
            let (url,task)=response_server(format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{}",body.len(),std::str::from_utf8(body).unwrap()).into_bytes());
            assert_eq!(fetch(source_url(&url).unwrap(),"test-bearer").await.unwrap(),std::str::from_utf8(body).unwrap());
            let headers=task.join().unwrap().to_lowercase();assert!(headers.contains("authorization: bearer test-bearer"));assert!(headers.contains("cache-control: no-store"));
            for (response,expected) in [
                ("HTTP/1.1 401 Unauthorized\r\nContent-Length: 12\r\n\r\nsecret-token".to_string(),"HTTP 401"),
                ("HTTP/1.1 302 Found\r\nLocation: https://example.com/steal\r\nContent-Length: 0\r\n\r\n".to_string(),"redirected"),
                (format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n",LIMIT+1),"256 KB"),
                (format!("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n{:x}\r\n{}\r\n0\r\n\r\n",LIMIT+1,"x".repeat(LIMIT+1)),"256 KB"),
            ] {
                let (url,task)=response_server(response.into_bytes());let error=fetch(source_url(&url).unwrap(),"test-bearer").await.unwrap_err();
                assert!(error.contains(expected),"{error}");assert!(!error.contains("secret-token"));assert!(!error.contains("do-not-echo"));task.join().unwrap();
            }
        });
    }
}
