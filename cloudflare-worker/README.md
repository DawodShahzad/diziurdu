# Cloudflare D1 Worker Bundle

Deploy this folder directly to your free Cloudflare account to run the API at the edge with native D1 bindings (5M reads/day, 100k writes/day, 5 GB storage free).

## 3-Step Deploy

```bash
cd cloudflare-worker
npx wrangler d1 create diziurdu-db
# Copy the returned database_id into wrangler.toml, then initialize tables:
npx wrangler d1 execute diziurdu-db --remote --file=./schema.sql
npx wrangler deploy
```

Once deployed, either:
- Set `CLOUDFLARE_WORKER_URL="https://diziurdu-api-worker.<your-subdomain>.workers.dev"` in your server secrets, **or**
- Set `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, and `CLOUDFLARE_API_TOKEN` directly in your server secrets to use the built-in Express D1 proxy without deploying a Worker.
