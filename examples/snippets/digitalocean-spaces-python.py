# Python 3 + boto3. Run this as a Python script.
# Uses an existing AWS CLI-compatible profile; does not create credentials.
import json, os
import boto3

session = boto3.Session(profile_name="spaces")
credentials = session.get_credentials()
if credentials is None:
    raise RuntimeError("No credentials found for this profile")
c = credentials.get_frozen_credentials()
print(json.dumps({
    "name": os.environ.get("TM_NAME", "DigitalOcean Spaces"),
    "provider": "DigitalOcean Spaces",
    "endpoint": os.environ.get("TM_ENDPOINT", "https://nyc3.digitaloceanspaces.com"),
    "region": os.environ.get("TM_REGION", "nyc3"),
    "bucket": os.environ.get("TM_BUCKET", ""),
    "pathStyle": True,
    "allowInsecure": False,
    "accessKey": c.access_key,
    "secretKey": c.secret_key,
    "sessionToken": c.token or ""
}, indent=2))
# Paste the JSON output into 3am_S3Dock → Connection JSON.
