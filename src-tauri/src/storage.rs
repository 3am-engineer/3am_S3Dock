use aws_sdk_s3::{
    config::{
        BehaviorVersion, Credentials, Region, RequestChecksumCalculation,
        ResponseChecksumValidation,
    },
    presigning::PresigningConfig,
    primitives::ByteStream,
    types::{CompletedMultipartUpload, CompletedPart},
    Client,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::Mutex, time::Duration};
use tauri::{Emitter, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use uuid::Uuid;

#[derive(Default)]
pub struct StorageState {
    pub(crate) clients: Mutex<HashMap<String, Client>>,
    pub(crate) configs: Mutex<HashMap<String, ConnectionConfig>>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionConfig {
    pub(crate) endpoint: String,
    pub(crate) region: String,
    pub(crate) access_key: String,
    pub(crate) secret_key: String,
    pub(crate) session_token: Option<String>,
    pub(crate) path_style: bool,
    pub(crate) allow_insecure: bool,
    pub(crate) bucket: Option<String>,
    pub(crate) expires_at: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionResult {
    id: String,
    buckets: Vec<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ObjectEntry {
    key: String,
    name: String,
    size: i64,
    modified: String,
    storage_class: String,
    is_folder: bool,
    etag: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ObjectPage {
    objects: Vec<ObjectEntry>,
    next_token: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ObjectDetails {
    size: i64,
    content_type: String,
    etag: String,
    modified: String,
    storage_class: String,
    version_id: Option<String>,
    metadata: HashMap<String, String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    id: String,
    modified: String,
    size: i64,
    latest: bool,
    deleted: bool,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Transfer {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) key: String,
    pub(crate) direction: String,
    pub(crate) bytes: u64,
    pub(crate) total: u64,
    pub(crate) status: String,
    pub(crate) error: Option<String>,
}
pub(crate) fn client(state: &StorageState, id: &str) -> Result<Client, String> {
    state
        .clients
        .lock()
        .map_err(|_| "Connection state unavailable")?
        .get(id)
        .cloned()
        .ok_or_else(|| "Connection closed. Reconnect to continue.".into())
}
fn failure(context: &str, e: impl std::fmt::Display) -> String {
    format!("{context}: {e}")
}
fn validate_endpoint(endpoint: &str, allow_insecure: bool) -> Result<(), String> {
    let u = url::Url::parse(endpoint).map_err(|_| "Enter a valid endpoint URL.")?;
    if !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
        || u.host_str().is_none()
    {
        return Err(
            "Endpoint must not contain credentials, query parameters, or fragments.".into(),
        );
    }
    if u.scheme() != "https" && !(u.scheme() == "http" && allow_insecure) {
        return Err("Use HTTPS, or explicitly allow HTTP for a trusted local endpoint.".into());
    }
    Ok(())
}
#[tauri::command]
pub async fn connect(
    state: State<'_, StorageState>,
    config: ConnectionConfig,
) -> Result<ConnectionResult, String> {
    connect_inner(&state, config).await
}
async fn connect_inner(
    state: &StorageState,
    config: ConnectionConfig,
) -> Result<ConnectionResult, String> {
    connect_with_buckets(state, config, None).await
}
#[tauri::command]
pub async fn connect_workspace_entry(
    state: State<'_, StorageState>,
    config: ConnectionConfig,
    buckets: Vec<String>,
) -> Result<ConnectionResult, String> {
    if buckets.is_empty()
        || buckets.len() > 50
        || buckets.iter().any(|b| {
            b.is_empty()
                || b.len() > 255
                || b.chars()
                    .any(|c| c.is_whitespace() || c.is_control() || c == '/' || c == '\\')
        })
    {
        return Err("Specify between 1 and 50 valid bucket names.".into());
    }
    connect_with_buckets(&state, config, Some(buckets)).await
}
async fn connect_with_buckets(
    state: &StorageState,
    config: ConnectionConfig,
    requested: Option<Vec<String>>,
) -> Result<ConnectionResult, String> {
    let export_config = config.clone();
    validate_endpoint(&config.endpoint, config.allow_insecure)?;
    if config.access_key.trim().is_empty()
        || config.secret_key.is_empty()
        || config.region.trim().is_empty()
    {
        return Err("Access key, secret key, and region are required.".into());
    }
    let conf = aws_sdk_s3::Config::builder()
        .behavior_version(BehaviorVersion::latest())
        .region(Region::new(config.region))
        .endpoint_url(config.endpoint)
        .credentials_provider(Credentials::new(
            config.access_key,
            config.secret_key,
            config.session_token.filter(|t| !t.is_empty()),
            None,
            "3am_S3Dock session",
        ))
        .force_path_style(config.path_style)
        .request_checksum_calculation(RequestChecksumCalculation::WhenRequired)
        .response_checksum_validation(ResponseChecksumValidation::WhenRequired)
        .timeout_config(
            aws_sdk_s3::config::timeout::TimeoutConfig::builder()
                .connect_timeout(Duration::from_secs(15))
                .operation_timeout(Duration::from_secs(300))
                .build(),
        )
        .build();
    let c = Client::from_conf(conf);
    let selected = requested.or_else(|| {
        config
            .bucket
            .filter(|b| !b.trim().is_empty())
            .map(|b| vec![b])
    });
    let buckets = if let Some(buckets) = selected {
        for b in &buckets {
            c.list_objects_v2()
                .bucket(b)
                .max_keys(1)
                .send()
                .await
                .map_err(|_| {
                    "Could not access a configured bucket. Check its name, region, and credentials."
                })?;
        }
        buckets
    } else {
        let mut names = Vec::new();
        let mut token = None;
        loop {
            let r=c.list_buckets().set_continuation_token(token).send().await.map_err(|e|failure("Could not list buckets (try specifying a bucket for restricted credentials)",e.into_service_error()))?;
            names.extend(
                r.buckets()
                    .iter()
                    .filter_map(|b| b.name().map(String::from)),
            );
            token = r.continuation_token().map(String::from);
            if token.is_none() {
                break;
            }
        }
        names
    };
    let id = Uuid::new_v4().to_string();
    state
        .clients
        .lock()
        .map_err(|_| "Connection state unavailable")?
        .insert(id.clone(), c);
    state
        .configs
        .lock()
        .map_err(|_| "Connection state unavailable")?
        .insert(id.clone(), export_config);
    Ok(ConnectionResult { id, buckets })
}
#[tauri::command]
pub fn disconnect(state: State<'_, StorageState>, connection_id: String) -> Result<(), String> {
    disconnect_inner(&state, connection_id)
}
fn disconnect_inner(state: &StorageState, connection_id: String) -> Result<(), String> {
    state
        .configs
        .lock()
        .map_err(|_| "Connection state unavailable")?
        .remove(&connection_id);
    state
        .clients
        .lock()
        .map_err(|_| "Connection state unavailable")?
        .remove(&connection_id);
    Ok(())
}
#[tauri::command]
pub async fn list_objects(
    state: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    prefix: String,
    token: Option<String>,
) -> Result<ObjectPage, String> {
    list_objects_inner(&state, connection_id, bucket, prefix, token).await
}
async fn list_objects_inner(
    state: &StorageState,
    connection_id: String,
    bucket: String,
    prefix: String,
    token: Option<String>,
) -> Result<ObjectPage, String> {
    let r = client(&state, &connection_id)?
        .list_objects_v2()
        .bucket(bucket)
        .prefix(&prefix)
        .delimiter("/")
        .max_keys(500)
        .set_continuation_token(token)
        .send()
        .await
        .map_err(|e| failure("Could not list objects", e.into_service_error()))?;
    let mut objects: Vec<ObjectEntry> = r
        .common_prefixes()
        .iter()
        .filter_map(|p| p.prefix())
        .map(|key| ObjectEntry {
            key: key.into(),
            name: key
                .strip_prefix(&prefix)
                .unwrap_or(key)
                .trim_end_matches('/')
                .into(),
            size: 0,
            modified: String::new(),
            storage_class: String::new(),
            is_folder: true,
            etag: String::new(),
        })
        .collect();
    objects.extend(
        r.contents()
            .iter()
            .filter(|o| o.key() != Some(prefix.as_str()))
            .map(|o| {
                let key = o.key().unwrap_or_default();
                ObjectEntry {
                    key: key.into(),
                    name: key.strip_prefix(&prefix).unwrap_or(key).into(),
                    size: o.size().unwrap_or(0),
                    modified: o.last_modified().map(|d| d.to_string()).unwrap_or_default(),
                    storage_class: o
                        .storage_class()
                        .map(|s| s.as_str())
                        .unwrap_or("STANDARD")
                        .into(),
                    is_folder: false,
                    etag: o.e_tag().unwrap_or_default().into(),
                }
            }),
    );
    Ok(ObjectPage {
        objects,
        next_token: r.next_continuation_token().map(String::from),
    })
}
#[tauri::command]
pub async fn object_details(
    state: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    key: String,
) -> Result<ObjectDetails, String> {
    object_details_inner(&state, connection_id, bucket, key).await
}
async fn object_details_inner(
    state: &StorageState,
    connection_id: String,
    bucket: String,
    key: String,
) -> Result<ObjectDetails, String> {
    let r = client(&state, &connection_id)?
        .head_object()
        .bucket(bucket)
        .key(key)
        .send()
        .await
        .map_err(|e| failure("Could not load metadata", e.into_service_error()))?;
    Ok(ObjectDetails {
        size: r.content_length().unwrap_or(0),
        content_type: r
            .content_type()
            .unwrap_or("application/octet-stream")
            .into(),
        etag: r.e_tag().unwrap_or_default().into(),
        modified: r.last_modified().map(|d| d.to_string()).unwrap_or_default(),
        storage_class: r
            .storage_class()
            .map(|s| s.as_str())
            .unwrap_or("STANDARD")
            .into(),
        version_id: r.version_id().map(String::from),
        metadata: r.metadata().cloned().unwrap_or_default(),
    })
}
#[tauri::command]
pub async fn object_versions(
    state: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    key: String,
) -> Result<Vec<Version>, String> {
    object_versions_inner(&state, connection_id, bucket, key).await
}
async fn object_versions_inner(
    state: &StorageState,
    connection_id: String,
    bucket: String,
    key: String,
) -> Result<Vec<Version>, String> {
    let c = client(&state, &connection_id)?;
    let mut out = Vec::new();
    let mut km = None;
    let mut vm = None;
    loop {
        let r = c
            .list_object_versions()
            .bucket(&bucket)
            .prefix(&key)
            .set_key_marker(km)
            .set_version_id_marker(vm)
            .send()
            .await
            .map_err(|e| {
                failure(
                    "Versions unavailable for this provider or access policy",
                    e.into_service_error(),
                )
            })?;
        out.extend(
            r.versions()
                .iter()
                .filter(|v| v.key() == Some(key.as_str()))
                .map(|v| Version {
                    id: v.version_id().unwrap_or("null").into(),
                    modified: v.last_modified().map(|d| d.to_string()).unwrap_or_default(),
                    size: v.size().unwrap_or(0),
                    latest: v.is_latest().unwrap_or(false),
                    deleted: false,
                }),
        );
        out.extend(
            r.delete_markers()
                .iter()
                .filter(|v| v.key() == Some(key.as_str()))
                .map(|v| Version {
                    id: v.version_id().unwrap_or("null").into(),
                    modified: v.last_modified().map(|d| d.to_string()).unwrap_or_default(),
                    size: 0,
                    latest: v.is_latest().unwrap_or(false),
                    deleted: true,
                }),
        );
        if !r.is_truncated().unwrap_or(false) {
            break;
        }
        km = r.next_key_marker().map(String::from);
        vm = r.next_version_id_marker().map(String::from);
        if km.is_none() {
            break;
        }
    }
    Ok(out)
}
#[tauri::command]
pub async fn preview_object(
    state: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    key: String,
) -> Result<String, String> {
    preview_object_inner(&state, connection_id, bucket, key).await
}
async fn preview_object_inner(
    state: &StorageState,
    connection_id: String,
    bucket: String,
    key: String,
) -> Result<String, String> {
    let c = client(&state, &connection_id)?;
    let head = c
        .head_object()
        .bucket(&bucket)
        .key(&key)
        .send()
        .await
        .map_err(|e| failure("Preview unavailable", e.into_service_error()))?;
    let mime = head
        .content_type()
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("");
    if !["image/png", "image/jpeg", "image/webp", "image/gif"].contains(&mime) {
        return Err("Preview supports PNG, JPEG, WebP, and GIF images.".into());
    }
    if head.content_length().unwrap_or(i64::MAX) > 8 * 1024 * 1024 {
        return Err("Preview is limited to images up to 8 MB. Download to view this file.".into());
    }
    // Bound the response even if the object changes between HEAD and GET.
    let r = c
        .get_object()
        .bucket(bucket)
        .key(key)
        .range("bytes=0-8388607")
        .send()
        .await
        .map_err(|e| failure("Preview unavailable", e.into_service_error()))?;
    let data = r
        .body
        .collect()
        .await
        .map_err(|e| failure("Could not read preview", e))?
        .into_bytes();
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(data)))
}
#[tauri::command]
pub async fn presign_object(
    state: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    key: String,
    expires: u64,
) -> Result<String, String> {
    presign_object_inner(&state, connection_id, bucket, key, expires).await
}
async fn presign_object_inner(
    state: &StorageState,
    connection_id: String,
    bucket: String,
    key: String,
    expires: u64,
) -> Result<String, String> {
    if !(60..=604800).contains(&expires) {
        return Err("Expiry must be between 1 minute and 7 days.".into());
    }
    let p =
        PresigningConfig::expires_in(Duration::from_secs(expires)).map_err(|e| e.to_string())?;
    let r = client(&state, &connection_id)?
        .get_object()
        .bucket(bucket)
        .key(key)
        .presigned(p)
        .await
        .map_err(|e| failure("Could not generate link", e))?;
    Ok(r.uri().into())
}
#[tauri::command]
pub async fn create_folder(
    state: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    prefix: String,
    name: String,
) -> Result<(), String> {
    create_folder_inner(&state, connection_id, bucket, prefix, name).await
}
async fn create_folder_inner(
    state: &StorageState,
    connection_id: String,
    bucket: String,
    prefix: String,
    name: String,
) -> Result<(), String> {
    if name.trim().is_empty()
        || name.contains('/')
        || name == "."
        || name == ".."
        || name.chars().any(char::is_control)
    {
        return Err("Use a folder name without slashes or control characters.".into());
    }
    client(&state, &connection_id)?
        .put_object()
        .bucket(bucket)
        .key(format!("{prefix}{}/", name.trim()))
        .body(ByteStream::from_static(b""))
        .send()
        .await
        .map_err(|e| failure("Could not create folder", e.into_service_error()))?;
    Ok(())
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteResult {
    deleted: Vec<String>,
    failed: Vec<String>,
}
#[tauri::command]
pub async fn delete_objects(
    state: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    keys: Vec<String>,
) -> Result<DeleteResult, String> {
    delete_objects_inner(&state, connection_id, bucket, keys).await
}
async fn delete_objects_inner(
    state: &StorageState,
    connection_id: String,
    bucket: String,
    keys: Vec<String>,
) -> Result<DeleteResult, String> {
    if keys.is_empty() || keys.len() > 100 {
        return Err("Select between 1 and 100 files.".into());
    }
    if keys.iter().any(|k| k.ends_with('/')) {
        return Err("Folder deletion is not supported. Select individual files.".into());
    }
    let c = client(&state, &connection_id)?;
    let mut result = DeleteResult {
        deleted: vec![],
        failed: vec![],
    };
    for key in keys {
        match c.delete_object().bucket(&bucket).key(&key).send().await {
            Ok(_) => result.deleted.push(key),
            Err(e) => result.failed.push(failure(&key, e.into_service_error())),
        }
    }
    Ok(result)
}
fn emit(app: &tauri::AppHandle, t: &Transfer) {
    let _ = app.emit("transfer", t);
}

async fn upload_one(
    c: &Client,
    bucket: &str,
    key: &str,
    path: &std::path::Path,
    progress: &(dyn Fn(&Transfer) + Sync),
    t: &mut Transfer,
) -> Result<(), String> {
    let content_type = mime_guess::from_path(path)
        .first_or_octet_stream()
        .to_string();
    const PART: usize = 8 * 1024 * 1024;
    if t.total <= PART as u64 {
        let body = ByteStream::from_path(path)
            .await
            .map_err(|e| failure("Could not open file", e))?;
        c.put_object()
            .bucket(bucket)
            .key(key)
            .content_type(content_type)
            .body(body)
            .send()
            .await
            .map_err(|e| failure("Upload failed", e.into_service_error()))?;
        t.bytes = t.total;
        return Ok(());
    }
    let created = c
        .create_multipart_upload()
        .bucket(bucket)
        .key(key)
        .content_type(content_type)
        .send()
        .await
        .map_err(|e| failure("Could not start multipart upload", e.into_service_error()))?;
    let upload_id = created
        .upload_id()
        .ok_or("Provider did not return an upload ID")?;
    let result = async {
        let mut file = tokio::fs::File::open(path)
            .await
            .map_err(|e| e.to_string())?;
        let mut completed = Vec::new();
        let mut n = 1;
        // Increase part size for very large files to stay below the 10,000-part S3 limit.
        let part_size = (PART as u64).max(t.total.div_ceil(9999)) as usize;
        if part_size > 256 * 1024 * 1024 {
            return Err("Files above 2.5 TB are not supported by this version.".to_string());
        }
        loop {
            let mut data = vec![0u8; part_size];
            let mut len = 0;
            while len < part_size {
                let count = file
                    .read(&mut data[len..])
                    .await
                    .map_err(|e| e.to_string())?;
                if count == 0 {
                    break;
                }
                len += count;
            }
            if len == 0 {
                break;
            }
            data.truncate(len);
            let r = c
                .upload_part()
                .bucket(bucket)
                .key(key)
                .upload_id(upload_id)
                .part_number(n)
                .body(ByteStream::from(data))
                .send()
                .await
                .map_err(|e| failure("Part upload failed", e.into_service_error()))?;
            completed.push(
                CompletedPart::builder()
                    .part_number(n)
                    .set_e_tag(r.e_tag().map(String::from))
                    .build(),
            );
            t.bytes += len as u64;
            progress(t);
            n += 1;
        }
        c.complete_multipart_upload()
            .bucket(bucket)
            .key(key)
            .upload_id(upload_id)
            .multipart_upload(
                CompletedMultipartUpload::builder()
                    .set_parts(Some(completed))
                    .build(),
            )
            .send()
            .await
            .map_err(|e| failure("Could not complete upload", e.into_service_error()))?;
        Ok(())
    }
    .await;
    if result.is_err() {
        let _ = c
            .abort_multipart_upload()
            .bucket(bucket)
            .key(key)
            .upload_id(upload_id)
            .send()
            .await;
    }
    result
}
#[tauri::command]
pub async fn upload_files(
    app: tauri::AppHandle,
    state: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    prefix: String,
) -> Result<usize, String> {
    let c = client(&state, &connection_id)?;
    let Some(files) = rfd::AsyncFileDialog::new()
        .set_title("Upload to object storage")
        .pick_files()
        .await
    else {
        return Ok(0);
    };
    let mut count = 0;
    for handle in files {
        let path = handle.path();
        let name = path
            .file_name()
            .ok_or("Invalid filename")?
            .to_string_lossy()
            .to_string();
        let key = format!("{prefix}{name}");
        let total = tokio::fs::metadata(path)
            .await
            .map_err(|e| e.to_string())?
            .len();
        // Explicit overwrite consent is required for existing keys.
        match c.head_object().bucket(&bucket).key(&key).send().await {
            Ok(_) => {
                let overwrite = rfd::AsyncMessageDialog::new()
                    .set_title("Replace existing object?")
                    .set_description(format!(
                        "{bucket}/{key} already exists. Replace its contents?"
                    ))
                    .set_buttons(rfd::MessageButtons::YesNo)
                    .show()
                    .await;
                if overwrite != rfd::MessageDialogResult::Yes {
                    continue;
                }
            }
            Err(e) if e.raw_response().map(|r| r.status().as_u16()) == Some(404) => {}
            Err(e) => {
                return Err(failure(
                    "Cannot verify whether the object already exists; upload stopped",
                    e.into_service_error(),
                ))
            }
        }
        let mut t = Transfer {
            id: Uuid::new_v4().to_string(),
            name,
            key: key.clone(),
            direction: "upload".into(),
            bytes: 0,
            total,
            status: "active".into(),
            error: None,
        };
        emit(&app, &t);
        match upload_one(&c, &bucket, &key, path, &|t| emit(&app, t), &mut t).await {
            Ok(()) => {
                t.status = "completed".into();
                t.bytes = total;
                count += 1;
            }
            Err(e) => {
                t.status = "failed".into();
                t.error = Some(e);
            }
        }
        emit(&app, &t);
    }
    Ok(count)
}
pub(crate) async fn upload_local_item(
    progress: &(dyn Fn(&Transfer) + Sync),
    c: &Client,
    bucket: &str,
    key: &str,
    path: &std::path::Path,
    is_folder: bool,
) -> Result<bool, String> {
    match c.head_object().bucket(bucket).key(key).send().await {
        Ok(_) => {
            if is_folder {
                return Ok(false);
            }
            let choice = rfd::AsyncMessageDialog::new()
                .set_title("Replace existing object?")
                .set_description(format!(
                    "{bucket}/{key} already exists. Replace its contents?"
                ))
                .set_buttons(rfd::MessageButtons::YesNo)
                .show()
                .await;
            if choice != rfd::MessageDialogResult::Yes {
                return Ok(false);
            }
        }
        Err(e) if e.raw_response().map(|r| r.status().as_u16()) == Some(404) => {}
        Err(e) => {
            return Err(failure(
                "Cannot check destination; copy stopped for this object",
                e.into_service_error(),
            ))
        }
    }
    let total = if is_folder {
        0
    } else {
        tokio::fs::metadata(path)
            .await
            .map_err(|e| e.to_string())?
            .len()
    };
    let mut t = Transfer {
        id: Uuid::new_v4().to_string(),
        name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into(),
        key: key.into(),
        direction: "upload".into(),
        bytes: 0,
        total,
        status: "active".into(),
        error: None,
    };
    progress(&t);
    let result = if is_folder {
        c.put_object()
            .bucket(bucket)
            .key(key)
            .body(ByteStream::from_static(b""))
            .send()
            .await
            .map(|_| ())
            .map_err(|e| failure("Could not copy folder", e.into_service_error()))
    } else {
        upload_one(c, bucket, key, path, progress, &mut t).await
    };
    match result {
        Ok(()) => {
            t.status = "completed".into();
            t.bytes = total;
            progress(&t);
            Ok(true)
        }
        Err(e) => {
            t.status = "failed".into();
            t.error = Some(e.clone());
            progress(&t);
            Err(e)
        }
    }
}
#[tauri::command]
pub async fn download_object(
    app: tauri::AppHandle,
    state: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    key: String,
) -> Result<bool, String> {
    let c = client(&state, &connection_id)?;
    let name = key
        .rsplit('/')
        .next()
        .filter(|n| !n.is_empty())
        .unwrap_or("download")
        .to_string();
    let Some(destination) = rfd::AsyncFileDialog::new()
        .set_title("Save object")
        .set_file_name(&name)
        .save_file()
        .await
    else {
        return Ok(false);
    };
    download_to_path(&c, &bucket, &key, destination.path(), &|t| emit(&app, t)).await
}

pub(crate) async fn download_to_path(
    c: &Client,
    bucket: &str,
    key: &str,
    destination: &std::path::Path,
    progress: &(dyn Fn(&Transfer) + Sync),
) -> Result<bool, String> {
    download_to_path_mode(c, bucket, key, destination, progress, true).await
}
pub(crate) async fn download_to_path_mode(
    c: &Client,
    bucket: &str,
    key: &str,
    destination: &std::path::Path,
    progress: &(dyn Fn(&Transfer) + Sync),
    replace: bool,
) -> Result<bool, String> {
    let response = c
        .get_object()
        .bucket(bucket)
        .key(key)
        .send()
        .await
        .map_err(|e| failure("Download failed", e.into_service_error()))?;
    let total = response.content_length().unwrap_or(0).max(0) as u64;
    let mut t = Transfer {
        id: Uuid::new_v4().to_string(),
        name: key.rsplit('/').next().unwrap_or("download").to_string(),
        key: key.to_string(),
        direction: "download".into(),
        bytes: 0,
        total,
        status: "active".into(),
        error: None,
    };
    progress(&t);

    let temp = destination.with_file_name(format!(".s3dock-{}.part", t.id));
    let result: Result<(), String> = async {
        let mut file = tokio::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .await
            .map_err(|e| e.to_string())?;
        let mut stream = response.body.into_async_read();
        let mut buffer = vec![0u8; 256 * 1024];
        let mut last = std::time::Instant::now();
        loop {
            let n = stream.read(&mut buffer).await.map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            file.write_all(&buffer[..n])
                .await
                .map_err(|e| e.to_string())?;
            t.bytes += n as u64;
            if last.elapsed() > Duration::from_millis(150) {
                progress(&t);
                last = std::time::Instant::now();
            }
        }
        file.sync_all().await.map_err(|e| e.to_string())?;
        drop(file);
        if replace {
            tokio::fs::rename(&temp, destination)
                .await
                .map_err(|e| e.to_string())?;
        } else {
            // Atomic create: a file appearing during the download is never overwritten.
            tokio::fs::hard_link(&temp, destination)
                .await
                .map_err(|e| e.to_string())?;
            tokio::fs::remove_file(&temp)
                .await
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }
    .await;
    match result {
        Ok(()) => {
            t.status = "completed".into();
            progress(&t);
            Ok(true)
        }
        Err(e) => {
            let _ = tokio::fs::remove_file(temp).await;
            t.status = "failed".into();
            t.error = Some(e.clone());
            progress(&t);
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_unsafe_endpoints() {
        for e in [
            "file:///etc/passwd",
            "http://example.com",
            "https://user:password@example.com",
            "https://example.com?secret=1",
        ] {
            assert!(validate_endpoint(e, false).is_err());
        }
    }
    #[test]
    fn allows_explicit_local_http() {
        assert!(validate_endpoint("http://127.0.0.1:9000", true).is_ok());
        assert!(validate_endpoint("https://storage.example.com", false).is_ok());
    }
    #[test]
    #[ignore = "Requires the disposable Moto server on 127.0.0.1:5199 and tests/seed_s3.py"]
    fn local_s3_integration() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let state = StorageState::default();
            let cfg = ConnectionConfig {
                endpoint: "http://127.0.0.1:5199".into(),
                region: "us-east-1".into(),
                access_key: "s3dock-test".into(),
                secret_key: "local-test-only".into(),
                session_token: None,
                path_style: true,
                allow_insecure: true,
                bucket: None,
                expires_at: None,
            };
            let cfg_json=serde_json::json!({"endpoint":"http://127.0.0.1:5199","region":"us-east-1","accessKey":"s3dock-test","secretKey":"local-test-only","pathStyle":true,"allowInsecure":true});
            let restricted=connect_with_buckets(&state, serde_json::from_value(cfg_json.clone()).unwrap(),Some(vec!["s3dock-qa".into(),"s3dock-pagination".into()])).await.unwrap();
            assert_eq!(restricted.buckets,vec!["s3dock-qa","s3dock-pagination"]);
            disconnect_inner(&state,restricted.id).unwrap();
            assert!(connect_with_buckets(&state, serde_json::from_value(cfg_json).unwrap(),Some(vec!["s3dock-qa".into(),"missing-bucket".into()])).await.is_err());
            assert!(state.clients.lock().unwrap().is_empty());
            let r = connect_inner(&state, cfg).await.unwrap();
            assert!(r.buckets.contains(&"s3dock-qa".to_string()));
            let id = r.id;
            let bucket = "s3dock-qa".to_string();
            let page = list_objects_inner(
                &state,
                id.clone(),
                "s3dock-pagination".into(),
                String::new(),
                None,
            )
            .await
            .unwrap();
            assert_eq!(page.objects.len(), 500);
            assert!(page.next_token.is_some());
            let page2 = list_objects_inner(
                &state,
                id.clone(),
                "s3dock-pagination".into(),
                String::new(),
                page.next_token,
            )
            .await
            .unwrap();
            assert_eq!(page2.objects.len(), 6);
            assert!(page2.next_token.is_none());
            let details =
                object_details_inner(&state, id.clone(), bucket.clone(), "readme.txt".into())
                    .await
                    .unwrap();
            assert_eq!(details.content_type, "text/plain");
            assert_eq!(
                details.metadata.get("purpose").unwrap(),
                "local-integration-test"
            );
            let versions =
                object_versions_inner(&state, id.clone(), bucket.clone(), "readme.txt".into())
                    .await
                    .unwrap();
            assert!(versions.len() >= 2);
            assert_eq!(versions.iter().filter(|v| v.latest).count(), 1);
            let preview = preview_object_inner(
                &state,
                id.clone(),
                bucket.clone(),
                "images/app-icon.png".into(),
            )
            .await
            .unwrap();
            assert!(preview.starts_with("data:image/png;base64,"));
            assert!(
                preview_object_inner(&state, id.clone(), bucket.clone(), "readme.txt".into())
                    .await
                    .is_err()
            );
            let url = presign_object_inner(
                &state,
                id.clone(),
                bucket.clone(),
                "images/東京 launch +%/sample.txt".into(),
                900,
            )
            .await
            .unwrap();
            assert!(url.contains("X-Amz-Expires=900"));
            assert!(url.contains("X-Amz-Signature="));
            let prefix = format!("test-{}/", Uuid::new_v4());
            create_folder_inner(
                &state,
                id.clone(),
                bucket.clone(),
                prefix.clone(),
                "new folder".into(),
            )
            .await
            .unwrap();
            let folders =
                list_objects_inner(&state, id.clone(), bucket.clone(), prefix.clone(), None)
                    .await
                    .unwrap();
            assert!(folders
                .objects
                .iter()
                .any(|o| o.is_folder && o.name == "new folder"));
            let c = client(&state, &id).unwrap();
            for (name, source) in [
                ("small.txt", "s3dock-upload-test.txt"),
                ("multipart.bin", "s3dock-multipart-test.bin"),
            ] {
                let key = format!("{prefix}{name}");
                let source_path = std::env::temp_dir().join(source);
                let path = source_path.as_path();
                let total = tokio::fs::metadata(path).await.unwrap().len();
                let mut t = Transfer {
                    id: Uuid::new_v4().to_string(),
                    name: name.into(),
                    key: key.clone(),
                    direction: "upload".into(),
                    bytes: 0,
                    total,
                    status: "active".into(),
                    error: None,
                };
                upload_one(&c, &bucket, &key, path, &|_| {}, &mut t)
                    .await
                    .unwrap();
                assert_eq!(t.bytes, total);
                let target =
                    std::env::temp_dir().join(format!("s3dock-test-download-{}", Uuid::new_v4()));
                download_to_path(&c, &bucket, &key, &target, &|_| {})
                    .await
                    .unwrap();
                assert_eq!(
                    tokio::fs::read(&target).await.unwrap(),
                    tokio::fs::read(path).await.unwrap()
                );
                tokio::fs::remove_file(target).await.unwrap();
                let removed =
                    delete_objects_inner(&state, id.clone(), bucket.clone(), vec![key.clone()])
                        .await
                        .unwrap();
                assert_eq!(removed.deleted, vec![key]);
                assert!(removed.failed.is_empty());
            }
            let unicode = object_details_inner(
                &state,
                id.clone(),
                bucket.clone(),
                "images/東京 launch +%/sample.txt".into(),
            )
            .await
            .unwrap();
            assert!(unicode.size > 0);
            assert!(delete_objects_inner(
                &state,
                id.clone(),
                bucket.clone(),
                vec!["images/".into()]
            )
            .await
            .is_err());
            disconnect_inner(&state, id.clone()).unwrap();
            assert!(client(&state, &id).is_err());
        });
    }
}
