use crate::{
    downloads::destination,
    local::{local_root, plan_items, resolve, LocalState, PlannedItem},
    storage::Transfer,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::Path,
    sync::Mutex,
    time::{Duration, Instant, SystemTime},
};
use tauri::{Emitter, State};
use uuid::Uuid;
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    root_id: String,
    relative: String,
}
struct Item {
    entry: PlannedItem,
    modified: Option<SystemTime>,
}
struct Plan {
    source: Location,
    destination: Location,
    items: Vec<Item>,
    skipped: usize,
    created: Instant,
}
#[derive(Default)]
pub struct LocalCopyState(Mutex<HashMap<String, Plan>>);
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
fn collect(
    root: &Path,
    current: &str,
    target: &Path,
    selected: &[String],
) -> Result<(Vec<Item>, usize), String> {
    for key in selected {
        let source = resolve(root, key)?;
        if source == target || target.starts_with(&source) {
            return Err("Choose a different destination. A folder cannot be copied into itself or its descendants.".into());
        }
        let base = resolve(root, current)?;
        let suffix = source
            .strip_prefix(&base)
            .map_err(|_| "Select entries in the current folder")?;
        if target.join(suffix) == source {
            return Err("Choose a different destination folder.".into());
        }
    }
    let (entries, skipped) = plan_items(root, current, selected, "")?;
    let items = entries
        .into_iter()
        .map(|entry| {
            let path = resolve(root, &entry.relative)?;
            let modified = std::fs::metadata(path)
                .map_err(|e| e.to_string())?
                .modified()
                .ok();
            Ok(Item { entry, modified })
        })
        .collect::<Result<Vec<_>, String>>()?;
    Ok((items, skipped))
}
#[tauri::command]
pub async fn prepare_local_copy(
    state: State<'_, LocalCopyState>,
    local: State<'_, LocalState>,
    source: Location,
    destination: Location,
    selected: Vec<String>,
) -> Result<Summary, String> {
    let root = local_root(&local, &source.root_id)?;
    let base = resolve(
        &local_root(&local, &destination.root_id)?,
        &destination.relative,
    )?;
    let display = base.to_string_lossy().into_owned();
    let current = source.relative.clone();
    let (items, skipped) =
        tauri::async_runtime::spawn_blocking(move || collect(&root, &current, &base, &selected))
            .await
            .map_err(|e| e.to_string())??;
    let summary = Summary {
        id: Uuid::new_v4().to_string(),
        file_count: items.iter().filter(|i| !i.entry.is_folder).count(),
        folder_count: items.iter().filter(|i| i.entry.is_folder).count(),
        total_bytes: items.iter().map(|i| i.entry.size).sum(),
        skipped,
        destination: display,
    };
    let mut plans = state.0.lock().map_err(|_| "Copy state unavailable")?;
    plans.retain(|_, p| p.created.elapsed() < Duration::from_secs(900));
    if plans.len() >= 32 {
        return Err("Too many pending copies".into());
    }
    plans.insert(
        summary.id.clone(),
        Plan {
            source,
            destination,
            items,
            skipped,
            created: Instant::now(),
        },
    );
    Ok(summary)
}
#[tauri::command]
pub fn discard_local_copy(state: State<'_, LocalCopyState>, plan_id: String) {
    if let Ok(mut plans) = state.0.lock() {
        plans.remove(&plan_id);
    }
}
pub(crate) fn duplicate_file(
    root: &Path,
    base: &Path,
    relative: &str,
    name: &str,
    metadata: &std::fs::Metadata,
    progress: &dyn Fn(&Transfer),
) -> Result<(), String> {
    let item = Item {
        entry: PlannedItem {
            relative: relative.into(),
            key: name.into(),
            is_folder: false,
            size: metadata.len(),
        },
        modified: metadata.modified().ok(),
    };
    if !copy_one(root, base, &item, progress)? {
        return Err("That name is already in use.".into());
    }
    Ok(())
}

fn copy_one(
    root: &Path,
    base: &Path,
    item: &Item,
    progress: &dyn Fn(&Transfer),
) -> Result<bool, String> {
    let e = &item.entry;
    let mut t = Transfer {
        id: Uuid::new_v4().to_string(),
        name: e
            .relative
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or(&e.relative)
            .into(),
        key: base
            .join(e.key.trim_end_matches('/'))
            .to_string_lossy()
            .into(),
        direction: "copy".into(),
        bytes: 0,
        total: e.size,
        status: "active".into(),
        error: None,
    };
    progress(&t);
    let result = (|| {
        let source = resolve(root, &e.relative)?;
        let target = destination(base, e.key.trim_end_matches('/'), true)?;
        if source == target || (e.is_folder && base.starts_with(&source)) {
            return Err("Cannot copy a folder into itself.".into());
        }
        if e.is_folder {
            return match std::fs::create_dir(&target) {
                Ok(()) => Ok(true),
                Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists && target.is_dir() => {
                    Ok(false)
                }
                Err(err) => Err(err.to_string()),
            };
        }
        let mut input = std::fs::File::open(&source).map_err(|e| e.to_string())?;
        let meta = input.metadata().map_err(|e| e.to_string())?;
        if !meta.is_file() || meta.len() != e.size || meta.modified().ok() != item.modified {
            return Err("Source changed. Select it again.".into());
        }
        let mut output = match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
        {
            Ok(f) => f,
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => return Ok(false),
            Err(err) => return Err(err.to_string()),
        };
        let copied = (|| {
            let mut buf = vec![0; 1024 * 1024];
            loop {
                let n = input.read(&mut buf).map_err(|e| e.to_string())?;
                if n == 0 {
                    break;
                }
                if t.bytes + n as u64 > e.size {
                    return Err("Source grew during copy.".into());
                }
                output.write_all(&buf[..n]).map_err(|e| e.to_string())?;
                t.bytes += n as u64;
                progress(&t)
            }
            let after = input.metadata().map_err(|e| e.to_string())?;
            if t.bytes != e.size || after.modified().ok() != item.modified {
                return Err("Source changed during copy.".into());
            }
            output.sync_all().map_err(|e| e.to_string())?;
            Ok(true)
        })();
        drop(output);
        if copied.is_err() {
            let _ = std::fs::remove_file(target);
        }
        copied
    })();
    match &result {
        Ok(true) => {
            t.status = "completed".into();
            t.bytes = e.size
        }
        Ok(false) => {
            t.status = "skipped".into();
            t.error = Some("Destination already exists.".into())
        }
        Err(e) => {
            t.status = "failed".into();
            t.error = Some(e.clone())
        }
    }
    progress(&t);
    result
}
#[tauri::command]
pub async fn execute_local_copy(
    app: tauri::AppHandle,
    state: State<'_, LocalCopyState>,
    local: State<'_, LocalState>,
    plan_id: String,
) -> Result<Outcome, String> {
    let plan = state
        .0
        .lock()
        .map_err(|_| "Copy state unavailable")?
        .remove(&plan_id)
        .ok_or("Copy plan expired. Select files again.")?;
    if plan.created.elapsed() > Duration::from_secs(900) {
        return Err("Copy plan expired. Select files again.".into());
    }
    let root = local_root(&local, &plan.source.root_id)?;
    let target_root = local_root(&local, &plan.destination.root_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut result = Outcome {
            copied: 0,
            skipped: plan.skipped,
            failed: vec![],
        };
        for item in &plan.items {
            let result_item = resolve(&target_root, &plan.destination.relative).and_then(|base| {
                copy_one(&root, &base, item, &|t| {
                    let _ = app.emit("transfer", t);
                    let _ = app.emit(
                        "copy-transfer",
                        serde_json::json!({"planId":plan_id,"transfer":t}),
                    );
                })
            });
            match result_item {
                Ok(true) => result.copied += 1,
                Ok(false) => result.skipped += 1,
                Err(e) => result.failed.push(format!("{}: {e}", item.entry.relative)),
            }
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn create_local_folder(
    local: State<'_, LocalState>,
    root_id: String,
    relative: String,
    name: String,
) -> Result<(), String> {
    if name.trim().is_empty()
        || name.contains(['/', '\\'])
        || name.chars().any(char::is_control)
        || name == "."
        || name == ".."
    {
        return Err("Enter a folder name without slashes or control characters.".into());
    }
    let root = local_root(&local, &root_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let base = resolve(&root, &relative)?;
        std::fs::create_dir(base.join(name)).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_copies_preserve_structure_skip_existing_and_report_progress() {
        let dir = std::env::temp_dir().join(format!("dock-copy-{}", Uuid::new_v4()));
        let source = dir.join("source");
        let target = dir.join("target");
        std::fs::create_dir_all(source.join("folder/empty")).unwrap();
        std::fs::create_dir_all(&target).unwrap();
        std::fs::write(source.join("folder/東京 +%.bin"), vec![9; 3 * 1024 * 1024]).unwrap();
        std::fs::write(source.join("folder/.hidden"), b"hidden").unwrap();
        let source = source.canonicalize().unwrap();
        let target = target.canonicalize().unwrap();
        let (items, skipped) = collect(&source, "", &target, &["folder".into()]).unwrap();
        assert_eq!(skipped, 1);
        assert_eq!(items.len(), 3);
        let events = Mutex::new(vec![]);
        for item in &items {
            assert!(copy_one(&source, &target, item, &|t| events
                .lock()
                .unwrap()
                .push((t.bytes, t.status.clone())))
            .unwrap())
        }
        assert!(target.join("folder/empty").is_dir());
        assert!(!target.join("folder/.hidden").exists());
        assert_eq!(
            std::fs::read(source.join("folder/東京 +%.bin")).unwrap(),
            std::fs::read(target.join("folder/東京 +%.bin")).unwrap()
        );
        assert!(events
            .lock()
            .unwrap()
            .iter()
            .any(|(b, s)| *b == 1024 * 1024 && s == "active"));
        for item in &items {
            assert!(!copy_one(&source, &target, item, &|_| {}).unwrap())
        }
        assert!(collect(&source, "", &source, &["folder".into()]).is_err());
        assert!(collect(
            &source,
            "",
            &source.join("folder/empty"),
            &["folder".into()]
        )
        .is_err());
        let file = items.iter().find(|i| !i.entry.is_folder).unwrap();
        std::fs::remove_file(target.join(&file.entry.key)).unwrap();
        std::fs::write(source.join(&file.entry.relative), b"changed").unwrap();
        assert!(copy_one(&source, &target, file, &|_| {}).is_err());
        assert!(!target.join(&file.entry.key).exists());
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[cfg(unix)]
    #[test]
    fn local_copy_rejects_symlink_destinations() {
        let dir = std::env::temp_dir().join(format!("dock-links-{}", Uuid::new_v4()));
        let source = dir.join("source");
        let target = dir.join("target");
        let outside = dir.join("outside");
        for p in [&source, &target, &outside] {
            std::fs::create_dir_all(p).unwrap()
        }
        std::fs::create_dir(source.join("folder")).unwrap();
        std::fs::write(source.join("folder/file"), b"safe").unwrap();
        std::os::unix::fs::symlink(&outside, target.join("folder")).unwrap();
        let source = source.canonicalize().unwrap();
        let target = target.canonicalize().unwrap();
        let (items, _) = collect(&source, "", &target, &["folder".into()]).unwrap();
        for item in &items {
            assert!(copy_one(&source, &target, item, &|_| {}).is_err())
        }
        assert!(!outside.join("file").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
