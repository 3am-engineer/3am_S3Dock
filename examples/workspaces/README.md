# 3am_S3Dock workspace configuration

A `.3am` file contains one UTF-8 JSON or YAML document. Files and API responses use exactly the same schema. The examples contain placeholders and will not connect until you supply real credentials.

Use **Import workspace → From file** to choose a `.3am`, `.json`, `.yaml`, or `.yml` document, or **From URL** to fetch it from your API. Review the endpoint and bucket summary, then **Connect workspace** opens every configured connection and bucket automatically. Successful connections remain available if another fails; **Retry failed connections** retries only failed entries. Imports add connections to the current session. A fresh launch starts disconnected unless a managed configuration URL is built in.

On macOS, `.3am` files are associated with 3am_S3Dock. Opening a file launches the app and brings up its workspace review. Installation/Launch Services registration determines when Finder recognizes the association.

## Schema version 1

| Field | Required | Meaning |
|---|---|---|
| `kind` | Yes | Exactly `3am.dock.workspace` |
| `version` | Yes | Integer `1` |
| `name` | Yes | Workspace name shown in the sidebar |
| `connections` | Yes | 1–20 connection objects |
| `connections[].id` | Yes | Unique ID: letters, numbers, hyphens, underscores |
| `connections[].name` | Yes | Display name |
| `connections[].provider` | Yes | `AWS S3`, `Cloudflare R2`, `MinIO`, `Backblaze B2`, `DigitalOcean Spaces`, or `Custom endpoint` |
| `connections[].endpoint` | Yes | S3 API endpoint, without embedded credentials, query, or fragment |
| `connections[].region` | Yes | Provider region; R2 uses `auto` |
| `connections[].buckets` | Yes | Explicit bucket names; 1–50 per connection and at most 100 overall |
| `connections[].credentials.accessKey` | Yes | S3 access key |
| `connections[].credentials.secretKey` | Yes | S3 secret |
| `connections[].credentials.sessionToken` | No | Temporary S3 session token |
| `connections[].credentials.expiresAt` | No | Credential expiry date/time; expired values are rejected at import and before connecting |
| `connections[].pathStyle` | No | Boolean, defaults to `true` |
| `connections[].allowInsecure` | No | Boolean, defaults to `false`; explicit opt-in for HTTP storage endpoints |

All configured buckets are checked before a connection is added. The app does not enumerate other buckets for workspace connections. The bucket list is a UI configuration, not an authorization boundary; enforce access using IAM/provider permissions.

Documents are limited to 256 KiB. Unknown fields, duplicate keys/IDs/bucket names, YAML aliases, custom tags, and multiple YAML documents are rejected. Legacy single-connection JSON remains available under **Connect storage → Connection JSON**.

## Configuration API

Implement an HTTPS `GET` endpoint returning the document directly, with `Content-Type: application/json` or `application/yaml`. Do not wrap it in a `data` or `workspace` envelope. The client sends an optional `Authorization: Bearer <token>` and `Cache-Control: no-store`. Return `Cache-Control: no-store` on credential-bearing responses as well.

The native client uses certificate validation, a 25-second request timeout, and a 256 KiB response cap. Redirects are refused, so API credentials are not forwarded to another endpoint. HTTP URLs are accepted only for loopback development (`localhost`, `127.0.0.1`, `[::1]`). Response bodies and query strings are excluded from fetch error messages.

Use temporary, narrowly scoped storage credentials where possible. The app keeps imported storage credentials and API tokens in process memory; it does not save them or refresh them automatically. Reimport fresh configuration when credentials expire. A `.3am` file itself contains secrets and should be distributed privately. This repository ignores `.3am` files except for explicit examples/test fixtures.

## Build a managed version

```sh
VITE_DOCK_CONFIG_URL=https://your-api.example.com/dock/workspace npm run package
```

This embeds only the endpoint, opens the import flow on launch, and fetches fresh configuration. The user reviews and connects the workspace. An API requiring authentication will prompt the user to supply a bearer token after its initial unauthorized response. Never embed a token or storage credentials in the build. Standard builds have no configuration URL and start with no storage connected.

## Export an AWS CLI profile

Supply the output path, bucket, region, and AWS CLI profile. For an SSO profile, sign in with the AWS CLI first.

```sh
bash scripts/create-workspace.sh workspace.3am example-assets eu-central-1 my-profile
```

The script creates a new file with owner-only permissions and includes credentials from the selected profile. Keep it private. To copy a single connection to the macOS clipboard, run `bash scripts/copy-connection.sh example-assets eu-central-1 my-profile`.
