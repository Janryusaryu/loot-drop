# Loot Drop

A static web app on GitHub Pages, plus push notifications sent by `.github/workflows/notify.yml`.

- The daily job edits `deals.json` only, then commits to `main`. That commit updates the site and triggers notifications.
- Keep an item's `id` the same while its deal carries on. New ids count as new deals and send a notification.
- After changing `sw.js` or the files it saves, raise `loot-v1` to the next number.
- Keep the gold, teal and cream colours with Bungee and Outfit fonts. Keep text short.
- Never write "free generator", account seller, grey-market key or survey sites into `deals.json`. Some people using this are teenagers.
- Never commit phone codes or the private key. Never print them in logs: this repo's logs are public.
- Never put a comma before "and" in app text.
