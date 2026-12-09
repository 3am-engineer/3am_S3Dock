export type Provider =
  | "AWS S3"
  | "Cloudflare R2"
  | "MinIO"
  | "Backblaze B2"
  | "DigitalOcean Spaces"
  | "Custom endpoint";
export type Connection = {
  id: string;
  name: string;
  provider: Provider;
  region: string;
  endpoint: string;
  buckets: string[];
};
export type ObjectEntry = {
  key: string;
  name: string;
  size: number;
  modified: string;
  storageClass: string;
  isFolder: boolean;
  etag: string;
};
export type ObjectPage = { objects: ObjectEntry[]; nextToken: string | null };
export type ObjectDetails = {
  size: number;
  contentType: string;
  etag: string;
  modified: string;
  storageClass: string;
  versionId: string | null;
  metadata: Record<string, string>;
};
export type Version = {
  id: string;
  modified: string;
  size: number;
  latest: boolean;
  deleted: boolean;
};
export type Transfer = {
  id: string;
  name: string;
  key: string;
  direction: "upload" | "download" | "copy";
  bytes: number;
  total: number;
  status: "active" | "completed" | "failed" | "skipped";
  error?: string;
};
export type ConnectionConfig = {
  expiresAt?: string;
  endpoint: string;
  region: string;
  accessKey: string;
  secretKey: string;
  sessionToken: string;
  pathStyle: boolean;
  allowInsecure: boolean;
  bucket: string;
};
