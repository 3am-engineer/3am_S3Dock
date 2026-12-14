#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod entry_actions;
mod local_copy;
use local_copy::*;
mod workspace_export;
use workspace_export::*;
mod workspace;
#[cfg(target_os = "macos")]
use tauri::Emitter;
use tauri::Manager;
use workspace::*;
mod remote_copy;
use remote_copy::*;
mod deletions;
use deletions::*;
mod downloads;
mod previews;
use downloads::*;
use previews::*;
mod local;
mod storage;
use local::*;
use storage::*;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(WorkspaceInbox::default())
        .manage(StorageState::default())
        .manage(LocalState::default())
        .manage(LocalCopyState::default())
        .manage(DownloadState::default())
        .manage(DeletionState::default())
        .manage(RemoteCopyState::default())
        .invoke_handler(tauri::generate_handler![
            prepare_local_copy,
            discard_local_copy,
            execute_local_copy,
            create_local_folder,
            entry_actions::change_local_entry,
            entry_actions::change_remote_file,
            entry_actions::rename_remote_folder,
            prepare_remote_copy,
            execute_remote_copy,
            discard_remote_copy,
            prepare_delete,
            discard_delete,
            execute_delete,
            export_workspace,
            fetch_workspace_config,
            take_opened_workspace,
            connect_workspace_entry,
            remote_preview,
            local_preview,
            prepare_remote_download,
            discard_remote_download,
            execute_remote_download,
            choose_local_folder,
            release_local_folder,
            list_local_entries,
            prepare_local_upload,
            discard_local_upload,
            execute_local_upload,
            connect,
            disconnect,
            list_objects,
            object_details,
            object_versions,
            preview_object,
            presign_object,
            create_folder,
            delete_objects,
            upload_files,
            download_object
        ])
        .setup(|app| {
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            for path in std::env::args_os().skip(1) {
                queue_opened_file(&app.state::<WorkspaceInbox>(), path.into());
            }
            let _ = app;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Could not launch 3am_S3Dock")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        queue_opened_file(&_app.state::<WorkspaceInbox>(), path);
                    }
                }
                let _ = _app.emit("workspace-opened", ());
                if let Some(window) = _app.get_webview_window("main") {
                    let _ = window.set_focus();
                }
            }
        });
}
