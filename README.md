# 3am_S3Dock

<a href="https://s3dock.3am.engineer/"><img src="public/brand/s3dock-logo.png" width="320" alt="3am_S3Dock"></a>

[![Desktop builds](https://github.com/3am-engineer/3am_S3Dock/actions/workflows/desktop.yml/badge.svg)](https://github.com/3am-engineer/3am_S3Dock/actions/workflows/desktop.yml) [![Nightly Trivy scan](https://github.com/3am-engineer/3am_S3Dock/actions/workflows/trivy.yml/badge.svg?branch=main)](https://github.com/3am-engineer/3am_S3Dock/actions/workflows/trivy.yml) [![MIT License](https://img.shields.io/badge/license-MIT-327152)](LICENSE) [![Tauri 2](https://img.shields.io/badge/Tauri-2-155e75)](https://v2.tauri.app/) [![Build platforms](https://img.shields.io/badge/desktop-Windows%20%7C%20Linux%20%7C%20macOS-343a40)](#build-on-your-computer)

Browse local folders and S3-compatible buckets side by side on your desktop. Each pane has its own location, selection, and preview. Copy files between folders, between your computer and a bucket, or between buckets on different providers.

**Website:** [s3dock.3am.engineer](https://s3dock.3am.engineer/)

## Download

Get the [latest release](https://github.com/3am-engineer/3am_S3Dock/releases/latest) or [choose your platform](https://s3dock.3am.engineer/#download). Check the [code signing policy](CODE_SIGNING.md) for publisher status, privacy, and removal instructions.

- **Linux x86-64** — Install the `.deb` with `sudo apt install ./3am_S3Dock_0.9.0_amd64.deb`. For the portable AppImage, mark it executable in your file manager before opening it.
- **Windows x64** — The preview installer is unsigned. Windows may show an unknown publisher warning or block installation.
- **macOS** — Use the source build below for Apple silicon or Intel while Developer ID signing and notarization are pending.

Open **Settings → Software updates** for a manual check or enable automatic checks at startup. You choose when to install. S3Dock verifies the package signature and version before installing an update.

## Build on your computer

Build on the operating system where you want to run the app. Install [Node.js](https://nodejs.org/) 22.13+ (22 LTS or 24 LTS), npm, and [Rust](https://rustup.rs/) 1.94.1 or later. The first build downloads dependencies and compiles the Rust backend.

| Platform | Native prerequisites | Output under `src-tauri/target/release/bundle/` |
| --- | --- | --- |
| Windows 10/11 x64 | Visual Studio Build Tools with **Desktop development with C++**, Windows SDK, MSVC Rust toolchain, WebView2, CMake and NASM on PATH | `nsis/*-setup.exe` |
| Ubuntu 24.04 / Debian with WebKitGTK 4.1 | C/C++ toolchain, pkg-config and desktop development libraries listed below | `deb/*.deb` |
| macOS | Xcode Command Line Tools (`xcode-select --install`) and CMake | `macos/3am_S3Dock.app` and `dmg/*.dmg` |

On Ubuntu 24.04, install the build libraries and archive utility with:

```sh
sudo apt update
sudo apt install build-essential cmake pkg-config libwebkit2gtk-4.1-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libwayland-dev unzip
```

See the [Tauri platform setup guide](https://v2.tauri.app/start/prerequisites/) for toolchain installation and other Linux distributions. The Linux installer target in this project is Debian format. For another distribution with the required libraries, use `npm run tauri -- build --no-bundle -- --locked` to produce the native executable.

### Build with an AI client

Open your client’s prompt, copy the file contents, and paste them into a session on your computer. A client with local terminal access can install missing build tools and compile the app. The [website prompt picker](https://s3dock.3am.engineer/#ai-build) also has a one-click copy button.

<a href="prompts/claude.txt"><img src="website/assets/clients/claude.svg" width="20" height="20" alt=""> Claude Code</a> · <a href="prompts/codex.txt"><img src="website/assets/clients/codex.svg" width="20" height="20" alt=""> Codex</a> · <a href="prompts/cursor.txt"><img src="website/assets/clients/cursor.svg" width="20" height="20" alt=""> Cursor</a> · <a href="prompts/hermes.txt"><img src="website/assets/clients/hermes.svg" width="20" height="20" alt=""> Hermes Agent</a> · <a href="prompts/gemini.txt"><img src="website/assets/clients/gemini.svg" width="20" height="20" alt=""> Gemini CLI</a> · <a href="prompts/copilot.txt"><img src="website/assets/clients/copilot.svg" width="20" height="20" alt=""> GitHub Copilot</a> · [Other clients](prompts/general.txt)

A prompt you can paste into any client:

```text
Use a terminal on my computer to build 3am_S3Dock from https://github.com/3am-engineer/3am_S3Dock. If you only have chat or a remote runner, give me the setup and build commands for my computer. In a local session, detect my OS (and Linux distribution) and read the README’s “Build on your computer” section. Check installed versions of Node.js, npm, Rust and the native tools and libraries for my platform. Install missing prerequisites and update tools below the required versions using my package manager or the official installers. Let me handle any administrator password or installer dialog, then recheck the tools and continue. Use the existing S3Dock checkout or get the source in a fresh folder. Run npm ci, then npm run build:desktop (use the README’s executable-only command on non-Debian Linux). Verify the output exists and tell me its full path.
```

### Download and build

After installing the prerequisites above, download the script for your OS and run it from the folder where you saved it.

| Platform | Download | Run | Download and verify source only |
| --- | --- | --- | --- |
| macOS or Linux | [Shell script](https://s3dock.3am.engineer/source/build-desktop.sh) | `sh build-desktop.sh` | `sh build-desktop.sh --download-only` |
| Windows | [PowerShell script](https://s3dock.3am.engineer/source/build-desktop.ps1) | `.\build-desktop.ps1` | `.\build-desktop.ps1 -DownloadOnly` |

Both scripts fetch the project’s Node.js builder over HTTPS and run it in your current folder. The shell script uses curl. On Windows, if PowerShell marks the downloaded script as blocked, review it before using `Unblock-File .\build-desktop.ps1` in accordance with your machine’s policy.

Alternatively, download the [standalone build script](https://s3dock.3am.engineer/source/build-from-source.mjs). Open a terminal in the folder where you saved it and run:

```sh
node build-from-source.mjs
```

The script downloads the source ZIP, checks its SHA-256 against the site's [manifest](https://s3dock.3am.engineer/source/manifest.json), and extracts it into a new folder. It runs `npm ci` and the native build, then prints the package directory. Use `--download-only` to inspect the verified source before building. Windows uses its built-in `tar.exe`. macOS and Linux use `unzip`.

### Build manually

Extract the [source ZIP](https://s3dock.3am.engineer/source/3am_S3Dock.zip) and open its `3am_S3Dock` folder, or clone the repository:

```sh
git clone https://github.com/3am-engineer/3am_S3Dock.git
cd 3am_S3Dock
```

From the project root, run:

```sh
npm ci
npm run build:desktop
```

Open the generated setup executable on Windows, install the generated `.deb` with `sudo apt install ./path/to/package.deb` on Debian or Ubuntu, or open the generated app or disk image on macOS. Local builds use your machine's architecture. For a development window with hot reload, use `npm run desktop`. Use `npm run dev` for the browser preview.

## Connect storage

Choose **Connect storage** and select AWS S3, Cloudflare R2, MinIO, Backblaze B2, DigitalOcean Spaces, or a custom S3 endpoint. Enter the endpoint, region, and credentials. Supply a bucket name if the credentials only allow access to a specific bucket.

You can also import [connection JSON](examples/README.md) or a [workspace](examples/workspaces/README.md) with several connections and explicit bucket lists. The repository includes [YAML](examples/workspaces/aws-s3.3am) and [JSON](examples/workspaces/multi-storage.3am) workspace templates.

Choose **Export workspace** beside **Import workspace** to save a `.3am` file. Select the connections to include and expand each one to pick individual buckets.

Credentials stay in memory for the session. Workspace exports use placeholders by default. Selecting **Include connection credentials** writes the keys and any session token to the exported file in plain text. Keep those exports private.

## Browse and transfer

- Choose a folder or bucket in each pane. Filter the entries loaded in the current folder, inspect object metadata and versions, or open an image, audio, video, or PDF preview.
- Select a file or folder and use **Rename** (F2). You can also rename a file from its preview or use **Duplicate** to make another copy. Choose an unused name in the current folder.
- In a bucket, rename and duplicate use a server-side copy for files up to 5 GiB. Folder rename includes nested files and empty folder markers, up to 10,000 objects. It checks the destination is unused and verifies all copies before removing originals. S3 operations are multi-step. If interrupted, check both locations before retrying. Earlier versions stay with the original key. If deletion fails, check both names.
- Use **Copy paths** to copy local paths or `s3://` addresses for selected files and folders, one per line.
- Drag a selection to the other pane or use **Copy selected**. Review the destination, file count, and size before starting. Bucket-to-bucket copies stream through your computer and can incur provider transfer charges.
- Share an object with an expiring download URL. For folder deletion, the app lists the keys for review before deleting them. Bucket versioning determines whether older versions remain.

## Test

```sh
npm test
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

To run the storage integration tests on macOS, start a disposable Moto server in a separate terminal. The seed script writes test objects and two upload fixtures in the system temporary directory.

```sh
python3 -m venv /tmp/s3dock-moto
/tmp/s3dock-moto/bin/pip install 'moto[server]' boto3
/tmp/s3dock-moto/bin/moto_server -H 127.0.0.1 -p 5199
```

From the project root, seed the emulator and run the suite, including the integration tests.

```sh
/tmp/s3dock-moto/bin/python tests/seed_s3.py
cargo test --locked --manifest-path src-tauri/Cargo.toml -- --include-ignored --test-threads=1
```

## Desktop packages

Successful pushes and manual runs of [Desktop builds](https://github.com/3am-engineer/3am_S3Dock/actions/workflows/desktop.yml) retain test installers and SHA-256 checksums for 14 days. Sign in to GitHub, open the run for the commit you want, and download the artifact for your OS and architecture. These development packages can trigger operating system warnings.

### Package for macOS

```sh
npm run package
(cd releases && shasum -a 256 -c SHA256SUMS.txt)
```

The packager writes a ZIP and DMG for the host architecture under `releases/`. It uses an installed Developer ID Application identity when available and falls back to ad-hoc signing for local builds. Set `APPLE_SIGNING_IDENTITY` to select a certificate and `NOTARY_PROFILE` to notarize with a configured Keychain profile.

For a public macOS build, run `NOTARY_PROFILE=3am-notary npm run package -- --release` with your configured Keychain profile. This mode requires a Developer ID Application identity and valid notary credentials before building. Distribute the DMG only after the packager completes all ticket and Gatekeeper checks.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, test commands, issue reports, and pull requests.

Built by [3am.engineer](https://3am.engineer/) using [Software Factory](https://software-factory.si/).

## License

The project source is available under the [MIT License](LICENSE). Third-party dependencies and artwork retain their own licenses and notices. Provider trademarks belong to their respective owners. See the [artwork credits](public/brand/providers/README.md).
