#!/bin/bash
set -euo pipefail
# Run locally to copy session-only connection JSON into 3am_S3Dock.
# This script contains no credentials and does not write credentials to disk.
bucket="${1:?Usage: copy-connection.sh BUCKET REGION [PROFILE]}"
region="${2:?Specify the AWS region}"
profile="${3:-${AWS_PROFILE:-default}}"
exec python3 - "$bucket" "$region" "$profile" <<'PY'
import json
import shutil
import subprocess
import sys

bucket, region, profile = sys.argv[1:]
if not shutil.which('aws'):
    sys.exit('AWS CLI v2 is required. Install it or add aws to PATH.')
if not shutil.which('pbcopy'):
    sys.exit('This helper uses the macOS clipboard (pbcopy).')
result = subprocess.run(
    ['aws', 'configure', 'export-credentials', '--profile', profile, '--format', 'process'],
    capture_output=True, text=True,
)
if result.returncode:
    sys.exit('Could not resolve credentials for the selected AWS profile. Check your AWS CLI login, then run this helper again.')
try:
    credentials = json.loads(result.stdout)
    connection = {
        'name': bucket,
        'provider': 'AWS S3',
        'endpoint': f'https://s3.{region}.amazonaws.com',
        'region': region,
        'bucket': bucket,
        'accessKey': credentials['AccessKeyId'],
        'secretKey': credentials['SecretAccessKey'],
        'sessionToken': credentials.get('SessionToken', ''),
        'expiresAt': credentials.get('Expiration'),
        'pathStyle': True,
        'allowInsecure': False,
    }
except (ValueError, KeyError, TypeError):
    sys.exit('AWS CLI did not return valid credentials. No connection JSON was copied.')
subprocess.run(['pbcopy'], input=json.dumps(connection, indent=2), text=True, check=True)
print('Connection JSON copied.')
print('In 3am_S3Dock: Connect with JSON → paste → Connect to storage.')
print('The clipboard contains credentials. The app keeps imported keys in session memory.')
PY
