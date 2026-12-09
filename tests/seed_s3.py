"""Seed a disposable LOCAL Moto server. Never points at cloud storage."""
from pathlib import Path
from tempfile import gettempdir
import boto3
from botocore.config import Config

s3 = boto3.client('s3', endpoint_url='http://127.0.0.1:5199', region_name='us-east-1', aws_access_key_id='s3dock-test', aws_secret_access_key='local-test-only', config=Config(s3={'addressing_style': 'path'}))
for bucket in ['s3dock-qa', 's3dock-pagination']:
    if bucket not in [b['Name'] for b in s3.list_buckets()['Buckets']]:
        s3.create_bucket(Bucket=bucket)
s3.put_bucket_versioning(Bucket='s3dock-qa', VersioningConfiguration={'Status':'Enabled'})
s3.put_object(Bucket='s3dock-qa', Key='readme.txt', Body=b'Original test content', ContentType='text/plain')
s3.put_object(Bucket='s3dock-qa', Key='readme.txt', Body=b'3am_S3Dock native integration test\n', ContentType='text/plain', Metadata={'purpose':'local-integration-test'})
s3.put_object(Bucket='s3dock-qa', Key='images/app-icon.png', Body=Path('src-tauri/icons/128x128.png').read_bytes(), ContentType='image/png')
s3.put_object(Bucket='s3dock-qa', Key='images/東京 launch +%/sample.txt', Body=b'Unicode and reserved characters', ContentType='text/plain')
for i in range(505):
    s3.put_object(Bucket='s3dock-pagination', Key=f'object-{i:04}.txt', Body=b'pagination fixture')
for i in range(505):
    s3.put_object(Bucket='s3dock-pagination', Key=f'nested/object-{i:04}.txt', Body=b'nested pagination fixture')
(Path(gettempdir()) / 's3dock-upload-test.txt').write_text('Uploaded from 3am_S3Dock\n')
(Path(gettempdir()) / 's3dock-multipart-test.bin').write_bytes(b'S3DOCKQA' * (9 * 1024 * 1024 // 8))
print('Seeded 2 local buckets; 505 pagination objects; image, Unicode key, and version fixtures.')
