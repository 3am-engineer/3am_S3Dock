use crate::{
    local::{local_root, resolve, LocalState},
    storage::{client, download_to_path_mode, StorageState},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Emitter, State};
use uuid::Uuid;

#[derive(Default)]
pub struct DownloadState(Mutex<HashMap<String, DownloadPlan>>);
struct DownloadPlan {
    root_id: String,
    relative: String,
    connection_id: String,
    bucket: String,
    items: Vec<Item>,
}
struct Item {
    key: String,
    suffix: String,
    folder: bool,
    size: u64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Selection {
    key: String,
    is_folder: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    id: String,
    file_count: usize,
    folder_count: usize,
    total_bytes: u64,
    skipped: usize,
    destination: String,
}
#[derive(Serialize)]
pub struct Outcome {
    copied: usize,
    skipped: usize,
    failed: Vec<String>,
}

fn safe_suffix(value: &str) -> Result<(), String> {
    if value.is_empty()
        || value.contains('\\')
        || value.chars().any(|c| c.is_control())
        || value
            .split('/')
            .any(|p| p.is_empty() || p == "." || p == "..")
    {
        return Err(format!("This object path cannot be safely copied: {value}"));
    }
    #[cfg(target_os = "windows")]
    if value
        .split('/')
        .any(|p| p.contains([':', '*', '?', '"', '<', '>', '|']) || p.ends_with(['.', ' ']))
    {
        return Err("This object name is not supported on Windows.".into());
    }
    Ok(())
}
pub(crate) fn destination(
    base: &Path,
    suffix: &str,
    create_parents: bool,
) -> Result<PathBuf, String> {
    safe_suffix(suffix)?;
    let mut path = base.to_path_buf();
    let parts: Vec<_> = suffix.split('/').collect();
    for (i, part) in parts.iter().enumerate() {
        path.push(part);
        match std::fs::symlink_metadata(&path) {
            Ok(m) if m.file_type().is_symlink() => {
                return Err("Destination contains a symbolic link.".into())
            }
            Ok(m) if i + 1 < parts.len() && !m.is_dir() => {
                return Err("A file blocks the destination folder.".into())
            }
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                if create_parents && i + 1 < parts.len() {
                    std::fs::create_dir(&path).map_err(|e| e.to_string())?;
                }
            }
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(path)
}
#[tauri::command]
pub async fn prepare_remote_download(
    state: State<'_, DownloadState>,
    local: State<'_, LocalState>,
    storage: State<'_, StorageState>,
    root_id: String,
    relative: String,
    connection_id: String,
    bucket: String,
    prefix: String,
    selected: Vec<Selection>,
) -> Result<Summary, String> {
    prepare_inner(
        &state,
        &local,
        &storage,
        root_id,
        relative,
        connection_id,
        bucket,
        prefix,
        selected,
    )
    .await
}
async fn prepare_inner(
    state: &DownloadState,
    local: &LocalState,
    storage: &StorageState,
    root_id: String,
    relative: String,
    connection_id: String,
    bucket: String,
    prefix: String,
    selected: Vec<Selection>,
) -> Result<Summary, String> {
    if selected.is_empty() || selected.len() > 10000 {
        return Err("Select between 1 and 10,000 entries.".into());
    }
    let root = local_root(&local, &root_id)?;
    let base = resolve(&root, &relative)?;
    let c = client(&storage, &connection_id)?;
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    let mut names = HashMap::new();
    let mut add = |key: String, folder: bool, size: u64| -> Result<(), String> {
        if !seen.insert(key.clone()) {
            return Ok(());
        }
        let suffix = key
            .strip_prefix(&prefix)
            .ok_or("Object is outside the current folder")?
            .trim_end_matches('/')
            .to_string();
        safe_suffix(&suffix)?;
        // Reject case aliases rather than silently merging names on macOS/Windows.
        for end in suffix
            .match_indices('/')
            .map(|(i, _)| i)
            .chain(std::iter::once(suffix.len()))
        {
            let part = &suffix[..end];
            if let Some(old) = names.insert(part.to_lowercase(), part.to_string()) {
                if old != part {
                    return Err("Object names differ only by case; copy them separately to distinct folders.".into());
                }
            }
        }
        let target = destination(&base, &suffix, false)?;
        if target.exists() && target.is_dir() != folder {
            return Err(format!(
                "A different entry type already exists at {suffix}. Choose another destination."
            ));
        }
        items.push(Item {
            key,
            suffix,
            folder,
            size,
        });
        if items.len() > 10000 {
            return Err("Copy at most 10,000 objects at a time.".into());
        }
        Ok(())
    };
    for selection in selected {
        let child = selection
            .key
            .strip_prefix(&prefix)
            .ok_or("Invalid source folder")?;
        let child = if selection.is_folder {
            child.strip_suffix('/').ok_or("Invalid folder key")?
        } else {
            child
        };
        if child.is_empty() || child.contains('/') {
            return Err("Select entries in the current bucket folder.".into());
        }
        if selection.is_folder {
            add(selection.key.clone(), true, 0)?;
            let mut token = None;
            loop {
                let page = c
                    .list_objects_v2()
                    .bucket(&bucket)
                    .max_keys(500)
                    .prefix(&selection.key)
                    .set_continuation_token(token)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                for object in page.contents() {
                    let key = object.key().ok_or("Missing object key")?.to_string();
                    let folder = key.ends_with('/');
                    add(key, folder, object.size().unwrap_or(0).max(0) as u64)?;
                }
                if !page.is_truncated().unwrap_or(false) {
                    break;
                }
                token = Some(
                    page.next_continuation_token()
                        .ok_or("Missing continuation token")?
                        .to_string(),
                );
            }
        } else {
            let head = c
                .head_object()
                .bucket(&bucket)
                .key(&selection.key)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            add(
                selection.key,
                false,
                head.content_length().unwrap_or(0).max(0) as u64,
            )?;
        }
    }
    // Materialize implicit directories as well as explicit S3 folder markers.
    let mut directories: HashSet<String> = items
        .iter()
        .filter(|i| i.folder)
        .map(|i| i.suffix.clone())
        .collect();
    let mut implicit = Vec::new();
    for item in &items {
        for (end, _) in item.suffix.match_indices('/') {
            let suffix = item.suffix[..end].to_string();
            if directories.insert(suffix.clone()) {
                implicit.push(Item {
                    key: format!("{prefix}{suffix}/"),
                    suffix,
                    folder: true,
                    size: 0,
                });
            }
        }
    }
    items.extend(implicit);
    if items.len() > 10000 {
        return Err("Copy at most 10,000 files and folders at a time.".into());
    }
    items.sort_by(|a, b| b.folder.cmp(&a.folder).then(a.suffix.cmp(&b.suffix)));
    // Detect S3's legal file/folder collisions before creating anything locally.
    let files: HashSet<_> = items
        .iter()
        .filter(|i| !i.folder)
        .map(|i| i.suffix.to_lowercase())
        .collect();
    for item in &items {
        if item.folder && files.contains(&item.suffix.to_lowercase()) {
            return Err("A file and folder share a name. Copy them separately.".into());
        }
        for (end, _) in item.suffix.match_indices('/') {
            if files.contains(&item.suffix[..end].to_lowercase()) {
                return Err("A file and folder share a name. Copy them separately.".into());
            }
        }
    }
    let summary = Summary {
        id: Uuid::new_v4().to_string(),
        file_count: items.iter().filter(|i| !i.folder).count(),
        folder_count: items.iter().filter(|i| i.folder).count(),
        total_bytes: items.iter().map(|i| i.size).sum(),
        skipped: 0,
        destination: base.display().to_string(),
    };
    let mut plans = state.0.lock().map_err(|_| "Download state unavailable")?;
    plans.clear();
    plans.insert(
        summary.id.clone(),
        DownloadPlan {
            root_id,
            relative,
            connection_id,
            bucket,
            items,
        },
    );
    Ok(summary)
}
#[tauri::command]
pub fn discard_remote_download(
    state: State<'_, DownloadState>,
    plan_id: String,
) -> Result<(), String> {
    state
        .0
        .lock()
        .map_err(|_| "Download state unavailable")?
        .remove(&plan_id);
    Ok(())
}
#[tauri::command]
pub async fn execute_remote_download(
    app: tauri::AppHandle,
    state: State<'_, DownloadState>,
    local: State<'_, LocalState>,
    storage: State<'_, StorageState>,
    plan_id: String,
) -> Result<Outcome, String> {
    let copy_id = plan_id.clone();
    execute_inner(&state, &local, &storage, plan_id, &|t| {
        let _ = app.emit("transfer", t);
        let _ = app.emit(
            "copy-transfer",
            serde_json::json!({"planId": copy_id, "transfer": t}),
        );
    })
    .await
}
async fn execute_inner(
    state: &DownloadState,
    local: &LocalState,
    storage: &StorageState,
    plan_id: String,
    progress: &(dyn Fn(&crate::storage::Transfer) + Sync),
) -> Result<Outcome, String> {
    let plan = state
        .0
        .lock()
        .map_err(|_| "Download state unavailable")?
        .remove(&plan_id)
        .ok_or("Copy plan expired; select the files again.")?;
    let root = local_root(&local, &plan.root_id)?;
    let c = client(&storage, &plan.connection_id)?;
    let mut result = Outcome {
        copied: 0,
        skipped: 0,
        failed: Vec::new(),
    };
    for item in plan.items {
        let r: Result<bool, String> = async {
            let base = resolve(&root, &plan.relative)?;
            let path = destination(&base, &item.suffix, true)?;
            if path.exists() {
                return Ok(false);
            }
            if item.folder {
                std::fs::create_dir(&path).map_err(|e| e.to_string())?;
                Ok(true)
            } else {
                download_to_path_mode(&c, &plan.bucket, &item.key, &path, progress, false).await
            }
        }
        .await;
        match r {
            Ok(true) => result.copied += 1,
            Ok(false) => result.skipped += 1,
            Err(e) => result.failed.push(format!("{}: {e}", item.key)),
        }
    }
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_unsafe_object_paths() {
        for path in [
            "../x",
            "/x",
            "a/../../x",
            "a//x",
            "a/./x",
            "a\\x",
            "x\0y",
            "",
        ] {
            assert!(safe_suffix(path).is_err(), "{path}");
        }
        assert!(safe_suffix("Videos/Gameplay français.mp4").is_ok());
        assert_eq!(safe_suffix("Videos/clip:1.mp4").is_ok(), !cfg!(windows));
    }
    #[test]
    fn destination_blocks_symlinks_and_preserves_files() {
        let root = std::env::temp_dir().join(format!("s3dock-path-{}", Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        std::fs::write(root.join("existing"), "original").unwrap();
        assert!(destination(&root, "existing/child", true).is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(std::env::temp_dir(), root.join("link")).unwrap();
            assert!(destination(&root, "link/escape", true).is_err());
        }
        assert!(destination(&root, "new/nested/file", true)
            .unwrap()
            .starts_with(&root));
        assert_eq!(
            std::fs::read_to_string(root.join("existing")).unwrap(),
            "original"
        );
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    #[ignore = "Requires disposable Moto server and tests/seed_s3.py"]
    fn recursive_download_integration() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            use aws_sdk_s3::config::{
                BehaviorVersion, Credentials, Region, RequestChecksumCalculation,
            };
            let c = aws_sdk_s3::Client::from_conf(
                aws_sdk_s3::Config::builder()
                    .behavior_version(BehaviorVersion::latest())
                    .endpoint_url("http://127.0.0.1:5199")
                    .region(Region::new("us-east-1"))
                    .credentials_provider(Credentials::new("test", "test", None, None, "test"))
                    .force_path_style(true)
                    .request_checksum_calculation(RequestChecksumCalculation::WhenRequired)
                    .build(),
            );
            let storage = StorageState::default();
            storage
                .clients
                .lock()
                .unwrap()
                .insert("test".into(), c.clone());
            let local = LocalState::default();
            let root = std::env::temp_dir().join(format!("s3dock-download-{}", Uuid::new_v4()));
            std::fs::create_dir(&root).unwrap();
            let root = root.canonicalize().unwrap();
            local
                .roots
                .lock()
                .unwrap()
                .insert("test".into(), root.clone());
            let state = DownloadState::default();
            let prefix = format!("download-{}/", Uuid::new_v4());
            for (key, bytes) in [
                ("folder/東京 +%/video.mp4", b"original video".as_slice()),
                ("folder/empty/", b"".as_slice()),
                ("folder/keep.txt", b"remote".as_slice()),
            ] {
                c.put_object()
                    .bucket("s3dock-qa")
                    .key(format!("{prefix}{key}"))
                    .body(aws_sdk_s3::primitives::ByteStream::from(bytes.to_vec()))
                    .send()
                    .await
                    .unwrap();
            }
            std::fs::create_dir(root.join("folder")).unwrap();
            std::fs::write(root.join("folder/keep.txt"), "local original").unwrap();
            let summary = prepare_inner(
                &state,
                &local,
                &storage,
                "test".into(),
                "".into(),
                "test".into(),
                "s3dock-qa".into(),
                prefix.clone(),
                vec![Selection {
                    key: format!("{prefix}folder/"),
                    is_folder: true,
                }],
            )
            .await
            .unwrap();
            assert_eq!(summary.file_count, 2);
            assert_eq!(summary.folder_count, 3);
            let result = execute_inner(&state, &local, &storage, summary.id.clone(), &|_| {})
                .await
                .unwrap();
            assert!(result.failed.is_empty(), "{:?}", result.failed);
            assert_eq!(result.skipped, 2);
            assert_eq!(
                std::fs::read(root.join("folder/東京 +%/video.mp4")).unwrap(),
                b"original video"
            );
            assert_eq!(
                std::fs::read_to_string(root.join("folder/keep.txt")).unwrap(),
                "local original"
            );
            assert!(root.join("folder/empty").is_dir());
            assert!(execute_inner(&state, &local, &storage, summary.id, &|_| {})
                .await
                .is_err());
            // Atomic no-clobber even if the destination already exists.
            assert!(download_to_path_mode(
                &c,
                "s3dock-qa",
                &format!("{prefix}folder/keep.txt"),
                &root.join("folder/keep.txt"),
                &|_| {},
                false
            )
            .await
            .is_err());
            assert_eq!(
                std::fs::read_to_string(root.join("folder/keep.txt")).unwrap(),
                "local original"
            );
            // Recursive folder listings must follow continuation tokens.
            let pagination = prepare_inner(
                &state,
                &local,
                &storage,
                "test".into(),
                "".into(),
                "test".into(),
                "s3dock-pagination".into(),
                "".into(),
                vec![Selection {
                    key: "nested/".into(),
                    is_folder: true,
                }],
            )
            .await
            .unwrap();
            assert_eq!(pagination.file_count, 505);
            for unsafe_key in ["bad/../escape.txt", "bad/a//b", "bad/link\\outside"] {
                c.put_object()
                    .bucket("s3dock-qa")
                    .key(format!("{prefix}{unsafe_key}"))
                    .body(aws_sdk_s3::primitives::ByteStream::from_static(b"unsafe"))
                    .send()
                    .await
                    .unwrap();
            }
            assert!(prepare_inner(
                &state,
                &local,
                &storage,
                "test".into(),
                "".into(),
                "test".into(),
                "s3dock-qa".into(),
                prefix.clone(),
                vec![Selection {
                    key: format!("{prefix}bad/"),
                    is_folder: true
                }]
            )
            .await
            .is_err());
            // Clean only this test's unique objects in the disposable emulator.
            let objects = c
                .list_objects_v2()
                .bucket("s3dock-qa")
                .prefix(&prefix)
                .send()
                .await
                .unwrap();
            for o in objects.contents() {
                c.delete_object()
                    .bucket("s3dock-qa")
                    .key(o.key().unwrap())
                    .send()
                    .await
                    .unwrap();
            }
            std::fs::remove_dir_all(root).unwrap();
        });
    }
}
