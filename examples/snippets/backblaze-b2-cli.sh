# Requires AWS CLI v2 and Python 3 (macOS / Linux).
# Use an existing profile. For AWS SSO, first run:
# aws sso login --profile YOUR_PROFILE
# For Backblaze B2, set the endpoint and region to your actual values.
export TM_PROFILE="b2"
export TM_ENDPOINT="https://s3.us-west-004.backblazeb2.com"
export TM_REGION="us-west-004"
export TM_BUCKET=""  # Optional: a bucket for restricted credentials

aws configure export-credentials --profile "$TM_PROFILE" --format process |
python3 -c '
import json, os, sys
c = json.load(sys.stdin)
print(json.dumps({
    "name": os.environ.get("TM_NAME", "Backblaze B2"),
    "provider": "Backblaze B2",
    "endpoint": os.environ.get("TM_ENDPOINT", "https://s3.us-west-004.backblazeb2.com"),
    "region": os.environ.get("TM_REGION", "us-west-004"),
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
