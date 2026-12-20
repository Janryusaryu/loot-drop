# Loot Drop

A static web app on GitHub Pages, plus OneSignal push notifications sent by `.github/workflows/notify.yml` (`scripts/notify.js`). People's picks are OneSignal tags `free`, `cheap`, `money` ("0" = off) plus `plat` (all, pc, ps, xbox, switch, mobile). The free plan allows very few tags.
- Console and mobile games carry `"platform": "ps|xbox|switch|mobile"` in `deals.json`. No platform means PC.

- The daily job edits `deals.json` only, then commits to `main`. That commit updates the site and triggers notifications.
- Keep an item's `id` the same while its deal carries on. New ids count as new deals and send a notification.
- After changing `sw.js` or the files it saves, raise `loot-v1` to the next number.
- Keep the gold, teal and cream colours with Bungee and Outfit fonts. Keep text short.
- Never write "free generator", account seller or survey scam sites into `deals.json`.
- For 18+/mature games or non-official stores, add `"cw": "18+ / Mature"` (or a short warning note) so the card is blurred and asks before opening.
- `.github/workflows/refresh.yml` (`scripts/refresh.js`) runs automatically at 17:05 UTC every day to pull freebies from Epic and GamerPower and prune expired deals, even when Claude quota is out.
- Never commit the OneSignal API key. Never print them in logs: this repo's logs are public.
- Never put a comma before "and" in app text.
