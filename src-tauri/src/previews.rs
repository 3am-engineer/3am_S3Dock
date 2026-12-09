use crate::{
    local::{local_root, resolve, LocalState},
    storage::{client, StorageState},
};
use aws_sdk_s3::presigning::PresigningConfig;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use tauri::{Manager, State};
use tokio::io::AsyncReadExt;
#[derive(Debug, Serialize)]
pub struct Preview {
    kind: String,
    url: String,
    local: bool,
}
fn kind(name: &str) -> Result<(&'static str, &'static str, u64), String> {
    let ext = name.rsplit('.').next().unwrap_or("").to_lowercase();
    Ok(match ext.as_str() {
        "mp4" | "m4v" => ("video", "video/mp4", 0),
        "webm" => ("video", "video/webm", 0),
        "mov" => ("video", "video/quicktime", 0),
        "mp3" => ("audio", "audio/mpeg", 0),
        "m4a" => ("audio", "audio/mp4", 0),
        "wav" => ("audio", "audio/wav", 0),
        "ogg" => ("audio", "audio/ogg", 0),
        "pdf" => ("pdf", "application/pdf", 32 * 1024 * 1024),
        "png" => ("image", "image/png", 8 * 1024 * 1024),
        "jpg" | "jpeg" => ("image", "image/jpeg", 8 * 1024 * 1024),
        "webp" => ("image", "image/webp", 8 * 1024 * 1024),
        "gif" => ("image", "image/gif", 8 * 1024 * 1024),
        _ => {
            return Err(
                "No inline preview for this file type. Download it to open in another app.".into(),
            )
        }
    })
}
#[tauri::command]
pub async fn remote_preview(
    state: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    key: String,
) -> Result<Preview, String> {
    remote_preview_inner(&state, connection_id, bucket, key).await
}
async fn remote_preview_inner(
    state: &StorageState,
    connection_id: String,
    bucket: String,
    key: String,
) -> Result<Preview, String> {
    let (kind, mime, limit) = kind(&key)?;
    let c = client(&state, &connection_id)?;
    if limit == 0 {
        let request = c
            .get_object()
            .bucket(bucket)
            .key(key)
            .response_content_type(mime)
            .response_content_disposition("inline")
            .presigned(
                PresigningConfig::expires_in(std::time::Duration::from_secs(3600))
                    .map_err(|e| e.to_string())?,
            )
            .await
            .map_err(|e| e.to_string())?;
        return Ok(Preview {
            kind: kind.into(),
            url: request.uri().into(),
            local: false,
        });
    }
    let response = c
        .get_object()
        .bucket(bucket)
        .key(key)
        .range(format!("bytes=0-{limit}"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let mut data = Vec::new();
    response
        .body
        .into_async_read()
        .take(limit + 1)
        .read_to_end(&mut data)
        .await
        .map_err(|e| e.to_string())?;
    if data.len() as u64 > limit {
        return Err(format!(
            "Preview limit is {} MB. Download this file to view it.",
            limit / 1024 / 1024
        ));
    }
    Ok(Preview {
        kind: kind.into(),
        url: format!("data:{mime};base64,{}", STANDARD.encode(data)),
        local: false,
    })
}
#[tauri::command]
pub async fn local_preview(
    app: tauri::AppHandle,
    state: State<'_, LocalState>,
    root_id: String,
    relative: String,
) -> Result<Preview, String> {
    let root = local_root(&state, &root_id)?;
    let path = resolve(&root, &relative)?;
    let (kind, mime, limit) = kind(&relative)?;
    if !path.is_file() {
        return Err("Choose a file to preview.".into());
    }
    if limit == 0 {
        app.asset_protocol_scope()
            .allow_file(&path)
            .map_err(|e| e.to_string())?;
        return Ok(Preview {
            kind: kind.into(),
            url: path.to_string_lossy().into(),
            local: true,
        });
    }
    let mut data = Vec::new();
    tokio::fs::File::open(&path)
        .await
        .map_err(|e| e.to_string())?
        .take(limit + 1)
        .read_to_end(&mut data)
        .await
        .map_err(|e| e.to_string())?;
    if data.len() as u64 > limit {
        return Err(format!("Preview limit is {} MB.", limit / 1024 / 1024));
    }
    Ok(Preview {
        kind: kind.into(),
        url: format!("data:{mime};base64,{}", STANDARD.encode(data)),
        local: false,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn classifies_previews_without_loading_active_documents() {
        assert_eq!(kind("Gameplay.MP4").unwrap().0, "video");
        assert_eq!(kind("guide.pdf").unwrap().2, 32 * 1024 * 1024);
        assert!(kind("unsafe.html").is_err());
        assert!(kind("unsafe.svg").is_err());
    }
    #[test]
    #[ignore = "Requires disposable local Moto server"]
    fn media_and_pdf_preview_integration() {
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
            let state = StorageState::default();
            state
                .clients
                .lock()
                .unwrap()
                .insert("test".into(), c.clone());
            let prefix = format!("preview-{}/", uuid::Uuid::new_v4());
            let key = format!("{prefix}guide.pdf");
            let pdf = include_bytes!("../../tests/fixtures/preview.pdf");
            c.put_object()
                .bucket("s3dock-qa")
                .key(&key)
                .body(aws_sdk_s3::primitives::ByteStream::from_static(pdf))
                .send()
                .await
                .unwrap();
            let result =
                remote_preview_inner(&state, "test".into(), "s3dock-qa".into(), key.clone())
                    .await
                    .unwrap();
            assert_eq!(result.kind, "pdf");
            assert_eq!(
                STANDARD
                    .decode(result.url.split_once(',').unwrap().1)
                    .unwrap(),
                pdf
            );
            let media_key = format!("{prefix}東京 +% clip.MP4");
            let media_bytes = include_bytes!("../../tests/fixtures/preview.mp4");
            c.put_object()
                .bucket("s3dock-qa")
                .key(&media_key)
                .body(aws_sdk_s3::primitives::ByteStream::from_static(media_bytes))
                .send()
                .await
                .unwrap();
            let result = remote_preview_inner(
                &state,
                "test".into(),
                "s3dock-qa".into(),
                media_key.clone(),
            )
            .await
            .unwrap();
            assert_eq!(result.kind, "video");
            assert!(!result.local);
            let url = url::Url::parse(&result.url).unwrap();
            assert!(url
                .query_pairs()
                .any(|(k, v)| k == "response-content-type" && v == "video/mp4"));
            assert!(url
                .query_pairs()
                .any(|(k, v)| k == "response-content-disposition" && v == "inline"));
            assert!(url.path().contains("%2B%25%20clip.MP4"));
            // The signed media URL accepts partial reads, so playback/seek need not download the entire object.
            let response = reqwest::Client::new()
                .get(&result.url)
                .header("Range", "bytes=0-15")
                .send()
                .await
                .unwrap();
            assert_eq!(response.status(), reqwest::StatusCode::PARTIAL_CONTENT);
            assert_eq!(response.bytes().await.unwrap().as_ref(), &media_bytes[..16]);
            // Read at most the preview limit + one byte, even if the object is larger.
            let large_key = format!("{prefix}large.png");
            c.put_object()
                .bucket("s3dock-qa")
                .key(&large_key)
                .body(aws_sdk_s3::primitives::ByteStream::from(vec![
                    0;
                    8 * 1024
                        * 1024
                        + 1
                ]))
                .send()
                .await
                .unwrap();
            assert!(remote_preview_inner(
                &state,
                "test".into(),
                "s3dock-qa".into(),
                large_key.clone()
            )
            .await
            .unwrap_err()
            .contains("Preview limit"));
            for key in [key, large_key, media_key] {
                c.delete_object()
                    .bucket("s3dock-qa")
                    .key(key)
                    .send()
                    .await
                    .unwrap();
            }
        });
    }
}
