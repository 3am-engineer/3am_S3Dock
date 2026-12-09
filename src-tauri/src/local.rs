use crate::storage::{client, upload_local_item, StorageState};
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    path::{Component, Path, PathBuf},
    sync::Mutex,
};
use tauri::{Emitter, State};
use uuid::Uuid;

#[derive(Default)]
pub struct LocalState {
    pub(crate) roots: Mutex<HashMap<String, PathBuf>>,
    plans: Mutex<HashMap<String, UploadPlan>>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalRoot {
    id: String,
    name: String,
    path: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalEntry {
    name: String,
    relative_path: String,
    is_folder: bool,
    size: u64,
}
#[derive(Clone)]
pub(crate) struct PlannedItem {
    pub(crate) relative: String,
    pub(crate) key: String,
    pub(crate) is_folder: bool,
    pub(crate) size: u64,
}
struct UploadPlan {
    root: PathBuf,
    connection_id: String,
    bucket: String,
    items: Vec<PlannedItem>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanSummary {
    id: String,
    file_count: usize,
    folder_count: usize,
    total_bytes: u64,
    skipped: usize,
    destination: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyResult {
    copied: usize,
    skipped: usize,
    failed: Vec<String>,
}

pub(crate) fn resolve(root: &Path, relative: &str) -> Result<PathBuf, String> {
    if Path::new(relative)
        .components()
        .any(|c| !matches!(c, Component::Normal(_)))
        && !relative.is_empty()
    {
        return Err("Invalid local path.".into());
    }
    let mut path = root.to_path_buf();
    for component in Path::new(relative).components() {
        path.push(component);
        if std::fs::symlink_metadata(&path)
            .map_err(|e| e.to_string())?
            .file_type()
            .is_symlink()
        {
            return Err("Symbolic links are not followed.".into());
        }
    }
    let canonical = path.canonicalize().map_err(|e| e.to_string())?;
    if !canonical.starts_with(root) {
        return Err("The path is outside the chosen directory.".into());
    }
    Ok(canonical)
}
pub(crate) fn local_root(state: &LocalState, id: &str) -> Result<PathBuf, String> {
    state
        .roots
        .lock()
        .map_err(|_| "Local state unavailable")?
        .get(id)
        .cloned()
        .ok_or_else(|| "Choose a local directory first.".into())
}
#[tauri::command]
pub async fn choose_local_folder(
    state: State<'_, LocalState>,
) -> Result<Option<LocalRoot>, String> {
    let Some(folder) = rfd::AsyncFileDialog::new()
        .set_title("Choose a local directory to browse")
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    let path = folder.path().canonicalize().map_err(|e| e.to_string())?;
    let root = LocalRoot {
        id: Uuid::new_v4().to_string(),
        name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into(),
        path: path.to_string_lossy().into(),
    };
    state
        .roots
        .lock()
        .map_err(|_| "Local state unavailable")?
        .insert(root.id.clone(), path);
    Ok(Some(root))
}
#[tauri::command]
pub fn release_local_folder(state: State<'_, LocalState>, root_id: String) -> Result<(), String> {
    let root = state
        .roots
        .lock()
        .map_err(|_| "Local state unavailable")?
        .remove(&root_id);
    if let Some(root) = root {
        state
            .plans
            .lock()
            .map_err(|_| "Local state unavailable")?
            .retain(|_, plan| plan.root != root);
    }
    Ok(())
}
fn list_entries(root: &Path, relative: &str) -> Result<Vec<LocalEntry>, String> {
    let path = resolve(root, relative)?;
    let mut entries = Vec::new();
    for entry in std::fs::read_dir(path).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| "A filename cannot be represented as UTF-8.")?;
        let kind = entry.file_type().map_err(|e| e.to_string())?;
        if name.starts_with('.') || kind.is_symlink() || (!kind.is_file() && !kind.is_dir()) {
            continue;
        }
        entries.push(LocalEntry {
            relative_path: if relative.is_empty() {
                name.clone()
            } else {
                format!("{relative}/{name}")
            },
            name,
            is_folder: kind.is_dir(),
            size: if kind.is_dir() {
                0
            } else {
                entry.metadata().map_err(|e| e.to_string())?.len()
            },
        });
    }
    entries.sort_by(|a, b| {
        b.is_folder
            .cmp(&a.is_folder)
            .then(a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}
#[tauri::command]
pub async fn list_local_entries(
    state: State<'_, LocalState>,
    root_id: String,
    relative: String,
) -> Result<Vec<LocalEntry>, String> {
    let root = local_root(&state, &root_id)?;
    tauri::async_runtime::spawn_blocking(move || list_entries(&root, &relative))
        .await
        .map_err(|e| e.to_string())?
}
pub(crate) fn plan_items(
    root: &Path,
    current: &str,
    selected: &[String],
    prefix: &str,
) -> Result<(Vec<PlannedItem>, usize), String> {
    if selected.is_empty() {
        return Err("Select files or folders to copy.".into());
    }
    if !prefix.is_empty() && !prefix.ends_with('/') {
        return Err("Destination prefix must end with a slash.".into());
    }
    let base = resolve(root, current)?;
    let mut items = Vec::new();
    let mut skipped = 0;
    let mut seen = HashSet::new();
    let mut stack = Vec::new();
    for relative in selected {
        let path = resolve(root, relative)?;
        if path.parent() != Some(base.as_path()) {
            return Err("Select entries in the current local directory.".into());
        }
        stack.push(path);
    }
    while let Some(path) = stack.pop() {
        if !seen.insert(path.clone()) {
            continue;
        }
        let metadata = std::fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
        if path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .starts_with('.')
            || metadata.file_type().is_symlink()
        {
            skipped += 1;
            continue;
        }
        if !metadata.is_dir() && !metadata.is_file() {
            skipped += 1;
            continue;
        }
        let relative = path
            .strip_prefix(root)
            .map_err(|_| "Invalid local path")?
            .to_str()
            .ok_or("Filename is not UTF-8")?
            .replace(std::path::MAIN_SEPARATOR, "/");
        resolve(root, &relative)?;
        let suffix = path
            .strip_prefix(&base)
            .map_err(|_| "Invalid local path")?
            .to_str()
            .ok_or("Filename is not UTF-8")?
            .replace(std::path::MAIN_SEPARATOR, "/");
        let folder = metadata.is_dir();
        items.push(PlannedItem {
            relative,
            key: format!("{prefix}{suffix}{}", if folder { "/" } else { "" }),
            is_folder: folder,
            size: if folder { 0 } else { metadata.len() },
        });
        if items.len() > 10000 {
            return Err("Select fewer than 10,000 files and folders per copy operation.".into());
        }
        if folder {
            for entry in std::fs::read_dir(path).map_err(|e| e.to_string())? {
                stack.push(entry.map_err(|e| e.to_string())?.path());
            }
        }
    }
    items.sort_by(|a, b| a.key.cmp(&b.key));
    Ok((items, skipped))
}
#[tauri::command]
pub async fn prepare_local_upload(
    local: State<'_, LocalState>,
    storage: State<'_, StorageState>,
    root_id: String,
    current: String,
    selected: Vec<String>,
    connection_id: String,
    bucket: String,
    prefix: String,
) -> Result<PlanSummary, String> {
    client(&storage, &connection_id)?;
    let root = local_root(&local, &root_id)?;
    let scan_root = root.clone();
    let scan_prefix = prefix.clone();
    let (items, skipped) = tauri::async_runtime::spawn_blocking(move || {
        plan_items(&scan_root, &current, &selected, &scan_prefix)
    })
    .await
    .map_err(|e| e.to_string())??;
    let summary = PlanSummary {
        id: Uuid::new_v4().to_string(),
        file_count: items.iter().filter(|i| !i.is_folder).count(),
        folder_count: items.iter().filter(|i| i.is_folder).count(),
        total_bytes: items.iter().map(|i| i.size).sum(),
        skipped,
        destination: format!("s3://{bucket}/{prefix}"),
    };
    let mut plans = local.plans.lock().map_err(|_| "Local state unavailable")?;
    plans.clear();
    plans.insert(
        summary.id.clone(),
        UploadPlan {
            root,
            connection_id,
            bucket,
            items,
        },
    );
    Ok(summary)
}
#[tauri::command]
pub fn discard_local_upload(local: State<'_, LocalState>, plan_id: String) -> Result<(), String> {
    local
        .plans
        .lock()
        .map_err(|_| "Local state unavailable")?
        .remove(&plan_id);
    Ok(())
}
#[tauri::command]
pub async fn execute_local_upload(
    app: tauri::AppHandle,
    local: State<'_, LocalState>,
    storage: State<'_, StorageState>,
    plan_id: String,
) -> Result<CopyResult, String> {
    let plan = local
        .plans
        .lock()
        .map_err(|_| "Local state unavailable")?
        .remove(&plan_id)
        .ok_or("Copy plan expired. Select the files again.")?;
    let c = client(&storage, &plan.connection_id)?;
    let mut result = CopyResult {
        copied: 0,
        skipped: 0,
        failed: vec![],
    };
    for item in plan.items {
        let path = match resolve(&plan.root, &item.relative) {
            Ok(p) => p,
            Err(e) => {
                result.failed.push(format!("{}: {e}", item.key));
                continue;
            }
        };
        let metadata = match std::fs::metadata(&path) {
            Ok(m) => m,
            Err(e) => {
                result.failed.push(format!("{}: {e}", item.key));
                continue;
            }
        };
        if metadata.is_dir() != item.is_folder || !item.is_folder && metadata.len() != item.size {
            result.failed.push(format!(
                "{} changed after confirmation. Select it again.",
                item.key
            ));
            continue;
        }
        match upload_local_item(
            &|t| {
                let _ = app.emit("transfer", t);
                let _ = app.emit(
                    "copy-transfer",
                    serde_json::json!({"planId": plan_id, "transfer": t}),
                );
            },
            &c,
            &plan.bucket,
            &item.key,
            &path,
            item.is_folder,
        )
        .await
        {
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
    fn fixture() -> PathBuf {
        let p = std::env::temp_dir().join(format!("s3dock-local-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(p.join("photos/東京 launch/empty")).unwrap();
        std::fs::write(p.join("photos/東京 launch/image +%.jpg"), b"image").unwrap();
        std::fs::write(p.join("photos/.secret"), b"private").unwrap();
        p.canonicalize().unwrap()
    }
    #[test]
    fn preserves_hierarchy_and_empty_directories() {
        let p = fixture();
        let (items, skipped) = plan_items(&p, "", &["photos".into()], "assets/").unwrap();
        let keys: Vec<_> = items.iter().map(|i| i.key.as_str()).collect();
        assert_eq!(
            keys,
            vec![
                "assets/photos/",
                "assets/photos/東京 launch/",
                "assets/photos/東京 launch/empty/",
                "assets/photos/東京 launch/image +%.jpg"
            ]
        );
        assert_eq!(skipped, 1);
        assert_eq!(items.iter().map(|i| i.size).sum::<u64>(), 5);
        std::fs::remove_dir_all(p).unwrap();
    }
    #[test]
    fn rejects_outside_paths_and_wrong_selection_parent() {
        let p = fixture();
        assert!(resolve(&p, "../").is_err());
        assert!(resolve(&p, "/etc/passwd").is_err());
        assert!(plan_items(
            &p,
            "photos",
            &["photos/東京 launch/image +%.jpg".into()],
            ""
        )
        .is_err());
        std::fs::remove_dir_all(p).unwrap();
    }
    #[cfg(unix)]
    #[test]
    fn never_follows_symbolic_links() {
        let p = fixture();
        std::os::unix::fs::symlink("/etc", p.join("photos/external")).unwrap();
        assert!(resolve(&p, "photos/external/passwd").is_err());
        let (items, skipped) = plan_items(&p, "", &["photos".into()], "").unwrap();
        assert_eq!(skipped, 2);
        assert!(!items.iter().any(|i| i.key.contains("external")));
        std::fs::remove_dir_all(p).unwrap();
    }
    #[test]
    #[ignore = "Requires the disposable Moto server on 127.0.0.1:5199"]
    fn local_folder_copy_integration() {
        tauri::async_runtime::block_on(async {
            use aws_sdk_s3::config::{
                BehaviorVersion, Credentials, Region, RequestChecksumCalculation,
            };
            let c = aws_sdk_s3::Client::from_conf(
                aws_sdk_s3::Config::builder()
                    .behavior_version(BehaviorVersion::latest())
                    .endpoint_url("http://127.0.0.1:5199")
                    .region(Region::new("us-east-1"))
                    .credentials_provider(Credentials::new(
                        "s3dock-test",
                        "local-test-only",
                        None,
                        None,
                        "test",
                    ))
                    .force_path_style(true)
                    .request_checksum_calculation(RequestChecksumCalculation::WhenRequired)
                    .build(),
            );
            let root = fixture();
            let prefix = format!("local-copy-{}/", Uuid::new_v4());
            let (items, skipped) = plan_items(&root, "", &["photos".into()], &prefix).unwrap();
            assert_eq!(skipped, 1);
            for item in &items {
                let path = resolve(&root, &item.relative).unwrap();
                assert!(upload_local_item(
                    &|_| {},
                    &c,
                    "s3dock-qa",
                    &item.key,
                    &path,
                    item.is_folder
                )
                .await
                .unwrap());
            }
            let objects = c
                .list_objects_v2()
                .bucket("s3dock-qa")
                .prefix(&prefix)
                .send()
                .await
                .unwrap();
            assert_eq!(objects.contents().len(), 4);
            let image_key = format!("{prefix}photos/東京 launch/image +%.jpg");
            let body = c
                .get_object()
                .bucket("s3dock-qa")
                .key(image_key)
                .send()
                .await
                .unwrap()
                .body
                .collect()
                .await
                .unwrap()
                .into_bytes();
            assert_eq!(body.as_ref(), b"image");
            assert!(root.join("photos/東京 launch/image +%.jpg").exists());
            for item in &items {
                c.delete_object()
                    .bucket("s3dock-qa")
                    .key(&item.key)
                    .send()
                    .await
                    .unwrap();
            }
            std::fs::remove_dir_all(root).unwrap();
        });
    }
}
