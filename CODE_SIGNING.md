# Code signing policy

This policy applies exclusively to the free, MIT-licensed [3am_S3Dock](https://github.com/3am-engineer/3am_S3Dock) desktop app. Paid products from 3am.engineer use separate signing keys, release processes, and distribution accounts.

## Release approval

- The repository's maintainers write and review changes. External contributions require review before release.
- Repository administrators approve signing requests and publish releases. Each release requires a maintainer to check the tag, build results, security scan, artifact hashes, and signing status.
- Only builds from this repository qualify. Third-party software keeps its upstream signatures. The S3Dock update key is dedicated to this app.

## Download verification

Use the [official downloads](https://s3dock.3am.engineer/#download) or [GitHub Releases](https://github.com/3am-engineer/3am_S3Dock/releases). Each release lists the available packages and their signing status. Verify downloaded files against the published SHA256SUMS.txt. S3Dock checks a version-bound signature before installing an in-app update.

Windows preview installers currently lack an Authenticode signature. Windows may display an unknown-publisher warning or block installation. SignPath Foundation signing is planned, pending acceptance. Public macOS disk images require Developer ID signing, Apple notarization and Gatekeeper verification.

## Privacy

S3Dock connects to the storage services and configuration endpoints you choose. The app keeps storage credentials in session memory unless you explicitly export them. Workspace files exported with credentials contain plain text secrets. Favorites, appearance, and update preferences are stored locally.

Update checks contact GitHub when you choose **Check for updates** or enable checks at startup. Installation requires your confirmation. GitHub and its file delivery services receive normal request information, including your IP address. Storage keys and file listings are excluded from update requests. See the [GitHub privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## Uninstall

On Windows, use **Settings → Apps → Installed apps**. On macOS, move the app from Applications to the Trash. On Debian or Ubuntu, run `sudo apt remove 3am-s3-dock`. For AppImage, delete the downloaded file. Remove any workspace files you exported separately.
