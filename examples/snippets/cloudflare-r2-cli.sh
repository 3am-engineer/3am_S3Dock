# Requires AWS CLI v2 and Python 3 (macOS / Linux).
# Use an existing profile. For AWS SSO, first run:
# aws sso login --profile YOUR_PROFILE
# For Cloudflare R2, set the endpoint and region to your actual values.
export TM_PROFILE="r2"
export TM_ENDPOINT="https://YOUR_ACCOUNT_ID.r2.cloudflarestorage.com"
export TM_REGION="auto"
export TM_BUCKET=""  # Optional: a bucket for restricted credentials

aws configure export-credentials --profile "$TM_PROFILE" --format process |
python3 -c '
import json, os, sys
c = json.load(sys.stdin)
print(json.dumps({
    "name": os.environ.get("TM_NAME", "Cloudflare R2"),
    "provider": "Cloudflare R2",
    "endpoint": os.environ.get("TM_ENDPOINT", "https://YOUR_ACCOUNT_ID.r2.cloudflarestorage.com"),
    "region": os.environ.get("TM_REGION", "auto"),
    "bucket": os.environ.get("TM_BUCKET", ""),
    "pathStyle": True,
    "allowInsecure": False,
    "accessKey": c["AccessKeyId"],
    "secretKey": c["SecretAccessKey"],
    "sessionToken": c.get("SessionToken", ""),
    "expiresAt": c.get("Expiration")
}, indent=2))
'
# Paste the JSON output into 3am_S3Dock → Connection JSON.
