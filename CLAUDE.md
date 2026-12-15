# Loot Drop

A static web app on GitHub Pages, plus OneSignal push notifications sent by `.github/workflows/notify.yml` (`scripts/notify.js`). People's picks are OneSignal tags `free`, `cheap`, `money` ("0" = off) plus `plat` (all, pc, ps, xbox, switch, mobile). The free plan allows very few tags.
- Console and mobile games carry `"platform": "ps|xbox|switch|mobile"` in `deals.json`. No platform means PC.

- The daily job edits `deals.json` only, then commits to `main`. That commit updates the site and triggers notifications.
- Keep an item's `id` the same while its deal carries on. New ids count as new deals and send a notification.
- After changing `sw.js` or the files it saves, raise `loot-v1` to the next number.
- Keep the gold, teal and cream colours with Bungee and Outfit fonts. Keep text short.
- Never write "free generator", account seller, grey-market key or survey sites into `deals.json`. Some people using this are teenagers.
- Never commit the OneSignal API key. Never print them in logs: this repo's logs are public.
- Never put a comma before "and" in app text.
