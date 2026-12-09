# Requires Python 3. Uses credentials already in your environment:
# AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, optional AWS_SESSION_TOKEN.
# For Backblaze B2, use its S3 access keys in those environment variables.
export TM_ENDPOINT="https://s3.us-west-004.backblazeb2.com"
export TM_REGION="us-west-004"
export TM_BUCKET=""

python3 - <<'PY'
import json, os
print(json.dumps({
    "name": os.environ.get("TM_NAME", "Backblaze B2"),
    "provider": "Backblaze B2",
    "endpoint": os.environ.get("TM_ENDPOINT", "https://s3.us-west-004.backblazeb2.com"),
    "region": os.environ.get("TM_REGION", "us-west-004"),
    "bucket": os.environ.get("TM_BUCKET", ""),
    "pathStyle": True,
    "allowInsecure": False,
    "accessKey": os.environ["AWS_ACCESS_KEY_ID"],
    "secretKey": os.environ["AWS_SECRET_ACCESS_KEY"],
    "sessionToken": os.environ.get("AWS_SESSION_TOKEN", "")
}, indent=2))
PY
# Paste the JSON output into 3am_S3Dock → Connection JSON.
