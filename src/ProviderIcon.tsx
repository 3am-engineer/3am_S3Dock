import { Link2 } from "lucide-react";

const artwork: Record<string, string> = {
  "AWS S3": "aws.svg",
  "Cloudflare R2": "cloudflare.svg",
  MinIO: "minio.svg",
  "Backblaze B2": "backblaze.svg",
  "DigitalOcean Spaces": "digitalocean.svg",
};

/** Provider-owned artwork, bundled locally; never fetched from a logo CDN at runtime. */
export default function ProviderIcon({
  provider,
  size = 20,
}: {
  provider: string;
  size?: number;
}) {
  const asset = artwork[provider];
  if (!asset) return <Link2 size={size} aria-hidden="true" />;
  return (
    <span
      className="provider-logo"
      style={{ width: size * 1.45, height: size }}
      aria-hidden="true"
    >
      <img src={`/brand/providers/${asset}`} alt="" draggable={false} />
    </span>
  );
}
