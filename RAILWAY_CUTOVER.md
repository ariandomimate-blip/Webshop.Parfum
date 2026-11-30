# Railway preparation — ATG-Parfums.com

- Canonical production domain: `https://atg-parfums.com`
- GitHub repository: `ariandomimate-blip/Webshop.Parfum`
- Branch: `main`
- Runtime: Node.js 20+, `npm install`, `npm start`.

## Safe first deployment

Set the app's public/canonical URL to `https://atg-parfums.com` using the environment variable supported by the current server code. Keep all Telegram credentials empty until the Telegram integration is deliberately migrated. Keep Render running during preparation.

Never commit API keys, payment credentials, Telegram tokens, or webhook secrets. Transfer secrets only through Railway's encrypted Variables interface after confirming the corresponding integration and its owner.
