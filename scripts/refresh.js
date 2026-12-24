// Full-autopilot multi-source refresh for Loot Drop (zero Claude quota needed, zero user tracking).
// 1. Epic Games Store official API (UK free games + upcoming mystery games)
// 2. GamerPower API (free games + free in-game loot across PC, console and mobile + live GBP worth)
// 3. Steam Store UK (native GBP featured specials under £15, tiered discount bar by price)
// 4. IsThereAnyDeal API v2 (optional free ITAD_API_KEY for native UK GBP PC deals + All Time Low flags, under £15)
// 5. CheapShark API + live USD->GBP FX (PC deals under £15, tiered discount/review bar by price)
// 6. Nintendo UK eShop official search API (Switch games under £15, tiered discount bar by price)
// 7. HotUKDeals UK Gaming RSS (UK console, retail and PC bargains under £15 or free)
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

function underBracket(gbp) {
  const n = Number(gbp);
  if (!(n > 0)) return 'Cheap';
  if (n <= 1.8) return 'Under £2';
  if (n <= 2.75) return 'Under £3';
  if (n <= 4.6) return 'Under £5';
  if (n <= 9.2) return 'Under £10';
  return `Under £${Math.ceil(n + 1)}`;
}

function priceTier(gbp) {
  const n = Number(gbp);
  if (!(n > 0)) return 'u5';
  if (n <= 5) return 'u5';
  if (n <= 10) return 'u10';
  return 'u15';
}

async function fetchSteamUkPrices(appIds = []) {
  const out = new Map();
  const clean = [...new Set(appIds.map(id => String(id || '').replace(/\D/g, '')).filter(Boolean))];
  if (!clean.length) return out;
  for (let i = 0; i < clean.length; i += 25) {
    const chunk = clean.slice(i, i + 25);
    try {
      const res = await fetch(`https://store.steampowered.com/api/appdetails?appids=${chunk.join(',')}&cc=gb&filters=price_overview`, { headers: UA });
      if (!res.ok) continue;
      const j = await res.json();
      for (const id of chunk) {
        const po = j?.[id]?.success ? j[id]?.data?.price_overview : null;
        if (po && po.currency === 'GBP' && Number(po.final) > 0) {
          out.set(id, {
            price: Number(po.final) / 100,
            was: Number(po.initial) > Number(po.final) ? Number(po.initial) / 100 : 0,
            pct: Number(po.discount_percent || 0)
          });
        }
      }
    } catch {}
  }
  return out;
}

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

function httpsUrl(u) {
  if (typeof u !== 'string') return '';
  const s = u.trim();
  if (s.startsWith('https://')) return s;
  if (s.startsWith('//')) return 'https:' + s;
  return '';
}

function pickEpicArt(keyImages = []) {
  if (!Array.isArray(keyImages)) return {};
  const byType = t => httpsUrl(keyImages.find(k => k?.type === t && httpsUrl(k?.url))?.url);
  const img = byType('OfferImageTall') || byType('DieselStoreFrontTall') || byType('VaultClosed') || byType('Thumbnail') || byType('OfferImageWide');
  const wideImg = byType('OfferImageWide') || byType('DieselStoreFrontWide') || byType('FeaturedMedia') || byType('Thumbnail');
  return { ...(img ? { img } : {}), ...(wideImg ? { wideImg } : {}) };
}

function steamArt(appId) {
  if (!appId) return {};
  const id = String(appId).replace(/\D/g, '');
  if (!id) return {};
  return {
    img: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`,
    wideImg: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/header.jpg`
  };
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
    const art = isMystery ? { art: 'mystery' } : { ...pickEpicArt(e.keyImages), top: true };
    const origPence = Number(e.price?.totalPrice?.originalPrice || 0);
    const was = origPence > 0 ? `£${(origPence / 100).toFixed(2)}` : undefined;
    out.push({
      id: `epic-${slug(e.title)}-${ym}`,
      cat: 'game',
      kind: 'free',
      name: e.title,
      store: 'Epic',
      url,
      note: isMystery ? '24 hours only.' : 'Free to keep on Epic Games Store.',
      ...(was && !isMystery ? { was } : {}),
      ...(next && !live ? { starts: offer.startDate } : {}),
      ...(offer.endDate ? { ends: offer.endDate } : {}),
      ...art
    });
  }
  return out;
}

async function fetchGamerPower(type = 'game', limit = 40) {
  const res = await fetch(`https://www.gamerpower.com/api/giveaways?type=${encodeURIComponent(type)}&sort-by=date`);
  if (!res.ok) throw new Error(`GamerPower (${type}) API ` + res.status);
  const list = await res.json();
  if (!Array.isArray(list)) return [];
  const gbpRate = await getGbpRate();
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
    const gpImg = httpsUrl(g.image || g.thumbnail);
    const worthUsd = parseFloat(String(g.worth || '').replace(/[^0-9.]/g, ''));
    const was = worthUsd > 0 ? `~£${(worthUsd * gbpRate).toFixed(2)}` : undefined;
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
        ...(was ? { was } : {}),
        ...(gpImg ? { img: gpImg, wideImg: gpImg } : {}),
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
        ...(was ? { was } : {}),
        ...(gpImg ? { img: gpImg, wideImg: gpImg } : {}),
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
    if (!d.id || !d.name || finalPence <= 0 || finalPence > 1500) continue;
    // Wider price bands need a lower discount bar: 70%+ under £5, 50%+ under £10, 35%+ under £15.
    const minPct = finalPence <= 500 ? 70 : finalPence <= 1000 ? 50 : 35;
    if (pct < minPct) continue;
    const gbp = (finalPence / 100).toFixed(2);
    const was = origPence > finalPence ? (origPence / 100).toFixed(2) : null;
    const ends = d.discount_expiration ? new Date(Number(d.discount_expiration) * 1000).toISOString() : undefined;
    const art = steamArt(d.id);
    const wideImg = httpsUrl(d.large_capsule_image || d.header_image) || art.wideImg;
    out.push({
      id: `steam-${d.id}-${ym}`,
      cat: 'game',
      kind: 'cheap',
      name: d.name,
      store: 'Steam',
      url: `https://store.steampowered.com/app/${d.id}/`,
      note: `${pct}% off on Steam UK.`,
      price: `£${gbp}`,
      verified: true,
      priceNote: 'Verified UK Steam price.',
      tier: priceTier(gbp),
      ...(was ? { was: `£${was}` } : {}),
      ...(art.img ? { img: art.img } : {}),
      ...(wideImg ? { wideImg } : {}),
      ...(ends ? { ends } : {})
    });
    if (out.length >= 18) break;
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
    if (!(price > 0) || price > 15) continue;
    const minCut = price <= 5 ? 75 : price <= 10 ? 50 : 35;
    if (cut < minCut) continue;
    const shopName = deal.shop?.name || 'PC Store';
    const dealUrl = deal.url || '';
    if (!/^https:\/\//.test(dealUrl)) continue;
    const histAmt = Number(deal.historyLow?.amount ?? entry?.historyLow?.all?.amount ?? NaN);
    const isLow = deal.flag === 'H' || (!isNaN(histAmt) && price <= histAmt);
    const ends = parseDate(deal.expiry);
    const itadImg = httpsUrl(entry?.assets?.boxart || entry?.assets?.banner600 || entry?.assets?.banner400);
    const itadWide = httpsUrl(entry?.assets?.banner600 || entry?.assets?.banner400 || entry?.assets?.boxart);
    out.push({
      id: `itad-${slug(title)}-${ym}`,
      cat: 'game',
      kind: 'cheap',
      name: String(title).slice(0, 80),
      store: shopName,
      url: dealUrl,
      note: noOxford(`${cut}% off in UK GBP${isLow ? '. Lowest price ever recorded.' : '.'}`),
      price: `£${price.toFixed(2)}`,
      verified: true,
      priceNote: 'Verified UK store price.',
      tier: priceTier(price),
      ...(regular > price ? { was: `£${regular.toFixed(2)}` } : {}),
      ...(itadImg ? { img: itadImg } : {}),
      ...(itadWide ? { wideImg: itadWide } : {}),
      ...(ends ? { ends } : {}),
      ...(isLow ? { low: true } : {})
    });
    if (out.length >= 25) break;
  }
  return out;
}

async function fetchCheapShark() {
  const gbpRate = await getGbpRate();
  const url = 'https://www.cheapshark.com/api/1.0/deals?storeID=1&onSale=1&lowerPrice=0.01&upperPrice=17&steamRating=80&sortBy=DealRating&pageSize=40';
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error('CheapShark API ' + res.status);
  const list = await res.json();
  if (!Array.isArray(list)) return [];
  const picked = [];
  for (const d of list) {
    const savings = Math.round(Number(d.savings || 0));
    const revs = Number(d.steamRatingCount || 0);
    // Loosest possible bar just to gather candidates; the real per-tier check happens once we know the verified UK price.
    if (savings < 35 || revs < 500) continue;
    if (String(d.storeID) !== '1' || !d.steamAppID) continue;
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
  const steamIds = picked.filter(d => String(d.storeID) === '1' && d.steamAppID).map(d => d.steamAppID);
  const steamUkMap = await fetchSteamUkPrices(steamIds);
  const out = [];
  for (const d of picked) {
    const savings = Math.round(Number(d.savings || 0));
    const revs = Number(d.steamRatingCount || 0);
    const store = CS_STORES[String(d.storeID)];
    const saleUsd = Number(d.salePrice);
    const everUsd = lowMap.get(String(d.gameID));
    const isLow = everUsd > 0 && saleUsd <= everUsd + 0.01;
    const ukSteam = steamUkMap.get(String(d.steamAppID));
    if (!ukSteam || ukSteam.price <= 0 || ukSteam.price > 15) continue;
    const minSavings = ukSteam.price <= 5 ? 75 : ukSteam.price <= 10 ? 50 : 35;
    const minRevs = ukSteam.price <= 5 ? 1500 : ukSteam.price <= 10 ? 1000 : 500;
    if (savings < minSavings || revs < minRevs) continue;
    const price = `£${ukSteam.price.toFixed(2)}`;
    const was = ukSteam.was > ukSteam.price ? `£${ukSteam.was.toFixed(2)}` : undefined;
    const verified = true;
    const priceNote = 'Verified UK Steam price.';
    const dealUrl = `https://store.steampowered.com/app/${d.steamAppID}/`;
    const art = d.steamAppID ? steamArt(d.steamAppID) : (httpsUrl(d.thumb) ? { img: httpsUrl(d.thumb), wideImg: httpsUrl(d.thumb) } : {});
    const rating = Number(d.steamRatingPercent) || 0;
    const pctShow = ukSteam?.pct || savings;
    out.push({
      id: `cs-${slug(d.title)}-${ym}`,
      cat: 'game',
      kind: 'cheap',
      name: d.title,
      store,
      url: dealUrl,
      note: `${pctShow}% off. ${d.steamRatingText || 'Well reviewed'} on Steam.`,
      price,
      verified,
      priceNote,
      tier: priceTier(ukSteam.price),
      ...(was ? { was } : {}),
      fans: revs,
      ...(rating > 0 ? { rating } : {}),
      ...art,
      ...(isLow ? { low: true } : {})
    });
  }
  return out;
}

async function fetchSwitchRange(priceLo, priceHi, pctLo) {
  const url = `https://searching.nintendo-europe.com/en/select?q=*&fq=type:GAME%20AND%20price_has_discount_b:true%20AND%20price_discounted_f:[${priceLo}%20TO%20${priceHi}]%20AND%20price_discount_percentage_f:[${pctLo}%20TO%2099]&sort=price_discount_percentage_f%20desc&rows=30&wt=json`;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error('Nintendo UK API ' + res.status);
  const docs = (await res.json())?.response?.docs || [];
  const out = [];
  for (const d of docs) {
    const title = String(d.title || '').replace(/®|™/g, '').trim();
    const price = Number(d.price_discounted_f);
    const was = Number(d.price_regular_f);
    const pct = Math.round(Number(d.price_discount_percentage_f || 0));
    if (!title || !(price > 0) || price > priceHi || was < 15) continue;
    const path = String(d.url || '').startsWith('/') ? d.url : '/' + d.url;
    const is18 = Number(d.age_rating_value) >= 18;
    const swImg = httpsUrl(d.image_url_sq_s || d.image_url || d.image_url_h2x1_s);
    const swWide = httpsUrl(d.image_url_h2x1_s || d.image_url || d.image_url_sq_s);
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
      verified: true,
      priceNote: 'Verified UK eShop price.',
      was: `£${was.toFixed(2)}`,
      tier: priceTier(price),
      ...(swImg ? { img: swImg } : {}),
      ...(swWide ? { wideImg: swWide } : {}),
      ...(is18 ? { cw: '18+ / Mature' } : {})
    });
  }
  return out;
}

async function fetchSwitch() {
  const [u5, u10, u15] = await Promise.all([
    fetchSwitchRange('0.5', '5', 75),
    fetchSwitchRange('5.01', '10', 50),
    fetchSwitchRange('10.01', '15', 35)
  ]);
  return [...u5, ...u10, ...u15].slice(0, 18);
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
        if (isNaN(num) || num > 15) continue;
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
          ...(num > 0 ? { price: underBracket(num), verified: false, priceNote: `Spotted at £${num.toFixed(2)} on HotUKDeals UK. Check store for live price.`, tier: priceTier(num) } : {})
        };
        if (num === 0) freeOut.push(item);
        else cheapOut.push(item);
      }
    } catch {}
  }
  return { free: freeOut.slice(0, 6), cheap: cheapOut.slice(0, 12) };
}

async function fetchFanaticalBundles() {
  const res = await fetch('https://www.fanatical.com/api/algolia/bundles', { headers: UA });
  if (!res.ok) throw new Error('Fanatical Bundles API ' + res.status);
  const list = await res.json();
  if (!Array.isArray(list)) return [];
  const NON_GAME = /\b(book|ebook|comic|software|music|audio|soundtrack|elearning|course|unity|unreal|asset|rpg pdf|tabletop|font)\b/i;
  const maxValidTs = Math.floor(now / 1000) + 180 * 86400; // ignore year-3000 evergreen sentinels
  const picked = list
    .filter(b => b.type === 'bundle' && Array.isArray(b.drm) && b.drm.includes('steam') && b.price?.GBP > 0 && b.price.GBP <= 15 && !NON_GAME.test(b.name || ''))
    .sort((a, b) => Number(!!a.mystery) - Number(!!b.mystery) || Number(a.price.GBP) - Number(b.price.GBP));
  const out = [];
  for (const b of picked) {
    const gbp = Number(b.price.GBP);
    const full = Number(b.fullPrice?.GBP || 0);
    const isByo = /build-your-own/i.test(b.slug || '') || /build your own/i.test(b.name || '');
    const url = isByo ? `https://www.fanatical.com/en/pick-and-mix/${b.slug}` : `https://www.fanatical.com/en/bundle/${b.slug}`;
    const img = b.cover ? `https://cdn.fanatical.com/production/product/400x225/${b.cover}` : '';
    const ends = b.available_valid_until && b.available_valid_until > Math.floor(now / 1000) && b.available_valid_until < maxValidTs
      ? new Date(b.available_valid_until * 1000).toISOString()
      : undefined;
    const rawTiers = Array.isArray(b.bundle_tiers) ? b.bundle_tiers : [];
    const tiers = rawTiers
      .filter(t => Number(t?.price?.GBP) > 0)
      .map(t => {
        const cnt = Number(t.displayTotal || t.deliveredProducts || (Array.isArray(t.products) ? t.products.length : 0));
        const tPrice = Number(t.price.GBP);
        return {
          games: cnt,
          gbp: tPrice,
          label: cnt > 0 ? `${cnt} ${cnt === 1 ? 'game' : 'games'}` : 'Bundle tier',
          price: `£${tPrice.toFixed(2)}`
        };
      })
      .sort((a, b2) => a.gbp - b2.gbp)
      .map(({ label, price }) => ({ label, price }));
    const multiTier = tiers.length > 1 || !!b.tiered || isByo;
    const lowPrice = tiers.length ? tiers[0].price : `£${gbp.toFixed(2)}`;
    const highPrice = tiers.length > 1 ? tiers[tiers.length - 1].price : '';
    const games = Number(b.game_total || 0);
    const note = multiTier && highPrice
      ? `${b.mystery ? 'Mystery' : 'Official'} Steam key bundle on Fanatical. Tiers range from ${lowPrice} to ${highPrice} depending on how many games you pick.`
      : (b.mystery
        ? 'Official mystery Steam keys to keep forever on Fanatical.'
        : (isByo && games > 1
          ? `Pick from ${games} official Steam keys to keep forever on Fanatical.`
          : `${games > 1 ? games + ' official' : 'Official'} Steam keys to keep forever on Fanatical.`));
    out.push({
      id: `fan-bundle-${slug(b.slug || b.name)}-${ym}`,
      cat: 'bundle',
      kind: 'cheap',
      name: String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 80),
      store: 'Fanatical',
      url,
      note,
      price: `${multiTier ? 'From ' : ''}${lowPrice}`,
      verified: true,
      priceNote: multiTier ? 'Verified Fanatical UK tier prices.' : 'Verified Fanatical UK bundle price.',
      tier: priceTier(gbp),
      ...(tiers.length ? { tiers } : {}),
      ...(full > gbp + 0.5 ? { was: `£${full.toFixed(2)}` } : {}),
      ...(games > 1 ? { games } : {}),
      ...(img ? { img, wideImg: img } : {}),
      ...(ends ? { ends } : {})
    });
    if (out.length >= 16) break;
  }
  return out;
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

const sleep = ms => new Promise(r => setTimeout(r, ms));
const cleanSearchTitle = s => String(s || '')
  .replace(/\[[^\]]*\]/g, ' ')
  .replace(/\([^)]*\)/g, ' ')
  .replace(/\/\/.*$/, ' ')
  .replace(/\bpegi\s*\d+\b/gi, ' ')
  .replace(/£\s*\d+(?:\.\d+)?/g, ' ')
  .replace(/-?\d+%/g, ' ')
  .replace(/\s*[-–—]\s*(pc\/steam|steam deck verified|windows\s*\/\s*macos|xbox\s*&\s*pc|nintendo switch.*|xbox.*|ps4.*|ps5.*)$/i, ' ')
  .replace(/\b(master crafted|definitive edition|goty|game of the year|complete edition|deluxe edition|gold edition|standard edition|ultimate edition|prince'?s edition|hd remaster|remastered|remaster|special edition|director'?s cut|the complete first season|digital download|steam deck verified|windows|macos|xbox series x\|?s|xbox one|xbox game|nintendo switch game|nintendo switch|ps4\/ps5|pc\/steam|steam|ps5|ps4|xbox|switch|pc)\b/gi, ' ')
  .replace(/\s*[-–—|:/!]+\s*$/g, '')
  .replace(/\s+/g, ' ')
  .trim();

async function searchSteamOnce(q) {
  if (q.length < 2) return null;
  const target = norm(q);
  try {
    const res = await fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=gb`, { headers: UA });
    if (!res.ok) return null;
    const list = (await res.json())?.items || [];
    if (!list.length) return null;
    const tWords = new Set(target.split(' ').filter(w => w.length > 1));
    for (const c of list.slice(0, 6)) {
      const cn = norm(cleanSearchTitle(c.name || ''));
      if (!cn) continue;
      if (cn === target || cn.startsWith(target + ' ') || target.startsWith(cn + ' ')) {
        return steamArt(c.id);
      }
      const cWords = new Set(cn.split(' ').filter(w => w.length > 1));
      if (tWords.size >= 2 && cWords.size >= 2) {
        let overlap = 0;
        for (const w of tWords) if (cWords.has(w)) overlap++;
        if (overlap / Math.max(tWords.size, cWords.size) >= 0.65) {
          return steamArt(c.id);
        }
      }
    }
  } catch {}
  return null;
}

async function lookupSwitchCover(title) {
  const q = cleanSearchTitle(title);
  if (q.length < 2) return null;
  try {
    const url = `https://searching.nintendo-europe.com/en/select?q=${encodeURIComponent(q)}&fq=type:GAME&rows=5&wt=json`;
    const res = await fetch(url, { headers: UA });
    if (!res.ok) return null;
    const docs = (await res.json())?.response?.docs || [];
    const target = norm(q);
    for (const d of docs) {
      const dn = norm(String(d.title || '').replace(/®|™/g, ''));
      if (dn === target || dn.includes(target) || target.includes(dn)) {
        const img = httpsUrl(d.image_url_sq_s || d.image_url || d.image_url_h2x1_s);
        const wideImg = httpsUrl(d.image_url_h2x1_s || d.image_url || d.image_url_sq_s);
        if (img) return { img, ...(wideImg ? { wideImg } : {}) };
      }
    }
  } catch {}
  return null;
}

async function lookupCheapSharkCover(title) {
  const q = cleanSearchTitle(title);
  if (q.length < 2) return null;
  try {
    const res = await fetch(`https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(q)}&limit=5`, { headers: UA });
    if (!res.ok) return null;
    const list = await res.json();
    if (!Array.isArray(list)) return null;
    const target = norm(q);
    for (const g of list) {
      const gn = norm(cleanSearchTitle(g.external || ''));
      if (gn === target || gn.startsWith(target + ' ') || target.startsWith(gn + ' ')) {
        if (g.steamAppID) return steamArt(g.steamAppID);
        const img = httpsUrl(g.thumb);
        if (img) return { img, wideImg: img };
      }
    }
  } catch {}
  return null;
}

async function lookupCover(item, cache) {
  const q = cleanSearchTitle(item.name);
  if (!q) return null;
  const key = norm(q);
  if (cache.has(key)) return cache.get(key);

  let art = await searchSteamOnce(q);
  // Bundle / multi-game fallback (e.g. "Limbo / Inside", "Tomb Raider: Legend + Anniversary", "Metro Saga Bundle")
  if (!art && /[+/]|bundle|saga/i.test(q)) {
    const sub = q.split(/[+/]/)[0].replace(/\b(bundle|saga|collection|trilogy|pack)\b/gi, '').trim();
    if (sub.length >= 3 && norm(sub) !== key) {
      art = await searchSteamOnce(sub);
    }
  }
  if (!art && item.platform === 'switch') {
    art = await lookupSwitchCover(q);
  }
  if (!art) {
    art = await lookupCheapSharkCover(q);
  }
  cache.set(key, art || null);
  return art || null;
}

async function enrichCovers(items) {
  const cache = new Map();
  // Seed cache with any covers we already have so multi-store duplicates match instantly
  for (const item of items) {
    if (item.img && item.cat === 'game') {
      const k = norm(cleanSearchTitle(item.name));
      if (k && !cache.has(k)) cache.set(k, { img: item.img, ...(item.wideImg ? { wideImg: item.wideImg } : {}) });
    }
  }
  let enriched = 0;
  let lookups = 0;
  for (const item of items) {
    if (item.img) continue;
    if (item.cat === 'money' || /mystery game/i.test(item.name || '')) continue;
    const steamMatch = String(item.url || '').match(/store\.steampowered\.com\/app\/(\d+)/i);
    if (steamMatch) {
      Object.assign(item, steamArt(steamMatch[1]));
      enriched++;
      continue;
    }
    const k = norm(cleanSearchTitle(item.name));
    if (cache.has(k)) {
      const hit = cache.get(k);
      if (hit?.img) {
        item.img = hit.img;
        if (hit.wideImg && !item.wideImg) item.wideImg = hit.wideImg;
        enriched++;
      }
      continue;
    }
    if (lookups >= 100) continue;
    lookups++;
    const art = await lookupCover(item, cache);
    if (art?.img) {
      item.img = art.img;
      if (art.wideImg && !item.wideImg) item.wideImg = art.wideImg;
      enriched++;
    }
    await sleep(90);
  }
  return enriched;
}

(async () => {
  const cur = JSON.parse(fs.readFileSync(DEALS_PATH, 'utf8'));
  const existing = (Array.isArray(cur.items) ? cur.items : []).filter(i => !(Date.parse(i.ends) <= now) && !String(i.url || '').includes('cheapshark.com/redirect'));

  const seenKeys = new Set(existing.map(i => `${norm(i.name)}|${i.platform || 'pc'}`));
  const seenIds = new Set(existing.map(i => i.id));
  const addedFree = [];
  const addedCheap = [];
  const addedBundles = [];
  const addedMoney = [];

  function pushUnique(found, bucket) {
    for (const item of found) {
      const key = `${norm(item.name)}|${item.platform || 'pc'}`;
      if (seenIds.has(item.id) || seenKeys.has(key)) {
        const match = existing.find(x => x.id === item.id || `${norm(x.name)}|${x.platform || 'pc'}` === key);
        if (match) {
          if (item.low) match.low = true;
          if (item.img && !match.img) match.img = item.img;
          if (item.wideImg && !match.wideImg) match.wideImg = item.wideImg;
          if (item.rating && !match.rating) match.rating = item.rating;
          if (item.was && !match.was) match.was = item.was;
          if (item.tiers && item.tiers.length) match.tiers = item.tiers;
          if (item.verified === true || (item.price && match.verified !== true)) {
            if (item.price) match.price = item.price;
            if (item.was) match.was = item.was;
            else if (item.verified === false && String(match.was || '').startsWith('~£')) delete match.was;
            if (typeof item.verified === 'boolean') match.verified = item.verified;
            if (item.priceNote) match.priceNote = item.priceNote;
            if (item.cat === 'bundle' && item.note) match.note = item.note;
          }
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
    ['Nintendo UK', fetchSwitch, addedCheap],
    ['Fanatical bundles', fetchFanaticalBundles, addedBundles]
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
    ? [...addedFree, ...existing.slice(0, firstCheapIdx), ...addedCheap, ...existing.slice(firstCheapIdx), ...addedBundles, ...addedMoney]
    : [...addedFree, ...existing, ...addedCheap, ...addedBundles, ...addedMoney];

  // Clean up any legacy unverified ~£ or HotUKDeals prices already in deals.json
  for (const item of nextItems) {
    if (item.kind !== 'cheap') continue;
    const id = String(item.id || '');
    if (typeof item.verified !== 'boolean') {
      if (String(item.price || '').startsWith('~£')) {
        const n = parseFloat(String(item.price).replace(/[^0-9.]/g, ''));
        if (n > 0) item.price = underBracket(n * 1.08);
        if (String(item.was || '').startsWith('~£')) delete item.was;
        item.verified = false;
        item.priceNote = 'Estimated from USD. Check store for exact UK price.';
      } else if (id.startsWith('hukd-')) {
        const n = parseFloat(String(item.price || '').replace(/[^0-9.]/g, ''));
        if (n > 0 && !String(item.price).startsWith('Under ')) {
          item.price = underBracket(n);
          item.priceNote = `Spotted at £${n.toFixed(2)} on HotUKDeals UK. Check store for live price.`;
        }
        item.verified = false;
      } else if (id.startsWith('steam-') || id.startsWith('switch-') || id.startsWith('itad-') || id.startsWith('fan-bundle-')) {
        item.verified = true;
      }
    }
  }

  // Keep the stronger Under £5 bargains ahead of the wider Under £10/£15 tiers without disturbing free, bundle or money items.
  const TIER_RANK = { u5: 0, u10: 1, u15: 2 };
  const cheapIdxs = nextItems.reduce((acc, item, i) => {
    if (item.cat === 'game' && item.kind === 'cheap') acc.push(i);
    return acc;
  }, []);
  const sortedCheap = cheapIdxs
    .map(i => nextItems[i])
    .map((item, order) => ({ item, order, rank: TIER_RANK[item.tier] ?? 0 }))
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map(x => x.item);
  cheapIdxs.forEach((i, j) => { nextItems[i] = sortedCheap[j]; });

  const coversAdded = await enrichCovers(nextItems);

  const out = {
    checked: new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    ...(freeWorth ? { freeWorth } : {}),
    items: nextItems
  };
  fs.writeFileSync(DEALS_PATH, JSON.stringify(out, null, 1) + '\n', 'utf8');
  const withImg = nextItems.filter(i => i.img).length;
  console.log(`Refresh complete: +${addedFree.length} free, +${addedCheap.length} cheap, +${addedBundles.length} bundles, +${addedMoney.length} loot, ${hoyoUpdated + geminiUpdated} code lists updated, +${coversAdded} covers (${withImg}/${nextItems.length} have art), ${(cur.items || []).length - existing.length} expired, ${nextItems.length} total.`);
})();
