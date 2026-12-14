# Contributing to 3am_S3Dock

## Set up a development checkout

Get the [source archive](https://s3dock.3am.engineer/source/3am_S3Dock.zip) or clone the repository. Install the prerequisites for your operating system in [the build guide](README.md#build-on-your-computer), then open a terminal in the project folder.

```sh
npm ci
npm run desktop
```

The desktop command starts Vite and a native Tauri window. Use `npm run dev` to work on the browser interface. The interactive fixtures at `/tests/explorer.html` exercise the interface with sample data.

## Where to make changes

| Area | Location |
| --- | --- |
| Panes, workspace UI, settings, frontend tests | `src/` |
| S3 operations, file access, transfers, Tauri commands | `src-tauri/src/` |
| Desktop permissions and platform packages | `src-tauri/capabilities/`, `src-tauri/tauri*.conf.json` |
| Workspace examples and provider snippets | `examples/` |
| Product website | `website/` |

For changes to connections, paths, copies, or workspace exports, cover the failure cases as well as a successful operation. Use temporary folders and the disposable S3 emulator described in the README. Keep private endpoints, workspace exports with credentials, signing material, and customer data out of issues, patches, and fixtures.

## Check a change

```sh
npm test
npm run build:desktop
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

Launch the resulting app on the affected platform. Describe the OS, architecture, and steps you tried. POSIX shell snippet tests run on macOS and Linux. The optional storage integration tests require a seeded Moto server.

## Submit a contribution

Fork [3am_S3Dock on GitHub](https://github.com/3am-engineer/3am_S3Dock), create a branch, and open a pull request against `main`. Explain the problem, the change, and how you tested it. Include a screenshot for a visible UI change. In a [bug report](https://github.com/3am-engineer/3am_S3Dock/issues), include reproducible steps, expected and observed behavior, and the operating system. Remove credentials and private paths from logs.

If you started from the ZIP, it also works as a base for a patch. Before editing, run `git init`, `git add .`, and `git commit -m "Source archive baseline"`. After editing, stage your changes and use `git diff --cached --binary --output=s3dock.patch`. Include the source revision from the [download manifest](https://s3dock.3am.engineer/source/manifest.json) with the patch.

Contributions to the project source use the [MIT License](LICENSE). Preserve third-party license notices and artwork attribution.

## Preview and deploy the website

Run `node scripts/stage-website.mjs` in a Git checkout. It prints a temporary directory containing the website, the source archive, its SHA-256 manifest, and the standalone builder, all from the current commit. To preview, run `python3 -m http.server 8000 --directory <staged-directory>` and open `http://localhost:8000`.

For maintainers with Cloudflare deployment access, run `wrangler deploy --config <staged-directory>/wrangler.jsonc`. Use the staged directory so the build script and archive are published together.

## Publish a free S3Dock release

The signing workflow is reserved for the public MIT-licensed S3Dock repository. Keep paid software, private repositories, and their keys outside this process.

1. Match the version in the app, package files, Tauri configuration, website, and download URLs. Test the commit on all three platforms. Push the reviewed commit and its matching `vX.Y.Z` tag.
2. The tag workflow runs the platform builds and Trivy, checks the repository and license, and creates a GitHub draft. Review the logs and verify the draft installers against the SHA-256 files in that run's artifacts. Treat the macOS CI disk image as a test build until it passes the [public packaging checks](README.md#package-for-macos).
3. On the signing Mac, use a clean checkout of the tag and run `npm ci`. Put only the reviewed EXE, DEB and AppImage into a fresh folder outside the checkout. Run `node scripts/sign-release.mjs <folder> <path-to-S3Dock-key>`. Keep the private key and a protected backup outside the repository. The adjacent public key must match the app configuration.
4. Attach the resulting `.sig` files, `latest.json`, and `SHA256SUMS.txt` to the draft. Check the release notes for installation steps, the [code signing policy](CODE_SIGNING.md), and current platform signing status. Publish after approval, verify the public downloads and updater feed, then deploy the website from that tag.
