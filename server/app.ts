import express from 'express';
import path from 'path';
import fs from 'fs';
import tls from 'tls';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import dotenv from 'dotenv';

if (!process.env.VERCEL) {
  dotenv.config({ quiet: true });
}

const app = express();

// Ensure /api responses support cross-origin browser requests and are never cached by CDN, browser HTTP cache, or service workers
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', origin ? String(origin) : '*');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, x-cloudflare-token, x-vercel-token, x-dynv6-token, x-duckdns-token, x-desec-token'
  );
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

// Vercel @vercel/node may pre-parse JSON req.body before Express sees it; prevent express.json() from waiting on a drained stream
app.use((req, _res, next) => {
  if (req.body !== undefined && typeof req.body === 'object' && !(req as any)._body) {
    (req as any)._body = true;
  }
  next();
});

app.use(express.json({ limit: '1mb' }));

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = readEnvSecret('GEMINI_API_KEY', 'GOOGLE_GENAI_API_KEY');
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const DATA_DIR = process.env.VERCEL
  ? '/tmp/openhost-data'
  : path.resolve(process.cwd(), 'data');
const SITES_FILE = path.resolve(DATA_DIR, 'published-sites.json');

interface PublishedSite {
  domain: string;
  title: string;
  htmlContent: string;
  updatedAt: string;
  visits: number;
}

function loadPublishedSites(): Record<string, PublishedSite> {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(SITES_FILE)) {
      return JSON.parse(fs.readFileSync(SITES_FILE, 'utf-8'));
    }
  } catch (err) {
    console.error('Could not load published sites:', err);
  }
  return {};
}

function savePublishedSites(sites: Record<string, PublishedSite>) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SITES_FILE, JSON.stringify(sites, null, 2), 'utf-8');
  } catch (err) {
    console.error('Could not save published sites:', err);
  }
}

const publishedSites = loadPublishedSites();

const CURATED_FREE_OPEN_DOMAINS: { tld: string; providerLabel: string }[] = [
  { tld: '.dynv6.net', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.v6.rocks', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.dns.army', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.v6.army', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.dns.navy', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.v6.navy', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.duckdns.org', providerLabel: 'DuckDNS Live Global DNS ($0 · Instant Live)' },
  { tld: '.dedyn.io', providerLabel: 'deSEC Live Global DNS ($0 · Instant Live)' },
  { tld: '.qzz.io', providerLabel: 'DigitalPlat Subdomain Registry' },
  { tld: '.dpdns.org', providerLabel: 'DigitalPlat Subdomain Registry' },
  { tld: '.us.kg', providerLabel: 'DigitalPlat Subdomain Registry' },
  { tld: '.xx.kg', providerLabel: 'DigitalPlat Subdomain Registry' },
  { tld: '.myaddr.io', providerLabel: 'Open Subdomain Registry' },
  { tld: '.eu.org', providerLabel: 'EU.org Domain Registry' },
  { tld: '.pp.ua', providerLabel: 'PP.UA Subdomain Registry' },
  { tld: '.is-a.dev', providerLabel: 'is-a.dev Developer Registry' },
  { tld: '.js.org', providerLabel: 'JS.org Open Registry' },
  { tld: '.uk.to', providerLabel: 'FreeDNS Open Registry' },
  { tld: '.us.to', providerLabel: 'FreeDNS Open Registry' },
  { tld: '.fr.to', providerLabel: 'FreeDNS Open Registry' },
  { tld: '.uk.ms', providerLabel: 'Open Subdomain Registry' },
  { tld: '.de.cool', providerLabel: 'Open Subdomain Registry' },
  { tld: '.ch.tc', providerLabel: 'Open Subdomain Registry' },
  { tld: '.cloudns.ph', providerLabel: 'ClouDNS Subdomain' },
  { tld: '.cloudns.nz', providerLabel: 'ClouDNS Subdomain' },
  { tld: '.serv00.net', providerLabel: 'Serv00 Web Registry' },
  { tld: '.pages.dev', providerLabel: 'Cloudflare Pages Host' },
  { tld: '.workers.dev', providerLabel: 'Cloudflare Workers Host' },
  { tld: '.github.io', providerLabel: 'GitHub Pages Host' },
  { tld: '.vercel.app', providerLabel: 'Vercel Edge Host' },
  { tld: '.netlify.app', providerLabel: 'Netlify Edge Host' },
  { tld: '.onrender.com', providerLabel: 'Render App Host' },
  { tld: '.fly.dev', providerLabel: 'Fly.io Edge Host' },
  { tld: '.up.railway.app', providerLabel: 'Railway App Host' },
];

const DESEC_TLDS = new Set(['.dedyn.io']);
const DUCKDNS_TLDS = new Set(['.duckdns.org']);
const DYNV6_TLDS = new Set(['.dynv6.net', '.v6.rocks', '.dns.army', '.v6.army', '.dns.navy', '.v6.navy']);

const PRIORITY_GLOBAL_TLDS: string[] = [
  '.com', '.ng', '.com.ng', '.org.ng', '.net', '.org', '.io', '.dev', '.app',
  '.ai', '.co', '.uk', '.co.uk', '.ca', '.de', '.xyz', '.me', '.tech', '.online',
];

interface SuffixCatalog {
  freeTargets: { tld: string; isFree: boolean; providerLabel: string }[];
  icannTlds: string[];
  allTargets: { tld: string; isFree: boolean; providerLabel: string }[];
}

const ASCII_SUFFIX_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+){0,2}$/;

let cachedCatalog: SuffixCatalog | null = null;
let catalogFetchedAt = 0;

function parsePublicSuffixText(text: string): SuffixCatalog {
  let section: 'icann' | 'private' = 'icann';
  const icannSet = new Set<string>();
  const privateSet = new Set<string>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.includes('===BEGIN ICANN DOMAINS===')) {
      section = 'icann';
      continue;
    }
    if (line.includes('===BEGIN PRIVATE DOMAINS===')) {
      section = 'private';
      continue;
    }
    if (!line || line.startsWith('//') || line.startsWith('!')) continue;

    const rule = line.replace(/^\*\./, '').toLowerCase();
    if (!rule || rule.includes('*') || rule.includes('xn--') || !ASCII_SUFFIX_PATTERN.test(rule)) {
      continue;
    }

    const dotted = `.${rule}`;
    if (section === 'icann') {
      icannSet.add(dotted);
    } else {
      privateSet.add(dotted);
    }
  }

  const freeTargets: { tld: string; isFree: boolean; providerLabel: string }[] = [];
  const seenFree = new Set<string>();

  for (const item of CURATED_FREE_OPEN_DOMAINS) {
    if (!seenFree.has(item.tld)) {
      seenFree.add(item.tld);
      freeTargets.push({ tld: item.tld, isFree: true, providerLabel: item.providerLabel });
    }
  }

  for (const priv of privateSet) {
    if (!seenFree.has(priv)) {
      seenFree.add(priv);
      freeTargets.push({
        tld: priv,
        isFree: true,
        providerLabel: 'Open Public Suffix Registry ($0)',
      });
    }
  }

  const prioritySet = new Set(PRIORITY_GLOBAL_TLDS);
  const icannList = [
    ...PRIORITY_GLOBAL_TLDS.filter((t) => icannSet.has(t)),
    ...Array.from(icannSet).filter((t) => !prioritySet.has(t)),
  ];

  // In Global mode ("All Global Extensions"), surface .com / .net / .org / .io / .dev / .ai first,
  // followed by all ICANN TLDs and open public-suffix registries so popular extensions are never buried.
  const seenAll = new Set<string>();
  const allTargets: { tld: string; isFree: boolean; providerLabel: string }[] = [];

  for (const tld of icannList) {
    if (!seenAll.has(tld)) {
      seenAll.add(tld);
      const freeMatch = CURATED_FREE_OPEN_DOMAINS.find((c) => c.tld === tld);
      allTargets.push({
        tld,
        isFree: Boolean(freeMatch),
        providerLabel: freeMatch ? freeMatch.providerLabel : 'IANA / ICANN Official Extension',
      });
    }
  }

  for (const item of freeTargets) {
    if (!seenAll.has(item.tld)) {
      seenAll.add(item.tld);
      allTargets.push(item);
    }
  }

  return {
    freeTargets,
    icannTlds: icannList,
    allTargets,
  };
}

async function fetchIanaRootTlds(): Promise<string[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch('https://data.iana.org/TLD/tlds-alpha-by-domain.txt', {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return [];
    const text = await resp.text();
    const list: string[] = [];
    for (const line of text.split(/\r?\n/)) {
      const clean = line.trim().toLowerCase();
      if (!clean || clean.startsWith('#') || clean.startsWith('xn--')) continue;
      if (/^[a-z0-9-]+$/.test(clean)) {
        list.push(`.${clean}`);
      }
    }
    return list;
  } catch {
    return [];
  }
}

async function getLivePublicSuffixCatalog(): Promise<SuffixCatalog> {
  const oneDay = 24 * 60 * 60 * 1000;
  if (cachedCatalog && cachedCatalog.allTargets.length > 500 && Date.now() - catalogFetchedAt < oneDay) {
    return cachedCatalog;
  }

  const sources = [
    'https://publicsuffix.org/list/public_suffix_list.dat',
    'https://raw.githubusercontent.com/publicsuffix/list/master/public_suffix_list.dat',
  ];

  const ianaPromise = fetchIanaRootTlds();

  for (const url of sources) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), process.env.VERCEL ? 3500 : 7000);
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (resp.ok) {
        const [text, ianaExtras] = await Promise.all([resp.text(), ianaPromise]);
        const catalog = parsePublicSuffixText(text);

        if (ianaExtras.length > 0) {
          const icannExisting = new Set(catalog.icannTlds);
          const allExisting = new Set(catalog.allTargets.map((t) => t.tld));
          for (const ext of ianaExtras) {
            if (!icannExisting.has(ext)) {
              icannExisting.add(ext);
              catalog.icannTlds.push(ext);
            }
            if (!allExisting.has(ext)) {
              allExisting.add(ext);
              catalog.allTargets.push({
                tld: ext,
                isFree: false,
                providerLabel: 'IANA / ICANN Official Extension',
              });
            }
          }
          const prioritySet = new Set(PRIORITY_GLOBAL_TLDS);
          catalog.icannTlds = [
            ...PRIORITY_GLOBAL_TLDS.filter((t) => icannExisting.has(t)),
            ...catalog.icannTlds.filter((t) => !prioritySet.has(t)),
          ];
        }

        if (catalog.allTargets.length > 500) {
          cachedCatalog = catalog;
          catalogFetchedAt = Date.now();
          return catalog;
        }
      }
    } catch (err) {
      console.warn(`Could not fetch public suffix list from ${url}:`, err);
    }
  }

  const fallbackFree = CURATED_FREE_OPEN_DOMAINS.map((f) => ({
    tld: f.tld,
    isFree: true,
    providerLabel: f.providerLabel,
  }));
  const fallbackSet = new Set(fallbackFree.map((f) => f.tld));
  const fallbackIcann = PRIORITY_GLOBAL_TLDS.map((t) => ({
    tld: t,
    isFree: false,
    providerLabel: 'IANA / ICANN Official Extension',
  }));
  const fallbackAll = [
    ...fallbackIcann,
    ...fallbackFree.filter((f) => !PRIORITY_GLOBAL_TLDS.includes(f.tld)),
  ];

  void fallbackSet;
  return {
    freeTargets: fallbackFree,
    icannTlds: PRIORITY_GLOBAL_TLDS,
    allTargets: fallbackAll,
  };
}

// Pre-warm Public Suffix + IANA root catalog in persistent server mode (skip on serverless cold starts)
if (!process.env.VERCEL) {
  void getLivePublicSuffixCatalog().catch(() => {});
}

function isPlaceholderEnvValue(val: string): boolean {
  const upper = val.trim().toUpperCase();
  return (
    !upper ||
    upper === 'MY_GEMINI_API_KEY' ||
    upper === 'MY_APP_URL' ||
    upper === 'YOUR_API_KEY' ||
    upper === 'REPLACE_ME' ||
    upper.startsWith('YOUR_') ||
    upper.startsWith('<YOUR_')
  );
}

function readEnvSecret(...keys: string[]): string {
  for (const key of keys) {
    const raw = process.env[key];
    if (typeof raw === 'string') {
      const cleaned = raw.trim().replace(/^["']+|["']+$/g, '').trim();
      if (cleaned && !isPlaceholderEnvValue(cleaned)) return cleaned;
    }
  }
  return '';
}

function readEnvSecretPool(...keys: string[]): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    const raw = process.env[key];
    if (typeof raw !== 'string') continue;
    const cleaned = raw.trim().replace(/^["']+|["']+$/g, '').trim();
    if (!cleaned || isPlaceholderEnvValue(cleaned)) continue;
    for (const part of cleaned.split(/[\s,;]+/)) {
      const tok = part.trim();
      if (tok && !isPlaceholderEnvValue(tok) && !seen.has(tok)) {
        seen.add(tok);
        tokens.push(tok);
      }
    }
  }
  return tokens;
}

function readHeaderToken(req: express.Request, headerName: string): string {
  const raw = req.headers[headerName.toLowerCase()];
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0].trim();
  return '';
}

function getDesecEnvTokens(): string[] {
  return readEnvSecretPool(
    'DESEC_API_TOKENS',
    'DESEC_API_TOKEN',
    'DESEC_API_TOKEN_2',
    'DESEC_API_TOKEN_3',
    'DESEC_TOKEN',
    'DESEC_API_KEY',
    'DESEC_KEY',
    'VITE_DESEC_API_TOKEN',
    'NEXT_PUBLIC_DESEC_API_TOKEN'
  );
}

function getDesecEnvToken(): string {
  return getDesecEnvTokens()[0] || '';
}

function getDynv6EnvTokens(): string[] {
  return readEnvSecretPool(
    'DYNV6_API_TOKENS',
    'DYNV6_API_TOKEN',
    'DYNV6_API_TOKEN_2',
    'DYNV6_API_TOKEN_3',
    'DYNV6_API_TOKEN_4',
    'DYNV6_API_TOKEN_5',
    'DYNV6_TOKEN',
    'DYNV6_HTTP_TOKEN',
    'DYNV6_API_KEY',
    'DYNV6_KEY',
    'VITE_DYNV6_API_TOKEN',
    'NEXT_PUBLIC_DYNV6_API_TOKEN'
  );
}

function getDynv6EnvToken(): string {
  return getDynv6EnvTokens()[0] || '';
}

function getDuckdnsEnvTokens(): string[] {
  return readEnvSecretPool(
    'DUCKDNS_API_TOKENS',
    'DUCKDNS_API_TOKEN',
    'DUCKDNS_API_TOKEN_2',
    'DUCKDNS_API_TOKEN_3',
    'DUCKDNS_TOKEN',
    'DUCKDNS_KEY',
    'VITE_DUCKDNS_API_TOKEN'
  );
}

function getDuckdnsEnvToken(): string {
  return getDuckdnsEnvTokens()[0] || '';
}

function getCloudflareSharedEnvConfig(): { tokens: string[]; domains: string[] } {
  const tokens = readEnvSecretPool(
    'CLOUDFLARE_SHARED_API_TOKENS',
    'CLOUDFLARE_SHARED_API_TOKEN'
  );
  const domainsRaw = readEnvSecret('CLOUDFLARE_SHARED_DOMAINS', 'CLOUDFLARE_SHARED_ZONES');
  const domains = Array.from(
    new Set(
      domainsRaw
        .split(/[\s,;]+/)
        .map((d) => d.trim().toLowerCase().replace(/^\.+|\.+$/g, ''))
        .filter((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d))
    )
  );
  return { tokens, domains };
}

interface CloudflareDynamicZoneInfo {
  zoneId: string;
  rootDomain: string;
  tld: string;
  nameservers: string[];
  accountLabel: string;
  token: string;
  isServerShared: boolean;
}

const cfZonesCache = new Map<string, { zones: CloudflareDynamicZoneInfo[]; fetchedAt: number }>();

async function fetchCloudflareZonesForToken(
  token: string,
  isServerShared: boolean,
  allowedDomains?: Set<string>
): Promise<CloudflareDynamicZoneInfo[]> {
  const cleanTok = token.trim();
  if (!cleanTok || cleanTok.length < 10) return [];

  const cacheKey = `${isServerShared ? 'srv' : 'usr'}:${cleanTok}:${
    allowedDomains ? Array.from(allowedDomains).sort().join(',') : '*'
  }`;
  const cached = cfZonesCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 5 * 60 * 1000) {
    return cached.zones;
  }

  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3200);
    const resp = await fetch('https://api.cloudflare.com/client/v4/zones?per_page=50&status=active', {
      headers: {
        Authorization: `Bearer ${cleanTok}`,
        'Content-Type': 'application/json',
      },
      signal: ctl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return [];
    const data = (await resp.json()) as { success?: boolean; result?: any[] };
    if (!data?.success || !Array.isArray(data.result)) return [];

    const mapped: CloudflareDynamicZoneInfo[] = [];
    for (const z of data.result) {
      const rootDomain = String(z.name || '').toLowerCase().trim();
      if (!rootDomain) continue;
      if (allowedDomains && allowedDomains.size > 0 && !allowedDomains.has(rootDomain)) continue;
      mapped.push({
        zoneId: String(z.id),
        rootDomain,
        tld: `.${rootDomain}`,
        nameservers: Array.isArray(z.name_servers)
          ? z.name_servers.map((n: any) => String(n).toLowerCase().trim()).filter(Boolean)
          : [],
        accountLabel: String(z.account?.name || 'Cloudflare DNS'),
        token: cleanTok,
        isServerShared,
      });
    }

    cfZonesCache.set(cacheKey, { zones: mapped, fetchedAt: Date.now() });
    return mapped;
  } catch {
    return [];
  }
}

async function listDynamicCloudflareSharedRoots(
  userCfToken?: string
): Promise<CloudflareDynamicZoneInfo[]> {
  const results: CloudflareDynamicZoneInfo[] = [];
  const seenRoots = new Set<string>();

  const cleanUserCf = (userCfToken || '').trim();
  if (cleanUserCf.length >= 10) {
    const userZones = await fetchCloudflareZonesForToken(cleanUserCf, false);
    for (const z of userZones) {
      if (!seenRoots.has(z.rootDomain)) {
        seenRoots.add(z.rootDomain);
        results.push(z);
      }
    }
  }

  const sharedCfg = getCloudflareSharedEnvConfig();
  if (sharedCfg.tokens.length > 0 && sharedCfg.domains.length > 0) {
    const allowed = new Set(sharedCfg.domains);
    for (const tok of sharedCfg.tokens) {
      const sharedZones = await fetchCloudflareZonesForToken(tok, true, allowed);
      for (const z of sharedZones) {
        if (!seenRoots.has(z.rootDomain)) {
          seenRoots.add(z.rootDomain);
          results.push(z);
        }
      }
    }
  }

  return results;
}

async function resolveCloudflareSubdomainTarget(
  fqdn: string,
  userCfToken?: string
): Promise<(CloudflareDynamicZoneInfo & { fqdn: string; subLabel: string }) | null> {
  const clean = fqdn.toLowerCase().trim().replace(/\.+$/, '');
  if (!clean) return null;
  const zones = await listDynamicCloudflareSharedRoots(userCfToken);
  for (const z of zones) {
    if (clean.endsWith(`.${z.rootDomain}`)) {
      const subLabel = clean.slice(0, clean.length - z.rootDomain.length - 1);
      if (subLabel && /^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(subLabel)) {
        return {
          ...z,
          fqdn: clean,
          subLabel,
        };
      }
    }
  }
  return null;
}

let cachedDesecSignupStatus: { open: boolean; checkedAt: number; reason?: string } | null = null;

async function checkDesecSignupAvailable(): Promise<{ open: boolean; reason?: string }> {
  const token = getDesecEnvToken();
  if (!token) {
    return { open: false, reason: 'DESEC_API_TOKEN is not configured.' };
  }

  const fifteenMin = 15 * 60 * 1000;
  if (cachedDesecSignupStatus && Date.now() - cachedDesecSignupStatus.checkedAt < fifteenMin) {
    return { open: cachedDesecSignupStatus.open, reason: cachedDesecSignupStatus.reason };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    // Probe suffix registration policy using an invalid underscore label so no real zone is ever created
    const resp = await fetch('https://desec.io/api/v1/domains/', {
      method: 'POST',
      headers: {
        Authorization: `Token ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'probe_policy_check.dedyn.io' }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const text = await resp.text();
    const low = text.toLowerCase();
    if (low.includes('suspended') || resp.status === 403) {
      cachedDesecSignupStatus = {
        open: false,
        checkedAt: Date.now(),
        reason: 'Domain registration under dedyn.io is currently suspended by deSEC.',
      };
      return { open: false, reason: cachedDesecSignupStatus.reason };
    }

    cachedDesecSignupStatus = { open: true, checkedAt: Date.now() };
    return { open: true };
  } catch {
    return { open: false, reason: 'Could not reach deSEC registration check.' };
  }
}

function getDomainCapabilities() {
  const cfCfg = getCloudflareSharedEnvConfig();
  return {
    desecConfigured: Boolean(getDesecEnvToken()),
    dynv6Configured: getDynv6EnvTokens().length > 0,
    dynv6PoolSize: getDynv6EnvTokens().length,
    duckdnsConfigured: getDuckdnsEnvTokens().length > 0,
    cloudflareSharedDomains: cfCfg.tokens.length > 0 ? cfCfg.domains : [],
    desecSignupOpen: cachedDesecSignupStatus ? cachedDesecSignupStatus.open : false,
    geminiConfigured: Boolean(readEnvSecret('GEMINI_API_KEY', 'GOOGLE_GENAI_API_KEY')),
    publicDnsActive: true,
    perUserApis: ['vercel', 'cloudflare', 'dynv6_personal', 'duckdns_personal', 'desec_personal'],
  };
}

async function getDomainCapabilitiesLive(userCfToken?: string) {
  const [desecStatus, dynamicCfRoots] = await Promise.all([
    checkDesecSignupAvailable(),
    listDynamicCloudflareSharedRoots(userCfToken),
  ]);
  return {
    desecConfigured: Boolean(getDesecEnvToken()),
    dynv6Configured: getDynv6EnvTokens().length > 0,
    dynv6PoolSize: getDynv6EnvTokens().length,
    duckdnsConfigured: getDuckdnsEnvTokens().length > 0,
    cloudflareSharedDomains: dynamicCfRoots.map((z) => z.rootDomain),
    desecSignupOpen: desecStatus.open,
    desecReason: desecStatus.reason,
    geminiConfigured: Boolean(readEnvSecret('GEMINI_API_KEY', 'GOOGLE_GENAI_API_KEY')),
    publicDnsActive: true,
    perUserApis: ['vercel', 'cloudflare', 'dynv6_personal', 'duckdns_personal', 'desec_personal'],
  };
}

function isDesecDomain(domainOrTld: string): boolean {
  const low = domainOrTld.toLowerCase().trim();
  for (const t of DESEC_TLDS) {
    if (low === t || low.endsWith(t)) return true;
  }
  return false;
}

function isDuckdnsDomain(domainOrTld: string): boolean {
  const low = domainOrTld.toLowerCase().trim();
  for (const t of DUCKDNS_TLDS) {
    if (low === t || low.endsWith(t)) return true;
  }
  return false;
}

function isDynv6Domain(domainOrTld: string): boolean {
  const low = domainOrTld.toLowerCase().trim();
  for (const t of DYNV6_TLDS) {
    if (low === t || low.endsWith(t)) return true;
  }
  return false;
}

const liveParentCache = new Map<string, { alive: boolean; checkedAt: number }>();

async function isParentSuffixAlive(
  tld: string,
  authority?: { name?: string; type?: number }[]
): Promise<boolean> {
  if (isDynv6Domain(tld) || isDesecDomain(tld) || isDuckdnsDomain(tld)) return true;

  const suffixHost = tld.replace(/^\./, '').toLowerCase().trim();
  if (!suffixHost) return false;

  const soaRecords = Array.isArray(authority) ? authority.filter((a) => a.type === 6 && a.name) : [];
  if (soaRecords.length > 0) {
    for (const soa of soaRecords) {
      const authHost = String(soa.name).replace(/\.$/, '').toLowerCase().trim();
      if (!authHost) continue;
      if (authHost === suffixHost) return true;
      const authLabels = authHost.split('.').filter(Boolean);
      if (authLabels.length >= 2 && suffixHost.endsWith(`.${authHost}`)) {
        return true;
      }
    }
    // Authority SOA returned only top-level TLD (e.g., "org." or "com.") -> parent domain is not delegated / dead
    liveParentCache.set(suffixHost, { alive: false, checkedAt: Date.now() });
    return false;
  }

  const cached = liveParentCache.get(suffixHost);
  if (cached && Date.now() - cached.checkedAt < 12 * 60 * 60 * 1000) {
    return cached.alive;
  }

  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 1600);
    const resp = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(suffixHost)}&type=NS`, {
      signal: ctl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return false;
    const data = (await resp.json()) as { Status: number; Answer?: { type: number; data: string }[] };
    const alive = data.Status === 0 && Array.isArray(data.Answer) && data.Answer.length > 0;
    liveParentCache.set(suffixHost, { alive, checkedAt: Date.now() });
    return alive;
  } catch {
    return false;
  }
}

async function isRdapRegistered(domain: string): Promise<'registered' | 'available' | 'unknown'> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2200);
    const rdapUrl = domain.endsWith('.com')
      ? `https://rdap.verisign.com/com/v1/domain/${encodeURIComponent(domain)}`
      : domain.endsWith('.net')
        ? `https://rdap.verisign.com/net/v1/domain/${encodeURIComponent(domain)}`
        : `https://rdap.org/domain/${encodeURIComponent(domain)}`;
    const r = await fetch(rdapUrl, {
      headers: { Accept: 'application/rdap+json, application/json' },
      signal: ctl.signal,
    });
    clearTimeout(timer);
    if (r.status === 200) return 'registered';
    if (r.status === 404) return 'available';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

async function checkRealDomainAvailability(
  domain: string,
  tld: string,
  isFree: boolean,
  providerLabel: string,
  cfRootsSet: Set<string> = new Set(),
  userTokens: { dynv6?: string; duckdns?: string; desec?: string } = {}
) {
  const start = Date.now();
  let available = false;
  let dnsStatus = 'Checking...';
  let nameservers: string[] = [];
  let lookupSource = 'Google Public DNS (Live)';
  const caps = getDomainCapabilities();
  const isDesec = isDesecDomain(tld);
  const isDynv6 = isDynv6Domain(tld);
  const isDuckdns = isDuckdnsDomain(tld);
  const isCfShared = cfRootsSet.has(tld.replace(/^\./, '').toLowerCase());
  const canInstantDuckdns = isDuckdns && Boolean(userTokens.duckdns);
  const canInstantDesec = isDesec && (caps.desecSignupOpen || Boolean(userTokens.desec));
  const registrationType: 'live_api' | 'external_free' | 'icann_registrar' =
    isDynv6 || isCfShared || canInstantDuckdns || canInstantDesec
      ? 'live_api'
      : isFree
        ? 'external_free'
        : 'icann_registrar';

  const makeLiveAvailableLabel = () => {
    if (isDesec) {
      return caps.desecConfigured || userTokens.desec
        ? 'Available · 1-Click Live DNS Ready (deSEC)'
        : 'Available · Live DNS via deSEC (.dedyn.io)';
    }
    if (isDuckdns) {
      return caps.duckdnsConfigured || userTokens.duckdns
        ? 'Available · 1-Click Live DNS Ready (DuckDNS)'
        : 'Available · Live DNS via DuckDNS';
    }
    if (isCfShared) {
      return 'Available · 1-Click Live Cloudflare Subdomain';
    }
    if (isDynv6) {
      return caps.dynv6Configured || userTokens.dynv6
        ? 'Available · 1-Click Live DNS Ready (No ID)'
        : 'Available · Free Live DNS via Dynv6 (No ID)';
    }
    return 'Available · Ready to Connect Inside OpenHost';
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    const nsRes = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=NS`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (nsRes.ok) {
      const nsData = (await nsRes.json()) as {
        Status: number;
        Answer?: { type: number; data: string }[];
        Authority?: { name?: string; type?: number }[];
      };

      if (nsData.Answer && nsData.Answer.length > 0) {
        nameservers = nsData.Answer.filter((a) => a.type === 2).map((a) => a.data.replace(/\.$/, ''));
      }

      if (nsData.Status === 3) {
        const parentOk = isCfShared || (await isParentSuffixAlive(tld, nsData.Authority));
        if (parentOk) {
          if (registrationType === 'icann_registrar') {
            const rdapState = await isRdapRegistered(domain);
            if (rdapState === 'registered') {
              available = false;
              dnsStatus = 'Registered (RDAP)';
              lookupSource = 'RDAP Registry (Live)';
            } else {
              available = true;
              dnsStatus = 'Available to Register & Connect Inside OpenHost';
            }
          } else {
            available = true;
            dnsStatus = makeLiveAvailableLabel();
          }
        } else {
          available = false;
          dnsStatus = 'Inactive Registry';
        }
      } else if (nsData.Status === 0) {
        if (nameservers.length > 0) {
          available = false;
          dnsStatus = 'Registered';
        } else {
          const aController = new AbortController();
          const aTimer = setTimeout(() => aController.abort(), 1800);
          const aRes = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=A`, {
            signal: aController.signal,
          });
          clearTimeout(aTimer);
          if (aRes.ok) {
            const aData = (await aRes.json()) as {
              Status: number;
              Answer?: { data: string }[];
              Authority?: { name?: string; type?: number }[];
            };
            const hasARec = Boolean(aData.Answer && aData.Answer.length > 0);
            let hasAAAARec = false;
            if (!hasARec) {
              const aaaaRes = await fetch(
                `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=AAAA`,
                { signal: AbortSignal.timeout(1500) }
              ).catch(() => null);
              if (aaaaRes?.ok) {
                const aaaaData = (await aaaaRes.json()) as { Answer?: { data: string }[] };
                hasAAAARec = Boolean(aaaaData.Answer && aaaaData.Answer.length > 0);
              }
            }
            if (hasARec || hasAAAARec) {
              available = false;
              dnsStatus = 'Active Site Online';
            } else if (aData.Status === 0 || aData.Status === 3) {
              const parentOk =
                isCfShared || (await isParentSuffixAlive(tld, aData.Authority || nsData.Authority));
              if (parentOk) {
                if (registrationType === 'icann_registrar') {
                  const rdapState = await isRdapRegistered(domain);
                  if (rdapState === 'registered') {
                    available = false;
                    dnsStatus = 'Registered (RDAP)';
                    lookupSource = 'RDAP Registry (Live)';
                  } else {
                    available = true;
                    dnsStatus = 'Unregistered · Connect Once Owned';
                  }
                } else {
                  available = true;
                  dnsStatus = makeLiveAvailableLabel();
                }
              } else {
                available = false;
                dnsStatus = 'Inactive Registry';
              }
            }
          }
        }
      } else {
        available = false;
        dnsStatus = 'Unavailable';
      }
    }
  } catch {
    available = false;
    dnsStatus = 'Unavailable';
  }

  return {
    domain,
    name: domain.slice(0, domain.length - tld.length),
    tld,
    available,
    isFree: registrationType === 'live_api',
    registrationType,
    providerLabel,
    dnsStatus,
    nameservers,
    latencyMs: Date.now() - start,
    lookupSource,
  };
}

async function getLiveSearchTargets(
  domainType: string,
  filterText: string,
  explicitExt: string,
  options: {
    desecSignupOpen: boolean;
    duckdnsReady: boolean;
    cfZones: CloudflareDynamicZoneInfo[];
    hasPersonalDesec: boolean;
  }
) {
  const catalog = await getLivePublicSuffixCatalog();
  const cleanFilter = filterText.trim().toLowerCase().replace(/^https?:\/\//i, '');
  const normalizedExt = cleanFilter
    ? cleanFilter.startsWith('.')
      ? cleanFilter
      : `.${cleanFilter}`
    : '';
  const targetExt = explicitExt || normalizedExt;

  const cfTargets: { tld: string; isFree: boolean; providerLabel: string }[] = options.cfZones.map(
    (z) => ({
      tld: z.tld,
      isFree: true,
      providerLabel: z.isServerShared
        ? `Cloudflare Live Subdomain (${z.rootDomain} · $0 Instant)`
        : `Your Cloudflare Zone (${z.rootDomain} · $0 Instant)`,
    })
  );
  const cfTldSet = new Set(cfTargets.map((c) => c.tld));

  const allowDesec = options.desecSignupOpen || options.hasPersonalDesec;
  const allowDuckdns = options.duckdnsReady;

  const liveInAppPool: { tld: string; isFree: boolean; providerLabel: string }[] = [
    ...cfTargets,
    ...catalog.freeTargets.filter((t) => isDynv6Domain(t.tld)),
    ...(allowDuckdns
      ? catalog.freeTargets.filter((t) => isDuckdnsDomain(t.tld))
      : []),
    ...(allowDesec
      ? catalog.freeTargets.filter((t) => isDesecDomain(t.tld))
      : []),
  ];

  const openFreePool = catalog.freeTargets.filter(
    (t) =>
      !isDynv6Domain(t.tld) &&
      !isDuckdnsDomain(t.tld) &&
      !isDesecDomain(t.tld) &&
      !cfTldSet.has(t.tld)
  );

  const globalIcannPool = catalog.allTargets.filter(
    (t) =>
      !t.isFree &&
      !isDynv6Domain(t.tld) &&
      !isDuckdnsDomain(t.tld) &&
      !isDesecDomain(t.tld) &&
      !cfTldSet.has(t.tld)
  );

  // Instant 1-Click Free DNS first, followed by 1,500+ Open Free Registries and Global TLDs (.dev, .ng, .com, etc.)
  let targets = [...liveInAppPool, ...openFreePool, ...globalIcannPool];

  if (domainType === 'instant_live') {
    targets = liveInAppPool;
  } else if (domainType === 'open_free') {
    targets = openFreePool;
  } else if (domainType === 'global_icann') {
    targets = globalIcannPool;
  } else if (domainType === 'dynv6_core') {
    targets = targets.filter((t) => isDynv6Domain(t.tld));
  } else if (domainType === 'army_zones') {
    targets = targets.filter((t) => t.tld === '.dns.army' || t.tld === '.v6.army');
  } else if (domainType === 'navy_zones') {
    targets = targets.filter((t) => t.tld === '.dns.navy' || t.tld === '.v6.navy');
  } else if (domainType === 'duckdns_live') {
    targets = allowDuckdns ? targets.filter((t) => isDuckdnsDomain(t.tld)) : [];
  } else if (domainType === 'desec_live') {
    targets = allowDesec ? targets.filter((t) => t.tld === '.dedyn.io') : [];
  } else if (domainType === 'cloudflare_sub') {
    targets = targets.filter((t) => cfTldSet.has(t.tld));
  }

  if (targetExt) {
    const exactMatches = targets.filter((t) => t.tld === targetExt);
    const endsWithMatches = targets.filter((t) => t.tld !== targetExt && t.tld.endsWith(targetExt));
    const partialMatches = targets.filter(
      (t) =>
        t.tld !== targetExt &&
        !t.tld.endsWith(targetExt) &&
        (t.tld.includes(cleanFilter) || t.providerLabel.toLowerCase().includes(cleanFilter))
    );

    const combined = [...exactMatches, ...endsWithMatches, ...partialMatches];
    if (
      exactMatches.length === 0 &&
      !isDesecDomain(targetExt) &&
      !isDuckdnsDomain(targetExt) &&
      /^\.[a-z0-9-]+(\.[a-z0-9-]+){0,2}$/.test(targetExt)
    ) {
      combined.unshift({
        tld: targetExt,
        isFree: false,
        providerLabel: 'Existing Domain Lookup',
      });
    }
    return combined;
  }

  return targets;
}

app.get('/api/domains/tlds/stats', async (_req, res) => {
  const catalog = await getLivePublicSuffixCatalog();
  const liveCount = catalog.freeTargets.length;
  res.json({
    freeCount: liveCount,
    ianaTotalCount: catalog.allTargets.length,
    totalExtensions: catalog.allTargets.length,
  });
});

app.get('/api/domains/tlds/catalog', async (req, res) => {
  const userCf = readHeaderToken(req, 'x-cloudflare-token');
  const userDuck = readHeaderToken(req, 'x-duckdns-token');
  const userDesec = readHeaderToken(req, 'x-desec-token');

  const [caps, cfZones] = await Promise.all([
    getDomainCapabilitiesLive(userCf),
    listDynamicCloudflareSharedRoots(userCf),
  ]);

  const duckdnsReady = Boolean(userDuck);
  const desecReady = caps.desecSignupOpen || Boolean(userDesec);

  const cfInstant = cfZones.map((z) => ({
    tld: z.tld,
    isFree: true,
    providerLabel: z.isServerShared
      ? `Cloudflare Live Subdomain (${z.rootDomain} · $0 Instant)`
      : `Your Cloudflare Zone (${z.rootDomain} · $0 Instant)`,
    group: 'instant' as const,
  }));

  const coreInstant = CURATED_FREE_OPEN_DOMAINS
    .filter(
      (t) =>
        isDynv6Domain(t.tld) ||
        (duckdnsReady && isDuckdnsDomain(t.tld)) ||
        (desecReady && isDesecDomain(t.tld))
    )
    .map((t) => ({ ...t, isFree: true, group: 'instant' as const }));

  const instant = [...cfInstant, ...coreInstant];

  const openFree = CURATED_FREE_OPEN_DOMAINS
    .filter(
      (t) =>
        !isDynv6Domain(t.tld) &&
        !isDuckdnsDomain(t.tld) &&
        !isDesecDomain(t.tld)
    )
    .map((t) => ({ ...t, isFree: true, group: 'open_free' as const }));

  const globalIcann = PRIORITY_GLOBAL_TLDS.map((tld) => ({
    tld,
    isFree: false,
    providerLabel: 'IANA / ICANN Global Extension',
    group: 'global' as const,
  }));

  res.json({
    source: 'OpenHost Live Public Suffix + In-App Registries',
    totalCount: instant.length + openFree.length + globalIcann.length,
    desecSignupOpen: caps.desecSignupOpen,
    dynv6Configured: caps.dynv6Configured,
    duckdnsConfigured: Boolean(userDuck),
    cloudflareSharedDomains: cfZones.map((z) => z.rootDomain),
    instant,
    openFree,
    globalIcann,
  });
});

app.get('/api/domains/search', async (req, res) => {
  const rawQuery = ((req.query.q as string) || '').trim().toLowerCase().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const explicitExtMatch = rawQuery.match(/^([a-z0-9-]+)(\.[a-z0-9.-]+)$/i);
  const cleanName = (explicitExtMatch ? explicitExtMatch[1] : rawQuery)
    .replace(/\.[a-z0-9.-]+$/i, '')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-+|-+$/g, '');
  const explicitExt = explicitExtMatch ? explicitExtMatch[2].toLowerCase() : '';

  if (!cleanName || cleanName.length < 2) {
    return res.status(400).json({ error: 'Enter at least 2 alphanumeric characters for your app name.' });
  }

  const userCf = readHeaderToken(req, 'x-cloudflare-token');
  const userDynv6 = readHeaderToken(req, 'x-dynv6-token');
  const userDuck = readHeaderToken(req, 'x-duckdns-token');
  const userDesec = readHeaderToken(req, 'x-desec-token');

  const filterText = ((req.query.tldFilter as string) || '').toLowerCase().trim();
  const domainType = ((req.query.domainType as string) || '').trim();
  const mode =
    req.query.mode === 'free' && domainType === 'instant_live' && !filterText && !explicitExt
      ? 'free'
      : 'all';
  const page = Math.max(1, parseInt((req.query.page as string) || '1', 10) || 1);
  const limit = Math.min(30, Math.max(10, parseInt((req.query.limit as string) || '24', 10) || 24));
  const rawCursor = req.query.cursor !== undefined ? parseInt(String(req.query.cursor), 10) : NaN;
  const startCursor = Number.isFinite(rawCursor) && rawCursor >= 0 ? rawCursor : (page - 1) * limit;

  const [caps, cfZones] = await Promise.all([
    getDomainCapabilitiesLive(userCf),
    listDynamicCloudflareSharedRoots(userCf),
  ]);
  const cfRootsSet = new Set(cfZones.map((z) => z.rootDomain));
  const duckdnsReady = Boolean(userDuck);
  const hasPersonalDesec = Boolean(userDesec);

  const targets = await getLiveSearchTargets(domainType, filterText, explicitExt, {
    desecSignupOpen: caps.desecSignupOpen,
    duckdnsReady,
    cfZones,
    hasPersonalDesec,
  });

  if (targets.length === 0 || startCursor >= targets.length) {
    return res.json({
      query: cleanName,
      mode,
      page,
      cursor: startCursor,
      nextCursor: startCursor,
      limit,
      totalExtensions: targets.length,
      hasMore: false,
      results: [],
    });
  }

  const totalExactCount = targets.length;
  const availableResults: Awaited<ReturnType<typeof checkRealDomainAvailability>>[] = [];
  let idx = startCursor;
  let scanned = 0;
  const maxScan = 90;
  const searchDeadline = Date.now() + 4200;

  while (
    availableResults.length < limit &&
    idx < totalExactCount &&
    scanned < maxScan &&
    Date.now() < searchDeadline
  ) {
    const remainingNeeded = limit - availableResults.length;
    const remainingTargets = totalExactCount - idx;
    const batchSize = Math.min(20, remainingNeeded + 6, remainingTargets, maxScan - scanned);
    if (batchSize <= 0) break;

    const batchTargets = targets.slice(idx, idx + batchSize);
    const batchChecks = await Promise.all(
      batchTargets.map((item) =>
        checkRealDomainAvailability(
          `${cleanName}${item.tld}`,
          item.tld,
          item.isFree,
          item.providerLabel,
          cfRootsSet,
          { dynv6: userDynv6, duckdns: userDuck, desec: userDesec }
        )
      )
    );

    for (let i = 0; i < batchChecks.length; i++) {
      idx += 1;
      scanned += 1;
      const item = batchChecks[i];
      if (!item.available) continue;
      if (mode === 'free' && item.registrationType !== 'live_api') continue;
      if (item.tld === '.dedyn.io' && !caps.desecSignupOpen && !hasPersonalDesec) continue;
      if (item.tld === '.duckdns.org' && !duckdnsReady) continue;
      availableResults.push(item);
      if (availableResults.length >= limit) {
        break;
      }
    }
  }

  res.json({
    query: cleanName,
    mode,
    page,
    cursor: startCursor,
    nextCursor: idx,
    limit,
    totalExtensions: totalExactCount,
    hasMore: idx < totalExactCount,
    results: availableResults,
  });
});

app.get('/api/domains/whois', async (req, res) => {
  const rawDomain = String(req.query.domain || '').toLowerCase().trim();
  const cleanDomain = rawDomain.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (!cleanDomain || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(cleanDomain)) {
    return res.status(400).json({ error: 'Valid domain parameter is required.' });
  }

  try {
    const parts = cleanDomain.split('.');
    const rdapCandidate =
      parts.length > 2 && (isDesecDomain(cleanDomain) || isDynv6Domain(cleanDomain))
        ? parts.slice(-2).join('.')
        : cleanDomain;

    const rdapUrl = cleanDomain.endsWith('.com')
      ? `https://rdap.verisign.com/com/v1/domain/${encodeURIComponent(cleanDomain)}`
      : cleanDomain.endsWith('.net')
        ? `https://rdap.verisign.com/net/v1/domain/${encodeURIComponent(cleanDomain)}`
        : `https://rdap.org/domain/${encodeURIComponent(rdapCandidate)}`;

    const doh = async (qType: string) => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 3000);
      const r = await fetch(
        `https://dns.google/resolve?name=${encodeURIComponent(cleanDomain)}&type=${qType}`,
        { signal: ctl.signal }
      );
      clearTimeout(t);
      return (await r.json()) as { Status: number; Answer?: { type: number; data: string }[] };
    };

    const rdapFetch = async () => {
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 3800);
        const r = await fetch(rdapUrl, {
          headers: { Accept: 'application/rdap+json, application/json' },
          signal: ctl.signal,
        });
        clearTimeout(t);
        if (!r.ok) return { status: r.status, data: null as any };
        return { status: r.status, data: (await r.json()) as any };
      } catch {
        return { status: 0, data: null as any };
      }
    };

    const [rdapRes, nsRes, aRes, aaaaRes, mxRes, txtRes, soaRes] = await Promise.all([
      rdapFetch(),
      doh('NS').catch(() => ({ Status: 2, Answer: [] })),
      doh('A').catch(() => ({ Status: 2, Answer: [] })),
      doh('AAAA').catch(() => ({ Status: 2, Answer: [] })),
      doh('MX').catch(() => ({ Status: 2, Answer: [] })),
      doh('TXT').catch(() => ({ Status: 2, Answer: [] })),
      doh('SOA').catch(() => ({ Status: 2, Answer: [] })),
    ]);

    const rdap = rdapRes.data;
    let registrar: string | undefined;
    if (rdap && Array.isArray(rdap.entities)) {
      const regEnt =
        rdap.entities.find((e: any) => Array.isArray(e.roles) && e.roles.includes('registrar')) ||
        rdap.entities[0];
      const fn = regEnt?.vcardArray?.[1]?.find?.((v: any) => Array.isArray(v) && v[0] === 'fn')?.[3];
      if (typeof fn === 'string' && fn.trim()) registrar = fn.trim();
    }

    const events = Array.isArray(rdap?.events) ? rdap.events : [];
    const createdDate = events.find((e: any) => e.eventAction === 'registration')?.eventDate;
    const expiryDate = events.find((e: any) => e.eventAction === 'expiration')?.eventDate;
    const updatedDate = events.find((e: any) => e.eventAction === 'last changed')?.eventDate;

    const rdapNs = Array.isArray(rdap?.nameservers)
      ? rdap.nameservers.map((n: any) => String(n.ldhName || '').toLowerCase()).filter(Boolean)
      : [];
    const liveNs = (nsRes.Answer || [])
      .filter((a) => a.type === 2)
      .map((a) => String(a.data).replace(/\.$/, '').toLowerCase());
    const nameservers = Array.from(new Set([...liveNs, ...(rdapCandidate === cleanDomain ? rdapNs : [])]));

    const aRecords = (aRes.Answer || []).filter((a) => a.type === 1).map((a) => String(a.data));
    const aaaaRecords = (aaaaRes.Answer || []).filter((a) => a.type === 28).map((a) => String(a.data));
    const mxRecords = (mxRes.Answer || []).filter((a) => a.type === 15).map((a) => String(a.data).replace(/\.$/, ''));
    const txtRecords = (txtRes.Answer || [])
      .filter((a) => a.type === 16)
      .map((a) => String(a.data).replace(/^"+|"+$/g, ''));
    const soaRecord = (soaRes.Answer || []).find((a) => a.type === 6)?.data;

    const registered =
      nsRes.Status === 0 ||
      aRecords.length > 0 ||
      aaaaRecords.length > 0 ||
      Boolean(soaRecord) ||
      (rdapCandidate === cleanDomain && rdapRes.status === 200);

    res.json({
      domain: cleanDomain,
      registered,
      registrar:
        registrar ||
        (cleanDomain.endsWith('.dedyn.io')
          ? 'deSEC e.V. (Subdomain Registry)'
          : isDuckdnsDomain(cleanDomain)
            ? 'DuckDNS (Subdomain Registry)'
            : isDynv6Domain(cleanDomain)
              ? 'Dynv6 (Subdomain Registry)'
              : undefined),
      status: Array.isArray(rdap?.status) ? rdap.status : [],
      createdDate,
      expiryDate,
      updatedDate,
      nameservers,
      aRecords,
      aaaaRecords,
      mxRecords,
      txtRecords,
      soaRecord,
      rdapSource: rdap ? (cleanDomain.endsWith('.com') || cleanDomain.endsWith('.net') ? 'Verisign RDAP' : 'RDAP.org') : 'Google Public DNS',
      checkedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(502).json({ error: err?.message || 'WHOIS / RDAP lookup failed.' });
  }
});

app.get('/api/domains/ssl-check', async (req, res) => {
  const rawDomain = String(req.query.domain || '').toLowerCase().trim();
  const cleanDomain = rawDomain.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (!cleanDomain || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(cleanDomain)) {
    return res.status(400).json({ error: 'Valid domain parameter is required.' });
  }

  const result = await new Promise<any>((resolve) => {
    let settled = false;
    const finish = (payload: any) => {
      if (settled) return;
      settled = true;
      resolve(payload);
    };

    const socket = tls.connect(
      {
        host: cleanDomain,
        port: 443,
        servername: cleanDomain,
        rejectUnauthorized: false,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          const protocol = socket.getProtocol() || undefined;
          const authorized = socket.authorized;
          const authorizationError = socket.authorizationError
            ? String(socket.authorizationError)
            : undefined;
          const validFrom = cert?.valid_from;
          const validTo = cert?.valid_to;
          const daysRemaining = validTo
            ? Math.floor((new Date(validTo).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : undefined;
          const issuer =
            cert?.issuer?.O || cert?.issuer?.CN || undefined;
          const subject = cert?.subject?.CN || undefined;
          const altnames = typeof cert?.subjectaltname === 'string'
            ? cert.subjectaltname
                .split(',')
                .map((s) => s.trim().replace(/^DNS:/, ''))
                .filter(Boolean)
                .slice(0, 8)
            : [];

          socket.end();
          finish({
            domain: cleanDomain,
            tlsConnected: Boolean(cert && Object.keys(cert).length > 0),
            authorized,
            authorizationError,
            issuer,
            subject,
            validFrom,
            validTo,
            daysRemaining,
            protocol,
            altnames,
            checkedAt: new Date().toISOString(),
          });
        } catch (e: any) {
          socket.destroy();
          finish({
            domain: cleanDomain,
            tlsConnected: false,
            authorized: false,
            error: e?.message || 'Certificate inspection failed.',
            checkedAt: new Date().toISOString(),
          });
        }
      }
    );

    socket.setTimeout(3500, () => {
      socket.destroy();
      finish({
        domain: cleanDomain,
        tlsConnected: false,
        authorized: false,
        error: 'TLS port 443 timed out — point A/CNAME DNS records to your host first.',
        checkedAt: new Date().toISOString(),
      });
    });

    socket.on('error', (err: any) => {
      finish({
        domain: cleanDomain,
        tlsConnected: false,
        authorized: false,
        error: err?.code === 'ENOTFOUND'
          ? 'Domain does not resolve on public DNS yet.'
          : err?.message || 'Could not reach port 443.',
        checkedAt: new Date().toISOString(),
      });
    });
  });

  res.json(result);
});

app.get('/api/domains/capabilities', async (req, res) => {
  const userCf = readHeaderToken(req, 'x-cloudflare-token');
  res.json(await getDomainCapabilitiesLive(userCf));
});

async function dynv6Fetch(endpoint: string, token: string, options: RequestInit = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5500);
  let resp: Response;
  try {
    resp = await fetch(`https://dynv6.com/api/v2${endpoint}`, {
      ...options,
      signal: ctl.signal,
      headers: {
        Authorization: `Bearer ${token.trim()}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
  const text = await resp.text();
  let data: any = null;
  if (text.trim()) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!resp.ok) {
    const msg =
      data?.message ||
      data?.error ||
      (Array.isArray(data?.errors) ? data.errors.map((e: any) => e.message || e).join(', ') : '') ||
      `Dynv6 API error (${resp.status})`;
    throw new Error(String(msg));
  }
  return data;
}

async function desecFetch(endpoint: string, token: string, options: RequestInit = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5500);
  let resp: Response;
  try {
    resp = await fetch(`https://desec.io/api/v1${endpoint}`, {
      ...options,
      signal: ctl.signal,
      headers: {
        Authorization: `Token ${token.trim()}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
  const text = await resp.text();
  let data: any = null;
  if (text.trim()) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text };
    }
  }
  if (!resp.ok) {
    const msg =
      data?.detail ||
      data?.name?.[0] ||
      data?.records?.[0] ||
      data?.message ||
      `deSEC API error (${resp.status})`;
    throw new Error(String(msg));
  }
  return data;
}

function formatDesecRecordValue(type: string, value: string, priority?: number): string {
  const cleanType = type.toUpperCase().trim();
  const raw = value.trim();
  if (cleanType === 'TXT') {
    return raw.startsWith('"') && raw.endsWith('"') ? raw : JSON.stringify(raw);
  }
  if (cleanType === 'CNAME' || cleanType === 'NS' || cleanType === 'PTR' || cleanType === 'DNAME') {
    const hostOnly = raw.replace(/\.+$/, '');
    return `${hostOnly}.`;
  }
  if (cleanType === 'MX') {
    const parts = raw.split(/\s+/);
    if (parts.length >= 2 && /^\d+$/.test(parts[0])) {
      const target = parts[1].replace(/\.+$/, '');
      return `${parts[0]} ${target}.`;
    }
    const prio = typeof priority === 'number' && Number.isFinite(priority) ? priority : 10;
    const target = raw.replace(/\.+$/, '');
    return `${prio} ${target}.`;
  }
  return raw;
}

app.post('/api/domains/verify-desec', async (req, res) => {
  const token = String(req.body?.desecToken || getDesecEnvToken()).trim();
  if (!token || token.length < 6) {
    return res.status(400).json({ error: 'Configure DESEC_API_TOKEN in Vercel Environment Variables.' });
  }
  try {
    const domains = await desecFetch('/domains/', token);
    res.json({
      verified: true,
      domainsCount: Array.isArray(domains) ? domains.length : 0,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Could not verify deSEC API token.' });
  }
});

app.post('/api/desec/dns/upsert', async (req, res) => {
  const { domain, type, host, value, priority, desecToken } = req.body || {};
  const cleanDomain = String(domain || '').toLowerCase().trim();
  const token = String(desecToken || getDesecEnvToken()).trim();

  if (!isDesecDomain(cleanDomain)) {
    return res.status(400).json({ error: 'Live deSEC sync applies to .dedyn.io zones.' });
  }
  if (!token) {
    return res.status(400).json({ error: 'DESEC_API_TOKEN is missing in server environment variables.' });
  }

  const cleanType = String(type || 'A').toUpperCase().trim();
  const cleanHost = String(host || '@').toLowerCase().trim();
  const isApex = cleanHost === '@' || cleanHost === cleanDomain;
  const subname = isApex
    ? ''
    : cleanHost.replace(new RegExp(`\\.${cleanDomain.replace(/\./g, '\\.')}$`), '');
  const formattedRecord = formatDesecRecordValue(cleanType, String(value || ''), priority);

  try {
    const existingDomain = await desecFetch(`/domains/${encodeURIComponent(cleanDomain)}/`, token).catch(
      () => null
    );
    if (!existingDomain) {
      await desecFetch('/domains/', token, {
        method: 'POST',
        body: JSON.stringify({ name: cleanDomain }),
      });
    }

    const rrsetLookupSubname = subname || '@';
    let nextRecords = [formattedRecord];
    if (cleanType !== 'CNAME') {
      const existingRrset = await desecFetch(
        `/domains/${encodeURIComponent(cleanDomain)}/rrsets/${encodeURIComponent(rrsetLookupSubname)}/${encodeURIComponent(cleanType)}/`,
        token
      ).catch(() => null);
      if (existingRrset && Array.isArray(existingRrset.records)) {
        nextRecords = Array.from(new Set([...existingRrset.records, formattedRecord]));
      }
    }

    const rrset = await desecFetch(`/domains/${encodeURIComponent(cleanDomain)}/rrsets/`, token, {
      method: 'PUT',
      body: JSON.stringify([
        {
          subname,
          type: cleanType,
          ttl: 3600,
          records: nextRecords,
        },
      ]),
    });

    res.json({ success: true, domain: cleanDomain, rrset });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to publish DNS record to deSEC.' });
  }
});

app.post('/api/desec/dns/delete', async (req, res) => {
  const { domain, type, host, value, priority, desecToken } = req.body || {};
  const cleanDomain = String(domain || '').toLowerCase().trim();
  const token = String(desecToken || getDesecEnvToken()).trim();
  if (!cleanDomain || !token || !type) {
    return res.status(400).json({ error: 'Domain, type, and deSEC token are required.' });
  }

  const cleanType = String(type).toUpperCase().trim();
  const cleanHost = String(host || '@').toLowerCase().trim();
  const isApex = cleanHost === '@' || cleanHost === cleanDomain;
  const subname = isApex
    ? ''
    : cleanHost.replace(new RegExp(`\\.${cleanDomain.replace(/\./g, '\\.')}$`), '');

  try {
    let remainingRecords: string[] = [];
    if (value) {
      const formattedTarget = formatDesecRecordValue(cleanType, String(value), priority);
      const rrsetLookupSubname = subname || '@';
      const existingRrset = await desecFetch(
        `/domains/${encodeURIComponent(cleanDomain)}/rrsets/${encodeURIComponent(rrsetLookupSubname)}/${encodeURIComponent(cleanType)}/`,
        token
      ).catch(() => null);
      if (existingRrset && Array.isArray(existingRrset.records)) {
        remainingRecords = existingRrset.records.filter(
          (r: string) => String(r).toLowerCase() !== formattedTarget.toLowerCase()
        );
      }
    }

    await desecFetch(`/domains/${encodeURIComponent(cleanDomain)}/rrsets/`, token, {
      method: 'PUT',
      body: JSON.stringify([
        {
          subname,
          type: cleanType,
          ttl: 3600,
          records: remainingRecords,
        },
      ]),
    });
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to delete deSEC DNS record.' });
  }
});

async function dynv6FindOrPickToken(
  cleanDomain: string,
  userToken?: string
): Promise<{ token: string; zone: any | null }> {
  const explicit = String(userToken || '').trim();
  const candidates = explicit ? [explicit] : getDynv6EnvTokens();
  for (const tok of candidates) {
    const zones = await dynv6Fetch('/zones', tok).catch(() => null);
    if (!Array.isArray(zones)) continue;
    const match = zones.find((z: any) => String(z.name || '').toLowerCase() === cleanDomain);
    if (match) return { token: tok, zone: match };
  }
  return { token: candidates[0] || '', zone: null };
}

async function duckdnsUpdateRequest(params: {
  label: string;
  token: string;
  ip?: string;
  ipv6?: string;
  txt?: string;
  clear?: boolean;
}) {
  const qs = new URLSearchParams({
    domains: params.label,
    token: params.token.trim(),
    verbose: 'true',
  });
  if (params.clear) {
    qs.set('clear', 'true');
  } else {
    if (params.ip !== undefined) qs.set('ip', params.ip);
    if (params.ipv6 !== undefined) qs.set('ipv6', params.ipv6);
    if (params.txt !== undefined) qs.set('txt', params.txt);
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5500);
  let resp: Response;
  try {
    resp = await fetch(`https://www.duckdns.org/update?${qs.toString()}`, {
      signal: ctl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  const text = (await resp.text()).trim();
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const ok = resp.ok && lines[0] === 'OK';
  if (!ok) {
    throw new Error(
      lines.join(' ') || 'DuckDNS rejected update (verify subdomain availability & token quota).'
    );
  }
  return { raw: text, lines };
}

app.post('/api/domains/verify-dynv6', async (req, res) => {
  const explicit = String(req.body?.dynv6Token || '').trim();
  const tokens = explicit ? [explicit] : getDynv6EnvTokens();
  if (tokens.length === 0 || tokens[0].length < 6) {
    return res.status(400).json({ error: 'Configure DYNV6_API_TOKEN or paste your personal Dynv6 token.' });
  }

  let healthyCount = 0;
  let failedCount = 0;
  let totalZones = 0;
  const failedReasons: string[] = [];
  let lastErr: any = null;

  for (const tok of tokens) {
    try {
      const zones = await dynv6Fetch('/zones', tok);
      healthyCount += 1;
      totalZones += Array.isArray(zones) ? zones.length : 0;
    } catch (err: any) {
      failedCount += 1;
      lastErr = err;
      failedReasons.push(String(err?.message || 'Token rejected').slice(0, 120));
    }
  }

  if (healthyCount === 0) {
    return res.status(400).json({
      verified: false,
      poolSize: tokens.length,
      healthyCount,
      failedCount,
      error: lastErr?.message || 'Could not verify Dynv6 HTTP Token.',
    });
  }

  return res.json({
    verified: true,
    poolSize: tokens.length,
    healthyCount,
    failedCount,
    zonesCount: totalZones,
    ...(failedCount > 0
      ? {
          warning: `${failedCount} of ${tokens.length} Dynv6 token(s) returned an authorization error (${failedReasons[0] || '401'}). Check DYNV6_API_TOKENS in your environment variables.`,
        }
      : {}),
  });
});

app.post('/api/domains/verify-duckdns', async (req, res) => {
  const token = String(req.body?.duckdnsToken || getDuckdnsEnvToken()).trim();
  const rawTestDomain = cleanDomainInput(req.body?.testDomain || '');
  if (!token || token.length < 12) {
    return res.status(400).json({ error: 'Paste a valid DuckDNS token (from duckdns.org).' });
  }
  if (!/^[a-z0-9-]{20,}$/i.test(token)) {
    return res.status(400).json({ error: 'DuckDNS token format looks invalid (expected UUID token from duckdns.org).' });
  }

  if (rawTestDomain && isDuckdnsDomain(rawTestDomain)) {
    const label = rawTestDomain.replace(/\.duckdns\.org$/, '');
    try {
      await duckdnsUpdateRequest({ label, token });
      return res.json({ verified: true, testDomain: rawTestDomain });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'DuckDNS token check failed for that subdomain.' });
    }
  }

  return res.json({ verified: true });
});

app.post('/api/domains/provision', async (req, res) => {
  const { domain, desecToken, dynv6Token, duckdnsToken, cloudflareToken } = req.body || {};
  const cleanDomain = String(domain || '').toLowerCase().trim();
  if (!cleanDomain || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(cleanDomain)) {
    return res.status(400).json({ error: 'Valid domain name is required.' });
  }

  if (isDesecDomain(cleanDomain)) {
    const token = String(desecToken || getDesecEnvToken()).trim();
    if (!token) {
      return res.json({
        provisionedLive: false,
        needsApiKey: 'DESEC_API_TOKEN',
        provider: 'deSEC Live Global DNS',
        message: 'Add DESEC_API_TOKEN or save your personal deSEC token in Account & Own APIs.',
      });
    }

    try {
      const existing = await desecFetch(`/domains/${encodeURIComponent(cleanDomain)}/`, token).catch(
        () => null
      );
      const created =
        existing ||
        (await desecFetch('/domains/', token, {
          method: 'POST',
          body: JSON.stringify({ name: cleanDomain }),
        }));

      return res.status(201).json({
        provisionedLive: true,
        verifiedGlobal: true,
        domain: created?.name || cleanDomain,
        provider: 'deSEC Live Global DNS',
        nameservers: ['ns1.desec.io', 'ns2.desec.org'],
        message: `${cleanDomain} is now LIVE on global DNS (ns1.desec.io, ns2.desec.org)!`,
      });
    } catch (err: any) {
      const msg = String(err?.message || 'Could not provision domain on deSEC.');
      if (msg.toLowerCase().includes('suspended')) {
        cachedDesecSignupStatus = {
          open: false,
          checkedAt: Date.now(),
          reason: msg,
        };
      }
      return res.status(400).json({
        provisionedLive: false,
        desecSuspended: msg.toLowerCase().includes('suspended'),
        error: msg,
      });
    }
  }

  if (isDuckdnsDomain(cleanDomain)) {
    const token = String(duckdnsToken || getDuckdnsEnvToken()).trim();
    if (!token) {
      return res.json({
        provisionedLive: false,
        needsApiKey: 'DUCKDNS_API_TOKEN',
        provider: 'DuckDNS Live Global DNS',
        message: 'Add DUCKDNS_API_TOKEN in environment variables or save your personal DuckDNS token in Account & Own APIs.',
      });
    }

    const label = cleanDomain.replace(/\.duckdns\.org$/, '');
    try {
      await duckdnsUpdateRequest({ label, token, ip: '216.198.79.1' });
      return res.status(201).json({
        provisionedLive: true,
        verifiedGlobal: true,
        domain: cleanDomain,
        provider: 'DuckDNS Live Global DNS',
        nameservers: ['ns1.duckdns.org', 'ns2.duckdns.org', 'ns3.duckdns.org'],
        message: `${cleanDomain} is now LIVE on DuckDNS global DNS!`,
      });
    } catch (err: any) {
      return res.status(400).json({
        provisionedLive: false,
        error:
          err?.message ||
          `DuckDNS rejected "${cleanDomain}". Make sure "${label}" is added in your DuckDNS account (up to 5 free domains per token).`,
      });
    }
  }

  if (isDynv6Domain(cleanDomain)) {
    const explicitTok = String(dynv6Token || '').trim();
    const candidateTokens = explicitTok ? [explicitTok] : getDynv6EnvTokens();
    if (candidateTokens.length === 0) {
      return res.json({
        provisionedLive: false,
        needsApiKey: 'DYNV6_API_TOKEN',
        provider: 'Dynv6 Free Global DNS (No ID)',
        message:
          'DYNV6_API_TOKEN is not active on this server yet. Add it in environment variables or save your personal Dynv6 key.',
      });
    }

    try {
      const lookup = await dynv6FindOrPickZonePool(cleanDomain, explicitTok);
      if (lookup.zone) {
        return res.status(201).json({
          provisionedLive: true,
          verifiedGlobal: true,
          zoneId: lookup.zone.id,
          domain: lookup.zone.name || cleanDomain,
          provider: 'Dynv6 Live Global DNS',
          nameservers: ['ns1.dynv6.com', 'ns2.dynv6.com'],
          message: `${cleanDomain} is now LIVE on global DNS (ns1.dynv6.com, ns2.dynv6.com)!`,
        });
      }

      let lastErr: any = null;
      for (const tok of candidateTokens) {
        try {
          const created = await dynv6Fetch('/zones', tok, {
            method: 'POST',
            body: JSON.stringify({ name: cleanDomain }),
          });
          return res.status(201).json({
            provisionedLive: true,
            verifiedGlobal: true,
            zoneId: created?.id,
            domain: created?.name || cleanDomain,
            provider: 'Dynv6 Live Global DNS',
            nameservers: ['ns1.dynv6.com', 'ns2.dynv6.com'],
            message: `${cleanDomain} is now LIVE on global DNS (ns1.dynv6.com, ns2.dynv6.com)!`,
          });
        } catch (err: any) {
          lastErr = err;
        }
      }

      return res.status(400).json({
        provisionedLive: false,
        error: lastErr?.message || 'Could not provision domain on Dynv6.',
      });
    } catch (err: any) {
      return res.status(400).json({
        provisionedLive: false,
        error: err.message || 'Could not provision domain on Dynv6.',
      });
    }
  }

  // Cloudflare Shared / Personal Root Subdomain Minting
  const cfSubTarget = await resolveCloudflareSubdomainTarget(cleanDomain, String(cloudflareToken || ''));
  if (cfSubTarget) {
    try {
      const existingRecs = await cloudflareFetch(
        `/zones/${encodeURIComponent(cfSubTarget.zoneId)}/dns_records?name=${encodeURIComponent(cleanDomain)}`,
        cfSubTarget.token
      ).catch(() => []);

      if (!Array.isArray(existingRecs) || existingRecs.length === 0) {
        await cloudflareFetch(
          `/zones/${encodeURIComponent(cfSubTarget.zoneId)}/dns_records`,
          cfSubTarget.token,
          {
            method: 'POST',
            body: JSON.stringify({
              type: 'A',
              name: cleanDomain,
              content: '216.198.79.1',
              ttl: 1,
              proxied: false,
            }),
          }
        );
      }

      return res.status(201).json({
        provisionedLive: true,
        verifiedGlobal: true,
        domain: cleanDomain,
        rootDomain: cfSubTarget.rootDomain,
        cloudflareZoneName: cfSubTarget.rootDomain,
        provider: `Cloudflare Live Subdomain (${cfSubTarget.rootDomain})`,
        nameservers: cfSubTarget.nameservers,
        message: `${cleanDomain} is now LIVE on Cloudflare global DNS (${cfSubTarget.nameservers.join(', ')})!`,
      });
    } catch (err: any) {
      return res.status(400).json({
        provisionedLive: false,
        error: err?.message || `Could not provision ${cleanDomain} on Cloudflare.`,
      });
    }
  }

  return res.status(400).json({
    provisionedLive: false,
    error:
      'Use an instant 1-click free extension (.dynv6.net, .v6.rocks, .dns.army, .v6.army, .dns.navy, .v6.navy, .duckdns.org, .dedyn.io, or an active Cloudflare shared zone) directly inside OpenHost.',
  });
});

async function dynv6FindOrPickZonePool(cleanDomain: string, userToken?: string) {
  return dynv6FindOrPickToken(cleanDomain, userToken);
}

app.post('/api/domains/deprovision', async (req, res) => {
  const { domain, desecToken, dynv6Token, duckdnsToken, cloudflareToken } = req.body || {};
  const cleanDomain = String(domain || '').toLowerCase().trim();
  if (!cleanDomain || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(cleanDomain)) {
    return res.status(400).json({ error: 'Valid domain name is required.' });
  }

  if (isDesecDomain(cleanDomain)) {
    const token = String(desecToken || getDesecEnvToken()).trim();
    if (!token) {
      return res.json({ deprovisioned: false, provider: 'deSEC', message: 'No deSEC token configured.' });
    }
    try {
      await desecFetch(`/domains/${encodeURIComponent(cleanDomain)}/`, token, { method: 'DELETE' });
      return res.json({ deprovisioned: true, provider: 'deSEC' });
    } catch (err: any) {
      return res.json({ deprovisioned: false, provider: 'deSEC', message: err?.message });
    }
  }

  if (isDuckdnsDomain(cleanDomain)) {
    const token = String(duckdnsToken || getDuckdnsEnvToken()).trim();
    if (!token) {
      return res.json({ deprovisioned: false, provider: 'DuckDNS', message: 'No DuckDNS token configured.' });
    }
    try {
      const label = cleanDomain.replace(/\.duckdns\.org$/, '');
      await duckdnsUpdateRequest({ label, token, clear: true });
      return res.json({ deprovisioned: true, provider: 'DuckDNS' });
    } catch (err: any) {
      return res.json({ deprovisioned: false, provider: 'DuckDNS', message: err?.message });
    }
  }

  if (isDynv6Domain(cleanDomain)) {
    const explicit = String(dynv6Token || '').trim();
    const lookup = await dynv6FindOrPickToken(cleanDomain, explicit);
    if (!lookup.token) {
      return res.json({ deprovisioned: false, provider: 'Dynv6', message: 'No Dynv6 token configured.' });
    }
    try {
      if (lookup.zone) {
        await dynv6Fetch(`/zones/${lookup.zone.id}`, lookup.token, { method: 'DELETE' });
      }
      return res.json({ deprovisioned: true, provider: 'Dynv6' });
    } catch (err: any) {
      return res.json({ deprovisioned: false, provider: 'Dynv6', message: err?.message });
    }
  }

  const cfSubTarget = await resolveCloudflareSubdomainTarget(cleanDomain, String(cloudflareToken || ''));
  if (cfSubTarget) {
    try {
      const recs = await cloudflareFetch(
        `/zones/${encodeURIComponent(cfSubTarget.zoneId)}/dns_records?name=${encodeURIComponent(cleanDomain)}`,
        cfSubTarget.token
      ).catch(() => []);
      if (Array.isArray(recs)) {
        for (const r of recs) {
          await cloudflareFetch(
            `/zones/${encodeURIComponent(cfSubTarget.zoneId)}/dns_records/${encodeURIComponent(r.id)}`,
            cfSubTarget.token,
            { method: 'DELETE' }
          ).catch(() => {});
        }
      }
      return res.json({ deprovisioned: true, provider: 'Cloudflare Subdomain' });
    } catch (err: any) {
      return res.json({ deprovisioned: false, provider: 'Cloudflare Subdomain', message: err?.message });
    }
  }

  return res.json({ deprovisioned: false, provider: 'external' });
});

app.post('/api/duckdns/dns/upsert', async (req, res) => {
  const { domain, type, host, value, duckdnsToken } = req.body || {};
  const cleanDomain = cleanDomainInput(domain);
  const token = String(duckdnsToken || getDuckdnsEnvToken()).trim();

  if (!isDuckdnsDomain(cleanDomain)) {
    return res.status(400).json({ error: 'Live DuckDNS sync applies to .duckdns.org domains.' });
  }
  if (!token) {
    return res.status(400).json({ error: 'DUCKDNS_API_TOKEN is not configured.' });
  }

  const label = cleanDomain.replace(/\.duckdns\.org$/, '');
  const cleanType = String(type || 'A').toUpperCase().trim();
  const cleanVal = String(value || '').trim();
  const cleanHost = String(host || '@').toLowerCase().trim();

  if (cleanHost !== '@' && cleanHost !== '' && cleanHost !== cleanDomain) {
    // DuckDNS applies records at the registered subdomain root
    if (cleanHost !== '_acme-challenge' && cleanType !== 'TXT') {
      return res.status(400).json({
        error: 'DuckDNS supports A, AAAA, and TXT records directly on your registered .duckdns.org domain.',
      });
    }
  }

  try {
    if (cleanType === 'A') {
      await duckdnsUpdateRequest({ label, token, ip: cleanVal });
    } else if (cleanType === 'AAAA') {
      await duckdnsUpdateRequest({ label, token, ipv6: cleanVal });
    } else if (cleanType === 'TXT') {
      await duckdnsUpdateRequest({ label, token, txt: cleanVal });
    } else {
      return res.status(400).json({
        error: `DuckDNS supports A, AAAA, and TXT records natively (cannot publish ${cleanType} on DuckDNS).`,
      });
    }
    res.json({ success: true, domain: cleanDomain });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to publish DNS record to DuckDNS.' });
  }
});

app.post('/api/duckdns/dns/delete', async (req, res) => {
  const { domain, type, duckdnsToken } = req.body || {};
  const cleanDomain = cleanDomainInput(domain);
  const token = String(duckdnsToken || getDuckdnsEnvToken()).trim();
  if (!cleanDomain || !token || !type) {
    return res.status(400).json({ error: 'Domain, type, and DuckDNS token are required.' });
  }
  const label = cleanDomain.replace(/\.duckdns\.org$/, '');
  const cleanType = String(type).toUpperCase().trim();

  try {
    if (cleanType === 'TXT') {
      await duckdnsUpdateRequest({ label, token, txt: '', clear: true });
    } else if (cleanType === 'A') {
      await duckdnsUpdateRequest({ label, token, ip: '', clear: true });
    } else if (cleanType === 'AAAA') {
      await duckdnsUpdateRequest({ label, token, ipv6: '', clear: true });
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to delete DuckDNS DNS record.' });
  }
});

app.post('/api/cloudflare/subdomain-dns/upsert', async (req, res) => {
  const { domain, type, host, value, previousValue, priority, proxied, cloudflareToken } = req.body || {};
  const cleanDomain = cleanDomainInput(domain);
  const subTarget = await resolveCloudflareSubdomainTarget(cleanDomain, String(cloudflareToken || ''));
  if (!subTarget) {
    return res.status(400).json({ error: 'This domain does not belong to an active Cloudflare subdomain zone.' });
  }

  const cleanType = String(type || 'A').toUpperCase().trim();
  const cleanHost = String(host || '@').toLowerCase().trim().replace(/\.+$/, '');
  const fqdnRecord =
    cleanHost === '@' || cleanHost === '' || cleanHost === cleanDomain
      ? cleanDomain
      : cleanHost.endsWith(`.${cleanDomain}`)
        ? cleanHost
        : `${cleanHost}.${cleanDomain}`;

  // Guard strictly against editing outside the user's claimed subdomain
  if (fqdnRecord !== cleanDomain && !fqdnRecord.endsWith(`.${cleanDomain}`)) {
    return res.status(403).json({ error: 'Record host must belong strictly to your claimed subdomain.' });
  }

  const cleanVal = String(value || '').trim().replace(/\.+$/, '');
  const prevVal = previousValue ? String(previousValue).trim().replace(/\.+$/, '').toLowerCase() : '';

  try {
    const existing = await cloudflareFetch(
      `/zones/${encodeURIComponent(subTarget.zoneId)}/dns_records?name=${encodeURIComponent(fqdnRecord)}&type=${encodeURIComponent(cleanType)}`,
      subTarget.token
    ).catch(() => []);

    const match = Array.isArray(existing)
      ? existing.find(
          (r: any) => String(r.content || '').trim().toLowerCase() === cleanVal.toLowerCase()
        ) ||
        (prevVal
          ? existing.find(
              (r: any) => String(r.content || '').trim().toLowerCase() === prevVal
            )
          : cleanType === 'CNAME'
            ? existing[0]
            : null)
      : null;

    const payload: Record<string, any> = {
      type: cleanType,
      name: fqdnRecord,
      content: cleanVal,
      ttl: 1,
      proxied:
        cleanType === 'A' || cleanType === 'AAAA' || cleanType === 'CNAME'
          ? Boolean(proxied)
          : false,
    };
    if (cleanType === 'MX' || cleanType === 'SRV') {
      payload.priority = typeof priority === 'number' && Number.isFinite(priority) ? priority : 10;
    }

    const record = match
      ? await cloudflareFetch(
          `/zones/${encodeURIComponent(subTarget.zoneId)}/dns_records/${encodeURIComponent(match.id)}`,
          subTarget.token,
          { method: 'PATCH', body: JSON.stringify(payload) }
        )
      : await cloudflareFetch(
          `/zones/${encodeURIComponent(subTarget.zoneId)}/dns_records`,
          subTarget.token,
          { method: 'POST', body: JSON.stringify(payload) }
        );

    res.json({ success: true, domain: cleanDomain, recordId: record?.id });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to publish Cloudflare subdomain DNS record.' });
  }
});

app.post('/api/cloudflare/subdomain-dns/delete', async (req, res) => {
  const { domain, type, host, value, cloudflareToken } = req.body || {};
  const cleanDomain = cleanDomainInput(domain);
  const subTarget = await resolveCloudflareSubdomainTarget(cleanDomain, String(cloudflareToken || ''));
  if (!subTarget) {
    return res.status(400).json({ error: 'This domain does not belong to an active Cloudflare subdomain zone.' });
  }

  const cleanType = String(type || 'A').toUpperCase().trim();
  const cleanHost = String(host || '@').toLowerCase().trim().replace(/\.+$/, '');
  const fqdnRecord =
    cleanHost === '@' || cleanHost === '' || cleanHost === cleanDomain
      ? cleanDomain
      : cleanHost.endsWith(`.${cleanDomain}`)
        ? cleanHost
        : `${cleanHost}.${cleanDomain}`;
  const cleanVal = value ? String(value).trim().replace(/\.+$/, '').toLowerCase() : '';

  try {
    const existing = await cloudflareFetch(
      `/zones/${encodeURIComponent(subTarget.zoneId)}/dns_records?name=${encodeURIComponent(fqdnRecord)}&type=${encodeURIComponent(cleanType)}`,
      subTarget.token
    ).catch(() => []);
    const match = Array.isArray(existing)
      ? (cleanVal
          ? existing.find((r: any) => String(r.content || '').trim().toLowerCase() === cleanVal)
          : existing[0]) || existing[0]
      : null;
    if (match) {
      await cloudflareFetch(
        `/zones/${encodeURIComponent(subTarget.zoneId)}/dns_records/${encodeURIComponent(match.id)}`,
        subTarget.token,
        { method: 'DELETE' }
      );
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to delete Cloudflare subdomain DNS record.' });
  }
});

app.post('/api/dynv6/dns/upsert', async (req, res) => {
  const { domain, type, host, value, previousValue, priority, dynv6Token } = req.body || {};
  const cleanDomain = String(domain || '').toLowerCase().trim();
  const explicitTok = String(dynv6Token || '').trim();

  if (!isDynv6Domain(cleanDomain)) {
    return res.status(400).json({
      error: 'Live Dynv6 sync applies to .dynv6.net, .v6.rocks, .dns.army, .v6.army, .dns.navy, and .v6.navy zones.',
    });
  }

  const lookup = await dynv6FindOrPickToken(cleanDomain, explicitTok);
  const token = lookup.token;
  if (!token) {
    return res.status(400).json({ error: 'DYNV6_API_TOKEN is missing in server environment variables.' });
  }

  const cleanType = String(type || 'A').toUpperCase().trim();
  const cleanHost = String(host || '@').toLowerCase().trim();
  const isApex = cleanHost === '@' || cleanHost === '' || cleanHost === cleanDomain;
  const subname = isApex
    ? ''
    : cleanHost.replace(new RegExp(`\\.${cleanDomain.replace(/\./g, '\\.')}$`), '');
  const cleanVal = String(value || '').trim().replace(/\.+$/, '');
  const prevVal = previousValue ? String(previousValue).trim().replace(/\.+$/, '').toLowerCase() : '';

  try {
    let zone = lookup.zone;
    if (!zone) {
      const candidates = explicitTok ? [explicitTok] : getDynv6EnvTokens();
      for (const tok of candidates) {
        try {
          zone = await dynv6Fetch('/zones', tok, {
            method: 'POST',
            body: JSON.stringify({ name: cleanDomain }),
          });
          if (zone) break;
        } catch {
          // try next pool token
        }
      }
      if (!zone) {
        throw new Error(`Could not locate or create zone "${cleanDomain}" on Dynv6.`);
      }
    }

    const zoneId = zone.id;

    // Apex A or AAAA records update directly on the Dynv6 zone object
    if (isApex && cleanType === 'A') {
      await dynv6Fetch(`/zones/${zoneId}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ ipv4address: cleanVal }),
      });
    } else if (isApex && cleanType === 'AAAA') {
      await dynv6Fetch(`/zones/${zoneId}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ ipv6prefix: cleanVal }),
      });
    }

    const existingRecords = await dynv6Fetch(`/zones/${zoneId}/records`, token).catch(() => []);
    const targetRecName = isApex ? '' : subname;
    const sameHostTypeMatches = Array.isArray(existingRecords)
      ? existingRecords.filter((r: any) => {
          const rType = String(r.type || '').toUpperCase();
          const rName = String(r.name || '').toLowerCase();
          if (rType !== cleanType) return false;
          if (isApex) {
            return rName === '' || rName === '@' || rName === cleanDomain;
          }
          return rName === subname;
        })
      : [];

    const match =
      sameHostTypeMatches.find(
        (r: any) => String(r.data || '').trim().replace(/\.+$/, '').toLowerCase() === cleanVal.toLowerCase()
      ) ||
      (prevVal
        ? sameHostTypeMatches.find(
            (r: any) => String(r.data || '').trim().replace(/\.+$/, '').toLowerCase() === prevVal
          )
        : cleanType === 'CNAME'
          ? sameHostTypeMatches[0]
          : null);

    let resultRecord: any = null;
    if (!(isApex && (cleanType === 'A' || cleanType === 'AAAA'))) {
      const recordPayload: Record<string, any> = {
        name: targetRecName,
        type: cleanType,
        data: cleanVal,
      };
      if (cleanType === 'MX' || cleanType === 'SRV') {
        recordPayload.priority =
          typeof priority === 'number' && Number.isFinite(priority) ? priority : 10;
      }

      if (match) {
        resultRecord = await dynv6Fetch(`/zones/${zoneId}/records/${match.id}`, token, {
          method: 'PATCH',
          body: JSON.stringify(recordPayload),
        });
      } else {
        resultRecord = await dynv6Fetch(`/zones/${zoneId}/records`, token, {
          method: 'POST',
          body: JSON.stringify(recordPayload),
        });
      }
    }

    res.json({ success: true, zoneId, record: resultRecord });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to publish DNS record to Dynv6.' });
  }
});

app.post('/api/dynv6/dns/delete', async (req, res) => {
  const { domain, type, host, value, dynv6Token } = req.body || {};
  const cleanDomain = String(domain || '').toLowerCase().trim();
  const explicitTok = String(dynv6Token || '').trim();
  if (!cleanDomain || !type) {
    return res.status(400).json({ error: 'Domain and type are required.' });
  }

  try {
    const lookup = await dynv6FindOrPickToken(cleanDomain, explicitTok);
    const token = lookup.token;
    const zone = lookup.zone;
    if (!token || !zone) return res.json({ success: true });

    const cleanTypeUpper = String(type).toUpperCase().trim();
    const cleanHost = String(host || '@').toLowerCase().trim();
    const isApex = cleanHost === '@' || cleanHost === '' || cleanHost === cleanDomain;

    if (isApex && cleanTypeUpper === 'A') {
      await dynv6Fetch(`/zones/${zone.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ ipv4address: '' }),
      });
    } else if (isApex && cleanTypeUpper === 'AAAA') {
      await dynv6Fetch(`/zones/${zone.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ ipv6prefix: '' }),
      });
    }

    const subname = isApex
      ? ''
      : cleanHost.replace(new RegExp(`\\.${cleanDomain.replace(/\./g, '\\.')}$`), '');
    const cleanVal = value ? String(value).trim().replace(/\.+$/, '').toLowerCase() : '';
    const existingRecords = await dynv6Fetch(`/zones/${zone.id}/records`, token).catch(() => []);
    const sameHostType = Array.isArray(existingRecords)
      ? existingRecords.filter((r: any) => {
          const rType = String(r.type || '').toUpperCase();
          const rName = String(r.name || '').toLowerCase();
          if (rType !== cleanTypeUpper) return false;
          if (isApex) {
            return rName === '' || rName === '@' || rName === cleanDomain;
          }
          return rName === subname;
        })
      : [];

    const match = cleanVal
      ? sameHostType.find(
          (r: any) => String(r.data || '').trim().replace(/\.+$/, '').toLowerCase() === cleanVal
        ) || sameHostType[0]
      : sameHostType[0];

    if (match) {
      await dynv6Fetch(`/zones/${zone.id}/records/${match.id}`, token, { method: 'DELETE' });
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to delete Dynv6 DNS record.' });
  }
});

async function cloudflareFetch(endpoint: string, apiToken: string, options: RequestInit = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5500);
  let resp: Response;
  try {
    resp = await fetch(`https://api.cloudflare.com/client/v4${endpoint}`, {
      ...options,
      signal: ctl.signal,
      headers: {
        Authorization: `Bearer ${apiToken.trim()}`,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
  const data = (await resp.json()) as {
    success: boolean;
    errors?: { code: number; message: string }[];
    result?: any;
  };
  if (!resp.ok || !data.success) {
    const msg = data.errors?.[0]?.message || `Cloudflare API error (${resp.status})`;
    throw new Error(msg);
  }
  return data.result;
}

app.post('/api/cloudflare/verify', async (req, res) => {
  const { apiToken } = req.body || {};
  if (!apiToken || typeof apiToken !== 'string' || apiToken.trim().length < 10) {
    return res.status(400).json({ error: 'Please enter a valid Cloudflare API Token.' });
  }

  try {
    const tokenInfo = await cloudflareFetch('/user/tokens/verify', apiToken);
    const [zones, accounts] = await Promise.all([
      cloudflareFetch('/zones?per_page=50', apiToken),
      cloudflareFetch('/accounts?per_page=5', apiToken).catch(() => []),
    ]);
    res.json({
      verified: true,
      tokenStatus: tokenInfo?.status || 'active',
      accountLabel: accounts?.[0]?.name || '',
      zones: (zones || []).map((z: any) => ({
        id: z.id,
        name: z.name,
        status: z.status,
        nameservers: z.name_servers || [],
        planName: z.plan?.name || 'Free',
        accountName: z.account?.name || accounts?.[0]?.name || 'Cloudflare Account',
      })),
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Cloudflare token verification failed.' });
  }
});

app.post('/api/cloudflare/connect', async (req, res) => {
  const { domain, apiToken, zoneId, createNewZone } = req.body || {};
  if (!domain || !apiToken) {
    return res.status(400).json({ error: 'Domain and Cloudflare API Token are required.' });
  }

  const cleanDomain = cleanDomainInput(domain);

  try {
    let zone: any;

    if (zoneId) {
      zone = await cloudflareFetch(`/zones/${encodeURIComponent(zoneId)}`, apiToken);
    } else if (createNewZone) {
      const accounts = await cloudflareFetch('/accounts?per_page=5', apiToken);
      const accountId = accounts?.[0]?.id;
      if (!accountId) {
        throw new Error('No Cloudflare Account found for this API token.');
      }
      zone = await cloudflareFetch('/zones', apiToken, {
        method: 'POST',
        body: JSON.stringify({
          name: cleanDomain,
          account: { id: accountId },
          jump_start: true,
          type: 'full',
        }),
      });
    } else {
      const matched = await cloudflareFetch(`/zones?name=${encodeURIComponent(cleanDomain)}`, apiToken);
      if (!matched || matched.length === 0) {
        return res.status(404).json({
          error: `Zone "${cleanDomain}" was not found in your Cloudflare account. Select an existing zone or click "Add Zone to Cloudflare".`,
          canCreateZone: true,
        });
      }
      zone = matched[0];
    }

    const cfRecords = await cloudflareFetch(`/zones/${encodeURIComponent(zone.id)}/dns_records?per_page=100`, apiToken);

    res.json({
      success: true,
      cloudflare: {
        zoneId: zone.id,
        zoneName: zone.name,
        status: zone.status || 'pending',
        nameservers: zone.name_servers || [],
        planName: zone.plan?.name || 'Free Website',
        accountLabel: zone.account?.name || 'Cloudflare Account',
      },
      dnsRecords: (cfRecords || []).map((r: any) => ({
        id: r.id,
        type: r.type,
        name: r.name,
        content: r.content,
        ttl: r.ttl,
        proxied: r.proxied,
      })),
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to connect domain to Cloudflare.' });
  }
});

app.post('/api/cloudflare/dns/list', async (req, res) => {
  const { zoneId, apiToken } = req.body || {};
  if (!zoneId || !apiToken) {
    return res.status(400).json({ error: 'Cloudflare Zone ID and API Token are required.' });
  }

  try {
    const cfRecords = await cloudflareFetch(`/zones/${encodeURIComponent(zoneId)}/dns_records?per_page=100`, apiToken);
    res.json({
      records: (cfRecords || []).map((r: any) => ({
        id: r.id,
        type: r.type,
        name: r.name,
        content: r.content,
        ttl: r.ttl,
        proxied: r.proxied,
      })),
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to load Cloudflare DNS records.' });
  }
});

app.post('/api/cloudflare/dns/create', async (req, res) => {
  const { zoneId, apiToken, type, name, content, proxied, priority, ttl } = req.body || {};
  if (!zoneId || !apiToken || !type || !name || !content) {
    return res.status(400).json({ error: 'Zone ID, API Token, record type, name, and content are required.' });
  }

  try {
    const payload: Record<string, any> = {
      type,
      name,
      content,
      ttl: typeof ttl === 'number' && ttl >= 1 ? ttl : 1,
      proxied: type === 'A' || type === 'CNAME' ? Boolean(proxied) : false,
    };
    if (type === 'MX') {
      payload.priority = typeof priority === 'number' ? priority : 10;
    }

    const created = await cloudflareFetch(
      `/zones/${encodeURIComponent(zoneId)}/dns_records`,
      apiToken,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );

    res.status(201).json({
      record: {
        id: created.id,
        type: created.type,
        name: created.name,
        content: created.content,
        ttl: created.ttl,
        priority: created.priority,
        proxied: created.proxied,
      },
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to create Cloudflare DNS record.' });
  }
});

app.post('/api/cloudflare/dns/update', async (req, res) => {
  const { zoneId, apiToken, recordId, type, name, content, proxied, priority, ttl } = req.body || {};
  if (!zoneId || !apiToken || !recordId || !type || !name || !content) {
    return res.status(400).json({ error: 'Zone ID, API Token, recordId, type, name, and content are required.' });
  }

  try {
    const payload: Record<string, any> = {
      type,
      name,
      content,
      ttl: typeof ttl === 'number' && ttl >= 1 ? ttl : 1,
      proxied: type === 'A' || type === 'CNAME' || type === 'AAAA' ? Boolean(proxied) : false,
    };
    if (type === 'MX' || type === 'SRV' || type === 'URI') {
      payload.priority = typeof priority === 'number' ? priority : 10;
    }

    const updated = await cloudflareFetch(
      `/zones/${encodeURIComponent(zoneId)}/dns_records/${encodeURIComponent(recordId)}`,
      apiToken,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );

    res.json({
      record: {
        id: updated.id,
        type: updated.type,
        name: updated.name,
        content: updated.content,
        ttl: updated.ttl,
        priority: updated.priority,
        proxied: updated.proxied,
      },
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to update Cloudflare DNS record.' });
  }
});

app.post('/api/cloudflare/dns/delete', async (req, res) => {
  const { zoneId, apiToken, recordId } = req.body || {};
  if (!zoneId || !apiToken || !recordId) {
    return res.status(400).json({ error: 'Zone ID, API Token, and recordId are required.' });
  }

  try {
    await cloudflareFetch(
      `/zones/${encodeURIComponent(zoneId)}/dns_records/${encodeURIComponent(recordId)}`,
      apiToken,
      { method: 'DELETE' }
    );
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to delete Cloudflare DNS record.' });
  }
});

const PRIORITY_COMMON_RRTYPES = [
  'A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS', 'SRV', 'CAA', 'PTR',
  'HTTPS', 'SVCB', 'SOA', 'SPF', 'DS', 'DNSKEY', 'TLSA', 'SSHFP',
  'URI', 'NAPTR', 'CERT', 'DNAME', 'LOC', 'OPENPGPKEY', 'SMIMEA',
];

const BUILTIN_FALLBACK_RRTYPES: { type: string; code: number; meaning: string; category: 'common' | 'iana' }[] = [
  { type: 'A', code: 1, meaning: 'IPv4 host address', category: 'common' },
  { type: 'AAAA', code: 28, meaning: 'IPv6 host address', category: 'common' },
  { type: 'CNAME', code: 5, meaning: 'Canonical name alias', category: 'common' },
  { type: 'TXT', code: 16, meaning: 'Text & verification strings', category: 'common' },
  { type: 'MX', code: 15, meaning: 'Mail exchange server', category: 'common' },
  { type: 'NS', code: 2, meaning: 'Authoritative name server', category: 'common' },
  { type: 'SRV', code: 33, meaning: 'Service locator record', category: 'common' },
  { type: 'CAA', code: 257, meaning: 'Certification Authority Authorization', category: 'common' },
  { type: 'PTR', code: 12, meaning: 'Domain name pointer (Reverse DNS)', category: 'common' },
  { type: 'HTTPS', code: 65, meaning: 'HTTPS service binding', category: 'common' },
  { type: 'SVCB', code: 64, meaning: 'Service binding parameters', category: 'common' },
  { type: 'SOA', code: 6, meaning: 'Start of zone authority', category: 'common' },
  { type: 'SPF', code: 99, meaning: 'Sender Policy Framework', category: 'common' },
  { type: 'DS', code: 43, meaning: 'Delegation Signer (DNSSEC)', category: 'common' },
  { type: 'DNSKEY', code: 48, meaning: 'DNSSEC public key', category: 'common' },
  { type: 'TLSA', code: 52, meaning: 'DANE TLS certificate association', category: 'common' },
  { type: 'SSHFP', code: 44, meaning: 'SSH public key fingerprint', category: 'common' },
  { type: 'URI', code: 256, meaning: 'Uniform Resource Identifier', category: 'common' },
  { type: 'NAPTR', code: 35, meaning: 'Naming Authority Pointer', category: 'common' },
  { type: 'CERT', code: 37, meaning: 'Certificate record', category: 'common' },
  { type: 'DNAME', code: 39, meaning: 'Delegation name', category: 'common' },
  { type: 'LOC', code: 29, meaning: 'Geographic location', category: 'common' },
  { type: 'OPENPGPKEY', code: 61, meaning: 'OpenPGP public key', category: 'common' },
  { type: 'SMIMEA', code: 53, meaning: 'S/MIME certificate association', category: 'common' },
];

let cachedRrTypes: { type: string; code: number; meaning: string; category: 'common' | 'iana' }[] = [];
let rrTypesFetchedAt = 0;

async function getOfficialIanaRrTypes() {
  const oneDay = 24 * 60 * 60 * 1000;
  if (cachedRrTypes.length > 30 && Date.now() - rrTypesFetchedAt < oneDay) {
    return cachedRrTypes;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch('https://www.iana.org/assignments/dns-parameters/dns-parameters-4.csv', {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (resp.ok) {
      const text = await resp.text();
      const byType = new Map<string, { type: string; code: number; meaning: string; category: 'common' | 'iana' }>();
      const commonSet = new Set(PRIORITY_COMMON_RRTYPES);

      for (const line of text.split(/\r\n|\n|\r/)) {
        const m = line.match(/^([A-Z0-9-]+),(\d+),("[^"]*"|[^,]*),/);
        if (!m) continue;
        const type = m[1].trim();
        const code = Number(m[2]);
        const meaning = m[3].replace(/^"|"$/g, '').trim() || type;
        if (!type || type === 'Reserved' || type === 'Unassigned') continue;
        if (/OBSOLETE|DEPRECATED/i.test(meaning)) continue;
        if (!byType.has(type)) {
          byType.set(type, {
            type,
            code,
            meaning,
            category: commonSet.has(type) ? 'common' : 'iana',
          });
        }
      }

      if (byType.size > 30) {
        const ordered: { type: string; code: number; meaning: string; category: 'common' | 'iana' }[] = [];
        for (const p of PRIORITY_COMMON_RRTYPES) {
          const item = byType.get(p);
          if (item) {
            ordered.push(item);
            byType.delete(p);
          }
        }
        const rest = Array.from(byType.values()).sort((a, b) => a.type.localeCompare(b.type));
        cachedRrTypes = [...ordered, ...rest];
        rrTypesFetchedAt = Date.now();
        return cachedRrTypes;
      }
    }
  } catch (err) {
    console.warn('Could not fetch live IANA RRTYPE CSV:', err);
  }

  return BUILTIN_FALLBACK_RRTYPES;
}

app.get('/api/dns/record-types', async (_req, res) => {
  const types = await getOfficialIanaRrTypes();
  res.json({
    source: 'IANA Official DNS Parameters Registry',
    count: types.length,
    types,
  });
});

const PUBLIC_IPV4_CHECK = /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

function isPublicRoutableIpv4(ip: string): boolean {
  if (!PUBLIC_IPV4_CHECK.test(ip)) return false;
  const [a, b] = ip.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a >= 224) return false;
  return true;
}

function isPublicRoutableIp(ip: string): boolean {
  if (ip.includes(':')) {
    const low = ip.toLowerCase();
    if (low === '::1' || low === '::' || low.startsWith('fe80:') || low.startsWith('fc') || low.startsWith('fd')) {
      return false;
    }
    return /^([0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}$/i.test(low);
  }
  return isPublicRoutableIpv4(ip);
}

function detectPlatformFromText(text: string): string | undefined {
  const low = text.toLowerCase();
  if (low.includes('vercel')) return 'Vercel, Inc.';
  if (low.includes('cloudflare')) return 'Cloudflare, Inc.';
  if (low.includes('netlify')) return 'Netlify / NS1';
  if (low.includes('onrender') || low.includes('render.com')) return 'Render Cloud';
  if (low.includes('railway')) return 'Railway';
  if (low.includes('fly.dev') || low.includes('fly.io')) return 'Fly.io';
  if (low.includes('github')) return 'GitHub Pages';
  if (low.includes('amazon') || low.includes('aws')) return 'Amazon Web Services';
  if (low.includes('google') || low.includes('firebase')) return 'Google Cloud / Firebase';
  if (low.includes('microsoft') || low.includes('azure')) return 'Microsoft Azure';
  if (low.includes('digitalocean')) return 'DigitalOcean';
  if (low.includes('shopify')) return 'Shopify';
  if (low.includes('webflow')) return 'Webflow';
  if (low.includes('fastly')) return 'Fastly Edge';
  if (low.includes('heroku')) return 'Heroku';
  return undefined;
}

async function lookupIpRealInternetInfo(ip: string): Promise<{
  ptr: string | undefined;
  rdapNetwork: { name?: string; handle?: string; cidr?: string; org?: string } | null;
  providerName: string | undefined;
}> {
  if (!isPublicRoutableIp(ip)) {
    return { ptr: undefined, rdapNetwork: null, providerName: undefined };
  }

  let ptrPromise: Promise<string | undefined> = Promise.resolve(undefined);
  if (PUBLIC_IPV4_CHECK.test(ip)) {
    const revName = `${ip.split('.').reverse().join('.')}.in-addr.arpa`;
    ptrPromise = (async () => {
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 3000);
        const r = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(revName)}&type=PTR`, {
          signal: ctl.signal,
        });
        clearTimeout(t);
        if (!r.ok) return undefined;
        const j = (await r.json()) as { Answer?: { data: string }[] };
        const firstPtr = j.Answer?.[0]?.data;
        return firstPtr ? firstPtr.replace(/\.$/, '').toLowerCase() : undefined;
      } catch {
        return undefined;
      }
    })();
  }

  const rdapPromise = (async () => {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 3500);
      const r = await fetch(`https://rdap.arin.net/registry/ip/${encodeURIComponent(ip)}`, {
        headers: { Accept: 'application/rdap+json, application/json' },
        signal: ctl.signal,
      });
      clearTimeout(t);
      if (!r.ok) return null;
      const j = (await r.json()) as any;
      let org: string | undefined;
      if (Array.isArray(j.entities)) {
        for (const ent of j.entities) {
          const fn = ent?.vcardArray?.[1]?.find?.((v: any) => Array.isArray(v) && v[0] === 'fn')?.[3];
          if (typeof fn === 'string' && fn.trim()) {
            org = fn.trim();
            break;
          }
        }
      }
      const cidrObj = Array.isArray(j.cidr0_cidrs) ? j.cidr0_cidrs[0] : null;
      const cidr = cidrObj
        ? `${cidrObj.v4prefix || cidrObj.v6prefix}/${cidrObj.length}`
        : undefined;
      return {
        name: typeof j.name === 'string' ? j.name : undefined,
        handle: typeof j.handle === 'string' ? j.handle : undefined,
        cidr,
        org,
      };
    } catch {
      return null;
    }
  })();

  const [ptr, rdapNetwork] = await Promise.all([ptrPromise, rdapPromise]);
  const combinedLabel = [rdapNetwork?.org, rdapNetwork?.name, ptr].filter(Boolean).join(' ');
  const providerName =
    detectPlatformFromText(combinedLabel) ||
    rdapNetwork?.org ||
    rdapNetwork?.name ||
    undefined;

  return { ptr, rdapNetwork, providerName };
}

function detectTxtRecordProvider(value: string, host: string): string | undefined {
  const lowVal = value.toLowerCase();
  const lowHost = host.toLowerCase();
  if (lowVal.includes('vc-domain-verify') || lowHost.includes('_vercel')) return 'Vercel Domain Verification';
  if (lowVal.includes('google-site-verification')) return 'Google Workspace / Search';
  if (lowVal.includes('cloudflare-verify')) return 'Cloudflare Verification';
  if (lowVal.startsWith('ms=')) return 'Microsoft 365 Verification';
  if (lowVal.includes('v=spf1')) return 'SPF Email Policy';
  if (lowHost.includes('_dmarc') || lowVal.includes('v=dmarc1')) return 'DMARC Email Security';
  if (lowVal.includes('apple-domain-verification')) return 'Apple Domain Verification';
  if (lowVal.includes('facebook-domain-verification')) return 'Meta Domain Verification';
  if (lowVal.includes('netlify')) return 'Netlify Verification';
  return undefined;
}

app.post('/api/dns/verify-record', async (req, res) => {
  const { domain, type, host, value } = req.body || {};
  const cleanDomain = String(domain || '').toLowerCase().trim();
  const cleanType = String(type || 'A').toUpperCase().trim();
  const cleanHost = String(host || '@').toLowerCase().trim();
  const cleanValue = String(value || '').trim();

  if (!cleanDomain || !cleanValue) {
    return res.status(400).json({ error: 'Domain and record value are required.' });
  }

  const fqdn =
    cleanHost === '@' || cleanHost === cleanDomain
      ? cleanDomain
      : cleanHost.endsWith(`.${cleanDomain}`)
        ? cleanHost
        : `${cleanHost}.${cleanDomain}`;

  try {
    const googleDoh = async (qName: string, qType: string) => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 3500);
      const r = await fetch(
        `https://dns.google/resolve?name=${encodeURIComponent(qName)}&type=${encodeURIComponent(qType)}`,
        { signal: ctl.signal }
      );
      clearTimeout(t);
      return (await r.json()) as { Status: number; Answer?: { type: number; data: string }[] };
    };

    const cloudflareDoh = async (qName: string, qType: string) => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 3500);
      const r = await fetch(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(qName)}&type=${encodeURIComponent(qType)}`,
        {
          headers: { accept: 'application/dns-json' },
          signal: ctl.signal,
        }
      );
      clearTimeout(t);
      return (await r.json()) as { Status: number; Answer?: { type: number; data: string }[] };
    };

    const targetHostCandidate = cleanValue
      .replace(/^https?:\/\//i, '')
      .replace(/\/.*$/, '')
      .replace(/\.+$/, '')
      .trim();

    const isDirectIp = cleanType === 'A' || cleanType === 'AAAA';
    const isHostTargetType = ['CNAME', 'MX', 'NS', 'PTR', 'DNAME', 'SRV', 'HTTPS', 'SVCB'].includes(cleanType);
    const cleanedHostTarget = cleanType === 'SRV'
      ? (targetHostCandidate.split(/\s+/).pop() || targetHostCandidate)
      : targetHostCandidate;

    const [
      googleFqdnRes,
      cfFqdnRes,
      rootNsRes,
      targetARes,
      targetAAAARes,
    ] = await Promise.all([
      googleDoh(fqdn, cleanType).catch(() => ({ Status: 2, Answer: [] })),
      cloudflareDoh(fqdn, cleanType).catch(() => ({ Status: 2, Answer: [] })),
      googleDoh(cleanDomain, 'NS').catch(() => ({ Status: 2, Answer: [] })),
      isHostTargetType && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleanedHostTarget)
        ? googleDoh(cleanedHostTarget, 'A').catch(() => ({ Status: 2, Answer: [] }))
        : Promise.resolve(null),
      isHostTargetType && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleanedHostTarget)
        ? cloudflareDoh(cleanedHostTarget, 'AAAA').catch(() => ({ Status: 2, Answer: [] }))
        : Promise.resolve(null),
    ]);

    const combinedAnswers = [
      ...(googleFqdnRes.Answer || []),
      ...(cfFqdnRes.Answer || []),
    ].map((a) => String(a.data || '').replace(/^"+|"+$/g, '').replace(/\.$/, '').trim());
    const liveAnswers = Array.from(new Set(combinedAnswers.filter(Boolean)));

    const normalizedExpected = cleanValue.replace(/^"+|"+$/g, '').replace(/\.$/, '').toLowerCase();
    const livePropagated = liveAnswers.some(
      (ans) => ans.toLowerCase() === normalizedExpected || ans.toLowerCase().includes(normalizedExpected)
    );

    const liveDomainNameservers = Array.from(
      new Set(
        (rootNsRes.Answer || [])
          .filter((a) => a.type === 2)
          .map((a) => String(a.data).replace(/\.$/, '').toLowerCase())
      )
    );

    let targetIps: string[] = [];
    if (isDirectIp) {
      if (isPublicRoutableIp(cleanValue)) {
        targetIps = [cleanValue];
      }
    } else if (isHostTargetType) {
      targetIps = Array.from(
        new Set([
          ...(targetARes?.Answer || []).filter((a) => a.type === 1).map((a) => String(a.data)),
          ...(targetAAAARes?.Answer || []).filter((a) => a.type === 28).map((a) => String(a.data)),
        ])
      );
    }

    const primaryPublicIp = targetIps.find((ip) => isPublicRoutableIp(ip));
    const internetInfo = primaryPublicIp
      ? await lookupIpRealInternetInfo(primaryPublicIp)
      : { ptr: undefined, rdapNetwork: null, providerName: undefined };

    let resolvedProvider = internetInfo.providerName;
    if (!resolvedProvider && isHostTargetType) {
      resolvedProvider = detectPlatformFromText(cleanedHostTarget);
    }
    if (!resolvedProvider && (cleanType === 'TXT' || cleanType === 'SPF')) {
      resolvedProvider = detectTxtRecordProvider(cleanValue, cleanHost);
    }

    const targetReachable = isDirectIp
      ? Boolean(primaryPublicIp && (internetInfo.rdapNetwork || internetInfo.ptr))
      : cleanType === 'TXT' || cleanType === 'SPF'
        ? Boolean(resolvedProvider || cleanValue.length >= 4)
        : isHostTargetType
          ? targetIps.length > 0 || Boolean(targetARes && targetARes.Status === 0)
          : true;

    res.json({
      fqdn,
      type: cleanType,
      livePropagated,
      targetReachable,
      targetIps: targetIps.slice(0, 4),
      resolvedProvider,
      reversePtr: internetInfo.ptr,
      rdapNetwork: internetInfo.rdapNetwork,
      liveAnswers,
      liveDomainNameservers,
      resolversChecked: ['Google 8.8.8.8', 'Cloudflare 1.1.1.1', 'ARIN RDAP Registry'],
      checkedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(502).json({ error: err.message || 'Live record check failed.' });
  }
});

function cleanDomainInput(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.+$/, '')
    .trim();
}

function normalizeHostLabel(fqdnOrSub: string, rootDomain: string): string {
  const clean = String(fqdnOrSub || '').toLowerCase().replace(/\.+$/, '').trim();
  const root = cleanDomainInput(rootDomain);
  if (!clean || clean === '@' || clean === root) return '@';
  if (clean.endsWith(`.${root}`)) {
    return clean.slice(0, clean.length - root.length - 1) || '@';
  }
  return clean;
}

function cleanDnsAnswerData(type: string, data: string): { value: string; priority?: number } {
  let raw = String(data || '').trim();
  const t = type.toUpperCase();
  if (t === 'TXT' || t === 'SPF') {
    if (raw.startsWith('"') && raw.endsWith('"')) {
      raw = raw.slice(1, -1).replace(/"\s+"/g, '');
    }
    return { value: raw };
  }
  if (t === 'MX') {
    const m = raw.match(/^(\d+)\s+(.+)$/);
    if (m) {
      return {
        priority: parseInt(m[1], 10) || 10,
        value: m[2].replace(/\.+$/, '').trim(),
      };
    }
  }
  if (t === 'CNAME' || t === 'NS' || t === 'PTR' || t === 'DNAME') {
    return { value: raw.replace(/\.+$/, '').trim() };
  }
  return { value: raw };
}

async function queryDohSafe(qName: string, qType: string): Promise<{ Status: number; Answer?: { type: number; name?: string; TTL?: number; data: string }[] }> {
  const tryGoogle = async () => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3500);
    const resp = await fetch(
      `https://dns.google/resolve?name=${encodeURIComponent(qName)}&type=${encodeURIComponent(qType)}`,
      { signal: ctl.signal }
    );
    clearTimeout(timer);
    if (!resp.ok) throw new Error('Google DoH HTTP error');
    return (await resp.json()) as { Status: number; Answer?: { type: number; name?: string; TTL?: number; data: string }[] };
  };

  const tryCloudflare = async () => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3500);
    const resp = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(qName)}&type=${encodeURIComponent(qType)}`,
      {
        headers: { accept: 'application/dns-json' },
        signal: ctl.signal,
      }
    );
    clearTimeout(timer);
    if (!resp.ok) throw new Error('Cloudflare DoH HTTP error');
    return (await resp.json()) as { Status: number; Answer?: { type: number; name?: string; TTL?: number; data: string }[] };
  };

  try {
    const g = await tryGoogle();
    if (Array.isArray(g.Answer) && g.Answer.length > 0) return g;
    const cf = await tryCloudflare().catch(() => null);
    if (cf && Array.isArray(cf.Answer) && cf.Answer.length > 0) return cf;
    return g;
  } catch {
    return await tryCloudflare().catch(() => ({ Status: 2, Answer: [] }));
  }
}

const DOH_TYPE_CODE_MAP: Record<number, string> = {
  1: 'A',
  2: 'NS',
  5: 'CNAME',
  6: 'SOA',
  12: 'PTR',
  15: 'MX',
  16: 'TXT',
  28: 'AAAA',
  33: 'SRV',
  43: 'DS',
  48: 'DNSKEY',
  64: 'SVCB',
  65: 'HTTPS',
  99: 'SPF',
  257: 'CAA',
};

app.get('/api/dns/live-check', async (req, res) => {
  const domain = cleanDomainInput(req.query.domain);
  if (!domain) {
    return res.status(400).json({ error: 'Domain query parameter is required.' });
  }

  try {
    const [aData, aaaaData, nsData, cnameData, mxData, txtData, wwwCnameData, wwwAData, vercelTxtData] = await Promise.all([
      queryDohSafe(domain, 'A'),
      queryDohSafe(domain, 'AAAA'),
      queryDohSafe(domain, 'NS'),
      queryDohSafe(domain, 'CNAME'),
      queryDohSafe(domain, 'MX'),
      queryDohSafe(domain, 'TXT'),
      queryDohSafe(`www.${domain}`, 'CNAME'),
      queryDohSafe(`www.${domain}`, 'A'),
      queryDohSafe(`_vercel.${domain}`, 'TXT'),
    ]);

    const rawAnswers = [
      ...(aData.Answer || []),
      ...(aaaaData.Answer || []),
      ...(nsData.Answer || []),
      ...(cnameData.Answer || []),
      ...(mxData.Answer || []),
      ...(txtData.Answer || []),
      ...(wwwCnameData.Answer || []),
      ...(wwwAData.Answer || []),
      ...(vercelTxtData.Answer || []),
    ];

    const seen = new Set<string>();
    const records: { type: string; name: string; data: string; TTL: number }[] = [];
    for (const ans of rawAnswers) {
      const typeName = DOH_TYPE_CODE_MAP[ans.type] || String(ans.type);
      const ansName = String(ans.name || domain).replace(/\.$/, '').toLowerCase();
      const cleaned = cleanDnsAnswerData(typeName, String(ans.data || ''));
      const val = typeName === 'MX' && cleaned.priority !== undefined ? `${cleaned.priority} ${cleaned.value}` : cleaned.value;
      const key = `${typeName}|${ansName}|${val.toLowerCase()}`;
      if (!val || seen.has(key)) continue;
      seen.add(key);
      records.push({
        type: typeName,
        name: ansName,
        data: val,
        TTL: typeof ans.TTL === 'number' ? ans.TTL : 300,
      });
    }

    let nameservers = Array.from(
      new Set(
        (nsData.Answer || [])
          .filter((a) => a.type === 2)
          .map((a) => String(a.data).replace(/\.$/, '').toLowerCase())
      )
    );

    const hasLiveRecords = records.length > 0;
    if (nameservers.length === 0) {
      if (isDynv6Domain(domain) && (hasLiveRecords || nsData.Status === 0)) {
        nameservers = ['ns1.dynv6.com', 'ns2.dynv6.com'];
      } else if (isDesecDomain(domain) && (hasLiveRecords || nsData.Status === 0)) {
        nameservers = ['ns1.desec.io', 'ns2.desec.org'];
      } else {
        const labels = domain.split('.');
        if (labels.length >= 3) {
          const parentHost = labels.slice(1).join('.');
          if (!isIcannPublicSuffixHost(parentHost)) {
            const parentNsData = await queryDohSafe(parentHost, 'NS');
            nameservers = Array.from(
              new Set(
                (parentNsData.Answer || [])
                  .filter((a) => a.type === 2)
                  .map((a) => String(a.data).replace(/\.$/, '').toLowerCase())
              )
            );
          }
        }
      }
    }

    const detectedProvider =
      (nameservers.length > 0 ? detectDnsProvider(nameservers[0]) : '') ||
      (isDynv6Domain(domain) ? 'Dynv6 DNS' : isDesecDomain(domain) ? 'deSEC DNS' : '') ||
      undefined;

    res.json({
      domain,
      records,
      nameservers,
      detectedProvider,
      status: aData.Status ?? nsData.Status ?? 0,
      checkedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(502).json({ error: err.message || 'Live DNS check failed.' });
  }
});

app.post('/api/dns/auto-fetch', async (req, res) => {
  const { domain, cloudflareToken, zoneId, desecToken, dynv6Token } = req.body || {};
  const cleanDomain = cleanDomainInput(domain);

  if (!cleanDomain || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(cleanDomain)) {
    return res.status(400).json({ error: 'Enter a valid domain name (e.g. yourapp.tld).' });
  }

  try {
    const sourcesChecked: string[] = [];
    let primarySource: 'cloudflare_api' | 'dynv6_api' | 'desec_api' | 'public_dns' = 'public_dns';
    let cloudflareMeta: {
      zoneId: string;
      zoneName: string;
      status: string;
      nameservers: string[];
      accountLabel?: string;
    } | null = null;

    const merged: {
      id: string;
      type: string;
      host: string;
      value: string;
      ttl: number;
      priority?: number;
      proxied?: boolean;
      cloudflareRecordId?: string;
      source: string;
    }[] = [];
    const dedupeKeys = new Set<string>();

    const pushRecord = (rec: {
      id: string;
      type: string;
      host: string;
      value: string;
      ttl?: number;
      priority?: number;
      proxied?: boolean;
      cloudflareRecordId?: string;
      source: string;
    }) => {
      const t = String(rec.type || 'A').toUpperCase().trim();
      const h = normalizeHostLabel(rec.host || '@', cleanDomain);
      const v = String(rec.value || '').trim().replace(/\.$/, '');
      if (!v) return;
      const key = `${t}|${h.toLowerCase()}|${v.toLowerCase()}`;
      if (dedupeKeys.has(key)) return;
      dedupeKeys.add(key);
      merged.push({
        id: rec.id,
        type: t,
        host: h,
        value: v,
        ttl: typeof rec.ttl === 'number' && rec.ttl > 0 ? rec.ttl : 300,
        priority: rec.priority,
        proxied: rec.proxied,
        cloudflareRecordId: rec.cloudflareRecordId,
        source: rec.source,
      });
    };

    // 1. Optional Cloudflare API zone or Cloudflare shared subdomain fetch
    const cfToken = typeof cloudflareToken === 'string' ? cloudflareToken.trim() : '';
    if (cfToken.length >= 10) {
      try {
        sourcesChecked.push('Cloudflare API');
        let z: any = null;
        if (zoneId) {
          z = await cloudflareFetch(`/zones/${encodeURIComponent(String(zoneId))}`, cfToken);
        } else {
          const matched = await cloudflareFetch(`/zones?name=${encodeURIComponent(cleanDomain)}`, cfToken);
          z = Array.isArray(matched) ? matched[0] : null;
        }
        if (z?.id) {
          cloudflareMeta = {
            zoneId: z.id,
            zoneName: z.name,
            status: z.status || 'active',
            nameservers: z.name_servers || [],
            accountLabel: z.account?.name || 'Cloudflare Account',
          };
          const cfRecs = await cloudflareFetch(`/zones/${encodeURIComponent(z.id)}/dns_records?per_page=100`, cfToken);
          if (Array.isArray(cfRecs)) {
            primarySource = 'cloudflare_api';
            for (const r of cfRecs) {
              pushRecord({
                id: String(r.id),
                type: r.type,
                host: normalizeHostLabel(r.name, cleanDomain),
                value: r.content,
                ttl: r.ttl === 1 ? 300 : r.ttl,
                priority: r.priority,
                proxied: Boolean(r.proxied),
                cloudflareRecordId: String(r.id),
                source: 'Cloudflare Zone API',
              });
            }
          }
        }
      } catch {
        // Fallback smoothly to other DNS sources
      }
    }
    if (!cloudflareMeta) {
      const cfSub = await resolveCloudflareSubdomainTarget(cleanDomain, cfToken).catch(() => null);
      if (cfSub) {
        try {
          sourcesChecked.push('Cloudflare Subdomain API');
          const subRecs = await cloudflareFetch(
            `/zones/${encodeURIComponent(cfSub.zoneId)}/dns_records?name=${encodeURIComponent(cleanDomain)}&per_page=100`,
            cfSub.token
          );
          cloudflareMeta = cfSub.isServerShared
            ? null
            : {
                zoneId: cfSub.zoneId,
                zoneName: cfSub.rootDomain,
                status: 'active',
                nameservers: cfSub.nameservers,
                accountLabel: cfSub.accountLabel,
              };
          if (Array.isArray(subRecs)) {
            primarySource = 'cloudflare_api';
            for (const r of subRecs) {
              pushRecord({
                id: String(r.id),
                type: r.type,
                host: normalizeHostLabel(r.name, cleanDomain),
                value: r.content,
                ttl: r.ttl === 1 ? 300 : r.ttl,
                priority: r.priority,
                proxied: Boolean(r.proxied),
                cloudflareRecordId: cfSub.isServerShared ? undefined : String(r.id),
                source: 'Cloudflare Subdomain API',
              });
            }
          }
        } catch {
          // Continue to DoH
        }
      }
    }

    // 2. Dynv6 API v2 fetch (multi-token pool + personal token)
    let dynv6ZoneFound = false;
    const explicitDynv6 = typeof dynv6Token === 'string' ? dynv6Token.trim() : '';
    if (isDynv6Domain(cleanDomain) && (explicitDynv6 || getDynv6EnvTokens().length > 0)) {
      try {
        sourcesChecked.push('Dynv6 Live API');
        const lookup = await dynv6FindOrPickToken(cleanDomain, explicitDynv6);
        const zone = lookup.zone;
        const effDynv6Token = lookup.token;
        if (zone && effDynv6Token) {
          dynv6ZoneFound = true;
          primarySource = 'dynv6_api';
          if (zone.ipv4address) {
            pushRecord({
              id: `dynv6_a_${zone.id}`,
              type: 'A',
              host: '@',
              value: String(zone.ipv4address),
              ttl: 60,
              source: 'Dynv6 API',
            });
          }
          if (zone.ipv6prefix) {
            pushRecord({
              id: `dynv6_aaaa_${zone.id}`,
              type: 'AAAA',
              host: '@',
              value: String(zone.ipv6prefix),
              ttl: 60,
              source: 'Dynv6 API',
            });
          }
          const recs = await dynv6Fetch(`/zones/${zone.id}/records`, effDynv6Token).catch(() => []);
          if (Array.isArray(recs)) {
            for (const r of recs) {
              pushRecord({
                id: `dynv6_${r.id}`,
                type: r.type,
                host: r.name ? normalizeHostLabel(r.name, cleanDomain) : '@',
                value: r.data,
                ttl: 60,
                priority: typeof r.priority === 'number' ? r.priority : undefined,
                source: 'Dynv6 API',
              });
            }
          }
        }
      } catch {
        // Continue to DoH
      }
    }

    // 3. deSEC API v1 fetch (if .dedyn.io and token configured)
    let desecZoneFound = false;
    const effDesecToken = String(desecToken || getDesecEnvToken()).trim();
    if (isDesecDomain(cleanDomain) && effDesecToken) {
      try {
        sourcesChecked.push('deSEC Live API');
        const rrsets = await desecFetch(`/domains/${encodeURIComponent(cleanDomain)}/rrsets/`, effDesecToken);
        if (Array.isArray(rrsets)) {
          desecZoneFound = true;
          primarySource = 'desec_api';
          for (const rr of rrsets) {
            const rType = String(rr.type || '').toUpperCase();
            if (rType === 'SOA' || rType === 'DNSKEY' || rType === 'NSEC3PARAM') continue;
            const rHost = rr.subname ? String(rr.subname) : '@';
            const recValues = Array.isArray(rr.records) ? rr.records : [];
            for (let i = 0; i < recValues.length; i++) {
              const cleaned = cleanDnsAnswerData(rType, String(recValues[i]));
              pushRecord({
                id: `desec_${rType}_${rHost}_${i}`,
                type: rType,
                host: rHost,
                value: cleaned.value,
                ttl: typeof rr.ttl === 'number' ? rr.ttl : 3600,
                priority: cleaned.priority,
                source: 'deSEC API',
              });
            }
          }
        }
      } catch {
        // Continue to DoH
      }
    }

    // 4. Universal Global Public DNS discovery (works for ANY provider without an API token)
    sourcesChecked.push('Google 8.8.8.8 & Cloudflare 1.1.1.1');
    const [aRes, aaaaRes, cnameRes, nsRes, mxRes, txtRes, wwwCnameRes, wwwARes, vercelTxtRes, dmarcTxtRes] =
      await Promise.all([
        queryDohSafe(cleanDomain, 'A'),
        queryDohSafe(cleanDomain, 'AAAA'),
        queryDohSafe(cleanDomain, 'CNAME'),
        queryDohSafe(cleanDomain, 'NS'),
        queryDohSafe(cleanDomain, 'MX'),
        queryDohSafe(cleanDomain, 'TXT'),
        queryDohSafe(`www.${cleanDomain}`, 'CNAME'),
        queryDohSafe(`www.${cleanDomain}`, 'A'),
        queryDohSafe(`_vercel.${cleanDomain}`, 'TXT'),
        queryDohSafe(`_dmarc.${cleanDomain}`, 'TXT'),
      ]);

    const dohQueries: { hostLabel: string; expectedType: string; res: any }[] = [
      { hostLabel: '@', expectedType: 'A', res: aRes },
      { hostLabel: '@', expectedType: 'AAAA', res: aaaaRes },
      { hostLabel: '@', expectedType: 'CNAME', res: cnameRes },
      { hostLabel: '@', expectedType: 'MX', res: mxRes },
      { hostLabel: '@', expectedType: 'TXT', res: txtRes },
      { hostLabel: 'www', expectedType: 'CNAME', res: wwwCnameRes },
      { hostLabel: 'www', expectedType: 'A', res: wwwARes },
      { hostLabel: '_vercel', expectedType: 'TXT', res: vercelTxtRes },
      { hostLabel: '_dmarc', expectedType: 'TXT', res: dmarcTxtRes },
    ];

    for (const q of dohQueries) {
      const answers = Array.isArray(q.res?.Answer) ? q.res.Answer : [];
      for (let i = 0; i < answers.length; i++) {
        const ans = answers[i];
        const actualType = DOH_TYPE_CODE_MAP[ans.type] || q.expectedType;
        // Skip chained A records returned from a CNAME lookup if they belong to the target host rather than apex/www
        if (q.hostLabel === 'www' && q.expectedType === 'CNAME' && actualType !== 'CNAME') continue;
        const cleaned = cleanDnsAnswerData(actualType, String(ans.data || ''));
        pushRecord({
          id: `doh_${actualType}_${q.hostLabel}_${i}`,
          type: actualType,
          host: q.hostLabel,
          value: cleaned.value,
          ttl: typeof ans.TTL === 'number' ? ans.TTL : 300,
          priority: cleaned.priority,
          source: 'Public Global DNS',
        });
      }
    }

    let nameservers = Array.from(
      new Set(
        [
          ...(cloudflareMeta?.nameservers || []),
          ...(nsRes.Answer || []).filter((a) => a.type === 2).map((a) => String(a.data)),
        ]
          .map((n) => n.replace(/\.$/, '').toLowerCase())
          .filter(Boolean)
      )
    );

    if (nameservers.length === 0) {
      if (isDynv6Domain(cleanDomain) && (dynv6ZoneFound || merged.length > 0 || nsRes.Status === 0)) {
        nameservers = ['ns1.dynv6.com', 'ns2.dynv6.com'];
      } else if (isDesecDomain(cleanDomain) && (desecZoneFound || merged.length > 0 || nsRes.Status === 0)) {
        nameservers = ['ns1.desec.io', 'ns2.desec.org'];
      }
    }

    let parentNameservers: string[] = [];
    if (nameservers.length === 0) {
      const labels = cleanDomain.split('.');
      if (labels.length >= 3) {
        const parentHost = labels.slice(1).join('.');
        if (!isIcannPublicSuffixHost(parentHost)) {
          const parentNs = await queryDohSafe(parentHost, 'NS');
          parentNameservers = Array.from(
            new Set(
              (parentNs.Answer || [])
                .filter((a) => a.type === 2)
                .map((a) => String(a.data).replace(/\.$/, '').toLowerCase())
                .filter(Boolean)
            )
          );
        }
      }
    }

    // Detect provider intelligently from Cloudflare metadata, Nameservers, CNAME targets, or ARIN RDAP IP
    let detectedProvider = '';
    if (cloudflareMeta) {
      detectedProvider = `Cloudflare (${cloudflareMeta.accountLabel || 'Cloudflare DNS'})`;
    } else if (nameservers.length > 0) {
      detectedProvider = detectDnsProvider(nameservers[0]);
    } else {
      const cnameRec = merged.find((r) => r.type === 'CNAME');
      if (cnameRec) {
        detectedProvider = detectPlatformFromText(cnameRec.value) || '';
      }
      if (!detectedProvider) {
        const aRec = merged.find((r) => r.type === 'A' && isPublicRoutableIp(r.value));
        if (aRec) {
          const info = await lookupIpRealInternetInfo(aRec.value).catch(() => null);
          if (info?.providerName) detectedProvider = info.providerName;
        }
      }
      if (!detectedProvider && parentNameservers.length > 0) {
        detectedProvider = detectDnsProvider(parentNameservers[0]);
      }
      if (!detectedProvider && isDynv6Domain(cleanDomain)) detectedProvider = 'Dynv6 DNS';
      if (!detectedProvider && isDesecDomain(cleanDomain)) detectedProvider = 'deSEC DNS';
      if (!detectedProvider && merged.some((r) => r.type === 'TXT')) {
        const txt = merged.find((r) => r.type === 'TXT');
        if (txt) detectedProvider = detectTxtRecordProvider(txt.value, txt.host) || '';
      }
    }

    res.json({
      domain: cleanDomain,
      found: merged.length > 0 || nameservers.length > 0 || dynv6ZoneFound || desecZoneFound,
      source: primarySource,
      sourcesChecked,
      detectedProvider: detectedProvider || 'External DNS Provider',
      nameservers,
      parentNameservers,
      cloudflare: cloudflareMeta,
      records: merged,
      checkedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(502).json({ error: err.message || 'Could not auto-fetch DNS records for this domain.' });
  }
});

function isIcannPublicSuffixHost(host: string): boolean {
  const clean = host.toLowerCase().replace(/^\.+|\.+$/g, '');
  if (!clean) return false;
  if (cachedCatalog?.icannTlds?.includes(`.${clean}`)) return true;
  return new Set([
    'com.ng', 'org.ng', 'net.ng', 'edu.ng', 'gov.ng', 'name.ng', 'sch.ng',
    'co.uk', 'org.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'net.uk',
    'com.au', 'net.au', 'org.au', 'id.au',
    'co.za', 'org.za', 'net.za',
    'co.in', 'net.in', 'org.in', 'firm.in', 'gen.in', 'ind.in',
    'co.jp', 'ne.jp', 'or.jp', 'ac.jp',
    'com.br', 'net.br', 'org.br', 'com.mx', 'com.tr', 'com.gh', 'co.ke', 'co.tz', 'co.ug',
    'com.cn', 'net.cn', 'org.cn', 'com.hk', 'com.tw', 'com.sg', 'com.my', 'co.id', 'co.kr',
    'co.nz', 'org.nz', 'net.nz', 'com.ar', 'com.co', 'com.pe', 'com.ve', 'com.eg',
  ]).has(clean);
}

function detectDnsProvider(ns: string): string {
  const host = ns.toLowerCase();
  if (host.endsWith('.ns.cloudflare.com') || host.includes('cloudflare')) return 'Cloudflare DNS';
  if (host.includes('vercel-dns.com')) return 'Vercel DNS';
  if (host.includes('nsone.net') || host.includes('netlify.com')) return 'Netlify / NS1 DNS';
  if (host.includes('digitalocean.com')) return 'DigitalOcean DNS';
  if (host.includes('awsdns-')) return 'Amazon Route 53';
  if (host.includes('googledomains.com') || host.includes('.ns.google.') || host.includes('google.com')) return 'Google Cloud DNS';
  if (host.includes('registrar-servers.com') || host.includes('namecheap')) return 'Namecheap DNS';
  if (host.includes('domaincontrol.com') || host.includes('godaddy')) return 'GoDaddy DNS';
  if (host.includes('dns-parking.com') || host.includes('hostinger')) return 'Hostinger DNS';
  if (host.includes('hetzner.')) return 'Hetzner DNS';
  if (host.includes('linode.com') || host.includes('akam.net')) return 'Akamai / Linode DNS';
  if (host.includes('bunny.net')) return 'Bunny DNS';
  if (host.includes('dynv6.')) return 'Dynv6 DNS';
  if (host.includes('desec.')) return 'deSEC DNS';
  if (host.includes('afraid.org')) return 'FreeDNS';
  if (host.includes('duckdns.org')) return 'DuckDNS';
  if (host.includes('openhost.world')) return 'OpenHost Managed DNS';
  const parts = host.split('.');
  if (parts.length >= 2) {
    return `Custom DNS (${parts.slice(-2).join('.')})`;
  }
  return 'Custom DNS Provider';
}

app.post('/api/dns/verify-nameservers', async (req, res) => {
  const { domain, nameservers, mode, apiToken, providerName } = req.body || {};
  const cleanDomain = cleanDomainInput(domain);
  if (!cleanDomain) {
    return res.status(400).json({ error: 'Domain name is required.' });
  }

  const cleanedNs: string[] = Array.isArray(nameservers)
    ? nameservers
        .map((ns: unknown) => String(ns || '').trim().toLowerCase().replace(/\.+$/, ''))
        .filter((ns: string) => ns.length > 0)
        .slice(0, 5)
    : [];

  if (mode === 'custom' && cleanedNs.length < 1) {
    return res.status(400).json({ error: 'Enter at least one valid nameserver hostname assigned by your DNS or hosting provider.' });
  }

  const hostPattern = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
  for (const ns of cleanedNs) {
    if (!hostPattern.test(ns) || ns.length > 253) {
      return res.status(400).json({ error: `Invalid nameserver hostname: "${ns}"` });
    }
  }

  try {
    const queryNsIps = async (ns: string): Promise<{ reachable: boolean; ips: string[] }> => {
      const fetchWithTimeout = (url: string, init?: RequestInit) => {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 3500);
        return fetch(url, { ...(init || {}), signal: ctl.signal })
          .then((r) => r.json())
          .finally(() => clearTimeout(t));
      };
      const queries = await Promise.allSettled([
        fetchWithTimeout(`https://dns.google/resolve?name=${encodeURIComponent(ns)}&type=A`),
        fetchWithTimeout(`https://dns.google/resolve?name=${encodeURIComponent(ns)}&type=AAAA`),
        fetchWithTimeout(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(ns)}&type=A`, {
          headers: { accept: 'application/dns-json' },
        }),
      ]);
      const ips: string[] = [];
      let statusZeroWithAnswer = false;
      for (const q of queries) {
        if (q.status === 'fulfilled' && q.value) {
          const data = q.value as { Status?: number; Answer?: { data?: string }[] };
          const ansIps = (data.Answer || []).map((a) => String(a.data || '').trim()).filter(Boolean);
          for (const ip of ansIps) {
            if (!ips.includes(ip)) ips.push(ip);
          }
          if (data.Status === 0 && ansIps.length > 0) {
            statusZeroWithAnswer = true;
          }
        }
      }
      return {
        reachable: statusZeroWithAnswer || ips.length > 0,
        ips: ips.slice(0, 3),
      };
    };

    const nsChecks = await Promise.all(
      cleanedNs.map(async (ns) => {
        const provider = detectDnsProvider(ns);
        try {
          const resLookup = await queryNsIps(ns);
          return {
            nameserver: ns,
            reachable: resLookup.reachable,
            ips: resLookup.ips,
            isCloudflare: ns.endsWith('.ns.cloudflare.com'),
            provider,
          };
        } catch {
          return {
            nameserver: ns,
            reachable: false,
            ips: [],
            isCloudflare: ns.endsWith('.ns.cloudflare.com'),
            provider,
          };
        }
      })
    );

    const unreachable = nsChecks.find((c) => !c.reachable);
    if (unreachable && mode === 'custom') {
      return res.status(400).json({
        error: `Nameserver "${unreachable.nameserver}" did not resolve on global DNS. Check the spelling and try again.`,
        nsChecks,
      });
    }

    const detectedProvider =
      (typeof providerName === 'string' && providerName.trim()) ||
      nsChecks[0]?.provider ||
      'OpenHost Managed DNS';

    let liveDomainNs: string[] = [];
    try {
      const nsCtl = new AbortController();
      const nsTimer = setTimeout(() => nsCtl.abort(), 3500);
      const domRes = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(cleanDomain)}&type=NS`, {
        signal: nsCtl.signal,
      });
      clearTimeout(nsTimer);
      const domData = (await domRes.json()) as { Answer?: { type: number; data: string }[] };
      liveDomainNs = (domData.Answer || [])
        .filter((a) => a.type === 2)
        .map((a) => a.data.replace(/\.$/, '').toLowerCase());
    } catch {
      // keep empty
    }

    let cloudflareZone: any = null;
    if (apiToken && typeof apiToken === 'string' && apiToken.trim().length >= 10) {
      try {
        const matched = await cloudflareFetch(`/zones?name=${encodeURIComponent(cleanDomain)}`, apiToken);
        if (matched && matched.length > 0) {
          const z = matched[0];
          cloudflareZone = {
            zoneId: z.id,
            zoneName: z.name,
            status: z.status,
            nameservers: z.name_servers || [],
            accountLabel: z.account?.name || detectedProvider,
          };
        }
      } catch {
        // Token optional
      }
    }

    const usesCloudflareNs = nsChecks.some((c) => c.isCloudflare);
    const liveMatched = cleanedNs.length > 0 && cleanedNs.some((ns) => liveDomainNs.includes(ns));

    res.json({
      verified: true,
      domain: cleanDomain,
      mode: mode === 'default' ? 'default' : 'custom',
      nameservers: cleanedNs,
      nsChecks,
      detectedProvider,
      liveDomainNs,
      liveMatched,
      usesCloudflareNs,
      cloudflareZone,
      checkedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(502).json({ error: err.message || 'Nameserver verification failed.' });
  }
});

async function vercelFetch(endpoint: string, token: string, options: RequestInit = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5500);
  let resp: Response;
  try {
    resp = await fetch(`https://api.vercel.com${endpoint}`, {
      ...options,
      signal: ctl.signal,
      headers: {
        Authorization: `Bearer ${token.trim()}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
  const text = await resp.text();
  let data: any = null;
  if (text.trim()) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!resp.ok) {
    const msg = data?.error?.message || data?.message || `Vercel API error (${resp.status})`;
    const err: any = new Error(String(msg));
    err.status = resp.status;
    err.code = data?.error?.code;
    throw err;
  }
  return data;
}

app.post('/api/vercel/projects', async (req, res) => {
  const token = String(req.body?.vercelToken || '').trim();
  if (!token || token.length < 10) {
    return res.status(400).json({
      error:
        'Paste your own Vercel API Token (vercel.com/account/tokens) so you only load and connect projects in your personal Vercel account.',
    });
  }
  try {
    const data = await vercelFetch('/v9/projects?limit=30', token);
    const projects = Array.isArray(data?.projects)
      ? data.projects.map((p: any) => ({
          id: p.id,
          name: p.name,
          framework: p.framework || undefined,
          targets: p.targets ? Object.keys(p.targets) : [],
        }))
      : [];
    res.json({ verified: true, projects });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not verify Vercel API token.' });
  }
});

app.post('/api/vercel/connect-domain', async (req, res) => {
  const {
    domain,
    projectId,
    vercelToken,
    desecToken,
    dynv6Token,
    cloudflareToken,
    cloudflareZoneId,
  } = req.body || {};

  const cleanDomain = cleanDomainInput(domain);
  const vToken = String(vercelToken || '').trim();

  if (!cleanDomain) {
    return res.status(400).json({ error: 'Valid domain name is required.' });
  }
  if (!projectId || !vToken) {
    return res.status(400).json({
      error:
        'Your personal Vercel API Token and Project selection are required. Every user connects their own Vercel account.',
    });
  }

  try {
    let domainData: any;
    try {
      domainData = await vercelFetch(
        `/v10/projects/${encodeURIComponent(String(projectId))}/domains`,
        vToken,
        {
          method: 'POST',
          body: JSON.stringify({ name: cleanDomain }),
        }
      );
    } catch (addErr: any) {
      if (addErr?.status === 409 || String(addErr?.message || '').toLowerCase().includes('already')) {
        domainData = await vercelFetch(
          `/v9/projects/${encodeURIComponent(String(projectId))}/domains/${encodeURIComponent(cleanDomain)}`,
          vToken
        );
      } else {
        throw addErr;
      }
    }

    const verification: { type: string; domain: string; value: string }[] = Array.isArray(
      domainData?.verification
    )
      ? domainData.verification
      : [];

    const recordsToApply: { type: string; host: string; value: string }[] = [
      { type: 'A', host: '@', value: '216.198.79.1' },
      { type: 'CNAME', host: 'www', value: 'cname.vercel-dns.com' },
    ];

    for (const v of verification) {
      if (v.type && v.domain && v.value) {
        const vDomainLow = String(v.domain).toLowerCase().replace(/\.$/, '');
        const hostLabel =
          vDomainLow === cleanDomain
            ? '@'
            : vDomainLow.endsWith(`.${cleanDomain}`)
              ? vDomainLow.slice(0, vDomainLow.length - cleanDomain.length - 1)
              : vDomainLow;
        recordsToApply.push({
          type: String(v.type).toUpperCase(),
          host: hostLabel || '@',
          value: String(v.value),
        });
      }
    }

    let dnsSynced = false;
    const explicitDynv6 = typeof dynv6Token === 'string' ? dynv6Token.trim() : '';
    const effDesec = String(desecToken || getDesecEnvToken()).trim();
    const effDuckdns = String((req.body as any)?.duckdnsToken || getDuckdnsEnvToken()).trim();

    if (isDynv6Domain(cleanDomain) && (explicitDynv6 || getDynv6EnvTokens().length > 0)) {
      const lookup = await dynv6FindOrPickToken(cleanDomain, explicitDynv6);
      const effDynv6 = lookup.token;
      let zone = lookup.zone;
      if (!zone && effDynv6) {
        zone = await dynv6Fetch('/zones', effDynv6, {
          method: 'POST',
          body: JSON.stringify({ name: cleanDomain }),
        }).catch(() => null);
      }
      if (zone && effDynv6) {
        await dynv6Fetch(`/zones/${zone.id}`, effDynv6, {
          method: 'PATCH',
          body: JSON.stringify({ ipv4address: '216.198.79.1' }),
        });
        const existingRecs = await dynv6Fetch(`/zones/${zone.id}/records`, effDynv6).catch(() => []);
        for (const rec of recordsToApply) {
          if (rec.host === '@' && rec.type === 'A') continue;
          const sub = rec.host === '@' ? '' : rec.host;
          const already = Array.isArray(existingRecs)
            ? existingRecs.find(
                (r: any) =>
                  String(r.type || '').toUpperCase() === rec.type &&
                  String(r.name || '').toLowerCase() === sub &&
                  String(r.data || '').trim().toLowerCase() === rec.value.toLowerCase()
              )
            : null;
          if (!already) {
            await dynv6Fetch(`/zones/${zone.id}/records`, effDynv6, {
              method: 'POST',
              body: JSON.stringify({ name: sub, type: rec.type, data: rec.value }),
            }).catch(() => {});
          }
        }
        dnsSynced = true;
      }
    } else if (isDuckdnsDomain(cleanDomain) && effDuckdns) {
      const label = cleanDomain.replace(/\.duckdns\.org$/, '');
      await duckdnsUpdateRequest({ label, token: effDuckdns, ip: '216.198.79.1' }).catch(() => {});
      const txtRec = recordsToApply.find((r) => r.type === 'TXT');
      if (txtRec) {
        await duckdnsUpdateRequest({ label, token: effDuckdns, txt: txtRec.value }).catch(() => {});
      }
      dnsSynced = true;
    } else if (isDesecDomain(cleanDomain) && effDesec) {
      const existingDom = await desecFetch(`/domains/${encodeURIComponent(cleanDomain)}/`, effDesec).catch(
        () => null
      );
      if (!existingDom) {
        await desecFetch('/domains/', effDesec, {
          method: 'POST',
          body: JSON.stringify({ name: cleanDomain }),
        });
      }
      const rrPayload = recordsToApply.map((rec) => ({
        subname: rec.host === '@' ? '' : rec.host,
        type: rec.type,
        ttl: 3600,
        records: [formatDesecRecordValue(rec.type, rec.value)],
      }));
      await desecFetch(`/domains/${encodeURIComponent(cleanDomain)}/rrsets/`, effDesec, {
        method: 'PUT',
        body: JSON.stringify(rrPayload),
      });
      dnsSynced = true;
    } else if (cloudflareToken && cloudflareZoneId) {
      for (const rec of recordsToApply) {
        await cloudflareFetch(`/zones/${encodeURIComponent(String(cloudflareZoneId))}/dns_records`, String(cloudflareToken), {
          method: 'POST',
          body: JSON.stringify({
            type: rec.type,
            name: rec.host === '@' ? cleanDomain : `${rec.host}.${cleanDomain}`,
            content: rec.value,
            ttl: 1,
            proxied: false,
          }),
        }).catch(() => {});
      }
      dnsSynced = true;
    } else {
      const cfSubTarget = await resolveCloudflareSubdomainTarget(cleanDomain, String(cloudflareToken || '')).catch(
        () => null
      );
      if (cfSubTarget) {
        for (const rec of recordsToApply) {
          await cloudflareFetch(
            `/zones/${encodeURIComponent(cfSubTarget.zoneId)}/dns_records`,
            cfSubTarget.token,
            {
              method: 'POST',
              body: JSON.stringify({
                type: rec.type,
                name: rec.host === '@' ? cleanDomain : `${rec.host}.${cleanDomain}`,
                content: rec.value,
                ttl: 1,
                proxied: false,
              }),
            }
          ).catch(() => {});
        }
        dnsSynced = true;
      }
    }

    let verified = Boolean(domainData?.verified);
    if (!verified) {
      const verifyResp = await vercelFetch(
        `/v9/projects/${encodeURIComponent(String(projectId))}/domains/${encodeURIComponent(cleanDomain)}/verify`,
        vToken,
        { method: 'POST' }
      ).catch(() => null);
      if (verifyResp && typeof verifyResp.verified === 'boolean') {
        verified = verifyResp.verified;
      }
    }

    res.json({
      success: true,
      domain: cleanDomain,
      verified,
      verification,
      dnsSynced,
      dnsRecordsApplied: recordsToApply,
      projectId,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not link domain to Vercel project.' });
  }
});

type SiteStyleType = 'startup' | 'business' | 'portfolio' | 'coming_soon';

function escapeHtmlSafe(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildResponsiveFallbackHtml(params: {
  domain: string;
  title: string;
  description: string;
  ownerName: string;
  style: SiteStyleType;
}): string {
  const safeTitle = escapeHtmlSafe(params.title);
  const safeDomain = escapeHtmlSafe(params.domain);
  const safeDesc = escapeHtmlSafe(params.description);
  const safeOwner = escapeHtmlSafe(params.ownerName || 'Creator');

  const accentBadge =
    params.style === 'portfolio'
      ? 'Creator Showcase'
      : params.style === 'coming_soon'
        ? 'Launching Soon'
        : params.style === 'business'
          ? 'Official Portal'
          : 'Cloud Platform';

  const heroCta =
    params.style === 'coming_soon'
      ? 'Get Early Access'
      : params.style === 'portfolio'
        ? 'Explore Work'
        : 'Get Started';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — ${safeDomain}</title>
  <meta name="description" content="${safeDesc}" />
  <meta property="og:title" content="${safeTitle}" />
  <meta property="og:description" content="${safeDesc}" />
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 min-h-screen flex flex-col font-sans antialiased">
  <header class="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur sticky top-0 z-10">
    <div class="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
      <div class="flex items-center gap-2.5">
        <span class="w-8 h-8 rounded-lg bg-blue-600 text-white font-bold text-sm flex items-center justify-center">${safeTitle.slice(0, 1).toUpperCase() || 'O'}</span>
        <span class="font-bold tracking-tight text-white">${safeTitle}</span>
      </div>
      <span class="text-xs font-mono text-emerald-400">${safeDomain}</span>
    </div>
  </header>

  <main class="flex-1 max-w-5xl mx-auto w-full px-6 py-16 space-y-16">
    <section class="max-w-3xl space-y-6">
      <span class="inline-block px-3 py-1 rounded-md bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs font-semibold uppercase tracking-wider">${accentBadge}</span>
      <h1 class="text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight">${safeTitle}</h1>
      <p class="text-base sm:text-lg text-slate-300 leading-relaxed">${safeDesc}</p>
      <div class="flex flex-wrap items-center gap-3 pt-2">
        <a href="#features" class="px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-xl transition-colors">${heroCta}</a>
        <a href="#contact" class="px-6 py-3 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-sm font-semibold rounded-xl transition-colors">Contact ${safeOwner}</a>
      </div>
    </section>

    <section id="features" class="grid grid-cols-1 md:grid-cols-3 gap-5">
      <div class="p-6 bg-slate-900/90 border border-slate-800 rounded-2xl space-y-2">
        <div class="text-xs font-semibold text-blue-400 uppercase tracking-wider">Global DNS</div>
        <h2 class="text-lg font-bold text-white">Verified Domain Routing</h2>
        <p class="text-sm text-slate-400">Configured on ${safeDomain} with clean edge propagation and full HTTPS readiness.</p>
      </div>
      <div class="p-6 bg-slate-900/90 border border-slate-800 rounded-2xl space-y-2">
        <div class="text-xs font-semibold text-emerald-400 uppercase tracking-wider">Responsive</div>
        <h2 class="text-lg font-bold text-white">Mobile &amp; Desktop Fast</h2>
        <p class="text-sm text-slate-400">Lightweight single-document architecture designed to load quickly anywhere in the world.</p>
      </div>
      <div class="p-6 bg-slate-900/90 border border-slate-800 rounded-2xl space-y-2">
        <div class="text-xs font-semibold text-indigo-400 uppercase tracking-wider">Custom Domain</div>
        <h2 class="text-lg font-bold text-white">Always Connected</h2>
        <p class="text-sm text-slate-400">Managed continuously through OpenHost DNS and persistent cloud hosting.</p>
      </div>
    </section>

    <section id="contact" class="p-8 bg-slate-900 border border-slate-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div>
        <h2 class="text-xl font-bold text-white">Built for ${safeDomain}</h2>
        <p class="text-sm text-slate-400 mt-1">Published and maintained by ${safeOwner}.</p>
      </div>
      <a href="/" class="px-5 py-2.5 bg-white text-slate-950 font-semibold text-xs rounded-xl hover:bg-slate-200 transition-colors self-start sm:self-auto">Manage in Client Area</a>
    </section>
  </main>

  <footer class="border-t border-slate-800/80 py-6 text-center text-xs text-slate-500">
    &copy; ${new Date().getFullYear()} ${safeTitle} · ${safeDomain}
  </footer>
</body>
</html>`;
}

async function generateSiteHtmlWithFailover(params: {
  domain: string;
  businessName: string;
  description: string;
  ownerName: string;
  style: SiteStyleType;
}): Promise<{ htmlContent: string; engine: string }> {
  const aiClient = getGeminiClient();
  if (!aiClient) {
    return {
      htmlContent: buildResponsiveFallbackHtml({
        domain: params.domain,
        title: params.businessName,
        description: params.description,
        ownerName: params.ownerName,
        style: params.style,
      }),
      engine: 'instant-template',
    };
  }

  const prompt = `Create a fast, clean, modern, mobile-ready, SEO-optimised single-file HTML5 website using Tailwind CSS CDN (<script src="https://cdn.tailwindcss.com"></script>) for the live domain "${params.domain}".
Style Focus: ${params.style}
Business / App Name: ${params.businessName}
Owner / Brand Lead: ${params.ownerName}
Description: ${params.description}
Requirements: Include crisp navigation with domain badge, compelling hero section, 3 concrete feature cards tailored to this exact project, an informative section, a contact/CTA block, and a clean footer. Return ONLY valid raw HTML starting with <!DOCTYPE html> and ending with </html>.`;

  const totalDeadline = Date.now() + 8800;
  const attempts: Array<{ model: string; useLowThinking: boolean }> = [
    { model: 'gemini-4-hydrogen', useLowThinking: true },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false },
  ];

  for (const attempt of attempts) {
    const remainingMs = totalDeadline - Date.now();
    if (remainingMs < 900) break;
    const stepTimeoutMs = Math.min(4800, remainingMs);

    try {
      const reqPromise = aiClient.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config: {
          systemInstruction:
            'Output ONLY clean, complete, valid single-file HTML5 starting with <!DOCTYPE html>. Never include markdown fences or explanations.',
          ...(attempt.useLowThinking
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });

      const aiRes = await Promise.race([
        reqPromise,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`${attempt.model} timeout`)), stepTimeoutMs)
        ),
      ]);

      const rawText = String(aiRes?.text || '')
        .replace(/^```html\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      if (rawText.startsWith('<!DOCTYPE html') || rawText.startsWith('<html')) {
        return { htmlContent: rawText, engine: attempt.model };
      }
    } catch {
      // Automatically switch to backup Gemini model or instant built-in template
    }
  }

  return {
    htmlContent: buildResponsiveFallbackHtml({
      domain: params.domain,
      title: params.businessName,
      description: params.description,
      ownerName: params.ownerName,
      style: params.style,
    }),
    engine: 'instant-template',
  };
}

app.post('/api/sites/build', async (req, res) => {
  const { domain, businessName, description, ownerName, style, customHtml } = req.body || {};
  if (!domain || typeof domain !== 'string') {
    return res.status(400).json({ error: 'Domain name is required to build a website.' });
  }

  const cleanDomain = domain.toLowerCase().trim();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(cleanDomain)) {
    return res.status(400).json({ error: 'Invalid domain format.' });
  }

  const cleanTitle = String(businessName || cleanDomain).trim().slice(0, 120);
  const cleanDescription = String(
    description || 'Live open-world website hosted free with SSL and global edge readiness.'
  )
    .trim()
    .slice(0, 500);
  const cleanOwner = String(ownerName || 'Creator').trim().slice(0, 100);
  const cleanStyle: SiteStyleType = ['startup', 'business', 'portfolio', 'coming_soon'].includes(
    String(style || '')
  )
    ? (style as SiteStyleType)
    : 'startup';

  let htmlContent = '';
  let generationEngine = 'custom-html';

  if (typeof customHtml === 'string' && customHtml.trim().length >= 20) {
    const trimmed = customHtml.trim();
    htmlContent =
      trimmed.toLowerCase().startsWith('<!doctype') || trimmed.toLowerCase().startsWith('<html')
        ? trimmed
        : `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${escapeHtmlSafe(cleanTitle)}</title></head><body>${trimmed}</body></html>`;
  } else {
    const generated = await generateSiteHtmlWithFailover({
      domain: cleanDomain,
      businessName: cleanTitle,
      description: cleanDescription,
      ownerName: cleanOwner,
      style: cleanStyle,
    });
    htmlContent = generated.htmlContent;
    generationEngine = generated.engine;
  }

  publishedSites[cleanDomain] = {
    domain: cleanDomain,
    title: cleanTitle,
    htmlContent,
    updatedAt: new Date().toISOString(),
    visits: publishedSites[cleanDomain]?.visits || 0,
  };
  savePublishedSites(publishedSites);

  res.json({
    success: true,
    siteUrl: `/site/${cleanDomain}`,
    domain: cleanDomain,
    title: cleanTitle,
    description: cleanDescription,
    htmlContent,
    engine: generationEngine,
  });
});

function getSupabasePublicConfig() {
  const rawUrl = (
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .trim();
  let supabaseUrl = '';
  if (rawUrl) {
    const withProto = /^https?:\/\//i.test(rawUrl)
      ? rawUrl
      : rawUrl.includes('.')
        ? `https://${rawUrl}`
        : `https://${rawUrl}.supabase.co`;
    try {
      supabaseUrl = new URL(withProto).origin;
    } catch {
      supabaseUrl = withProto.replace(/\/+$/, '');
    }
  }
  const supabaseAnonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    ''
  )
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/\s+/g, '')
    .trim();
  return { supabaseUrl, supabaseAnonKey };
}

async function fetchPublishedSitePermanent(domainName: string): Promise<PublishedSite | null> {
  const { supabaseUrl, supabaseAnonKey } = getSupabasePublicConfig();
  if (supabaseUrl && supabaseAnonKey) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const resp = await fetch(
        `${supabaseUrl}/rest/v1/published_sites?domain=eq.${encodeURIComponent(domainName)}&select=domain,title,html_content,visits,updated_at&limit=1`,
        {
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${supabaseAnonKey}`,
            Accept: 'application/json',
          },
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      if (resp.ok) {
        const rows = (await resp.json()) as any[];
        if (Array.isArray(rows) && rows[0]?.html_content) {
          const site: PublishedSite = {
            domain: String(rows[0].domain || domainName).toLowerCase(),
            title: String(rows[0].title || domainName),
            htmlContent: String(rows[0].html_content),
            updatedAt: String(rows[0].updated_at || new Date().toISOString()),
            visits: typeof rows[0].visits === 'number' ? rows[0].visits : 0,
          };
          publishedSites[domainName] = site;
          return site;
        }
      }
    } catch {
      // Fall back to in-memory/tmp cache below if Supabase times out or is temporarily unreachable
    }
  }

  return publishedSites[domainName] || null;
}

app.get('/api/public-config', (_req, res) => {
  res.json(getSupabasePublicConfig());
});

const handleServeSite = async (req: express.Request, res: express.Response) => {
  const domainName = String(req.params.domain || '')
    .toLowerCase()
    .trim()
    .split('/')[0]
    .replace(/\.+$/, '');
  const site =
    (await fetchPublishedSitePermanent(domainName)) ||
    (domainName.startsWith('www.') ? await fetchPublishedSitePermanent(domainName.slice(4)) : null);
  if (!site) {
    return res
      .status(404)
      .send(
        `<!DOCTYPE html><html><body style="background:#0f172a;color:#f8fafc;font-family:sans-serif;text-align:center;padding:60px;"><h1>Site Not Built Yet</h1><p>Click "Build my website — it's free" or "Site" in your Client Area for ${domainName}.</p><a href="/" style="color:#3b82f6;">Back to Client Area</a></body></html>`
      );
  }
  site.visits += 1;
  savePublishedSites(publishedSites);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(site.htmlContent);
};

// Custom domain routing: when a custom domain points directly at this server via Host header, serve its built site
app.get('/', async (req, res, next) => {
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  const hostHeader = rawHost.split(',')[0].split(':')[0].toLowerCase().trim();
  const isCustomHost =
    Boolean(hostHeader) &&
    hostHeader !== 'localhost' &&
    hostHeader !== '127.0.0.1' &&
    !hostHeader.endsWith('.vercel.app') &&
    !hostHeader.endsWith('.run.app');

  if (isCustomHost) {
    const site =
      (await fetchPublishedSitePermanent(hostHeader)) ||
      (hostHeader.startsWith('www.') ? await fetchPublishedSitePermanent(hostHeader.slice(4)) : null);
    if (site) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(site.htmlContent);
    }
  }

  if (process.env.VERCEL) {
    const distHtml = path.join(process.cwd(), 'dist', 'index.html');
    if (fs.existsSync(distHtml)) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(fs.readFileSync(distHtml, 'utf-8'));
    }
  }

  return next();
});

app.get('/api/health', async (req, res) => {
  const { supabaseUrl, supabaseAnonKey } = getSupabasePublicConfig();
  let supabaseActive = false;
  let supabaseAuthActive = false;
  let supabaseError = '';

  if (supabaseUrl && supabaseAnonKey && (req.query.keepalive === '1' || req.query.db === '1')) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const authSettingsPromise = fetch(`${supabaseUrl}/auth/v1/settings`, {
        headers: {
          apikey: supabaseAnonKey,
          Accept: 'application/json',
        },
        signal: controller.signal,
      }).catch(() => null);

      let sbResp = await fetch(
        `${supabaseUrl}/rest/v1/published_sites?select=domain&limit=1`,
        {
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${supabaseAnonKey}`,
            Accept: 'application/json',
          },
          signal: controller.signal,
        }
      );
      if (!sbResp.ok) {
        sbResp = await fetch(
          `${supabaseUrl}/rest/v1/domains?select=id&limit=1`,
          {
            headers: {
              apikey: supabaseAnonKey,
              Authorization: `Bearer ${supabaseAnonKey}`,
              Accept: 'application/json',
            },
            signal: controller.signal,
          }
        );
      }
      const authResp = await authSettingsPromise;
      clearTimeout(timer);
      supabaseActive = sbResp.ok;
      supabaseAuthActive = Boolean(authResp?.ok);

      if (!sbResp.ok) {
        const errBody = (await sbResp.json().catch(() => ({}))) as any;
        supabaseError = String(
          errBody?.message || errBody?.msg || errBody?.error_description || `HTTP ${sbResp.status}`
        );
      } else if (authResp && !authResp.ok) {
        const authErrBody = (await authResp.json().catch(() => ({}))) as any;
        supabaseError = String(
          authErrBody?.message ||
            authErrBody?.msg ||
            authErrBody?.error_description ||
            `Auth HTTP ${authResp.status}`
        );
      }
    } catch (err: any) {
      supabaseActive = false;
      supabaseAuthActive = false;
      supabaseError = err?.message || 'Supabase unreachable';
    }
  }

  res.json({
    ok: true,
    active: true,
    supabaseConfigured: Boolean(supabaseUrl && supabaseAnonKey),
    supabaseActive,
    supabaseAuthActive,
    ...(supabaseError ? { supabaseError } : {}),
    timestamp: new Date().toISOString(),
    runtime: 'node',
    vercel: Boolean(process.env.VERCEL),
    ...getDomainCapabilities(),
  });
});

app.get('/site/:domain', handleServeSite);
app.get('/site/:domain/*', handleServeSite);
app.get('/api/site/:domain', handleServeSite);
app.get('/api/site/:domain/*', handleServeSite);

export default app;
