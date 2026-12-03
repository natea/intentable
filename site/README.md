# site

The landing page at [intentable.app](https://intentable.app): static files in `public/`, served by a Cloudflare Worker with static assets.

To deploy, from this folder: `wrangler deploy`. The Worker is `intentable-site`, and `intentable.app` and `www.intentable.app` are its custom domains, so the domain must be a zone in the same Cloudflare account.
