# Requires AWS CLI v2 and Python 3 (macOS / Linux).
# Use an existing profile. For AWS SSO, first run:
# aws sso login --profile YOUR_PROFILE
# For AWS S3, set the endpoint and region to your actual values.
export TM_PROFILE="default"
export TM_ENDPOINT="https://s3.us-east-1.amazonaws.com"
export TM_REGION="us-east-1"
export TM_BUCKET=""  # Optional: a bucket for restricted credentials

aws configure export-credentials --profile "$TM_PROFILE" --format process |
python3 -c '
import json, os, sys
c = json.load(sys.stdin)
print(json.dumps({
    "name": os.environ.get("TM_NAME", "AWS S3"),
    "provider": "AWS S3",
    "endpoint": os.environ.get("TM_ENDPOINT", "https://s3.us-east-1.amazonaws.com"),
    "region": os.environ.get("TM_REGION", "us-east-1"),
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
