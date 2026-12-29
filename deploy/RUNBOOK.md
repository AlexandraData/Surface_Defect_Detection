# Runbook: put the app on AWS and keep it running

You do the console steps, the scripts in `deploy/` do the rest. Read a whole step before you start it.
Labels in the AWS console change often: if a button has another name, search the console for the service
(EC2, S3, ECR, IAM, Systems Manager) and look for the same idea. If something is blocked ("Available with advanced
features", "paid plan"), stop and tell whoever helps you. Do not upgrade the account or activate advanced
features on your own: that cannot be undone.

**Fixed choices:** Region `eu-north-1` (Stockholm, the only one this account can use), one `t3.small` server
(Amazon Linux 2023), domain `surfacedefects.dev` at Cloudflare, database on the same server.

## Before you start

- **Use Git Bash for the scripts.** In VS Code: Terminal, New Terminal, pick **Git Bash** in the drop-down next to the `+`.
  In the PowerShell terminal `bash` is Microsoft's WSL launcher and does not work. From PowerShell you can also run
  `& "C:\Program Files\Git\bin\bash.exe" deploy/release.sh`.
- **In Git Bash, a name that starts with `/` is rewritten into a Windows path** (`/surface/APP_BUCKET` becomes
  `C:/Program Files/Git/surface/...`) and AWS answers AccessDenied for a parameter named `C`. The scripts already guard against it.
  For a command you type yourself, put `MSYS_NO_PATHCONV=1` in front: `MSYS_NO_PATHCONV=1 aws ssm get-parameter --name /surface/APP_BUCKET ...`.
- **If the terminal says `[200~bash: command not found`,** a paste marker came along with the pasted text. Press Ctrl+C and type or paste again.
- **Never paste a secret into chat, a file in the repository or a screenshot.** That means the Anthropic key, the AWS access
  key and the passwords. You type them into the AWS console or into the `aws configure` prompt only.
- **Names to choose now** (write them down, you will paste them several times). In Git Bash:
  ```
  echo "surface-defects-app-$(openssl rand -hex 3)"      # your APP_BUCKET, for example surface-defects-app-3fa91c
  echo "surface-defects-backup-$(openssl rand -hex 3)"   # your BACKUP_BUCKET
  ```
- **Your account number (ACCOUNT_ID):** 12 digits. It is the number at the start of the console web address, and it is shown
  in Settings, Projects.
- **The policy files** in `deploy/iam/` have `<PLACEHOLDERS>`. This prints one with your values filled in, ready to paste:
  ```
  ACCOUNT_ID=<12 digits> APP_BUCKET=<name> BACKUP_BUCKET=<name> bash deploy/iam/render-policy.sh server-role-policy.json
  ```

## Part 1: prepare (cheap, nothing runs yet)

### 1. Check that this account can create roles and users
- IAM, Roles, **Create role**: the page must open (do not finish). IAM, Users, **Create user**: the same.
- If either says the feature is unavailable: stop. The account may need advanced features first.

### 2. Buy the domain (your own money, about $12 to $13 a year)
- Create a free Cloudflare account. Turn on its two-step sign-in. Use a strong password from your password manager.
- Domain Registration, Register Domains, search `surfacedefects.dev`, buy it. Keep auto-renew on. WHOIS privacy is on by default.
- Nothing else yet: the DNS record comes in step 10.

### 3. Two private S3 buckets (Region Europe (Stockholm))
For each of `<APP_BUCKET>` and `<BACKUP_BUCKET>`:
1. S3, **Create bucket**, the name you chose, ACLs disabled, **Block all public access: on**, default encryption SSE-S3.
2. Permissions, Bucket policy: paste `BUCKET=<that bucket> bash deploy/iam/render-policy.sh bucket-policy-tls-only.json` (refuses plain http).

Only on `<BACKUP_BUCKET>`: Management, **Create lifecycle rule**: prefix `postgres/`, expire current versions after **30 days**,
delete incomplete uploads after 7 days (this is `deploy/iam/s3-lifecycle-backups.json`).

### 4. Two container repositories (ECR)
ECR, Private registry, Repositories, **Create**, one named `surface-api` and one `surface-web`: tag mutability **Mutable**
(so `release.sh` can be run again after a half-finished push), scan on push **on**, encryption AES-256. In each: Lifecycle policy,
rule priority 1, Any, **Image count more than 5**, Expire (the form's default would delete images after 1 day: change it).
This is `deploy/iam/ecr-lifecycle-policy.json`: it keeps the 5 newest images.

### 5. The server's role (no keys, ever)
IAM, Roles, **Create role**: trusted entity AWS service, use case EC2, attach the managed policy
**AmazonSSMManagedInstanceCore**, name it **`surface-server-role`**. Then open it, Add permissions, **Create inline policy**,
JSON: paste `render-policy.sh server-role-policy.json` (with your values). Name it `surface-server`.
The console makes the matching *instance profile* for you.

### 6. A user that can only push images, and your PC's profile for it
1. IAM, Users, **Create user** `image-pusher`, **no** console access. Add an inline policy: paste
   `render-policy.sh image-pusher-policy.json`. No other permissions.
2. Open the user, Security credentials, **Create access key**, use case Command Line Interface. Copy both values.
3. In Git Bash or PowerShell: `aws configure --profile surface-defects`, paste the key and secret, Region `eu-north-1`, output `json`.
   **Always** `--profile surface-defects`. Your `default` profile belongs to something else.
4. Check: `aws sts get-caller-identity --profile surface-defects` shows the user `image-pusher`. And
   `aws ecr describe-repositories --profile surface-defects` must be **denied**: that proves it can only push.
5. If creating the user or the key is not possible, use AWS CloudShell instead (ask for the changed steps).

### 7. The settings and secrets (Systems Manager, Parameter Store)
Create these parameters, Standard tier. Secrets are type **SecureString** (default key), the rest **String**.
A value may only use letters, digits and `. _ : / @ + = , -`.

| Name | Type | Value |
|---|---|---|
| `/surface/POSTGRES_PASSWORD` | SecureString | `openssl rand -hex 24` |
| `/surface/IP_HASH_SALT` | SecureString | `openssl rand -hex 32` |
| `/surface/ANTHROPIC_API_KEY` | SecureString | a NEW key made for the server (below) |
| `/surface/SITE_ADDRESS` | String | `surfacedefects.dev` |
| `/surface/DAILY_BUDGET_USD` | String | `0.50` |
| `/surface/APP_BUCKET` | String | your `<APP_BUCKET>` |
| `/surface/BACKUP_BUCKET` | String | your `<BACKUP_BUCKET>` |

The new Anthropic key: in the Anthropic console create a **workspace** `surface-prod` (its geography, United States, cannot be changed
later). Spend limits belong to a workspace, not to a key: Settings, Spend limits, pick the workspace, **monthly limit about $15**.
Then create an API key `surface-prod-server` scoped to that workspace, with an expiry of at most one year, and put a calendar
reminder two weeks before it. Do not reuse the key in your local `.env`.
Check one parameter from Git Bash: `MSYS_NO_PATHCONV=1 aws ssm get-parameter --name /surface/APP_BUCKET --profile surface-defects --region eu-north-1 --query Parameter.Value --output text`.

### 8. Upload the weights, then build and publish the release
From Git Bash, in the repository, on `main` with nothing uncommitted and `git pull` done:
```
bash deploy/upload-model.sh      # the weights and their checksum go to the app bucket
bash deploy/release.sh           # builds both images, pushes them to ECR, uploads the bundle. It prints the TAG.
```
Check: ECR shows an image in each repository, tagged with that 12-character tag. S3 `<APP_BUCKET>/releases/` has the bundle.

## STOP 1: nothing above costs more than cents. The next step starts the server and uses credits (about $0.80 a day).

## Part 2: the server

### 9. Firewall, server, fixed address
1. EC2, Security Groups, **Create** `surface-web`: inbound **HTTP 80** and **HTTPS 443** from Anywhere (IPv4 and IPv6).
   **No SSH.** Outbound: leave the default.
2. EC2, **Launch instance**:
   - Name `surface-defects`. Image **Amazon Linux 2023**, architecture **64-bit (x86)**.
   - Instance type **`t3.small`** (2 GiB; `t3.micro` is too small).
   - Key pair: **Proceed without a key pair**. (You connect through the browser, not SSH.)
   - Network: the default VPC, auto-assign public IP **enable**, security group `surface-web` (existing).
   - Storage: **30 GiB gp3**, **encrypted**.
   - Advanced details: IAM instance profile **`surface-server-role`**, Metadata version **V2 only**,
     Metadata response hop limit **1** (containers cannot reach the server's AWS credentials),
     Credit specification **Standard**, Termination protection **Enable**.
3. EC2, Elastic IPs, **Allocate**, then **Associate** it with the instance. Write the address down.
   (An address that is not attached still costs money. Do not leave one unattached.)

## STOP 2: make the repository public (before the domain points at the server)
The website footer links to the source code (the AGPL asks for that). Before you flip it, have the history checked for
secrets (ask for the check). Then GitHub, Settings, Danger zone, **Change visibility**, Public.

### 10. Point the domain at the server
Cloudflare, your domain, DNS, Records, **Add record**: type `A`, name `@`, IPv4 address = the Elastic IP,
**Proxy status: DNS only (grey cloud)**, TTL Auto. Wait until your PC sees it: `nslookup surfacedefects.dev` shows that IP.
**Do this before step 11.** If the first start happens before DNS works, the certificate requests fail and Let's Encrypt
may block the domain for an hour.

### 11. Set up the server and deploy
EC2, select the instance, **Connect**, **Session Manager**, Connect. (If the button is grey: wait 5 minutes, and check that the
role is attached.) In that shell, with your TAG from step 8:
```
export AWS_REGION=eu-north-1 TAG=<your tag>
APP_BUCKET=$(aws ssm get-parameter --name /surface/APP_BUCKET --query Parameter.Value --output text)
mkdir -p /tmp/bundle && aws s3 cp s3://$APP_BUCKET/releases/bundle-$TAG.tgz /tmp/bundle.tgz && tar -xzf /tmp/bundle.tgz -C /tmp/bundle
sudo bash /tmp/bundle/deploy/server-setup.sh --dry-run     # read what it will do
sudo bash /tmp/bundle/deploy/server-setup.sh               # installs docker, 2 GB swap, updates, the backup timer
sudo surface-deploy $TAG                                    # pulls the images, checks the weights, starts, waits for healthy
```
Expect the last line: `release <TAG> is running and healthy`.

### 12. Check everything
- `https://surfacedefects.dev` opens with a padlock; `http://` redirects to `https://`.
- `https://surfacedefects.dev/api/health` says `"model_loaded":true`.
- On the site: detect an example image; click Summarize with Claude (one real call, a fraction of a cent); open Ask AI,
  send a message, reload the page: the chat is still there (it is in the database).
- The footer's "Source code" link opens the public repository.
- Reboot test: `sudo reboot` in the Session Manager shell, wait 3 minutes: the site comes back by itself.
- Backup: `sudo systemctl start surface-backup.service`, then S3 `<BACKUP_BUCKET>/postgres/` has a `.dump` file.
  Then prove it restores: `sudo bash /opt/surface/current/deploy/restore.sh check` ends with `OK`.
- Day 2: Billing shows the credits went down by about $0.80 per day. If much faster, stop the server (below) and investigate.

## Everyday operations

All server commands run in a Session Manager shell. `D` below is
`cd /opt/surface/current && sudo docker compose -p surface-defects --env-file /opt/surface/env/.env -f compose.yaml -f compose.prod.yaml`.

| I want to | Do this |
|---|---|
| Release a new version | PC, Git Bash, on `main` after the pull request is merged: `bash deploy/release.sh`. Server: `sudo surface-deploy <tag>`. |
| Go back to the previous version | `sudo surface-deploy $(cat /opt/surface/previous_tag)`. A failed deploy already goes back by itself. |
| See what runs | `D ps` |
| Read the logs | `D logs --tail 100 api` (or `web`, `db`) |
| Change a setting or secret | Change the parameter in Parameter Store, then `sudo surface-deploy $(cat /opt/surface/current_tag)` |
| Rotate the Anthropic key | New key in the Anthropic console, update `/surface/ANTHROPIC_API_KEY`, redeploy as above, delete the old key |
| See the usage and the AI cost | `sudo bash /opt/surface/current/deploy/usage.sh` (counts only: requests, tokens, cost per day, visitors) |
| Prove a backup works | `sudo bash /opt/surface/current/deploy/restore.sh check` |
| Bring back lost data | `sudo bash /opt/surface/current/deploy/restore.sh replace postgres/<file>.dump --i-understand-this-overwrites-live-data` |
| Stop paying for the server | EC2, Instance state, **Stop** (the disk and the Elastic IP still cost about $6 a month). Start it again the same way. |
| Check the memory | `free -m` (the swap should be mostly unused) and `sudo docker stats --no-stream` |

## When something is wrong

| Symptom | Likely cause and fix |
|---|---|
| Session Manager button is grey | The role is not attached, or the agent has not registered yet. Wait 5 minutes, check EC2, Actions, Security, Modify IAM role. |
| `surface-deploy` says the release was not found | `release.sh` did not finish. Run it again and use the tag it prints. |
| `surface-deploy` fails at "Parameter Store" | A parameter is missing or has a character that is not allowed. The message names it. |
| `release.sh` pushes the layers, then `403 Forbidden` on a `HEAD` request to `.../manifests/sha256:...` | `image-pusher` lacks `ecr:BatchGetImage` (docker checks the manifest before it pushes it). Add it from `deploy/iam/image-pusher-policy.json`. |
| `release.sh`: "there are uncommitted changes" | By design: commit through a pull request, merge, `git pull`, run it again. |
| `aws ssm get-parameter` from Git Bash says AccessDenied on `parameter/C` | Git Bash rewrote the `/surface/...` name. Put `MSYS_NO_PATHCONV=1` in front. |
| Weights do not match their checksum | Run `bash deploy/upload-model.sh` again, then deploy. |
| The site shows a certificate warning | The DNS record is missing or wrong, or port 80 is closed. `D logs --tail 50 web`. Fix DNS first. |
| `/api/health` says `model_loaded: false` | The weights are missing: `ls -l /opt/surface/models`. Deploy again. |
| AccessDenied in a script | The role policy differs from `deploy/iam/server-role-policy.json`. Compare and fix. |
| The server runs out of memory | `free -m`, then `D logs --tail 50 api`. Do not just raise the limits: ask first. |

## Tearing everything down
Only when you are done with the project. In this order: EC2 (disable termination protection, terminate), release the Elastic IP,
delete the two ECR repositories, empty and delete the two S3 buckets, delete the Parameter Store parameters, delete the role
and the `image-pusher` user (and its access key), delete the security group. Check Billing the next day.
