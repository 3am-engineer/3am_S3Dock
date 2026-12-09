# Connection examples

These are templates and setup snippets, not real credentials.

1. Choose a provider in `connections/` and replace its placeholders, or run a matching generator from `snippets/`.
2. CLI snippets require AWS CLI v2 and Python 3, and an already-configured AWS CLI-compatible profile. Set the profile, endpoint, region, and optional bucket at the top. For an AWS SSO profile, sign in with `aws sso login --profile <your-profile>` first.
3. Environment snippets read `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and optional `AWS_SESSION_TOKEN` from the existing environment. They work with S3 credentials from the selected provider.
4. Python snippets require boto3 and use an existing profile.
5. Paste the resulting JSON into **Connect storage → Connection JSON**, or import a `.json` file.

The generated JSON contains credentials. Keep it private. The app does not persist it and does not renew temporary credentials automatically. Bucket-scoped credentials should include the optional `bucket` field. All script methods are tested with isolated synthetic credentials; no real account is read by those tests.

All generators are defined in `src/connectionConfig.ts` and tested by `src/connectionConfig.test.ts`.

References: [AWS CLI export-credentials](https://docs.aws.amazon.com/cli/latest/reference/configure/export-credentials.html), [Cloudflare R2 AWS CLI](https://developers.cloudflare.com/r2/examples/aws/aws-cli/).
