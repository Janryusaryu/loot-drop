// Refreshes deals.json daily from free public APIs (Epic Games Store + GamerPower).
// Keeps hand-curated deals and existing ids intact so OneSignal never double-notifies.
const fs = require('fs');

const DEALS_PATH = 'deals.json';
const now = Date.now();
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const slug = s => norm(s).replace(/\s+/g, '-').slice(0, 40);
const cleanTitle = t => String(t || '')
  .replace(/\s*\([^)]*(giveaway|free|steam|epic|gog|xbox|ps4|ps5|playstation|switch|mobile|android|ios|itch\.io)[^)]*\)/gi, '')
  .replace(/\s*Giveaway$/i, '')
  .trim();

function detectPlatformAndStore(platformsStr = '') {
  const p = platformsStr.toLowerCase();
  if (p.includes('android') || p.includes('ios')) {
    return { platform: 'mobile', store: p.includes('epic') ? 'Epic Mobile' : (p.includes('google') ? 'Google Play' : 'Mobile') };
  }
  if (p.includes('nintendo') || p.includes('switch')) return { platform: 'switch', store: 'Nintendo eShop' };
  if (p.includes('playstation') || p.includes('ps5') || p.includes('ps4')) return { platform: 'ps', store: 'PlayStation Store' };
  if (p.includes('xbox')) return { platform: 'xbox', store: 'Xbox Store' };
  if (p.includes('steam')) return { store: 'Steam' };
  if (p.includes('epic')) return { store: 'Epic' };
  if (p.includes('gog')) return { store: 'GOG' };
  if (p.includes('itch')) return { store: 'itch.io' };
  return { store: 'PC' };
}

function parseDate(s) {
  if (!s || s === 'N/A') return undefined;
  const iso = s.includes('T') ? s : s.replace(' ', 'T') + 'Z';
  const ms = Date.parse(iso);
  return isNaN(ms) ? undefined : new Date(ms).toISOString();
}

async function fetchEpic() {
  const res = await fetch('https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-GB&country=GB&allowCountries=GB');
  if (!res.ok) throw new Error('Epic API ' + res.status);
  const data = await res.json();
  const els = data?.data?.Catalog?.searchStore?.elements || [];
  const out = [];
  const ym = new Date(now).toISOString().slice(0, 7);
  for (const e of els) {
    const live = e.promotions?.promotionalOffers?.[0]?.promotionalOffers?.find(o => o.discountSetting?.discountPercentage === 0);
    const next = e.promotions?.upcomingPromotionalOffers?.[0]?.promotionalOffers?.find(o => o.discountSetting?.discountPercentage === 0);
    const offer = live || next;
    if (!offer) continue;
    const isMystery = /mystery game/i.test(e.title || '');
    const pageSlug = e.catalogNs?.mappings?.[0]?.pageSlug || e.productSlug;
    const url = pageSlug && !isMystery ? `https://store.epicgames.com/en-US/p/${pageSlug}` : 'https://store.epicgames.com/en-US/free-games';
    const item = {
      id: `epic-${slug(e.title)}-${ym}`,
      cat: 'game',
      kind: 'free',
      name: e.title,
      store: 'Epic',
      url,
      note: isMystery ? '24 hours only.' : 'Free to keep on Epic Games Store.',
      ...(next && !live ? { starts: offer.startDate } : {}),
      ...(offer.endDate ? { ends: offer.endDate } : {}),
      ...(isMystery ? { art: 'mystery' } : { top: true })
    };
    out.push(item);
  }
  return out;
}

async function fetchGamerPower() {
  const res = await fetch('https://www.gamerpower.com/api/giveaways?type=game&sort-by=date');
  if (!res.ok) throw new Error('GamerPower API ' + res.status);
  const list = await res.json();
  if (!Array.isArray(list)) return [];
  const out = [];
  const MAJOR = /(steam|epic|gog|xbox|playstation|ps4|ps5|nintendo|switch|android|ios|ubisoft|ea |origin|battle\.net|prime|amazon|humble|fanatical)/i;
  const maxAgeMs = 14 * 864e5;
  for (const g of list) {
    if (g.status && g.status.toLowerCase() !== 'active') continue;
    const plats = g.platforms || '';
    if (!MAJOR.test(plats)) continue;
    const ends = parseDate(g.end_date);
    if (ends && Date.parse(ends) <= now) continue;
    const pub = parseDate(g.published_date);
    if (!ends && pub && now - Date.parse(pub) > maxAgeMs) continue;
    const name = cleanTitle(g.title);
    if (!name) continue;
    const { platform, store } = detectPlatformAndStore(plats);
    const note = (g.description || '').split(/(?<=[.!?])\s+/)[0]?.slice(0, 120) || 'Free game giveaway.';
    const item = {
      id: `gp-${g.id}`,
      cat: 'game',
      kind: 'free',
      ...(platform ? { platform } : {}),
      name,
      store,
      url: g.open_giveaway_url || g.gamerpower_url,
      note: note.replace(/,\s+and\b/g, ' and'),
      ...(ends ? { ends } : {})
    };
    out.push(item);
  }
  return out;
}

(async () => {
  const cur = JSON.parse(fs.readFileSync(DEALS_PATH, 'utf8'));
  const existing = (Array.isArray(cur.items) ? cur.items : []).filter(i => !(Date.parse(i.ends) <= now));

  const seenKeys = new Set(existing.map(i => `${norm(i.name)}|${i.platform || 'pc'}`));
  const seenIds = new Set(existing.map(i => i.id));
  const added = [];

  for (const [label, fn] of [['Epic', fetchEpic], ['GamerPower', fetchGamerPower]]) {
    try {
      const found = await fn();
      for (const item of found) {
        const key = `${norm(item.name)}|${item.platform || 'pc'}`;
        if (seenIds.has(item.id) || seenKeys.has(key)) continue;
        // Avoid duplicating Epic mystery placeholder if one is already queued
        if (/mystery game/i.test(item.name) && existing.some(x => /mystery game/i.test(x.name))) continue;
        seenIds.add(item.id);
        seenKeys.add(key);
        added.push(item);
      }
    } catch (e) {
      console.error(`${label} fetch failed:`, e.message);
    }
  }

  const nextItems = [...added, ...existing];
  const changed = added.length > 0 || nextItems.length !== (cur.items || []).length;
  const out = {
    checked: new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    items: nextItems
  };
  fs.writeFileSync(DEALS_PATH, JSON.stringify(out, null, 1) + '\n', 'utf8');
  console.log(`Refresh complete: +${added.length} added, ${(cur.items || []).length - existing.length} expired, ${nextItems.length} total (changed=${changed})`);
})();
