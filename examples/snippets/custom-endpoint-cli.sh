# Requires AWS CLI v2 and Python 3 (macOS / Linux).
# Use an existing profile. For AWS SSO, first run:
# aws sso login --profile YOUR_PROFILE
# For Custom endpoint, set the endpoint and region to your actual values.
export TM_PROFILE="storage"
export TM_ENDPOINT="https://storage.example.com"
export TM_REGION="us-east-1"
export TM_BUCKET=""  # Optional: a bucket for restricted credentials

aws configure export-credentials --profile "$TM_PROFILE" --format process |
python3 -c '
import json, os, sys
c = json.load(sys.stdin)
print(json.dumps({
    "name": os.environ.get("TM_NAME", "Custom endpoint"),
    "provider": "Custom endpoint",
    "endpoint": os.environ.get("TM_ENDPOINT", "https://storage.example.com"),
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
