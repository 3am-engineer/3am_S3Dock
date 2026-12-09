# Requires Python 3. Uses credentials already in your environment:
# AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, optional AWS_SESSION_TOKEN.
# For AWS S3, use its S3 access keys in those environment variables.
export TM_ENDPOINT="https://s3.us-east-1.amazonaws.com"
export TM_REGION="us-east-1"
export TM_BUCKET=""

python3 - <<'PY'
import json, os
print(json.dumps({
    "name": os.environ.get("TM_NAME", "AWS S3"),
    "provider": "AWS S3",
    "endpoint": os.environ.get("TM_ENDPOINT", "https://s3.us-east-1.amazonaws.com"),
    "region": os.environ.get("TM_REGION", "us-east-1"),
    "bucket": os.environ.get("TM_BUCKET", ""),
    "pathStyle": True,
    "allowInsecure": False,
    "accessKey": os.environ["AWS_ACCESS_KEY_ID"],
    "secretKey": os.environ["AWS_SECRET_ACCESS_KEY"],
    "sessionToken": os.environ.get("AWS_SESSION_TOKEN", "")
}, indent=2))
PY
# Paste the JSON output into 3am_S3Dock → Connection JSON.
