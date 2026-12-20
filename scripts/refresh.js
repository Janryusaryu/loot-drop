// Full-autopilot multi-source refresh for Loot Drop (zero Claude quota needed, zero user tracking).
// 1. Epic Games Store official API (UK free games + upcoming mystery games)
// 2. GamerPower API (free games + free in-game loot across PC, console and mobile + live GBP worth)
// 3. Steam Store UK (native GBP featured specials under £5 at 70%+ off)
// 4. IsThereAnyDeal API v2 (optional free ITAD_API_KEY for native UK GBP PC deals + All Time Low flags)
// 5. CheapShark API + live USD->GBP FX (top 75%+ off PC deals under ~£5)
// 6. Nintendo UK eShop official search API (75%+ off Switch games under £5)
// 7. HotUKDeals UK Gaming RSS (UK console, retail and PC bargains under £5 or free)
// 8. hoyo-codes.seria.moe (active redeem codes for Genshin, HSR and ZZZ)
// 9. Optional Gemini API (free tier with Google Search) for extra UK console sales + codes
// Keeps hand-curated deals and existing ids intact so OneSignal never double-notifies.
const fs = require('fs');

const DEALS_PATH = 'deals.json';
const UA = { 'User-Agent': 'LootDrop/1.1 (https://janryusaryu.github.io/loot-drop/)' };
const now = Date.now();
const ym = new Date(now).toISOString().slice(0, 7);
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const slug = s => norm(s).replace(/\s+/g, '-').slice(0, 40);
const noOxford = s => String(s || '').replace(/,\s+and\b/g, ' and');
const cleanTitle = t => String(t || '')
  .replace(/\s*\([^)]*(giveaway|free|steam|epic|gog|xbox|ps4|ps5|playstation|switch|mobile|android|ios|itch\.?io)[^)]*\)/gi, '')
  .replace(/\s*Giveaway$/i, '')
  .trim();

let cachedGbpRate = null;
async function getGbpRate() {
  if (cachedGbpRate) return cachedGbpRate;
  cachedGbpRate = 0.79;
  try {
    const fx = await fetch('https://open.er-api.com/v6/latest/USD').then(r => r.json());
    if (fx?.rates?.GBP > 0.5 && fx?.rates?.GBP < 1.2) cachedGbpRate = fx.rates.GBP;
  } catch {}
  return cachedGbpRate;
}

const CS_STORES = {
  '1': 'Steam', '2': 'GamersGate', '3': 'Green Man Gaming', '7': 'GOG', '11': 'Humble',
  '13': 'Ubisoft', '15': 'Fanatical', '21': 'WinGameStore', '23': 'GameBillet',
  '25': 'Epic', '27': 'Gamesplanet'
};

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
  const els = (await res.json())?.data?.Catalog?.searchStore?.elements || [];
  const out = [];
  for (const e of els) {
    const live = e.promotions?.promotionalOffers?.[0]?.promotionalOffers?.find(o => o.discountSetting?.discountPercentage === 0);
    const next = e.promotions?.upcomingPromotionalOffers?.[0]?.promotionalOffers?.find(o => o.discountSetting?.discountPercentage === 0);
    const offer = live || next;
    if (!offer) continue;
    const isMystery = /mystery game/i.test(e.title || '');
    const pageSlug = e.catalogNs?.mappings?.[0]?.pageSlug || e.productSlug;
    const url = pageSlug && !isMystery ? `https://store.epicgames.com/en-US/p/${pageSlug}` : 'https://store.epicgames.com/en-US/free-games';
    out.push({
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
    });
  }
  return out;
}

async function fetchGamerPower(type = 'game', limit = 40) {
  const res = await fetch(`https://www.gamerpower.com/api/giveaways?type=${encodeURIComponent(type)}&sort-by=date`);
  if (!res.ok) throw new Error(`GamerPower (${type}) API ` + res.status);
  const list = await res.json();
  if (!Array.isArray(list)) return [];
  const MAJOR = /(steam|epic|gog|xbox|playstation|ps4|ps5|nintendo|switch|android|ios|ubisoft|ea |origin|battle\.net|prime|amazon|humble|fanatical|itch\.io)/i;
  const maxAgeMs = 14 * 864e5;
  const out = [];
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
    const note = (g.description || '').split(/(?<=[.!?])\s+/)[0]?.slice(0, 120) || (type === 'loot' ? 'Free in-game loot or DLC.' : 'Free game giveaway.');
    if (type === 'loot') {
      out.push({
        id: `gp-loot-${g.id}`,
        cat: 'money',
        kind: 'free',
        ...(platform ? { platform } : {}),
        game: store,
        name,
        url: g.open_giveaway_url || g.gamerpower_url,
        note: noOxford(note),
        ...(ends ? { ends } : {})
      });
    } else {
      out.push({
        id: `gp-${g.id}`,
        cat: 'game',
        kind: 'free',
        ...(platform ? { platform } : {}),
        name,
        store,
        url: g.open_giveaway_url || g.gamerpower_url,
        note: noOxford(note),
        ...(ends ? { ends } : {})
      });
    }
    if (out.length >= limit) break;
  }
  return out;
}

async function fetchGamerPowerWorth() {
  try {
    const res = await fetch('https://www.gamerpower.com/api/worth');
    if (!res.ok) return null;
    const j = await res.json();
    const count = Number(j?.active_giveaways_number || 0);
    const usd = parseFloat(String(j?.worth_estimation_usd || '0').replace(/[^0-9.]/g, ''));
    if (!(count > 0) || !(usd > 0)) return null;
    const gbpRate = await getGbpRate();
    return { count, gbp: Math.round(usd * gbpRate) };
  } catch {
    return null;
  }
}

async function fetchSteamUK() {
  const res = await fetch('https://store.steampowered.com/api/featuredcategories?cc=gb&l=english', { headers: UA });
  if (!res.ok) throw new Error('Steam UK API ' + res.status);
  const items = (await res.json())?.specials?.items || [];
  const out = [];
  for (const d of items) {
    const pct = Number(d.discount_percent || 0);
    const finalPence = Number(d.final_price || 0);
    const origPence = Number(d.original_price || 0);
    if (!d.id || !d.name || pct < 70 || finalPence <= 0 || finalPence > 500) continue;
    const gbp = (finalPence / 100).toFixed(2);
    const was = origPence > finalPence ? (origPence / 100).toFixed(2) : null;
    const ends = d.discount_expiration ? new Date(Number(d.discount_expiration) * 1000).toISOString() : undefined;
    out.push({
      id: `steam-${d.id}-${ym}`,
      cat: 'game',
      kind: 'cheap',
      name: d.name,
      store: 'Steam',
      url: `https://store.steampowered.com/app/${d.id}/`,
      note: `${pct}% off on Steam UK.`,
      price: `£${gbp}`,
      ...(was ? { was: `£${was}` } : {}),
      ...(ends ? { ends } : {})
    });
    if (out.length >= 12) break;
  }
  return out;
}

async function fetchITAD() {
  const key = (process.env.ITAD_API_KEY || '').trim();
  if (!key) {
    console.log('ITAD_API_KEY not set — skipping IsThereAnyDeal UK check.');
    return [];
  }
  const url = 'https://api.isthereanydeal.com/deals/v2?country=GB&limit=40&sort=-cut&mature=false';
  const res = await fetch(url, { headers: { ...UA, 'ITAD-API-Key': key } });
  if (!res.ok) throw new Error('IsThereAnyDeal API ' + res.status);
  const list = (await res.json())?.list || [];
  const out = [];
  for (const entry of list) {
    const deal = entry?.deal;
    const title = entry?.title;
    if (!title || !deal) continue;
    const price = Number(deal.price?.amount);
    const regular = Number(deal.regular?.amount);
    const cut = Math.round(Number(deal.cut || 0));
    if (!(price > 0) || price > 5 || cut < 75) continue;
    const shopName = deal.shop?.name || 'PC Store';
    const dealUrl = deal.url || '';
    if (!/^https:\/\//.test(dealUrl)) continue;
    const histAmt = Number(deal.historyLow?.amount ?? entry?.historyLow?.all?.amount ?? NaN);
    const isLow = deal.flag === 'H' || (!isNaN(histAmt) && price <= histAmt);
    const ends = parseDate(deal.expiry);
    out.push({
      id: `itad-${slug(title)}-${ym}`,
      cat: 'game',
      kind: 'cheap',
      name: String(title).slice(0, 80),
      store: shopName,
      url: dealUrl,
      note: noOxford(`${cut}% off in UK GBP${isLow ? '. Lowest price ever recorded.' : '.'}`),
      price: `£${price.toFixed(2)}`,
      ...(regular > price ? { was: `£${regular.toFixed(2)}` } : {}),
      ...(ends ? { ends } : {}),
      ...(isLow ? { low: true } : {})
    });
    if (out.length >= 25) break;
  }
  return out;
}

async function fetchCheapShark() {
  const gbpRate = await getGbpRate();
  const storeIDs = Object.keys(CS_STORES).join(',');
  const url = `https://www.cheapshark.com/api/1.0/deals?storeID=${storeIDs}&onSale=1&lowerPrice=0.01&upperPrice=5.8&steamRating=80&sortBy=DealRating&pageSize=40`;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error('CheapShark API ' + res.status);
  const list = await res.json();
  if (!Array.isArray(list)) return [];
  const picked = [];
  for (const d of list) {
    const savings = Math.round(Number(d.savings || 0));
    const revs = Number(d.steamRatingCount || 0);
    if (savings < 75 || revs < 1500) continue;
    if (!CS_STORES[String(d.storeID)]) continue;
    picked.push(d);
    if (picked.length >= 25) break;
  }
  const lowMap = new Map();
  const ids = [...new Set(picked.map(d => d.gameID).filter(Boolean))];
  if (ids.length) {
    try {
      const gRes = await fetch(`https://www.cheapshark.com/api/1.0/games?ids=${ids.join(',')}`, { headers: UA });
      if (gRes.ok) {
        const gJson = await gRes.json();
        for (const [gid, info] of Object.entries(gJson || {})) {
          const ever = Number(info?.cheapestPriceEver?.price);
          if (ever > 0) lowMap.set(String(gid), ever);
        }
      }
    } catch {}
  }
  const out = [];
  for (const d of picked) {
    const savings = Math.round(Number(d.savings || 0));
    const revs = Number(d.steamRatingCount || 0);
    const store = CS_STORES[String(d.storeID)];
    const saleUsd = Number(d.salePrice);
    const everUsd = lowMap.get(String(d.gameID));
    const isLow = everUsd > 0 && saleUsd <= everUsd + 0.01;
    const gbp = (saleUsd * gbpRate).toFixed(2);
    const was = (Number(d.normalPrice) * gbpRate).toFixed(2);
    const dealUrl = d.storeID === '1' && d.steamAppID
      ? `https://store.steampowered.com/app/${d.steamAppID}/`
      : `https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(d.dealID)}`;
    out.push({
      id: `cs-${slug(d.title)}-${ym}`,
      cat: 'game',
      kind: 'cheap',
      name: d.title,
      store,
      url: dealUrl,
      note: `${savings}% off (about £${gbp} in UK). ${d.steamRatingText || 'Well reviewed'} on Steam.`,
      price: `~£${gbp}`,
      was: `~£${was}`,
      fans: revs,
      ...(isLow ? { low: true } : {})
    });
  }
  return out;
}

async function fetchSwitch() {
  const url = 'https://searching.nintendo-europe.com/en/select?q=*&fq=type:GAME%20AND%20price_has_discount_b:true%20AND%20price_discounted_f:[0.5%20TO%205]%20AND%20price_discount_percentage_f:[75%20TO%2099]&sort=price_discount_percentage_f%20desc&rows=30&wt=json';
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error('Nintendo UK API ' + res.status);
  const docs = (await res.json())?.response?.docs || [];
  const out = [];
  for (const d of docs) {
    const title = String(d.title || '').replace(/®|™/g, '').trim();
    const price = Number(d.price_discounted_f);
    const was = Number(d.price_regular_f);
    const pct = Math.round(Number(d.price_discount_percentage_f || 0));
    if (!title || !(price > 0) || price > 5 || was < 15) continue;
    const path = String(d.url || '').startsWith('/') ? d.url : '/' + d.url;
    const is18 = Number(d.age_rating_value) >= 18;
    out.push({
      id: `switch-${slug(title)}-${ym}`,
      cat: 'game',
      kind: 'cheap',
      platform: 'switch',
      name: title,
      store: 'Nintendo eShop',
      url: `https://www.nintendo.com${path}`,
      note: `${pct}% off on UK eShop. Switch deal.`,
      price: `£${price.toFixed(2)}`,
      was: `£${was.toFixed(2)}`,
      ...(is18 ? { cw: '18+ / Mature' } : {})
    });
    if (out.length >= 12) break;
  }
  return out;
}

async function fetchHotUKDeals() {
  const freeOut = [];
  const cheapOut = [];
  const seen = new Set();
  const feeds = [
    'https://www.hotukdeals.com/rss/tag/gaming',
    'https://www.hotukdeals.com/rss/hot',
    'https://www.hotukdeals.com/rss/new'
  ];
  for (const feed of feeds) {
    try {
      const res = await fetch(feed, { headers: UA });
      if (!res.ok) continue;
      const xml = await res.text();
      for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const block = m[1];
        const cat = (block.match(/<category>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/category>/) || [])[1] || '';
        const titleRaw = (block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/) || [])[1] || '';
        const link = (block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '';
        const priceStr = (block.match(/price="([^"]+)"/) || [])[1] || '';
        const merch = (block.match(/pepper:merchant[^>]*name="([^"]+)"/) || [])[1] || '';
        if (!/gaming/i.test(cat) && !/(ps4|ps5|playstation|xbox|nintendo|switch|eshop|steam|epic games|gog)/i.test(titleRaw)) continue;
        if (/(controller|headset|console|subscription|gift card|top-?up|membership|mouse|keyboard|chair|monitor|desk|tea towel|cooker|cable|charger|case|ssd|nvme|graphics card|gpu|laptop|vpn|iceland|turkey|argentina|brazil|egypt|nigeria|colombia|eneba|cdkeys|gamivo|kinguin|g2a|instant gaming)/i.test(titleRaw)) continue;
        const num = priceStr.toLowerCase() === 'free' ? 0 : parseFloat(priceStr.replace(/[^0-9.]/g, ''));
        if (isNaN(num) || num > 5) continue;
        const hay = titleRaw + ' ' + merch;
        let platform;
        if (/(ps5|ps4|playstation)/i.test(hay)) platform = 'ps';
        else if (/xbox/i.test(hay)) platform = 'xbox';
        else if (/(switch|nintendo|eshop)/i.test(hay)) platform = 'switch';
        else if (/(steam|epic|gog|pc)/i.test(hay)) platform = undefined;
        else continue;
        const clean = titleRaw.replace(/^\d+°\s*-\s*/, '').replace(/\s*\([^)]*£[^)]*\)/g, '').trim();
        if (!clean || seen.has(norm(clean)) || !/^https:\/\//.test(link)) continue;
        seen.add(norm(clean));
        const item = {
          id: `hukd-${platform || 'pc'}-${slug(clean)}-${ym}`,
          cat: 'game',
          kind: num === 0 ? 'free' : 'cheap',
          ...(platform ? { platform } : {}),
          name: clean.slice(0, 80),
          store: merch || (platform === 'ps' ? 'PlayStation Store' : platform === 'xbox' ? 'Xbox Store' : platform === 'switch' ? 'Nintendo eShop' : 'UK Deal'),
          url: link,
          note: 'Spotted on HotUKDeals UK.',
          ...(num > 0 ? { price: `£${num.toFixed(2)}` } : {})
        };
        if (num === 0) freeOut.push(item);
        else cheapOut.push(item);
      }
    } catch {}
  }
  return { free: freeOut.slice(0, 6), cheap: cheapOut.slice(0, 12) };
}

const HOYO = [
  { api: 'genshin', id: 'genshin-codes-2026-12', game: 'Genshin Impact', unit: 'Primogems', redeem: c => `https://genshin.hoyoverse.com/en/gift?code=${c}`, starter: 'GENSHINGIFT' },
  { api: 'hkrpg', id: 'hsr-codes-2026-12', game: 'Honkai: Star Rail', unit: 'Stellar Jade', redeem: c => `https://hsr.hoyoverse.com/gift?code=${c}`, starter: 'STARRAILGIFT' },
  { api: 'nap', id: 'zzz-codes-2026-12', game: 'Zenless Zone Zero', unit: 'Polychrome', redeem: c => `https://zenless.hoyoverse.com/redemption?code=${c}`, starter: 'ZENLESSGIFT' }
];

async function refreshHoyoCodes(existing) {
  let updated = 0;
  for (const h of HOYO) {
    const target = existing.find(i => i.id === h.id);
    if (!target) continue;
    try {
      const res = await fetch(`https://hoyo-codes.seria.moe/codes?game=${h.api}`);
      if (!res.ok) continue;
      const list = (await res.json())?.codes || [];
      const active = list.filter(c => c.status === 'OK' && c.code);
      if (!active.length) continue;
      const oldMap = new Map((target.codes || []).map(c => [String(c.code).toUpperCase(), c]));
      const merged = active.map(c => {
        const up = String(c.code).toUpperCase();
        const prev = oldMap.get(up);
        const gives = (c.rewards || '').split(';').map(r => r.replace(/\*(\d+)/, ' ×$1').trim()).filter(Boolean).slice(0, 2).join(', ') || 'In-game rewards';
        return {
          code: c.code,
          gives: prev?.gives || gives,
          url: h.redeem(encodeURIComponent(c.code)),
          type: up === h.starter ? 'starter' : (prev ? prev.type : 'new')
        };
      });
      const prevCodes = (target.codes || []).map(c => c.code).sort().join(',');
      const nextCodes = merged.map(c => c.code).sort().join(',');
      if (prevCodes !== nextCodes) {
        target.codes = merged;
        target.note = `${merged.length} active codes. Auto-checked daily.`;
        updated++;
      }
    } catch (e) {
      console.error(`hoyo-codes (${h.api}) failed:`, e.message);
    }
  }
  return updated;
}

async function fetchGeminiExtras(existing) {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) {
    console.log('GEMINI_API_KEY not set — skipping AI console/codes check.');
    return { added: [], updated: 0 };
  }
  const today = new Date(now).toISOString().slice(0, 10);
  const prompt = `Today is ${today} (UK). Search the live web and return ONLY valid JSON (no markdown fences) with this shape:
{
  "consoleDeals": [
    {"platform":"ps|xbox|switch","name":"Game Title","store":"PlayStation Store|Xbox Store|Nintendo eShop","url":"https://...","price":"£X.XX","was":"£XX.XX","ends":"YYYY-MM-DDT23:59:00Z","note":"Short note under 90 chars, no comma before and.","cw":false}
  ],
  "codes": {
    "Silver Palace": [{"code":"CODE","gives":"Reward","type":"new|livestream|older"}],
    "Wuthering Waves": [{"code":"CODE","gives":"Reward","type":"new|starter|older"}]
  }
}
Rules:
- Up to 4 standout UK console deals under £5 (PlayStation Store, Xbox Store or Nintendo eShop) that are live right now.
- Only official store URLs (playstation.com, xbox.com, nintendo.com). Never scam/generator/survey sites.
- Set "cw": "18+ / Mature" if a game is PEGI 18, otherwise omit "cw".`;

  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }]
    })
  });
  if (!res.ok) throw new Error('Gemini API ' + res.status);
  const j = await res.json();
  const raw = j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return { added: [], updated: 0 };
  const parsed = JSON.parse(match[0]);

  const BAD = /generator|survey|free-?robux|free-?vbucks/i;
  const added = [];
  for (const d of (parsed.consoleDeals || [])) {
    if (!['ps', 'xbox', 'switch'].includes(d.platform)) continue;
    if (!d.name || !/^https:\/\//.test(d.url || '') || BAD.test(d.url)) continue;
    const item = {
      id: `${d.platform}-${slug(d.name)}-${ym}`,
      cat: 'game',
      kind: 'cheap',
      platform: d.platform,
      name: String(d.name).slice(0, 80),
      store: d.store || (d.platform === 'ps' ? 'PlayStation Store' : d.platform === 'xbox' ? 'Xbox Store' : 'Nintendo eShop'),
      url: d.url,
      note: noOxford(String(d.note || 'UK console sale.').slice(0, 110)),
      price: String(d.price || 'Cheap').slice(0, 12),
      ...(d.was ? { was: String(d.was).slice(0, 12) } : {}),
      ...(parseDate(d.ends) ? { ends: parseDate(d.ends) } : {}),
      ...(d.cw ? { cw: typeof d.cw === 'string' ? d.cw : '18+ / Mature' } : {})
    };
    added.push(item);
  }

  let updated = 0;
  for (const [gameName, codeList] of Object.entries(parsed.codes || {})) {
    if (!Array.isArray(codeList) || !codeList.length) continue;
    const target = existing.find(i => i.cat === 'money' && norm(i.game) === norm(gameName));
    if (!target) continue;
    const existingSet = new Set((target.codes || []).map(c => String(c.code).toUpperCase()));
    let addedHere = 0;
    for (const c of codeList) {
      if (!c.code || existingSet.has(String(c.code).toUpperCase())) continue;
      target.codes = target.codes || [];
      target.codes.unshift({
        code: String(c.code).trim(),
        gives: noOxford(String(c.gives || 'In-game rewards').slice(0, 80)),
        type: ['livestream', 'new', 'event', 'starter', 'older'].includes(c.type) ? c.type : 'new'
      });
      existingSet.add(String(c.code).toUpperCase());
      addedHere++;
    }
    if (addedHere) updated++;
  }
  return { added, updated };
}

(async () => {
  const cur = JSON.parse(fs.readFileSync(DEALS_PATH, 'utf8'));
  const existing = (Array.isArray(cur.items) ? cur.items : []).filter(i => !(Date.parse(i.ends) <= now));

  const seenKeys = new Set(existing.map(i => `${norm(i.name)}|${i.platform || 'pc'}`));
  const seenIds = new Set(existing.map(i => i.id));
  const addedFree = [];
  const addedCheap = [];
  const addedMoney = [];

  function pushUnique(found, bucket) {
    for (const item of found) {
      const key = `${norm(item.name)}|${item.platform || 'pc'}`;
      if (seenIds.has(item.id) || seenKeys.has(key)) {
        if (item.low) {
          const match = existing.find(x => x.id === item.id || `${norm(x.name)}|${x.platform || 'pc'}` === key);
          if (match) match.low = true;
        }
        continue;
      }
      if (/mystery game/i.test(item.name) && existing.some(x => /mystery game/i.test(x.name))) continue;
      seenIds.add(item.id);
      seenKeys.add(key);
      bucket.push(item);
    }
  }

  for (const [label, fn, bucket] of [
    ['Epic', fetchEpic, addedFree],
    ['GamerPower games', () => fetchGamerPower('game', 40), addedFree],
    ['GamerPower loot', () => fetchGamerPower('loot', 10), addedMoney],
    ['Steam UK', fetchSteamUK, addedCheap],
    ['IsThereAnyDeal UK', fetchITAD, addedCheap],
    ['CheapShark', fetchCheapShark, addedCheap],
    ['Nintendo UK', fetchSwitch, addedCheap]
  ]) {
    try {
      const found = await fn();
      pushUnique(found, bucket);
    } catch (e) {
      console.error(`${label} fetch failed:`, e.message);
    }
  }

  try {
    const hukd = await fetchHotUKDeals();
    pushUnique(hukd.free, addedFree);
    pushUnique(hukd.cheap, addedCheap);
  } catch (e) {
    console.error('HotUKDeals fetch failed:', e.message);
  }

  const freeWorth = (await fetchGamerPowerWorth()) || cur.freeWorth || undefined;
  const hoyoUpdated = await refreshHoyoCodes(existing);
  let geminiUpdated = 0;
  try {
    const g = await fetchGeminiExtras(existing);
    geminiUpdated = g.updated;
    pushUnique(g.added, addedCheap);
  } catch (e) {
    console.error('Gemini extras failed:', e.message);
  }

  const firstCheapIdx = existing.findIndex(i => i.cat === 'game' && i.kind === 'cheap');
  const nextItems = firstCheapIdx >= 0
    ? [...addedFree, ...existing.slice(0, firstCheapIdx), ...addedCheap, ...existing.slice(firstCheapIdx), ...addedMoney]
    : [...addedFree, ...existing, ...addedCheap, ...addedMoney];

  const out = {
    checked: new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    ...(freeWorth ? { freeWorth } : {}),
    items: nextItems
  };
  fs.writeFileSync(DEALS_PATH, JSON.stringify(out, null, 1) + '\n', 'utf8');
  console.log(`Refresh complete: +${addedFree.length} free, +${addedCheap.length} cheap, +${addedMoney.length} loot, ${hoyoUpdated + geminiUpdated} code lists updated, ${(cur.items || []).length - existing.length} expired, ${nextItems.length} total.`);
})();
