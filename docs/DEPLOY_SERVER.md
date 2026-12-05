# Deploying Taint Zero on Google Cloud

From an empty Google Cloud account to a live app that redeploys itself when you push a tag.

## What you will have at the end

- **One small server on Google Cloud** (Mumbai) that runs the three backend services: the **agents**, the **evidence service** and **Demo Bank**. They stay on all the time and keep their data on the server's disk.
- **The web app on Vercel**, which talks to the agents.
- **Automatic deploys**: push a tag such as `deploy-v2` and GitHub updates the server for you.

Your three addresses will look like this (the numbers are your server's IP address, with dashes):

| Service | Address |
| --- | --- |
| Agents | `https://agents.34-93-10-20.sslip.io` |
| Evidence | `https://evidence.34-93-10-20.sslip.io` |
| Demo Bank | `https://bank.34-93-10-20.sslip.io` |

`sslip.io` is a free service that turns any IP address into a web address, so you don't need to buy a domain. HTTPS certificates are set up automatically.

**Time:** about 45 minutes the first time. **Cost:** free while your Google Cloud credits last, then roughly Rs 1,300 to 1,500 a month for the server.

## Files in the repo that this guide uses

| File | What it does |
| --- | --- |
| `deploy/server-env.mjs` | Runs on your laptop. Turns the env files into server versions. Never prints a secret. |
| `deploy/setup.sh` | Runs once on the server. Installs everything, starts the three services, sets up HTTPS. |
| `deploy/update.sh` | Runs on the server for each deploy. Pulls the code, installs, restarts. |
| `deploy/ecosystem.config.cjs` | The list of services that pm2 (the process manager) keeps running. |
| `.github/workflows/deploy-server.yml` | The GitHub workflow that deploys when you push a `deploy-*` tag. |

You also need the four env files in the repo root on your laptop: `.env.agents`, `.env.evidence`, `.env.demo-bank` and `.env.web`. They hold every secret. They are ignored by git: never commit them, never paste them in chat.

**Before you start:** the `deploy/` folder and the workflow must already be on `master` on GitHub, because the server downloads them from there.

# Part A: Set up the server (once)

## Step 1. Install the tools on your Mac

Open Terminal and run:

```bash
brew install --cask google-cloud-sdk   # the gcloud command
brew install gh                         # the GitHub command (for Part B)
```

Check they work:

```bash
gcloud --version
gh --version
```

## Step 2. Create the Google Cloud project and turn on billing

1. Log in. A browser window opens; pick your Google account.

```bash
gcloud auth login
```

2. Create a project. The name must be unique across Google, so add something of your own at the end.

```bash
gcloud projects create taintzero-yourname --name="Taint Zero"
gcloud config set project taintzero-yourname
```

3. Turn on billing. New accounts get free credits, but Google still needs billing switched on.
   - Open https://console.cloud.google.com/billing and create a billing account if you don't have one.
   - To pay by **UPI**: in the billing account, open **Payment method** and add UPI. Google asks for a small prepayment first (around Rs 500 to 1,000).
   - Link the billing account to the project:

```bash
gcloud billing accounts list                  # copy the ACCOUNT_ID
gcloud billing projects link taintzero-yourname --billing-account=ACCOUNT_ID
```

4. Set a budget alert so nothing surprises you: **Billing -> Budgets & alerts -> Create budget**, amount Rs 500, alerts at 50%, 90% and 100%.

5. Turn on the Compute Engine service (it takes a minute):

```bash
gcloud services enable compute.googleapis.com
```

## Step 3. Create the server

Pick Mumbai as the default location:

```bash
gcloud config set compute/region asia-south1
gcloud config set compute/zone asia-south1-a
```

Reserve a fixed IP address, so it never changes:

```bash
gcloud compute addresses create taintzero-ip --region=asia-south1
gcloud compute addresses describe taintzero-ip --format='value(address)'
```

The second command prints your IP, for example `34.93.10.20`. **Write it down.** The rest of this guide calls it `YOUR_IP`.

Allow web traffic (ports 80 and 443) to reach the server:

```bash
gcloud compute firewall-rules create taintzero-web \
  --allow=tcp:80,tcp:443 --target-tags=taintzero-web
```

Create the server: 2 GB of memory, Ubuntu 24.04, 20 GB disk, using the fixed IP:

```bash
gcloud compute instances create taintzero \
  --machine-type=e2-small \
  --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-size=20GB --boot-disk-type=pd-balanced \
  --address=taintzero-ip --tags=taintzero-web
```

## Step 4. Make the server env files (on your laptop)

From the repo folder on your laptop, run this with your IP and your Vercel address. If the web app isn't on Vercel yet, use the address you expect (for example `https://taintzero.vercel.app`); you can fix it in Step 8.

```bash
cd ~/hackathons/Taint0
node deploy/server-env.mjs YOUR_IP https://taintzero.vercel.app
```

It writes four files next to the originals: `.env.server.agents`, `.env.server.evidence`, `.env.server.demo-bank` and `.env.server.web`. It changes only the addresses, ports and data folders. All secrets are copied as they are, and nothing is printed.

## Step 5. Put the code and the env files on the server

Log in to the server once. The first time, gcloud makes an SSH key for you; press Enter at the questions.

```bash
gcloud compute ssh taintzero
```

You are now on the server. Download the code, then log out:

```bash
git clone https://github.com/Om-Salunkhe/Taint0.git ~/Taint0
exit
```

Back on your laptop, copy the three backend env files to the server:

```bash
gcloud compute scp .env.server.agents    taintzero:~/Taint0/apps/agents/.env
gcloud compute scp .env.server.evidence  taintzero:~/Taint0/apps/evidence/.env
gcloud compute scp .env.server.demo-bank taintzero:~/Taint0/apps/demo-bank/.env
```

## Step 6. Run the setup script

This installs Node, Bun, pm2 and Caddy, starts the three services, and sets up HTTPS. It takes about five minutes.

```bash
gcloud compute ssh taintzero --command="bash ~/Taint0/deploy/setup.sh YOUR_IP"
```

At the end it prints your three addresses. If you own a domain, add it at the end instead (`setup.sh YOUR_IP example.com`) and point `agents`, `evidence` and `bank` at YOUR_IP in your domain's DNS.

## Step 7. Check that it works

Replace the dashes version of your IP below. Each should print `{"ok":true}`. The very first request can take up to a minute while the HTTPS certificate is created.

```bash
curl https://agents.34-93-10-20.sslip.io/health
curl https://evidence.34-93-10-20.sslip.io/health
curl https://bank.34-93-10-20.sslip.io/health
curl https://evidence.34-93-10-20.sslip.io/v1/attester
```

The last one must show the signer `0xbd1B2F74936df2C4EC7a08Cf14b7e99385F60Ca6`. If it doesn't, the attester key in the evidence env file is wrong.

If something fails, look at the logs:

```bash
gcloud compute ssh taintzero --command="pm2 logs --lines 50 --nostream"
```

## Step 8. Put the web app on Vercel

1. Go to https://vercel.com -> **Add New -> Project** -> import `Om-Salunkhe/Taint0`. If you can't see the repo, ask Om to import it or give Vercel access.
2. Settings:
   - **Project name:** `taintzero`
   - **Root Directory:** `apps/web`
   - **Framework:** Next.js
   - **Install Command:** `cd ../.. && bun install --frozen-lockfile`
3. **Environment Variables:** open `.env.server.web` on your laptop, copy everything, and paste it into the first box. Vercel splits it into variables.
4. Click **Deploy**.

If your Vercel address is different from the one you used in Step 4, fix it on the server:

```bash
node deploy/server-env.mjs YOUR_IP https://your-real-app.vercel.app
gcloud compute scp .env.server.evidence taintzero:~/Taint0/apps/evidence/.env
gcloud compute ssh taintzero --command="pm2 restart evidence --update-env"
```

## Step 9. Tell Reclaim where to send proofs

Reclaim sends finished bank proofs to the evidence service. Create a callback subscription (in the Reclaim developer dashboard, or with the Reclaim MCP tool the team used to make the org token) for:

```text
https://evidence.34-93-10-20.sslip.io/reclaim/callback
```

Without it, bank proofs start but never finish.

## Step 10. Try it

- Open `https://your-app.vercel.app/api/agents`. It should list Sentinel, Vanguard and Alpha.
- Open `https://your-app.vercel.app/new` and run one trade from start to end.

# Part B: Automatic deploys with GitHub Actions

When this is set up, you deploy by pushing a tag:

```bash
git tag deploy-v2 && git push origin deploy-v2
```

GitHub then logs in to the server, pulls that commit, installs and restarts the three services, and checks they are healthy. Pushing to a branch never deploys anything, and a tag on a commit that isn't on `master` is refused.

## Step 11. Make a deploy key

This is a separate key just for GitHub, so you never share your own. On your laptop:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/taintzero_deploy -N "" -C github-deploy
```

Add its public half to the server:

```bash
gcloud compute ssh taintzero --command="cat >> ~/.ssh/authorized_keys" \
  < ~/.ssh/taintzero_deploy.pub
```

Find your username on the server (you need it in the next step):

```bash
gcloud compute ssh taintzero --command="whoami"
```

## Step 12. Add three secrets to GitHub

Log in to GitHub from the terminal, then set the secrets. The repo belongs to Om, and only the owner can usually add secrets, so **Om may have to run these** (send Om the key file privately, never in a group chat).

```bash
gh auth login
gh secret set SERVER_HOST    -R Om-Salunkhe/Taint0 --body "YOUR_IP"
gh secret set SERVER_USER    -R Om-Salunkhe/Taint0 --body "YOUR_SERVER_USERNAME"
gh secret set SERVER_SSH_KEY -R Om-Salunkhe/Taint0 < ~/.ssh/taintzero_deploy
```

You can also add them in the browser: repo **Settings -> Secrets and variables -> Actions -> New repository secret**.

## Step 13. Deploy with a tag

The workflow file `.github/workflows/deploy-server.yml` must be on `master` first. Then:

```bash
git checkout master && git pull
git tag deploy-v1 && git push origin deploy-v1
gh run watch -R Om-Salunkhe/Taint0     # watch it run
```

To deploy the latest `master` without a tag, use **Actions -> Deploy to server -> Run workflow**, or:

```bash
gh workflow run deploy-server.yml -R Om-Salunkhe/Taint0
```

The web app needs none of this: Vercel redeploys it on every push to `master` by itself.

# Part C: Everyday tasks

| I want to | Run this |
| --- | --- |
| See if the services are running | `gcloud compute ssh taintzero --command="pm2 status"` |
| Read the logs | `gcloud compute ssh taintzero --command="pm2 logs --lines 100 --nostream"` |
| Restart everything | `gcloud compute ssh taintzero --command="pm2 restart all"` |
| Deploy by hand (no GitHub) | `gcloud compute ssh taintzero --command="bash ~/Taint0/deploy/update.sh"` |
| Log in to the server | `gcloud compute ssh taintzero` |

**To change a setting or a secret:** edit the matching `.env.<service>` file on your laptop, run `node deploy/server-env.mjs YOUR_IP <vercel-url>` again, copy the file with `gcloud compute scp` (Step 5), then restart that service with `pm2 restart <service> --update-env`. The services are named `agents`, `evidence` and `demo-bank`.

**To pause the server and stop paying for it:** `gcloud compute instances stop taintzero`. Start it again with `gcloud compute instances start taintzero`; the services come back on their own. While it is stopped the agents are off and the app can't trade. The fixed IP costs a little while the server is stopped.

## When something goes wrong

| What you see | What it means and what to do |
| --- | --- |
| `curl` to an address hangs or fails | The firewall rule is missing (Step 3), or Caddy is still getting the certificate. Wait a minute and try again. Check with `sudo systemctl status caddy` on the server. |
| `pm2 status` shows a service as `errored` | An env value is missing or wrong. `pm2 logs <service>` names it. |
| The agents' log says they can't reach the evidence service | `EVIDENCE_URL` in the agents env is wrong, or the evidence service is down. |
| Quotes are refused | The evidence signer doesn't match `ATTESTER_ADDRESS` (Step 7). |
| The web app says the agents aren't available (503) | `AGENTS_API_URL` on Vercel is wrong, or the agents are down. |
| The web app says `UPSTREAM_MISCONFIGURED` (502) | `API_TOKEN` (server) and `AGENTS_API_TOKEN` (Vercel) are different. |
| Bank proofs never finish | The Reclaim callback (Step 9) is missing or points at the wrong address. |
| The GitHub deploy fails at "Deploy over SSH" | A secret is missing or wrong (Step 12), or the deploy key isn't on the server (Step 11). |

## Keeping it safe

- The `.env.*` and `.env.server.*` files on your laptop hold every private key. Git ignores them. Keep a copy in a password manager and never send them in chat.
- Only ports 22 (SSH), 80 and 443 are open to the internet. The firewall blocks the services' own ports, so all traffic goes through Caddy over HTTPS.
- Keep the budget alert from Step 2. Credits run out; the alert tells you before you pay.
- The Render files in the repo (`render.yaml`, `.github/workflows/deploy-render.yml`) are not used by this setup. `render-*` tags do nothing to the server.
