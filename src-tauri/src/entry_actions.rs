use crate::{
    downloads::destination,
    local::{local_root, resolve, LocalState},
    local_copy::duplicate_file,
    remote_copy::{list_folder, FolderObject},
    storage::{client, StorageState, Transfer},
};
use aws_sdk_s3::Client;
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde::Deserialize;
use std::{io, path::Path};
use tauri::{Emitter, State};

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Rename,
    Duplicate,
}

fn validate_name(name: &str) -> Result<(), String> {
    if name.trim().is_empty()
        || matches!(name, "." | "..")
        || name.contains(['/', '\\'])
        || name.chars().any(char::is_control)
    {
        return Err("Enter one name without slashes or control characters.".into());
    }
    Ok(())
}

// A separate existence check followed by std::fs::rename could overwrite a concurrent write.
#[cfg(unix)]
fn rename_exclusive(source: &Path, target: &Path) -> io::Result<()> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    Ok(renameat_with(
        CWD,
        source,
        CWD,
        target,
        RenameFlags::NOREPLACE,
    )?)
}

#[cfg(windows)]
fn rename_exclusive(source: &Path, target: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let (from, to) = (wide(source), wide(target));
    // SAFETY: Both buffers are NUL-terminated and live through this synchronous call.
    if unsafe { windows_sys::Win32::Storage::FileSystem::MoveFileW(from.as_ptr(), to.as_ptr()) }
        == 0
    {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

fn change_local(
    root: &Path,
    relative: &str,
    name: &str,
    action: Action,
    progress: &dyn Fn(&Transfer),
) -> Result<(), String> {
    validate_name(name)?;
    if name.starts_with('.') {
        return Err("Choose a visible name. Local names starting with a dot are hidden.".into());
    }
    let source = resolve(root, relative)?;
    if source == root {
        return Err("Select an item inside the chosen folder.".into());
    }
    let base = source.parent().ok_or("Missing parent directory.")?;
    let target = destination(base, name, false)?;
    if target == source {
        return Err("Choose a different name.".into());
    }
    let meta = source.symlink_metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() && !(meta.is_dir() && action == Action::Rename) {
        return Err("Select a file to duplicate or a file or folder to rename.".into());
    }
    if action == Action::Duplicate {
        return duplicate_file(root, base, relative, name, &meta, progress);
    }
    rename_exclusive(&source, &target).map_err(|e| match e.kind() {
        io::ErrorKind::AlreadyExists => "That name is already in use.".into(),
        _ => format!("Could not rename this item: {e}"),
    })
}

#[tauri::command]
pub async fn change_local_entry(
    app: tauri::AppHandle,
    local: State<'_, LocalState>,
    root_id: String,
    relative: String,
    name: String,
    action: Action,
) -> Result<(), String> {
    let root = local_root(&local, &root_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        change_local(&root, &relative, &name, action, &|t| {
            let _ = app.emit("transfer", t);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn sibling_key(key: &str, name: &str) -> Result<String, String> {
    validate_name(name)?;
    if key.is_empty() || key.ends_with('/') {
        return Err("Select a file in the bucket.".into());
    }
    let prefix = key.rfind('/').map_or("", |i| &key[..=i]);
    let target = format!("{prefix}{name}");
    if target == key || target.len() > 1024 {
        return Err("Choose a different name within the 1,024-byte object key limit.".into());
    }
    Ok(target)
}

fn copy_source(bucket: &str, key: &str) -> String {
    const ESCAPE: &percent_encoding::AsciiSet = &NON_ALPHANUMERIC
        .remove(b'/')
        .remove(b'-')
        .remove(b'_')
        .remove(b'.')
        .remove(b'~');
    format!("{bucket}/{}", utf8_percent_encode(key, ESCAPE))
}

async fn copy_verified(
    c: &Client,
    bucket: &str,
    key: &str,
    etag: &str,
    target: &str,
) -> Result<FolderObject, String> {
    if etag.is_empty() || etag == "*" {
        return Err("Refresh the bucket to get a file ETag before continuing.".into());
    }
    let source = c
        .head_object()
        .bucket(bucket)
        .key(key)
        .send()
        .await
        .map_err(|e| {
            format!(
                "Could not read the original file: {}",
                e.into_service_error()
            )
        })?;
    if source.e_tag() != Some(etag) {
        return Err("The file changed. Refresh the bucket and select it again.".into());
    }
    let size = source
        .content_length()
        .ok_or("Could not verify the source size.")?;
    if size > 5 * 1024 * 1024 * 1024 {
        return Err("S3 rename and duplicate support files up to 5 GiB.".into());
    }
    match c.head_object().bucket(bucket).key(target).send().await {
        Ok(_) => return Err("That name is already in use.".into()),
        Err(e) if e.raw_response().map(|r| r.status().as_u16()) == Some(404) => {}
        Err(e) => {
            return Err(format!(
                "Cannot check the new name: {}",
                e.into_service_error()
            ))
        }
    }
    let copied = c
        .copy_object()
        .bucket(bucket)
        .key(target)
        .copy_source(copy_source(bucket, key))
        .copy_source_if_match(etag)
        .if_none_match("*")
        .set_storage_class(source.storage_class().cloned())
        .send()
        .await
        .map_err(|e| format!("Could not copy to the new name: {}", e.into_service_error()))?;
    // A copy and delete are separate operations. Keep the source if verification fails.
    let unverified =
        "Could not verify the new copy. The original was kept. Refresh and check both names.";
    let new_etag = copied
        .copy_object_result()
        .and_then(|result| result.e_tag())
        .ok_or(unverified)?;
    let check = c
        .head_object()
        .bucket(bucket)
        .key(target)
        .send()
        .await
        .map_err(|_| unverified)?;
    if check.content_length() != Some(size) || check.e_tag() != Some(new_etag) {
        return Err(unverified.into());
    }
    Ok(FolderObject {
        size: size as u64,
        etag: Some(new_etag.to_owned()),
    })
}

async fn remove_original(c: &Client, bucket: &str, key: &str, etag: &str) -> Result<(), String> {
    c.delete_object()
        .bucket(bucket)
        .key(key)
        .if_match(etag)
        .send()
        .await
        .map_err(|e| {
            format!(
                "Could not confirm removal of “{key}”. Check both names. {}",
                e.into_service_error()
            )
        })?;
    Ok(())
}

async fn change_remote(
    c: &Client,
    bucket: &str,
    key: &str,
    etag: &str,
    name: &str,
    action: Action,
) -> Result<(), String> {
    let target = sibling_key(key, name)?;
    copy_verified(c, bucket, key, etag, &target).await?;
    if action == Action::Rename {
        remove_original(c, bucket, key, etag)
            .await
            .map_err(|e| format!("Created “{name}”. {e}"))?;
    }
    Ok(())
}

fn folder_target(prefix: &str, name: &str) -> Result<String, String> {
    let key = prefix
        .strip_suffix('/')
        .ok_or("Select a folder inside the bucket.")?;
    let target = sibling_key(key, name)?;
    Ok(format!("{target}/"))
}

async fn rename_folder(
    c: &Client,
    bucket: &str,
    prefix: &str,
    name: &str,
    progress: &(dyn Fn(String) + Sync),
) -> Result<(), String> {
    let target = folder_target(prefix, name)?;
    let occupied = c
        .list_objects_v2()
        .bucket(bucket)
        .prefix(&target)
        .max_keys(1)
        .send()
        .await
        .map_err(|e| format!("Could not check the destination folder: {e}"))?;
    if !occupied.contents().is_empty() || occupied.is_truncated() == Some(true) {
        return Err("A folder with that name already exists. Choose another name.".into());
    }
    let snapshot = list_folder(c, bucket, prefix).await?;
    if snapshot.is_empty() {
        return Err("The source folder is empty or no longer exists. Refresh the bucket.".into());
    }
    let mut planned = Vec::with_capacity(snapshot.len());
    for (key, object) in &snapshot {
        let new_key = format!("{target}{}", &key[prefix.len()..]);
        if new_key.len() > 1024 || object.size > 5 * 1024 * 1024 * 1024 {
            return Err(format!("Cannot rename “{key}”. Each file must fit within 5 GiB and each new key within 1,024 bytes."));
        }
        let etag = object
            .etag
            .as_deref()
            .filter(|v| !v.is_empty() && *v != "*")
            .ok_or_else(|| format!("Cannot safely rename “{key}” without an ETag."))?;
        planned.push((key, etag, new_key));
    }

    // Verify every copy before starting deletion, including empty folder markers.
    let mut copies = std::collections::BTreeMap::new();
    for (key, etag, new_key) in &planned {
        progress(format!(
            "Copying and verifying object {} of {}…",
            copies.len() + 1,
            planned.len()
        ));
        let result = copy_verified(c, bucket, key, etag, new_key).await
            .map_err(|e| format!("Stopped at “{key}”. All originals were kept. Check “{target}” for partial copies. {e}"))?;
        copies.insert(new_key.clone(), result);
    }
    progress("Checking both folders before removing originals…".into());
    let interrupted = "Copies were created, but the folders could not be verified. All originals were kept. Check both folders.";
    if list_folder(c, bucket, prefix)
        .await
        .map_err(|_| interrupted)?
        != snapshot
        || list_folder(c, bucket, &target)
            .await
            .map_err(|_| interrupted)?
            != copies
    {
        return Err(interrupted.into());
    }
    // Only remove the snapshot, never keys discovered during cleanup.
    for (removed, (key, etag, new_key)) in planned.iter().rev().enumerate() {
        progress(format!(
            "Removing original {} of {}…",
            removed + 1,
            planned.len()
        ));
        let copy = &copies[new_key];
        let verified = c
            .head_object()
            .bucket(bucket)
            .key(new_key)
            .send()
            .await
            .is_ok_and(|head| {
                head.e_tag() == copy.etag.as_deref()
                    && head.content_length() == Some(copy.size as i64)
            });
        if !verified {
            return Err(format!("Could not recheck “{new_key}”. Stopped after removing {removed} originals. Check both folders."));
        }
        remove_original(c, bucket, key, etag).await.map_err(|e|
            format!("Copied all {} objects to “{target}”. Confirmed removal of {removed} originals. {e}", planned.len()))?;
    }
    let remaining = c
        .list_objects_v2()
        .bucket(bucket)
        .prefix(prefix)
        .max_keys(1)
        .send()
        .await
        .map_err(|_| "Copies completed. Refresh to check the original folder.")?;
    if !remaining.contents().is_empty() {
        return Err(
            "Copies completed. Some items remain under the original name. Check both folders."
                .into(),
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn rename_remote_folder(
    storage: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    prefix: String,
    name: String,
    updates: tauri::ipc::Channel<String>,
) -> Result<(), String> {
    let c = client(&storage, &connection_id)?;
    rename_folder(&c, &bucket, &prefix, &name, &|message| {
        let _ = updates.send(message);
    })
    .await
}

#[tauri::command]
pub async fn change_remote_file(
    storage: State<'_, StorageState>,
    connection_id: String,
    bucket: String,
    key: String,
    etag: String,
    name: String,
    action: Action,
) -> Result<(), String> {
    let c = client(&storage, &connection_id)?;
    change_remote(&c, &bucket, &key, &etag, &name, action).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn local_actions_stay_in_the_selected_folder_and_preserve_existing_files() {
        let root = std::env::temp_dir().join(format!("s3dock-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(root.join("docs")).unwrap();
        let root = root.canonicalize().unwrap();
        fs::write(root.join("docs/start.txt"), b"original").unwrap();
        fs::write(root.join("docs/taken.txt"), b"existing").unwrap();
        let change = |path, name, action| change_local(&root, path, name, action, &|_| {});
        for action in [Action::Rename, Action::Duplicate] {
            for name in ["", ".", "..", "a/b", "a\\b", "taken.txt", "start.txt"] {
                assert!(
                    change("docs/start.txt", name, action).is_err(),
                    "Accepted {name}"
                );
            }
            assert!(change("", "other", action).is_err());
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(root.join("docs/start.txt"), root.join("link")).unwrap();
            assert!(change("link", "other", Action::Rename).is_err());
        }
        change("docs/start.txt", "copy.txt", Action::Duplicate).unwrap();
        change("docs/start.txt", "new.txt", Action::Rename).unwrap();
        change("docs", "files", Action::Rename).unwrap();
        assert!(!root.join("files/start.txt").exists());
        for name in ["files/new.txt", "files/copy.txt"] {
            assert_eq!(fs::read(root.join(name)).unwrap(), b"original");
        }
        assert_eq!(fs::read(root.join("files/taken.txt")).unwrap(), b"existing");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn object_names_keep_their_prefix_and_encode_reserved_characters() {
        assert_eq!(sibling_key("docs/a/b", "c.txt").unwrap(), "docs/a/c.txt");
        assert_eq!(
            copy_source("bucket", "docs/a +%?#é"),
            "bucket/docs/a%20%2B%25%3F%23%C3%A9"
        );
        for name in ["a/b", "a\\b", "..", ".", "file"] {
            assert!(sibling_key("docs/file", name).is_err());
        }
        assert!(sibling_key("docs/", "folder").is_err());
        assert!(sibling_key("docs/file", &"é".repeat(512)).is_err());
    }

    #[test]
    #[ignore = "Requires disposable Moto server on localhost:5199"]
    fn remote_file_actions_integration() {
        use aws_sdk_s3::config::{BehaviorVersion, Credentials, Region};
        tauri::async_runtime::block_on(async {
            let c = Client::from_conf(
                aws_sdk_s3::Config::builder()
                    .behavior_version(BehaviorVersion::latest())
                    .endpoint_url("http://127.0.0.1:5199")
                    .region(Region::new("us-east-1"))
                    .credentials_provider(Credentials::new("test", "test", None, None, "test"))
                    .force_path_style(true)
                    .build(),
            );
            let bucket = "s3dock-qa";
            let prefix = format!("actions/{}/", uuid::Uuid::new_v4());
            let original = format!("{prefix}東京 +%.txt");
            let put = c
                .put_object()
                .bucket(bucket)
                .key(&original)
                .metadata("test", "preserved")
                .body(b"original".to_vec().into())
                .send()
                .await
                .unwrap();
            let etag = put.e_tag().unwrap();
            assert!(
                change_remote(&c, bucket, &original, "stale", "new.txt", Action::Rename)
                    .await
                    .is_err()
            );
            change_remote(&c, bucket, &original, etag, "copy.txt", Action::Duplicate)
                .await
                .unwrap();
            assert!(
                change_remote(&c, bucket, &original, etag, "copy.txt", Action::Rename)
                    .await
                    .is_err()
            );
            change_remote(&c, bucket, &original, etag, "new.txt", Action::Rename)
                .await
                .unwrap();
            for name in ["new.txt", "copy.txt"] {
                let file = c
                    .get_object()
                    .bucket(bucket)
                    .key(format!("{prefix}{name}"))
                    .send()
                    .await
                    .unwrap();
                assert_eq!(file.metadata().unwrap()["test"], "preserved");
                assert_eq!(
                    file.body.collect().await.unwrap().into_bytes().as_ref(),
                    b"original"
                );
            }
            let err = c
                .head_object()
                .bucket(bucket)
                .key(&original)
                .send()
                .await
                .unwrap_err();
            assert_eq!(err.raw_response().unwrap().status().as_u16(), 404);
        });
    }
    #[test]
    fn folder_names_cannot_move_or_replace_the_root() {
        for prefix in ["", "/", "file", "nested//"] {
            assert!(folder_target(prefix, "new").is_err());
        }
        for name in ["old", ".", "..", "a/b", ""] {
            assert!(folder_target("nested/old/", name).is_err());
        }
        assert_eq!(
            folder_target("nested/old/", "東京 +%").unwrap(),
            "nested/東京 +%/"
        );
    }

    #[test]
    #[ignore = "Requires disposable Moto server and tests/seed_s3.py"]
    fn remote_folder_rename_integration() {
        use aws_sdk_s3::config::{BehaviorVersion, Credentials, Region};
        tauri::async_runtime::block_on(async {
            let c = Client::from_conf(
                aws_sdk_s3::Config::builder()
                    .behavior_version(BehaviorVersion::latest())
                    .endpoint_url("http://127.0.0.1:5199")
                    .region(Region::new("us-east-1"))
                    .credentials_provider(Credentials::new("test", "test", None, None, "test"))
                    .force_path_style(true)
                    .build(),
            );
            let bucket = "s3dock-qa";
            let base = format!("folders/{}/", uuid::Uuid::new_v4());
            let prefix = format!("{base}old/");
            for suffix in [
                "old/",
                "old/empty/",
                "old/sub/東京 +%.txt",
                "old-other/keep",
                "taken/sub/file",
            ] {
                let body = if suffix.ends_with('/') {
                    vec![]
                } else {
                    b"sample".to_vec()
                };
                c.put_object()
                    .bucket(bucket)
                    .key(format!("{base}{suffix}"))
                    .body(body.into())
                    .send()
                    .await
                    .unwrap();
            }
            let before = list_folder(&c, bucket, &prefix).await.unwrap();
            assert!(rename_folder(&c, bucket, &prefix, "taken", &|_| {})
                .await
                .is_err());
            assert!(list_folder(&c, bucket, &prefix).await.unwrap() == before);
            rename_folder(&c, bucket, &prefix, "new", &|_| {})
                .await
                .unwrap();
            assert!(list_folder(&c, bucket, &prefix).await.unwrap().is_empty());
            let after = list_folder(&c, bucket, &format!("{base}new/"))
                .await
                .unwrap();
            assert_eq!(after.len(), 3);
            for (key, item) in before {
                assert!(after.get(&key.replacen("/old/", "/new/", 1)) == Some(&item));
            }
            assert_eq!(
                list_folder(&c, bucket, &format!("{base}old-other/"))
                    .await
                    .unwrap()
                    .len(),
                1
            );
            assert_eq!(
                list_folder(&c, "s3dock-pagination", "nested/")
                    .await
                    .unwrap()
                    .len(),
                505
            );
        });
    }
}
