/** Display the wordmark without its large transparent outer margins. */
export default function BrandLogo({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`dock-wordmark ${className}`}
      viewBox="40 165 2090 400"
      role="img"
      aria-label="3am_S3Dock"
    >
      <image href="/brand/s3dock-logo.png" width="2172" height="724" />
    </svg>
  );
}
