import type { ConnectionConfig, Provider } from "./types";
export const providers: Provider[] = [
  "AWS S3",
  "Cloudflare R2",
  "MinIO",
  "Backblaze B2",
  "DigitalOcean Spaces",
  "Custom endpoint",
];
export const defaults: Record<
  Provider,
  { region: string; endpoint: string; profile: string }
> = {
  "AWS S3": {
    region: "us-east-1",
    endpoint: "https://s3.us-east-1.amazonaws.com",
    profile: "default",
  },
  "Cloudflare R2": {
    region: "auto",
    endpoint: "https://YOUR_ACCOUNT_ID.r2.cloudflarestorage.com",
    profile: "r2",
  },
  MinIO: {
    region: "us-east-1",
    endpoint: "http://localhost:9000",
    profile: "minio",
  },
  "Backblaze B2": {
    region: "us-west-004",
    endpoint: "https://s3.us-west-004.backblazeb2.com",
    profile: "b2",
  },
  "DigitalOcean Spaces": {
    region: "nyc3",
    endpoint: "https://nyc3.digitaloceanspaces.com",
    profile: "spaces",
  },
  "Custom endpoint": {
    region: "us-east-1",
    endpoint: "https://storage.example.com",
    profile: "storage",
  },
};
export type ConnectionDocument = ConnectionConfig & {
  name: string;
  provider: Provider;
};
export function connectionTemplate(provider: Provider): ConnectionDocument {
  return {
    name: `My ${provider}`,
    provider,
    endpoint: defaults[provider].endpoint,
    region: defaults[provider].region,
    accessKey: "YOUR_ACCESS_KEY_ID",
    secretKey: "YOUR_SECRET_ACCESS_KEY",
    sessionToken: "",
    bucket: "",
    pathStyle: true,
    allowInsecure: provider === "MinIO",
  };
}
export function parseConnectionJson(text: string): ConnectionDocument {
  if (text.length > 65536)
    throw Error("Connection JSON must be smaller than 64 KB.");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw Error(
      "Invalid JSON. Paste one JSON object with double-quoted field names and no trailing commas.",
    );
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Expected one connection object, not an array.");
  const v = value as Record<string, unknown>;
  const allowed = new Set([
    "name",
    "provider",
    "endpoint",
    "region",
    "accessKey",
    "secretKey",
    "sessionToken",
    "bucket",
    "pathStyle",
    "allowInsecure",
    "expiresAt",
  ]);
  const unknown = Object.keys(v).filter((k) => !allowed.has(k));
  if (unknown.length)
    throw Error(
      "Unrecognized field names. Use the 3am_S3Dock JSON template or a setup snippet.",
    );
  const str = (key: string, required = false) => {
    const x = v[key];
    if (x === undefined && !required) return "";
    if (typeof x !== "string" || (required && !x.trim()))
      throw Error(`${key} must be a ${required ? "non-empty " : ""}string.`);
    return x;
  };
  const provider = str("provider", true) as Provider;
  if (!providers.includes(provider))
    throw Error("Choose a supported provider name from the JSON template.");
  const bool = (key: string, fallback: boolean) => {
    if (v[key] === undefined) return fallback;
    if (typeof v[key] !== "boolean")
      throw Error(`${key} must be true or false, not a string.`);
    return v[key] as boolean;
  };
  const config: ConnectionDocument = {
    name: str("name").trim() || provider,
    provider,
    endpoint: str("endpoint", true).trim(),
    region: str("region", true).trim(),
    accessKey: str("accessKey", true).trim(),
    secretKey: str("secretKey", true),
    sessionToken: str("sessionToken"),
    bucket: str("bucket").trim(),
    pathStyle: bool("pathStyle", true),
    allowInsecure: bool("allowInsecure", false),
  };
  if (
    [config.accessKey, config.secretKey, config.endpoint].some(
      (s) => s.includes("YOUR_") || s.includes("<account-id>"),
    )
  )
    throw Error(
      "Replace the template placeholders with your connection details.",
    );
  let url: URL;
  try {
    url = new URL(config.endpoint);
  } catch {
    throw Error("endpoint must be a valid URL.");
  }
  if (url.username || url.password || url.search || url.hash)
    throw Error(
      "endpoint cannot contain credentials, query parameters, or fragments.",
    );
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && config.allowInsecure)
  )
    throw Error(
      "Use HTTPS or explicitly set allowInsecure to true for trusted HTTP endpoints.",
    );
  if (v.expiresAt !== undefined && v.expiresAt !== null) {
    if (
      typeof v.expiresAt !== "string" ||
      !Number.isFinite(Date.parse(v.expiresAt))
    )
      throw Error("expiresAt must be an ISO date string.");
    if (Date.parse(v.expiresAt) <= Date.now())
      throw Error(
        "These credentials have expired. Run the snippet again and paste fresh JSON.",
      );
  }
  if (typeof v.expiresAt === "string") config.expiresAt = v.expiresAt;
  return config;
}
export type SnippetKind = "cli" | "environment" | "python";
export function connectionSnippet(
  provider: Provider,
  kind: SnippetKind,
): string {
  const d = defaults[provider];
  const fields = `"name": os.environ.get("TM_NAME", "${provider}"),\n    "provider": "${provider}",\n    "endpoint": os.environ.get("TM_ENDPOINT", "${d.endpoint}"),\n    "region": os.environ.get("TM_REGION", "${d.region}"),\n    "bucket": os.environ.get("TM_BUCKET", ""),\n    "pathStyle": True,\n    "allowInsecure": ${provider === "MinIO" ? "True" : "False"}`;
  if (kind === "cli")
    return `# Requires AWS CLI v2 and Python 3 (macOS / Linux).\n# Use an existing profile. For AWS SSO, first run:\n# aws sso login --profile YOUR_PROFILE\n# For ${provider}, set the endpoint and region to your actual values.\nexport TM_PROFILE="${d.profile}"\nexport TM_ENDPOINT="${d.endpoint}"\nexport TM_REGION="${d.region}"\nexport TM_BUCKET=""  # Optional: a bucket for restricted credentials\n\naws configure export-credentials --profile "$TM_PROFILE" --format process |\npython3 -c '\nimport json, os, sys\nc = json.load(sys.stdin)\nprint(json.dumps({\n    ${fields},\n    "accessKey": c["AccessKeyId"],\n    "secretKey": c["SecretAccessKey"],\n    "sessionToken": c.get("SessionToken", ""),\n    "expiresAt": c.get("Expiration")\n}, indent=2))\n'\n# Paste the JSON output into 3am_S3Dock → Connection JSON.`;
  if (kind === "environment")
    return `# Requires Python 3. Uses credentials already in your environment:\n# AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, optional AWS_SESSION_TOKEN.\n# For ${provider}, use its S3 access keys in those environment variables.\nexport TM_ENDPOINT="${d.endpoint}"\nexport TM_REGION="${d.region}"\nexport TM_BUCKET=""\n\npython3 - <<'PY'\nimport json, os\nprint(json.dumps({\n    ${fields},\n    "accessKey": os.environ["AWS_ACCESS_KEY_ID"],\n    "secretKey": os.environ["AWS_SECRET_ACCESS_KEY"],\n    "sessionToken": os.environ.get("AWS_SESSION_TOKEN", "")\n}, indent=2))\nPY\n# Paste the JSON output into 3am_S3Dock → Connection JSON.`;
  return `# Python 3 + boto3. Run this as a Python script.\n# Uses an existing AWS CLI-compatible profile; does not create credentials.\nimport json, os\nimport boto3\n\nsession = boto3.Session(profile_name="${d.profile}")\ncredentials = session.get_credentials()\nif credentials is None:\n    raise RuntimeError("No credentials found for this profile")\nc = credentials.get_frozen_credentials()\nprint(json.dumps({\n    ${fields},\n    "accessKey": c.access_key,\n    "secretKey": c.secret_key,\n    "sessionToken": c.token or ""\n}, indent=2))\n# Paste the JSON output into 3am_S3Dock → Connection JSON.`;
}
