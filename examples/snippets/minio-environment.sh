# Requires Python 3. Uses credentials already in your environment:
# AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, optional AWS_SESSION_TOKEN.
# For MinIO, use its S3 access keys in those environment variables.
export TM_ENDPOINT="http://localhost:9000"
export TM_REGION="us-east-1"
export TM_BUCKET=""

python3 - <<'PY'
import json, os
print(json.dumps({
    "name": os.environ.get("TM_NAME", "MinIO"),
    "provider": "MinIO",
    "endpoint": os.environ.get("TM_ENDPOINT", "http://localhost:9000"),
    "region": os.environ.get("TM_REGION", "us-east-1"),
    "bucket": os.environ.get("TM_BUCKET", ""),
    "pathStyle": True,
    "allowInsecure": True,
    "accessKey": os.environ["AWS_ACCESS_KEY_ID"],
    "secretKey": os.environ["AWS_SECRET_ACCESS_KEY"],
    "sessionToken": os.environ.get("AWS_SESSION_TOKEN", "")
}, indent=2))
PY
# Paste the JSON output into 3am_S3Dock → Connection JSON.
