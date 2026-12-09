use crate::storage::{client, StorageState};
use aws_sdk_s3::Client;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeSet, HashMap},
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::State;
use uuid::Uuid;
const MAX_OBJECTS: usize = 10_000;
const EXPIRY: Duration = Duration::from_secs(300);
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSelection {
    key: String,
    is_folder: bool,
}
struct Plan {
    connection_id: String,
    bucket: String,
    keys: Vec<String>,
    created: Instant,
}
#[derive(Default)]
pub struct DeletionState(Mutex<HashMap<String, Plan>>);
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteReview {
    id: String,
    object_count: usize,
    file_count: usize,
    folder_count: usize,
}
#[derive(Serialize)]
pub struct DeleteOutcome {
    deleted: usize,
    failed: Vec<String>,
}
fn validate_selection(selected: &[DeleteSelection]) -> Result<(), String> {
    if selected.is_empty() || selected.len() > 100 {
        return Err("Select between 1 and 100 files or folders.".into());
    }
    if selected.iter().any(|s| {
        s.key.is_empty()
            || (s.is_folder && (!s.key.ends_with('/') || s.key == "/"))
            || (!s.is_folder && s.key.ends_with('/'))
    }) {
        return Err(
            "Select a file or folder inside the bucket. Bucket-root deletion is not supported."
                .into(),
        );
    }
    Ok(())
}
async fn collect_keys(
    c: &Client,
    bucket: &str,
    selected: &[DeleteSelection],
) -> Result<Vec<String>, String> {
    validate_selection(selected)?;
    let mut keys = BTreeSet::new();
    for item in selected {
        if !item.is_folder {
            keys.insert(item.key.clone());
            continue;
        }
        let mut token = None;
        loop {
            let page = c
                .list_objects_v2()
                .bucket(bucket)
                .prefix(&item.key)
                .set_continuation_token(token.clone())
                .send()
                .await
                .map_err(|e| format!("Could not inspect folder {}: {e}", item.key))?;
            for object in page.contents() {
                if let Some(key) = object.key() {
                    if !key.starts_with(&item.key) {
                        return Err("Provider returned a file outside the selected folder.".into());
                    }
                    keys.insert(key.to_owned());
                    if keys.len() > MAX_OBJECTS {
                        return Err("This selection contains more than 10,000 objects. Delete smaller groups of folders.".into());
                    }
                }
            }
            if !page.is_truncated().unwrap_or(false) {
                break;
            }
            let next = page
                .next_continuation_token()
                .filter(|s| !s.is_empty())
                .ok_or("Provider did not return a folder continuation token.")?
                .to_owned();
            if token.as_ref() == Some(&next) {
                return Err("Provider repeated a folder continuation token.".into());
            }
            token = Some(next);
        }
    }
    if keys.len() > MAX_OBJECTS {
        return Err("Select at most 10,000 objects.".into());
    }
    Ok(keys.into_iter().collect())
}
#[tauri::command]
pub async fn prepare_delete(
    state: State<'_, DeletionState>,
    storage: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    selected: Vec<DeleteSelection>,
) -> Result<DeleteReview, String> {
    let c = client(&storage, &connection_id)?;
    let keys = collect_keys(&c, &bucket, &selected).await?;
    let review = DeleteReview {
        id: Uuid::new_v4().to_string(),
        object_count: keys.len(),
        file_count: keys.iter().filter(|k| !k.ends_with('/')).count(),
        folder_count: selected.iter().filter(|s| s.is_folder).count(),
    };
    let mut plans = state.0.lock().map_err(|_| "Delete state unavailable")?;
    plans.retain(|_, p| p.created.elapsed() < EXPIRY);
    if plans.len() >= 32 {
        return Err(
            "Too many pending delete reviews. Close a review or try again in five minutes.".into(),
        );
    }
    plans.insert(
        review.id.clone(),
        Plan {
            connection_id,
            bucket,
            keys,
            created: Instant::now(),
        },
    );
    Ok(review)
}
#[tauri::command]
pub fn discard_delete(state: State<'_, DeletionState>, plan_id: String) {
    if let Ok(mut plans) = state.0.lock() {
        plans.remove(&plan_id);
    }
}
async fn execute_plan(c: &Client, plan: Plan) -> Result<DeleteOutcome, String> {
    if plan.created.elapsed() >= EXPIRY {
        return Err("Delete review expired. Review the selection again.".into());
    }
    let mut result = DeleteOutcome {
        deleted: 0,
        failed: vec![],
    };
    // Delete only the reviewed snapshot. Do not enumerate again while deleting.
    for key in plan.keys {
        match c
            .delete_object()
            .bucket(&plan.bucket)
            .key(&key)
            .send()
            .await
        {
            Ok(_) => result.deleted += 1,
            Err(e) => result.failed.push(format!("{key}: {e}")),
        }
    }
    Ok(result)
}
#[tauri::command]
pub async fn execute_delete(
    state: State<'_, DeletionState>,
    storage: State<'_, StorageState>,
    plan_id: String,
) -> Result<DeleteOutcome, String> {
    let plan = state
        .0
        .lock()
        .map_err(|_| "Delete state unavailable")?
        .remove(&plan_id)
        .ok_or("Delete review expired. Review the selection again.")?;
    let c = client(&storage, &plan.connection_id)?;
    execute_plan(&c, plan).await
}
#[cfg(test)]
mod tests {
    use super::*;
    fn selected(key: &str, folder: bool) -> DeleteSelection {
        DeleteSelection {
            key: key.into(),
            is_folder: folder,
        }
    }
    #[test]
    fn validates_folder_boundaries() {
        for selection in [
            vec![],
            vec![selected("", true)],
            vec![selected("photos", true)],
            vec![selected("/", true)],
            vec![selected("photos/", false)],
        ] {
            assert!(validate_selection(&selection).is_err());
        }
        assert!(
            validate_selection(&[selected("photos/", true), selected(".DS_Store", false)]).is_ok()
        );
    }
    #[test]
    #[ignore = "Requires disposable local Moto server"]
    fn recursive_delete_integration() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            use aws_sdk_s3::config::{
                BehaviorVersion, Credentials, Region, RequestChecksumCalculation,
            };
            let c = Client::from_conf(
                aws_sdk_s3::Config::builder()
                    .behavior_version(BehaviorVersion::latest())
                    .endpoint_url("http://127.0.0.1:5199")
                    .region(Region::new("us-east-1"))
                    .credentials_provider(Credentials::new("test", "test", None, None, "test"))
                    .force_path_style(true)
                    .request_checksum_calculation(RequestChecksumCalculation::WhenRequired)
                    .build(),
            );
            let bucket = "s3dock-qa";
            let base = format!("delete-{}/", Uuid::new_v4());
            let prefix = format!("{base}photos/");
            for suffix in [
                "photos/",
                "photos/empty/",
                "photos/nested/東京 +%.txt",
                "photos-keep/file.txt",
            ] {
                c.put_object()
                    .bucket(bucket)
                    .key(format!("{base}{suffix}"))
                    .body(aws_sdk_s3::primitives::ByteStream::from_static(b"test"))
                    .send()
                    .await
                    .unwrap();
            }
            // More than a full ListObjectsV2 page; overlapping selections are deduplicated.
            for n in 0..1001 {
                c.put_object()
                    .bucket(bucket)
                    .key(format!("{prefix}{n}.txt"))
                    .body(aws_sdk_s3::primitives::ByteStream::from_static(b"test"))
                    .send()
                    .await
                    .unwrap();
            }
            let keys = collect_keys(
                &c,
                bucket,
                &[
                    selected(&prefix, true),
                    selected(&format!("{prefix}nested/"), true),
                ],
            )
            .await
            .unwrap();
            assert_eq!(keys.len(), 1004);
            assert!(!keys.iter().any(|k| k.contains("photos-keep")));
            let later = format!("{prefix}arrived-after-review.txt");
            c.put_object()
                .bucket(bucket)
                .key(&later)
                .body(aws_sdk_s3::primitives::ByteStream::from_static(b"keep"))
                .send()
                .await
                .unwrap();
            let result = execute_plan(
                &c,
                Plan {
                    connection_id: "test".into(),
                    bucket: bucket.into(),
                    keys,
                    created: Instant::now(),
                },
            )
            .await
            .unwrap();
            assert_eq!(result.deleted, 1004);
            assert!(result.failed.is_empty());
            let remaining = c
                .list_objects_v2()
                .bucket(bucket)
                .prefix(&base)
                .send()
                .await
                .unwrap();
            assert_eq!(remaining.contents().len(), 2);
            assert!(remaining
                .contents()
                .iter()
                .any(|o| o.key() == Some(later.as_str())));
            for object in remaining.contents() {
                c.delete_object()
                    .bucket(bucket)
                    .key(object.key().unwrap())
                    .send()
                    .await
                    .unwrap();
            }
            let expired = Plan {
                connection_id: "test".into(),
                bucket: bucket.into(),
                keys: vec![],
                created: Instant::now() - EXPIRY,
            };
            assert!(execute_plan(&c, expired).await.is_err());
        });
    }
}
