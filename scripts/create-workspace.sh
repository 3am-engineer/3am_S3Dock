#!/bin/bash
# Export an AWS CLI profile to a private workspace file.
set -euo pipefail
workspace_target="${1:?Usage: create-workspace.sh OUTPUT BUCKET REGION [PROFILE]}"
bucket="${2:?Specify a bucket}"
region="${3:?Specify its AWS region}"
profile="${4:-${AWS_PROFILE:-default}}"
umask 077
aws configure export-credentials --profile "$profile" --format process |
python3 -c '
import json, os, sys
credentials = json.load(sys.stdin)
value = {
  "kind": "3am.dock.workspace", "version": 1, "name": sys.argv[2],
  "connections": [{
    "id": "aws-s3", "name": sys.argv[2], "provider": "AWS S3",
    "endpoint": f"https://s3.{sys.argv[3]}.amazonaws.com", "region": sys.argv[3],
    "buckets": [sys.argv[2]], "pathStyle": True, "allowInsecure": False,
    "credentials": {
      "accessKey": credentials["AccessKeyId"], "secretKey": credentials["SecretAccessKey"],
      "sessionToken": credentials.get("SessionToken", ""),
      **({"expiresAt": credentials["Expiration"]} if credentials.get("Expiration") else {})
    }
  }]
}
# Exclusive creation prevents overwriting an existing configuration.
fd = os.open(sys.argv[1], os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, "w") as output:
    json.dump(value, output, indent=2)
    output.write("\n")
print("Created private workspace file. Open it with 3am_S3Dock.")
' "$workspace_target" "$bucket" "$region"
