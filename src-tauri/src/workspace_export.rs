use crate::storage::{ConnectionConfig, StorageState};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::HashMap, io::Write, path::Path};
use tauri::State;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportConnection {
    id: String,
    name: String,
    provider: String,
    buckets: Vec<String>,
}
fn document(
    name: &str,
    connections: &[ExportConnection],
    configs: &HashMap<String, ConnectionConfig>,
    include_credentials: bool,
) -> Result<String, String> {
    if name.trim().is_empty() || name.len() > 160 || name.chars().any(char::is_control) {
        return Err("Use a workspace name of 1–160 characters.".into());
    }
    if connections.is_empty() || connections.len() > 20 {
        return Err("Export between 1 and 20 connections.".into());
    }
    let mut total = 0;
    let mut entries = Vec::new();
    for (i, entry) in connections.iter().enumerate() {
        let config = configs
            .get(&entry.id)
            .ok_or("A connection was closed. Reopen it before exporting.")?;
        if entry.buckets.is_empty() || entry.buckets.len() > 50 {
            return Err("Each connection needs between 1 and 50 buckets.".into());
        }
        if entry.name.trim().is_empty()
            || entry.name.chars().count() > 160
            || entry.name.chars().any(char::is_control)
        {
            return Err("Connection names must contain 1–160 characters.".into());
        }
        if ![
            "AWS S3",
            "Cloudflare R2",
            "MinIO",
            "Backblaze B2",
            "DigitalOcean Spaces",
            "Custom endpoint",
        ]
        .contains(&entry.provider.as_str())
        {
            return Err("Unsupported storage provider.".into());
        }
        let unique: std::collections::HashSet<_> = entry.buckets.iter().collect();
        if unique.len() != entry.buckets.len()
            || entry.buckets.iter().any(|b| {
                b.is_empty()
                    || b.len() > 255
                    || b.chars()
                        .any(|c| c.is_control() || c.is_whitespace() || c == '/' || c == '\\')
            })
        {
            return Err("Export unique bucket names without slashes or whitespace.".into());
        }
        total += entry.buckets.len();
        if total > 100 {
            return Err("Export at most 100 buckets per workspace.".into());
        }
        let mut credentials = json!({"accessKey":if include_credentials {config.access_key.as_str()}else{"YOUR_ACCESS_KEY_ID"},"secretKey":if include_credentials{config.secret_key.as_str()}else{"YOUR_SECRET_ACCESS_KEY"}});
        if include_credentials {
            if let Some(token) = &config.session_token {
                if !token.is_empty() {
                    credentials["sessionToken"] = json!(token);
                }
            }
            if let Some(expiry) = &config.expires_at {
                credentials["expiresAt"] = json!(expiry);
            }
        }
        entries.push(json!({"id":format!("connection-{}",i+1),"name":entry.name,"provider":entry.provider,"endpoint":config.endpoint,"region":config.region,"buckets":entry.buckets,"credentials":credentials,"pathStyle":config.path_style,"allowInsecure":config.allow_insecure}));
    }
    let value: Value =
        json!({"kind":"3am.dock.workspace","version":1,"name":name.trim(),"connections":entries});
    let text =
        serde_json::to_string_pretty(&value).map_err(|_| "Could not serialize workspace")? + "\n";
    if text.len() > 256 * 1024 {
        return Err("Workspace exceeds the 256 KB import limit.".into());
    }
    Ok(text)
}
fn save_private(path: &Path, contents: &str) -> Result<(), String> {
    let parent = path.parent().ok_or("Choose a destination folder.")?;
    let temporary = parent.join(format!(".3am-export-{}", uuid::Uuid::new_v4()));
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let result = (|| {
        let mut file = options
            .open(&temporary)
            .map_err(|e| format!("Could not create workspace file: {e}"))?;
        file.write_all(contents.as_bytes())
            .map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        drop(file);
        std::fs::rename(&temporary, path).map_err(|e| format!("Could not save workspace: {e}"))
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temporary);
    }
    result
}
#[tauri::command]
pub async fn export_workspace(
    storage: State<'_, StorageState>,
    name: String,
    connections: Vec<ExportConnection>,
    include_credentials: bool,
) -> Result<Option<String>, String> {
    let text = {
        let configs = storage
            .configs
            .lock()
            .map_err(|_| "Connection state unavailable")?;
        document(&name, &connections, &configs, include_credentials)?
    };
    let filename: String = name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_title("Export 3am_S3Dock workspace")
        .add_filter("3am_S3Dock workspace", &["3am"])
        .set_file_name(format!("{filename}.3am"))
        .save_file()
        .await
    else {
        return Ok(None);
    };
    let mut path = file.path().to_path_buf();
    if path.extension().and_then(|x| x.to_str()) != Some("3am") {
        path.set_extension("3am");
    }
    save_private(&path, &text)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn credentials_are_opt_in_and_private_file_round_trips() {
        let config:ConnectionConfig=serde_json::from_value(json!({"endpoint":"https://s3.eu-central-1.amazonaws.com","region":"eu-central-1","accessKey":"test-access","secretKey":"test-secret","sessionToken":"test-token","expiresAt":"2099-01-01T00:00:00Z","pathStyle":true,"allowInsecure":false})).unwrap();
        let configs = HashMap::from([("test".into(), config)]);
        let entries = vec![ExportConnection {
            id: "test".into(),
            name: "Sample".into(),
            provider: "AWS S3".into(),
            buckets: vec!["sample".into()],
        }];
        let redacted = document("Workspace", &entries, &configs, false).unwrap();
        assert!(!redacted.contains("test-secret"));
        assert!(!redacted.contains("test-token"));
        assert!(redacted.contains("YOUR_SECRET_ACCESS_KEY"));
        let full = document("Workspace", &entries, &configs, true).unwrap();
        let parsed: Value = serde_json::from_str(&full).unwrap();
        let fixture: Value =
            serde_json::from_str(include_str!("../../tests/fixtures/exported-workspace.3am"))
                .unwrap();
        assert_eq!(
            parsed, fixture,
            "Export must match the fixture exercised by the frontend importer"
        );
        assert_eq!(
            parsed["connections"][0]["credentials"]["sessionToken"],
            "test-token"
        );
        assert_eq!(
            parsed["connections"][0]["credentials"]["expiresAt"],
            "2099-01-01T00:00:00Z"
        );
        let path = std::env::temp_dir().join(format!("export-{}.3am", uuid::Uuid::new_v4()));
        save_private(&path, &full).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), full);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
                0o600
            );
        }
        std::fs::remove_file(path).unwrap();
    }
}
