# Requires AWS CLI v2 and Python 3 (macOS / Linux).
# Use an existing profile. For AWS SSO, first run:
# aws sso login --profile YOUR_PROFILE
# For DigitalOcean Spaces, set the endpoint and region to your actual values.
export TM_PROFILE="spaces"
export TM_ENDPOINT="https://nyc3.digitaloceanspaces.com"
export TM_REGION="nyc3"
export TM_BUCKET=""  # Optional: a bucket for restricted credentials

aws configure export-credentials --profile "$TM_PROFILE" --format process |
python3 -c '
import json, os, sys
c = json.load(sys.stdin)
print(json.dumps({
    "name": os.environ.get("TM_NAME", "DigitalOcean Spaces"),
    "provider": "DigitalOcean Spaces",
    "endpoint": os.environ.get("TM_ENDPOINT", "https://nyc3.digitaloceanspaces.com"),
    "region": os.environ.get("TM_REGION", "nyc3"),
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
