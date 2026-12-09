import { parseDocument } from "yaml";
import {
  parseConnectionJson,
  type ConnectionDocument,
} from "./connectionConfig";
export const WORKSPACE_LIMIT = 256 * 1024;
export type WorkspaceConnection = ConnectionDocument & {
  id: string;
  buckets: string[];
  expiresAt?: string;
};
export type Workspace = {
  kind: "3am.dock.workspace";
  version: 1;
  name: string;
  connections: WorkspaceConnection[];
};
const record = (v: unknown, label: string): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw Error(`${label} must be an object.`);
  return v as Record<string, unknown>;
};
function fields(v: Record<string, unknown>, allowed: string[], label: string) {
  if (Object.keys(v).some((k) => !allowed.includes(k)))
    throw Error(
      `${label} contains unsupported fields. Use the workspace template.`,
    );
}
function text(v: unknown, label: string, max = 160) {
  if (
    typeof v !== "string" ||
    !v.trim() ||
    v.length > max ||
    /[\x00-\x1f\x7f]/.test(v)
  )
    throw Error(
      `${label} must be a non-empty string of at most ${max} characters.`,
    );
  return v.trim();
}
export function parseWorkspace(source: string): Workspace {
  if (new TextEncoder().encode(source).length > WORKSPACE_LIMIT)
    throw Error("Workspace files must be at most 256 KB.");
  let value: unknown;
  try {
    const doc = parseDocument(source, {
      schema: "core",
      version: "1.2",
      uniqueKeys: true,
      prettyErrors: false,
      strict: true,
    });
    if (doc.errors.length || doc.warnings.length) throw Error();
    value = doc.toJS({ maxAliasCount: 0 });
  } catch {
    throw Error(
      "Invalid JSON or YAML. Use one document with unique fields; YAML aliases and custom tags are not supported.",
    );
  }
  const w = record(value, "Workspace");
  fields(w, ["kind", "version", "name", "connections"], "Workspace");
  if (w.kind !== "3am.dock.workspace")
    throw Error(
      "kind must be 3am.dock.workspace. For a single legacy connection, use Connection JSON.",
    );
  if (w.version !== 1)
    throw Error(
      "Unsupported workspace version. This release supports version 1.",
    );
  const name = text(w.name, "Workspace name");
  if (
    !Array.isArray(w.connections) ||
    w.connections.length < 1 ||
    w.connections.length > 20
  )
    throw Error("Include between 1 and 20 connections.");
  const ids = new Set<string>();
  let totalBuckets = 0;
  const connections = w.connections.map((item, index) => {
    const label = `Connection ${index + 1}`;
    const c = record(item, label);
    fields(
      c,
      [
        "id",
        "name",
        "provider",
        "endpoint",
        "region",
        "credentials",
        "buckets",
        "pathStyle",
        "allowInsecure",
      ],
      label,
    );
    const id = text(c.id, `${label} id`, 64);
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id))
      throw Error(
        "Connection IDs must be unique and use letters, numbers, hyphens, or underscores.",
      );
    ids.add(id);
    const credentials = record(c.credentials, `${label} credentials`);
    fields(
      credentials,
      ["accessKey", "secretKey", "sessionToken", "expiresAt"],
      `${label} credentials`,
    );
    if (!Array.isArray(c.buckets) || !c.buckets.length || c.buckets.length > 50)
      throw Error(`${label} must specify between 1 and 50 buckets.`);
    const buckets = c.buckets.map((b) => text(b, `${label} bucket`, 255));
    if (
      buckets.some((b) => /[\\/\s]/.test(b)) ||
      new Set(buckets).size !== buckets.length
    )
      throw Error(
        `${label} buckets must be unique names without slashes or whitespace.`,
      );
    totalBuckets += buckets.length;
    if (totalBuckets > 100)
      throw Error("A workspace can include at most 100 buckets in total.");
    let config: ConnectionDocument;
    try {
      config = parseConnectionJson(
        JSON.stringify({
          name: text(c.name, `${label} name`),
          provider: c.provider,
          endpoint: c.endpoint,
          region: c.region,
          ...credentials,
          bucket: buckets[0],
          pathStyle: c.pathStyle,
          allowInsecure: c.allowInsecure,
        }),
      );
    } catch (e) {
      throw Error(`${label}: ${(e as Error).message}`);
    }
    return {
      ...config,
      id,
      buckets,
      ...(typeof credentials.expiresAt === "string"
        ? { expiresAt: credentials.expiresAt }
        : {}),
    };
  });
  return { kind: "3am.dock.workspace", version: 1, name, connections };
}
export function assertFresh(connection: WorkspaceConnection) {
  if (connection.expiresAt && Date.parse(connection.expiresAt) <= Date.now())
    throw Error("Credentials expired. Import a fresh workspace configuration.");
}
export const workspaceTemplate = `kind: 3am.dock.workspace
version: 1
name: Team assets
connections:
  - id: team-assets
    name: Team assets storage
    provider: AWS S3
    endpoint: https://s3.eu-central-1.amazonaws.com
    region: eu-central-1
    buckets:
      - example-assets
    credentials:
      accessKey: YOUR_ACCESS_KEY_ID
      secretKey: YOUR_SECRET_ACCESS_KEY
      # sessionToken: YOUR_SESSION_TOKEN
      # expiresAt: "2099-01-01T00:00:00Z"
    pathStyle: true
    allowInsecure: false
`;
