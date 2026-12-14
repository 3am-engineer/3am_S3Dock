use crate::storage::{client, StorageState, Transfer};
use aws_sdk_s3::{
    primitives::ByteStream,
    types::{CompletedMultipartUpload, CompletedPart},
    Client,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{Emitter, State};
use tokio::io::AsyncReadExt;
use uuid::Uuid;
const LIMIT: usize = 10_000;
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    connection_id: String,
    bucket: String,
    prefix: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Selection {
    key: String,
    is_folder: bool,
}
#[derive(Clone)]
struct Item {
    key: String,
    target: String,
    size: u64,
    etag: Option<String>,
}
struct Plan {
    source: Location,
    destination: Location,
    items: Vec<Item>,
    created: Instant,
}
#[derive(Default)]
pub struct RemoteCopyState(Mutex<HashMap<String, Plan>>);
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
fn target_key(source: &Location, destination: &Location, key: &str) -> Result<String, String> {
    let suffix = key
        .strip_prefix(&source.prefix)
        .filter(|s| !s.is_empty())
        .ok_or("Selected object is outside the source folder.")?;
    let target = format!("{}{suffix}", destination.prefix);
    if target.len() > 1024 {
        return Err("A destination key exceeds 1024 bytes.".into());
    }
    Ok(target)
}
fn validate(
    source: &Location,
    destination: &Location,
    selected: &[Selection],
    same_storage: bool,
) -> Result<(), String> {
    if selected.is_empty() || selected.len() > LIMIT {
        return Err("Select between 1 and 10,000 items.".into());
    }
    for loc in [source, destination] {
        if loc.bucket.is_empty() || (!loc.prefix.is_empty() && !loc.prefix.ends_with('/')) {
            return Err("Choose a bucket and a valid folder.".into());
        }
    }
    for s in selected {
        if s.key.is_empty() || s.is_folder != s.key.ends_with('/') {
            return Err("Invalid file or folder selection.".into());
        }
        let target = target_key(source, destination, &s.key)?;
        if same_storage
            && source.bucket == destination.bucket
            && (target == s.key || (s.is_folder && destination.prefix.starts_with(&s.key)))
        {
            return Err("Choose a different destination. A folder cannot be copied into itself or its descendants.".into());
        }
    }
    Ok(())
}
#[derive(PartialEq)]
pub(crate) struct FolderObject {
    pub size: u64,
    pub etag: Option<String>,
}

pub(crate) async fn list_folder(
    c: &Client,
    bucket: &str,
    prefix: &str,
) -> Result<BTreeMap<String, FolderObject>, String> {
    let mut items = BTreeMap::new();
    let mut token = None;
    let mut seen = std::collections::HashSet::new();
    loop {
        let page = c
            .list_objects_v2()
            .max_keys(500)
            .bucket(bucket)
            .prefix(prefix)
            .set_continuation_token(token.clone())
            .send()
            .await
            .map_err(|e| format!("Could not list {}: {e}", prefix))?;
        for object in page.contents() {
            if let Some(key) = object.key() {
                if !key.starts_with(prefix) {
                    return Err("Provider returned an object outside the selected folder.".into());
                }
                items.insert(
                    key.to_owned(),
                    FolderObject {
                        size: object
                            .size()
                            .and_then(|n| n.try_into().ok())
                            .ok_or("Missing object size.")?,
                        etag: object.e_tag().map(str::to_owned),
                    },
                );
                if items.len() > LIMIT {
                    return Err("Process at most 10,000 objects at a time.".into());
                }
            }
        }
        if !page.is_truncated().unwrap_or(false) {
            break;
        }
        let next = page
            .next_continuation_token()
            .filter(|s| !s.is_empty())
            .ok_or("Provider did not return a continuation token.")?
            .to_owned();
        if !seen.insert(next.clone()) {
            return Err("Provider repeated a continuation token.".into());
        }
        token = Some(next);
    }
    Ok(items)
}

async fn collect(
    c: &Client,
    source: &Location,
    destination: &Location,
    selected: &[Selection],
    same_storage: bool,
) -> Result<Vec<Item>, String> {
    validate(source, destination, selected, same_storage)?;
    let mut items = BTreeMap::new();
    for s in selected {
        if s.is_folder {
            for (key, object) in list_folder(c, &source.bucket, &s.key).await? {
                items.insert(
                    key.clone(),
                    Item {
                        target: target_key(source, destination, &key)?,
                        key,
                        size: object.size,
                        etag: object.etag,
                    },
                );
            }
        } else {
            let object = c
                .head_object()
                .bucket(&source.bucket)
                .key(&s.key)
                .send()
                .await
                .map_err(|e| format!("Could not inspect {}: {e}", s.key))?;
            items.insert(
                s.key.clone(),
                Item {
                    key: s.key.clone(),
                    target: target_key(source, destination, &s.key)?,
                    size: object.content_length().unwrap_or(0).max(0) as u64,
                    etag: object.e_tag().map(str::to_owned),
                },
            );
        }
        if items.len() > LIMIT {
            return Err("Copy at most 10,000 objects at a time.".into());
        }
    }
    Ok(items.into_values().collect())
}
#[tauri::command]
pub async fn prepare_remote_copy(
    state: State<'_, RemoteCopyState>,
    storage: State<'_, StorageState>,
    source: Location,
    destination: Location,
    selected: Vec<Selection>,
) -> Result<Summary, String> {
    let c = client(&storage, &source.connection_id)?;
    client(&storage, &destination.connection_id)?;
    let same = {
        let configs = storage
            .configs
            .lock()
            .map_err(|_| "Connection state unavailable")?;
        let source_config = configs
            .get(&source.connection_id)
            .ok_or("Source connection closed")?;
        let destination_config = configs
            .get(&destination.connection_id)
            .ok_or("Destination connection closed")?;
        source.connection_id == destination.connection_id
            || source_config.endpoint.trim_end_matches('/')
                == destination_config.endpoint.trim_end_matches('/')
    };
    let items = collect(&c, &source, &destination, &selected, same).await?;
    let summary = Summary {
        id: Uuid::new_v4().to_string(),
        file_count: items.iter().filter(|i| !i.key.ends_with('/')).count(),
        folder_count: items.iter().filter(|i| i.key.ends_with('/')).count(),
        total_bytes: items.iter().map(|i| i.size).sum(),
        skipped: 0,
        destination: format!("s3://{}/{}", destination.bucket, destination.prefix),
    };
    let mut plans = state.0.lock().map_err(|_| "Copy state unavailable")?;
    plans.retain(|_, p| p.created.elapsed() < Duration::from_secs(900));
    if plans.len() >= 32 {
        return Err("Too many pending copies. Close a copy review and try again.".into());
    }
    plans.insert(
        summary.id.clone(),
        Plan {
            source,
            destination,
            items,
            created: Instant::now(),
        },
    );
    Ok(summary)
}
#[tauri::command]
pub fn discard_remote_copy(state: State<'_, RemoteCopyState>, plan_id: String) {
    if let Ok(mut p) = state.0.lock() {
        p.remove(&plan_id);
    }
}
async fn copy_item(
    src: &Client,
    dst: &Client,
    source: &Location,
    destination: &Location,
    item: &Item,
    progress: &(dyn Fn(&Transfer) + Sync),
) -> Result<bool, String> {
    let mut t = Transfer {
        id: Uuid::new_v4().to_string(),
        name: item
            .key
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or(&item.key)
            .into(),
        key: item.target.clone(),
        direction: "copy".into(),
        bytes: 0,
        total: item.size,
        status: "active".into(),
        error: None,
    };
    progress(&t);
    let result: Result<bool, String> = async {
        match dst
            .head_object()
            .bucket(&destination.bucket)
            .key(&item.target)
            .send()
            .await
        {
            Ok(_) => return Ok(false),
            Err(e) if e.raw_response().map(|r| r.status().as_u16()) == Some(404) => {}
            Err(e) => return Err(format!("Cannot check destination: {e}")),
        }
        let object = src
            .get_object()
            .bucket(&source.bucket)
            .key(&item.key)
            .set_if_match(item.etag.clone())
            .send()
            .await
            .map_err(|e| format!("Cannot read source (it may have changed): {e}"))?;
        if object.content_length().unwrap_or(-1) != item.size as i64 {
            return Err("Source size changed. Select it again.".into());
        }
        const PART: u64 = 8 * 1024 * 1024;
        if item.size <= PART {
            let mut bytes = Vec::new();
            object
                .body
                .into_async_read()
                .take(item.size + 1)
                .read_to_end(&mut bytes)
                .await
                .map_err(|e| e.to_string())?;
            if bytes.len() as u64 != item.size {
                return Err("Source stream ended unexpectedly.".into());
            }
            match dst
                .put_object()
                .bucket(&destination.bucket)
                .key(&item.target)
                .set_content_type(object.content_type)
                .set_content_encoding(object.content_encoding)
                .set_content_language(object.content_language)
                .set_content_disposition(object.content_disposition)
                .set_cache_control(object.cache_control)
                .set_metadata(object.metadata)
                .if_none_match("*")
                .body(ByteStream::from(bytes))
                .send()
                .await
            {
                Ok(_) => Ok(true),
                Err(e) if e.raw_response().map(|r| r.status().as_u16()) == Some(412) => Ok(false),
                Err(e) => Err(format!("Could not copy to destination: {e}")),
            }
        } else {
            let part_size = PART.max(item.size.div_ceil(9999));
            if part_size > 256 * 1024 * 1024 {
                return Err("Files above 2.5 TB are not supported.".into());
            }
            let created = dst
                .create_multipart_upload()
                .bucket(&destination.bucket)
                .key(&item.target)
                .set_content_type(object.content_type)
                .set_content_encoding(object.content_encoding)
                .set_content_language(object.content_language)
                .set_content_disposition(object.content_disposition)
                .set_cache_control(object.cache_control)
                .set_metadata(object.metadata)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            let upload_id = created.upload_id().ok_or("Missing multipart upload ID")?;
            let uploaded: Result<bool, String> = async {
                let mut reader = object.body.into_async_read();
                let mut parts = Vec::new();
                while t.bytes < item.size {
                    let len = part_size.min(item.size - t.bytes) as usize;
                    let mut bytes = vec![0; len];
                    reader
                        .read_exact(&mut bytes)
                        .await
                        .map_err(|e| format!("Source stream interrupted: {e}"))?;
                    let number = parts.len() as i32 + 1;
                    let part = dst
                        .upload_part()
                        .bucket(&destination.bucket)
                        .key(&item.target)
                        .upload_id(upload_id)
                        .part_number(number)
                        .body(ByteStream::from(bytes))
                        .send()
                        .await
                        .map_err(|e| e.to_string())?;
                    parts.push(
                        CompletedPart::builder()
                            .part_number(number)
                            .set_e_tag(part.e_tag().map(str::to_owned))
                            .build(),
                    );
                    t.bytes += len as u64;
                    progress(&t);
                }
                let mut extra = [0; 1];
                if reader.read(&mut extra).await.map_err(|e| e.to_string())? != 0 {
                    return Err("Source grew during transfer.".into());
                }
                match dst
                    .complete_multipart_upload()
                    .bucket(&destination.bucket)
                    .key(&item.target)
                    .upload_id(upload_id)
                    .if_none_match("*")
                    .multipart_upload(
                        CompletedMultipartUpload::builder()
                            .set_parts(Some(parts))
                            .build(),
                    )
                    .send()
                    .await
                {
                    Ok(_) => Ok(true),
                    Err(e) if e.raw_response().map(|r| r.status().as_u16()) == Some(412) => {
                        Ok(false)
                    }
                    Err(e) => Err(e.to_string()),
                }
            }
            .await;
            if !matches!(uploaded, Ok(true)) {
                let _ = dst
                    .abort_multipart_upload()
                    .bucket(&destination.bucket)
                    .key(&item.target)
                    .upload_id(upload_id)
                    .send()
                    .await;
            }
            uploaded
        }
    }
    .await;
    match &result {
        Ok(true) => {
            t.status = "completed".into();
            t.bytes = item.size;
        }
        Ok(false) => {
            t.status = "skipped".into();
            t.error = Some("Destination already exists.".into());
        }
        Err(e) => {
            t.status = "failed".into();
            t.error = Some(e.clone());
        }
    }
    progress(&t);
    result
}
#[tauri::command]
pub async fn execute_remote_copy(
    app: tauri::AppHandle,
    state: State<'_, RemoteCopyState>,
    storage: State<'_, StorageState>,
    plan_id: String,
) -> Result<Outcome, String> {
    let plan = state
        .0
        .lock()
        .map_err(|_| "Copy state unavailable")?
        .remove(&plan_id)
        .ok_or("Copy plan expired. Select the files again.")?;
    if plan.created.elapsed() > Duration::from_secs(900) {
        return Err("Copy plan expired. Select the files again.".into());
    }
    let src = client(&storage, &plan.source.connection_id)?;
    let dst = client(&storage, &plan.destination.connection_id)?;
    let mut result = Outcome {
        copied: 0,
        skipped: 0,
        failed: vec![],
    };
    for item in &plan.items {
        match copy_item(&src, &dst, &plan.source, &plan.destination, item, &|t| {
            let _ = app.emit("transfer", t);
            let _ = app.emit(
                "copy-transfer",
                serde_json::json!({"planId":plan_id,"transfer":t}),
            );
        })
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
    fn loc(bucket: &str, prefix: &str) -> Location {
        Location {
            connection_id: "test".into(),
            bucket: bucket.into(),
            prefix: prefix.into(),
        }
    }
    #[test]
    fn prevents_self_copy_and_preserves_keys() {
        let source = loc("a", "media/");
        let folder = Selection {
            key: "media/東京 +%/".into(),
            is_folder: true,
        };
        assert!(validate(&source, &loc("a", "media/"), &[folder], true).is_err());
        let folder = Selection {
            key: "media/東京 +%/".into(),
            is_folder: true,
        };
        assert!(validate(&source, &loc("a", "media/東京 +%/child/"), &[folder], true).is_err());
        assert_eq!(
            target_key(&source, &loc("b", "archive/"), "media/東京 +%/clip.mp4").unwrap(),
            "archive/東京 +%/clip.mp4"
        );
        assert!(target_key(&source, &loc("b", ""), "outside/file").is_err());
    }
    #[test]
    #[ignore = "Requires disposable Moto server"]
    fn bucket_copy_integration() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            use aws_sdk_s3::config::{
                BehaviorVersion, Credentials, Region, RequestChecksumCalculation,
            };
            let make = || {
                Client::from_conf(
                    aws_sdk_s3::Config::builder()
                        .behavior_version(BehaviorVersion::latest())
                        .endpoint_url("http://127.0.0.1:5199")
                        .region(Region::new("us-east-1"))
                        .credentials_provider(Credentials::new("test", "test", None, None, "test"))
                        .force_path_style(true)
                        .request_checksum_calculation(RequestChecksumCalculation::WhenRequired)
                        .build(),
                )
            };
            let src = make();
            let dst = make();
            let paginated = collect(
                &src,
                &loc("s3dock-pagination", ""),
                &loc("s3dock-qa", "archive/"),
                &[Selection {
                    key: "nested/".into(),
                    is_folder: true,
                }],
                false,
            )
            .await
            .unwrap();
            assert_eq!(paginated.len(), 505);
            assert!(paginated
                .iter()
                .any(|i| i.target == "archive/nested/object-0504.txt"));
            let prefix = format!("copy-{}/", Uuid::new_v4());
            let source = loc("s3dock-qa", &prefix);
            let destination = loc("s3dock-pagination", &prefix);
            for (name, bytes) in [
                ("folder/", vec![]),
                ("folder/東京 +%.mp4", vec![17; 9 * 1024 * 1024]),
                ("folder/data.json", b"small".to_vec()),
            ] {
                src.put_object()
                    .bucket(&source.bucket)
                    .key(format!("{prefix}{name}"))
                    .content_type("application/test")
                    .metadata("test", "preserved")
                    .body(ByteStream::from(bytes))
                    .send()
                    .await
                    .unwrap();
            }
            let selections = vec![Selection {
                key: format!("{prefix}folder/"),
                is_folder: true,
            }];
            let items = collect(&src, &source, &destination, &selections, false)
                .await
                .unwrap();
            assert_eq!(items.len(), 3);
            let events = Mutex::new(Vec::new());
            for item in &items {
                assert!(
                    copy_item(&src, &dst, &source, &destination, item, &|t| events
                        .lock()
                        .unwrap()
                        .push(t.bytes))
                    .await
                    .unwrap()
                );
            }
            assert!(events.lock().unwrap().iter().any(|b| *b == 8 * 1024 * 1024));
            for item in &items {
                let a = src
                    .get_object()
                    .bucket(&source.bucket)
                    .key(&item.key)
                    .send()
                    .await
                    .unwrap()
                    .body
                    .collect()
                    .await
                    .unwrap()
                    .into_bytes();
                let b = dst
                    .get_object()
                    .bucket(&destination.bucket)
                    .key(&item.target)
                    .send()
                    .await
                    .unwrap();
                assert_eq!(b.content_type(), Some("application/test"));
                assert_eq!(
                    b.metadata().unwrap().get("test").map(String::as_str),
                    Some("preserved")
                );
                assert_eq!(a, b.body.collect().await.unwrap().into_bytes());
                assert!(!copy_item(&src, &dst, &source, &destination, item, &|_| {})
                    .await
                    .unwrap());
            }
            let changed = &items.iter().find(|i| i.key.ends_with("data.json")).unwrap();
            dst.delete_object()
                .bucket(&destination.bucket)
                .key(&changed.target)
                .send()
                .await
                .unwrap();
            src.put_object()
                .bucket(&source.bucket)
                .key(&changed.key)
                .body(ByteStream::from_static(b"changed"))
                .send()
                .await
                .unwrap();
            assert!(
                copy_item(&src, &dst, &source, &destination, changed, &|_| {})
                    .await
                    .is_err()
            );
            for item in items {
                src.delete_object()
                    .bucket(&source.bucket)
                    .key(&item.key)
                    .send()
                    .await
                    .unwrap();
                dst.delete_object()
                    .bucket(&destination.bucket)
                    .key(&item.target)
                    .send()
                    .await
                    .unwrap();
            }
        });
    }
}
