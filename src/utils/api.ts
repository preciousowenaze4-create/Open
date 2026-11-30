import {
  DnsRecordTypeOption,
  DomainSearchCategory,
  DomainSearchResult,
  LiveDnsLookupResult,
  NameserverVerificationResult,
  SslCheckResult,
  WhoisLookupResult,
} from '../types';

export async function fetchJson<T = any>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(url, options);
  const text = await res.text();
  let data: any = null;
  if (text.trim()) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(
        res.ok
          ? 'Unexpected server response format.'
          : `Request failed (HTTP ${res.status}).`
      );
    }
  }
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `Request failed (HTTP ${res.status}).`);
  }
  return data as T;
}

const CURATED_FREE_OPEN_DOMAINS: { tld: string; providerLabel: string }[] = [
  { tld: '.dynv6.net', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.v6.rocks', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.dns.army', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.v6.army', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.dns.navy', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.v6.navy', providerLabel: 'Dynv6 Live Global DNS ($0 · Instant Live)' },
  { tld: '.dedyn.io', providerLabel: 'deSEC Live Global DNS ($0 · Instant Live)' },
  { tld: '.qzz.io', providerLabel: 'DigitalPlat Subdomain (Free · Cloudflare OK)' },
  { tld: '.dpdns.org', providerLabel: 'DigitalPlat Subdomain (Free · Cloudflare OK)' },
  { tld: '.us.kg', providerLabel: 'DigitalPlat Subdomain (Free · Cloudflare OK)' },
  { tld: '.xx.kg', providerLabel: 'DigitalPlat Subdomain (Free · Cloudflare OK)' },
  { tld: '.myaddr.io', providerLabel: 'Open Subdomain Registry ($0)' },
  { tld: '.eu.org', providerLabel: 'EU.org Free Domain Registry ($0)' },
  { tld: '.pp.ua', providerLabel: 'PP.UA Free Domain Registry ($0)' },
  { tld: '.is-a.dev', providerLabel: 'is-a.dev Developer Registry ($0)' },
  { tld: '.js.org', providerLabel: 'JS.org Open Registry ($0)' },
  { tld: '.uk.to', providerLabel: 'FreeDNS Open Registry ($0)' },
  { tld: '.us.to', providerLabel: 'FreeDNS Open Registry ($0)' },
  { tld: '.fr.to', providerLabel: 'FreeDNS Open Registry ($0)' },
  { tld: '.uk.ms', providerLabel: 'Open Subdomain Registry ($0)' },
  { tld: '.de.cool', providerLabel: 'Open Subdomain Registry ($0)' },
  { tld: '.ch.tc', providerLabel: 'Open Subdomain Registry ($0)' },
  { tld: '.cloudns.ph', providerLabel: 'ClouDNS Free Subdomain ($0)' },
  { tld: '.cloudns.nz', providerLabel: 'ClouDNS Free Subdomain ($0)' },
  { tld: '.serv00.net', providerLabel: 'Serv00 Free Web Registry ($0)' },
  { tld: '.pages.dev', providerLabel: 'Cloudflare Pages Host ($0)' },
  { tld: '.workers.dev', providerLabel: 'Cloudflare Workers Host ($0)' },
  { tld: '.github.io', providerLabel: 'GitHub Pages Host ($0)' },
  { tld: '.vercel.app', providerLabel: 'Vercel Edge Host ($0)' },
  { tld: '.netlify.app', providerLabel: 'Netlify Edge Host ($0)' },
  { tld: '.onrender.com', providerLabel: 'Render App Host ($0)' },
  { tld: '.fly.dev', providerLabel: 'Fly.io Edge Host ($0)' },
  { tld: '.up.railway.app', providerLabel: 'Railway App Host ($0)' },
];

export const DESEC_TLDS = ['.dedyn.io'];
export const DYNV6_TLDS = ['.dynv6.net', '.v6.rocks', '.dns.army', '.v6.army', '.dns.navy', '.v6.navy'];

export function isDesecDomainClient(domain: string): boolean {
  const clean = domain.toLowerCase().trim();
  return DESEC_TLDS.some((t) => clean === t || clean.endsWith(t));
}

export function isDynv6DomainClient(domain: string): boolean {
  const clean = domain.toLowerCase().trim();
  return DYNV6_TLDS.some((t) => clean === t || clean.endsWith(t));
}

const PRIORITY_GLOBAL_TLDS: string[] = [
  '.com', '.ng', '.com.ng', '.org.ng', '.net', '.org', '.io', '.dev', '.app',
  '.ai', '.co', '.uk', '.co.uk', '.ca', '.de', '.xyz', '.me', '.tech', '.online',
];

interface BrowserSuffixCatalog {
  freeTargets: { tld: string; isFree: boolean; providerLabel: string }[];
  icannTlds: string[];
  allTargets: { tld: string; isFree: boolean; providerLabel: string }[];
}

const ASCII_SUFFIX_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+){0,2}$/;

let cachedBrowserCatalog: BrowserSuffixCatalog | null = null;
let browserCatalogFetchedAt = 0;

function parseBrowserPublicSuffixText(text: string): BrowserSuffixCatalog {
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

async function loadBrowserPublicSuffixCatalog(signal?: AbortSignal): Promise<BrowserSuffixCatalog> {
  const oneDay = 24 * 60 * 60 * 1000;
  if (
    cachedBrowserCatalog &&
    cachedBrowserCatalog.freeTargets.length > 500 &&
    Date.now() - browserCatalogFetchedAt < oneDay
  ) {
    return cachedBrowserCatalog;
  }

  try {
    const resp = await fetch(
      'https://raw.githubusercontent.com/publicsuffix/list/master/public_suffix_list.dat',
      { signal }
    );
    if (resp.ok) {
      const text = await resp.text();
      const catalog = parseBrowserPublicSuffixText(text);
      if (catalog.allTargets.length > 500) {
        cachedBrowserCatalog = catalog;
        browserCatalogFetchedAt = Date.now();
        return cachedBrowserCatalog;
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
  }

  const fallbackFree = CURATED_FREE_OPEN_DOMAINS.map((f) => ({
    tld: f.tld,
    isFree: true,
    providerLabel: f.providerLabel,
  }));
  const fallbackIcann = PRIORITY_GLOBAL_TLDS.map((t) => ({
    tld: t,
    isFree: false,
    providerLabel: 'IANA / ICANN Official Extension',
  }));
  return {
    freeTargets: fallbackFree,
    icannTlds: PRIORITY_GLOBAL_TLDS,
    allTargets: [
      ...fallbackIcann,
      ...fallbackFree.filter((f) => !PRIORITY_GLOBAL_TLDS.includes(f.tld)),
    ],
  };
}

const browserParentCache = new Map<string, boolean>();

async function isParentSuffixAliveBrowser(
  tld: string,
  authority?: { name?: string; type?: number }[],
  signal?: AbortSignal
): Promise<boolean> {
  if (isDynv6DomainClient(tld) || isDesecDomainClient(tld)) return true;

  const suffixHost = tld.replace(/^\./, '').toLowerCase().trim();
  if (!suffixHost) return false;

  const soaRecords = Array.isArray(authority) ? authority.filter((a) => a.type === 6 && a.name) : [];
  if (soaRecords.length > 0) {
    for (const soa of soaRecords) {
      const authHost = String(soa.name).replace(/\.$/, '').toLowerCase().trim();
      if (!authHost) continue;
      if (authHost === suffixHost) return true;
      const authLabels = authHost.split('.').filter(Boolean);
      if (authLabels.length >= 2 && suffixHost.endsWith(`.${authHost}`)) return true;
    }
    browserParentCache.set(suffixHost, false);
    return false;
  }

  if (browserParentCache.has(suffixHost)) {
    return Boolean(browserParentCache.get(suffixHost));
  }

  try {
    const resp = await fetch(
      `https://dns.google/resolve?name=${encodeURIComponent(suffixHost)}&type=NS`,
      { signal }
    );
    if (!resp.ok) return false;
    const data = await resp.json();
    const alive = data.Status === 0 && Array.isArray(data.Answer) && data.Answer.length > 0;
    browserParentCache.set(suffixHost, alive);
    return alive;
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    return false;
  }
}

async function isRdapRegisteredBrowser(
  domain: string,
  signal?: AbortSignal
): Promise<'registered' | 'available' | 'unknown'> {
  try {
    const rdapUrl = domain.endsWith('.com')
      ? `https://rdap.verisign.com/com/v1/domain/${encodeURIComponent(domain)}`
      : domain.endsWith('.net')
        ? `https://rdap.verisign.com/net/v1/domain/${encodeURIComponent(domain)}`
        : `https://rdap.org/domain/${encodeURIComponent(domain)}`;
    const r = await fetch(rdapUrl, {
      headers: { Accept: 'application/rdap+json, application/json' },
      signal,
    });
    if (r.status === 200) return 'registered';
    if (r.status === 404) return 'available';
    return 'unknown';
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    return 'unknown';
  }
}

async function checkDomainViaGoogleDoH(
  domain: string,
  tld: string,
  isFree: boolean,
  providerLabel: string,
  signal?: AbortSignal
): Promise<DomainSearchResult> {
  const start = Date.now();
  let available = false;
  let dnsStatus = 'Checking...';
  let nameservers: string[] = [];
  let lookupSource = 'Google Public DNS (Live)';
  const isDesec = isDesecDomainClient(domain);
  const isDynv6 = isDynv6DomainClient(domain);
  const registrationType: 'live_api' | 'external_free' | 'icann_registrar' =
    isDesec || isDynv6
      ? 'live_api'
      : isFree
        ? 'external_free'
        : 'icann_registrar';

  try {
    const nsRes = await fetch(
      `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=NS`,
      { signal }
    );
    if (nsRes.ok) {
      const nsData = await nsRes.json();
      if (Array.isArray(nsData.Answer) && nsData.Answer.length > 0) {
        nameservers = nsData.Answer.filter((a: any) => a.type === 2).map((a: any) =>
          String(a.data).replace(/\.$/, '')
        );
      }

      if (nsData.Status === 3) {
        const parentOk = await isParentSuffixAliveBrowser(tld, nsData.Authority, signal);
        if (parentOk) {
          if (registrationType === 'icann_registrar') {
            const rdapState = await isRdapRegisteredBrowser(domain, signal);
            if (rdapState === 'registered') {
              available = false;
              dnsStatus = 'Registered (RDAP)';
              lookupSource = 'RDAP Registry (Live)';
            } else {
              available = true;
              dnsStatus = 'Available at Registrar · Ready to Connect';
            }
          } else {
            available = true;
            dnsStatus = isDesec
              ? 'Available · Free Live DNS via deSEC (.dedyn.io)'
              : isDynv6
                ? `Available · Free on Dynv6 (${tld} · No ID)`
                : 'Available · Free Public Registry';
          }
        } else {
          available = false;
          dnsStatus = 'Inactive Registry';
        }
      } else if (nsData.Status === 0 && nameservers.length > 0) {
        available = false;
        dnsStatus = 'Registered';
      } else if (nsData.Status === 0) {
        const aRes = await fetch(
          `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=A`,
          { signal }
        );
        if (aRes.ok) {
          const aData = await aRes.json();
          const hasA = Array.isArray(aData.Answer) && aData.Answer.length > 0;
          let hasAAAA = false;
          if (!hasA) {
            const aaaaRes = await fetch(
              `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=AAAA`,
              { signal }
            ).catch(() => null);
            if (aaaaRes?.ok) {
              const aaaaData = await aaaaRes.json();
              hasAAAA = Array.isArray(aaaaData.Answer) && aaaaData.Answer.length > 0;
            }
          }
          if (hasA || hasAAAA) {
            available = false;
            dnsStatus = 'Active Site Online';
          } else if (aData.Status === 0 || aData.Status === 3) {
            const parentOk = await isParentSuffixAliveBrowser(
              tld,
              aData.Authority || nsData.Authority,
              signal
            );
            if (parentOk) {
              if (registrationType === 'icann_registrar') {
                const rdapState = await isRdapRegisteredBrowser(domain, signal);
                if (rdapState === 'registered') {
                  available = false;
                  dnsStatus = 'Registered (RDAP)';
                  lookupSource = 'RDAP Registry (Live)';
                } else {
                  available = true;
                  dnsStatus = 'Available at Registrar · Ready to Connect';
                }
              } else {
                available = true;
                dnsStatus = isDesec
                  ? 'Available · Free Live DNS via deSEC (.dedyn.io)'
                  : isDynv6
                    ? `Available · Free on Dynv6 (${tld} · No ID)`
                    : 'Available · Free Public Registry';
              }
            } else {
              available = false;
              dnsStatus = 'Inactive Registry';
            }
          }
        }
      } else {
        available = false;
        dnsStatus = 'Unavailable';
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    available = false;
    dnsStatus = 'Retry Lookup';
  }

  return {
    domain,
    name: domain.slice(0, domain.length - tld.length),
    tld,
    available,
    isFree,
    registrationType,
    providerLabel,
    dnsStatus,
    nameservers,
    latencyMs: Date.now() - start,
    lookupSource,
  };
}

export async function getDomainCapabilitiesRealTime(): Promise<{
  desecConfigured: boolean;
  dynv6Configured: boolean;
  desecSignupOpen: boolean;
  geminiConfigured: boolean;
  publicDnsActive: boolean;
  perUserApis: string[];
  apiReachable: boolean;
}> {
  try {
    const data = await fetchJson(`/api/domains/capabilities?_t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    return {
      desecConfigured: Boolean(data?.desecConfigured),
      dynv6Configured: Boolean(data?.dynv6Configured),
      desecSignupOpen: Boolean(data?.desecSignupOpen),
      geminiConfigured: Boolean(data?.geminiConfigured),
      publicDnsActive: data?.publicDnsActive !== false,
      perUserApis: Array.isArray(data?.perUserApis)
        ? data.perUserApis
        : ['vercel', 'cloudflare', 'dynv6_personal', 'desec_personal'],
      apiReachable: true,
    };
  } catch {
    return {
      desecConfigured: false,
      dynv6Configured: false,
      desecSignupOpen: false,
      geminiConfigured: false,
      publicDnsActive: true,
      perUserApis: ['vercel', 'cloudflare', 'dynv6_personal', 'desec_personal'],
      apiReachable: false,
    };
  }
}

export async function verifyDesecTokenRealTime(desecToken: string): Promise<{
  verified: boolean;
  domainsCount: number;
}> {
  return await fetchJson('/api/domains/verify-desec', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ desecToken }),
  });
}

export async function verifyDynv6TokenRealTime(dynv6Token: string): Promise<{
  verified: boolean;
  zonesCount: number;
}> {
  return await fetchJson('/api/domains/verify-dynv6', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dynv6Token }),
  });
}

export async function provisionLiveDomainRealTime(payload: {
  domain: string;
  desecToken?: string;
  dynv6Token?: string;
}): Promise<{
  provisionedLive: boolean;
  provider?: string;
  nameservers?: string[];
  needsApiKey?: string;
  message?: string;
}> {
  return await fetchJson('/api/domains/provision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function syncDesecDnsRecordRealTime(payload: {
  domain: string;
  type: string;
  host: string;
  value: string;
  priority?: number;
  desecToken?: string;
}) {
  return await fetchJson('/api/desec/dns/upsert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deleteDesecDnsRecordRealTime(payload: {
  domain: string;
  type: string;
  host: string;
  value?: string;
  priority?: number;
  desecToken?: string;
}) {
  return await fetchJson('/api/desec/dns/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function syncDynv6DnsRecordRealTime(payload: {
  domain: string;
  type: string;
  host: string;
  value: string;
  previousValue?: string;
  ttl?: number;
  priority?: number;
  dynv6Token?: string;
}) {
  return await fetchJson('/api/dynv6/dns/upsert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deleteDynv6DnsRecordRealTime(payload: {
  domain: string;
  type: string;
  host: string;
  value?: string;
  dynv6Token?: string;
}) {
  return await fetchJson('/api/dynv6/dns/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function getTldStatsRealTime(): Promise<{
  freeCount: number;
  ianaTotalCount: number;
  totalExtensions: number;
}> {
  try {
    const data = await fetchJson('/api/domains/tlds/stats', { cache: 'no-store' });
    if (data && typeof data.totalExtensions === 'number' && data.totalExtensions > 0) {
      return data;
    }
  } catch {
    // Fallback to live browser catalog
  }
  const catalog = await loadBrowserPublicSuffixCatalog();
  return {
    freeCount: catalog.freeTargets.length,
    ianaTotalCount: catalog.icannTlds.length,
    totalExtensions: catalog.allTargets.length,
  };
}

export interface TldCatalogItem {
  tld: string;
  isFree: boolean;
  providerLabel: string;
  group: 'instant' | 'open_free' | 'global';
}

export interface TldCatalogResponse {
  source: string;
  totalCount: number;
  desecSignupOpen?: boolean;
  dynv6Configured?: boolean;
  instant: TldCatalogItem[];
  openFree: TldCatalogItem[];
  globalIcann: TldCatalogItem[];
}

export async function getTldCatalogRealTime(): Promise<TldCatalogResponse> {
  try {
    const data = await fetchJson<TldCatalogResponse>('/api/domains/tlds/catalog', {
      cache: 'no-store',
    });
    if (data && Array.isArray(data.instant) && Array.isArray(data.globalIcann)) {
      return data;
    }
  } catch {
    // Fallback to live Mozilla Public Suffix catalog
  }

  const catalog = await loadBrowserPublicSuffixCatalog();
  const instant: TldCatalogItem[] = catalog.freeTargets
    .filter((t) => isDynv6DomainClient(t.tld))
    .map((t) => ({ ...t, group: 'instant' }));
  const openFree: TldCatalogItem[] = catalog.freeTargets
    .filter((t) => !isDynv6DomainClient(t.tld) && !isDesecDomainClient(t.tld))
    .slice(0, 60)
    .map((t) => ({ ...t, group: 'open_free' }));
  const globalIcann: TldCatalogItem[] = catalog.icannTlds.slice(0, 120).map((tld) => {
    const freeMatch = catalog.freeTargets.find((f) => f.tld === tld);
    return {
      tld,
      isFree: Boolean(freeMatch),
      providerLabel: freeMatch ? freeMatch.providerLabel : 'IANA / ICANN Official Extension',
      group: 'global',
    };
  });

  return {
    source: 'Mozilla Public Suffix List (Live)',
    totalCount: catalog.allTargets.length,
    desecSignupOpen: false,
    instant,
    openFree,
    globalIcann,
  };
}

const OPEN_REGISTRIES_BROWSER_SET = new Set([
  '.qzz.io', '.dpdns.org', '.us.kg', '.xx.kg', '.myaddr.io', '.eu.org', '.pp.ua',
  '.is-a.dev', '.js.org', '.uk.to', '.us.to', '.fr.to', '.uk.ms', '.de.cool', '.ch.tc',
  '.cloudns.ph', '.cloudns.nz', '.serv00.net', '.pages.dev', '.workers.dev', '.github.io',
  '.vercel.app', '.netlify.app', '.onrender.com', '.fly.dev', '.up.railway.app',
]);

export async function searchDomainsRealTime(params: {
  query: string;
  mode: 'free' | 'all';
  domainType?: DomainSearchCategory;
  page: number;
  cursor?: number;
  limit: number;
  tldFilter?: string;
  signal?: AbortSignal;
}): Promise<{
  query: string;
  mode: 'free' | 'all';
  page: number;
  cursor: number;
  nextCursor: number;
  limit: number;
  totalExtensions: number;
  hasMore: boolean;
  results: DomainSearchResult[];
}> {
  const startCursor = typeof params.cursor === 'number' && params.cursor >= 0 ? params.cursor : 0;
  const cleanFilter = (params.tldFilter || '').trim();
  const hasFilterOrAll = params.mode === 'all' || Boolean(cleanFilter);
  const qs = new URLSearchParams({
    q: params.query,
    mode: params.mode,
    page: String(params.page),
    cursor: String(startCursor),
    limit: String(params.limit),
  });
  if (params.domainType) qs.set('domainType', params.domainType);
  if (cleanFilter) qs.set('tldFilter', cleanFilter);

  try {
    const data = await fetchJson(`/api/domains/search?${qs.toString()}`, {
      signal: params.signal,
      cache: 'no-store',
    });
    const effectiveMode =
      data.mode === 'all' || hasFilterOrAll || params.domainType === 'tech_dev' ? 'all' : 'free';
    return {
      ...data,
      cursor: typeof data.cursor === 'number' ? data.cursor : startCursor,
      nextCursor: typeof data.nextCursor === 'number' ? data.nextCursor : startCursor + params.limit,
      results: Array.isArray(data.results)
        ? data.results.filter(
            (r: DomainSearchResult) =>
              r.available &&
              (effectiveMode === 'all' || r.registrationType === 'live_api')
          )
        : [],
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    const rawQuery = params.query.trim().toLowerCase().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    const explicitExtMatch = rawQuery.match(/^([a-z0-9-]+)(\.[a-z0-9.-]+)$/i);
    const cleanName = (explicitExtMatch ? explicitExtMatch[1] : rawQuery)
      .replace(/\.[a-z0-9.-]+$/i, '')
      .replace(/[^a-z0-9-]/g, '')
      .replace(/^-+|-+$/g, '');
    const explicitExt = explicitExtMatch ? explicitExtMatch[2].toLowerCase() : '';

    if (cleanName.length < 2) {
      throw new Error('Enter at least 2 alphanumeric characters for your app name.');
    }

    const catalog = await loadBrowserPublicSuffixCatalog(params.signal);
    const filterLow = cleanFilter.toLowerCase().replace(/^https?:\/\//i, '');
    const normalizedExt = filterLow
      ? filterLow.startsWith('.')
        ? filterLow
        : `.${filterLow}`
      : '';
    const targetExt = explicitExt || normalizedExt;
    const includeAllMode =
      params.mode === 'all' || Boolean(targetExt) || params.domainType === 'tech_dev';

    let targets = targetExt
      ? [...catalog.freeTargets, ...catalog.allTargets.filter((t) => !t.isFree)]
      : params.domainType === 'tech_dev'
        ? catalog.freeTargets.filter((t) => OPEN_REGISTRIES_BROWSER_SET.has(t.tld))
        : catalog.freeTargets.filter((t) => isDynv6DomainClient(t.tld));

    if (params.domainType === 'instant_live' || params.domainType === 'dynv6_core') {
      targets = targets.filter((t) => isDynv6DomainClient(t.tld));
    } else if (params.domainType === 'army_zones') {
      targets = targets.filter((t) => t.tld === '.dns.army' || t.tld === '.v6.army');
    } else if (params.domainType === 'navy_zones') {
      targets = targets.filter((t) => t.tld === '.dns.navy' || t.tld === '.v6.navy');
    } else if (params.domainType === 'desec_live') {
      targets = [];
    } else if (params.domainType === 'tech_dev') {
      targets = targets.filter((t) => OPEN_REGISTRIES_BROWSER_SET.has(t.tld));
    }

    if (targetExt) {
      const exactMatches = targets.filter((t) => t.tld === targetExt);
      const endsWithMatches = targets.filter((t) => t.tld !== targetExt && t.tld.endsWith(targetExt));
      const partialMatches = targets.filter(
        (t) =>
          t.tld !== targetExt &&
          !t.tld.endsWith(targetExt) &&
          (t.tld.includes(filterLow) || t.providerLabel.toLowerCase().includes(filterLow))
      );
      targets = [...exactMatches, ...endsWithMatches, ...partialMatches].filter(
        (t) => !isDesecDomainClient(t.tld)
      );
      if (
        exactMatches.length === 0 &&
        !isDesecDomainClient(targetExt) &&
        /^\.[a-z0-9-]+(\.[a-z0-9-]+){0,2}$/.test(targetExt)
      ) {
        targets.unshift({
          tld: targetExt,
          isFree: false,
          providerLabel: 'IANA / Public DNS Extension',
        });
      }
    }

    if (targets.length === 0 || startCursor >= targets.length) {
      return {
        query: cleanName,
        mode: includeAllMode ? 'all' : 'free',
        page: params.page,
        cursor: startCursor,
        nextCursor: startCursor,
        limit: params.limit,
        totalExtensions: targets.length,
        hasMore: false,
        results: [],
      };
    }

    const totalExactCount = targets.length;
    const availableResults: DomainSearchResult[] = [];
    let idx = startCursor;
    let scanned = 0;
    const maxScan = 90;

    while (availableResults.length < params.limit && idx < totalExactCount && scanned < maxScan) {
      const remainingNeeded = params.limit - availableResults.length;
      const remainingTargets = totalExactCount - idx;
      const batchSize = Math.min(14, remainingNeeded + 4, remainingTargets, maxScan - scanned);
      if (batchSize <= 0) break;

      const batchTargets = targets.slice(idx, idx + batchSize);
      const batchChecks = await Promise.all(
        batchTargets.map((item) =>
          checkDomainViaGoogleDoH(
            `${cleanName}${item.tld}`,
            item.tld,
            item.isFree,
            item.providerLabel,
            params.signal
          )
        )
      );

      for (let i = 0; i < batchChecks.length; i++) {
        idx += 1;
        scanned += 1;
        const item = batchChecks[i];
        if (!item.available) continue;
        if (!includeAllMode && item.registrationType !== 'live_api') continue;
        availableResults.push(item);
        if (availableResults.length >= params.limit) {
          break;
        }
      }
    }

    return {
      query: cleanName,
      mode: includeAllMode ? 'all' : 'free',
      page: params.page,
      cursor: startCursor,
      nextCursor: idx,
      limit: params.limit,
      totalExtensions: totalExactCount,
      hasMore: idx < totalExactCount,
      results: availableResults,
    };
  }
}

export function cleanDomainHost(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.+$/, '')
    .trim();
}

export async function liveDnsCheckRealTime(domain: string): Promise<LiveDnsLookupResult> {
  const clean = cleanDomainHost(domain);
  try {
    return await fetchJson(`/api/dns/live-check?domain=${encodeURIComponent(clean)}`);
  } catch {
    const [aRes, aaaaRes, nsRes, cnameRes, mxRes, txtRes, wwwCnameRes] = await Promise.all([
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(clean)}&type=A`).then((r) => r.json()).catch(() => ({ Answer: [], Status: 2 })),
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(clean)}&type=AAAA`).then((r) => r.json()).catch(() => ({ Answer: [], Status: 2 })),
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(clean)}&type=NS`).then((r) => r.json()).catch(() => ({ Answer: [], Status: 2 })),
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(clean)}&type=CNAME`).then((r) => r.json()).catch(() => ({ Answer: [], Status: 2 })),
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(clean)}&type=MX`).then((r) => r.json()).catch(() => ({ Answer: [], Status: 2 })),
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(clean)}&type=TXT`).then((r) => r.json()).catch(() => ({ Answer: [], Status: 2 })),
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(`www.${clean}`)}&type=CNAME`).then((r) => r.json()).catch(() => ({ Answer: [], Status: 2 })),
    ]);
    const records = [
      ...(aRes.Answer || []).map((r: any) => ({ type: 'A', name: r.name, data: r.data, TTL: r.TTL })),
      ...(aaaaRes.Answer || []).map((r: any) => ({ type: 'AAAA', name: r.name, data: r.data, TTL: r.TTL })),
      ...(nsRes.Answer || []).map((r: any) => ({ type: 'NS', name: r.name, data: r.data, TTL: r.TTL })),
      ...(cnameRes.Answer || []).map((r: any) => ({ type: 'CNAME', name: r.name, data: r.data, TTL: r.TTL })),
      ...(mxRes.Answer || []).map((r: any) => ({ type: 'MX', name: r.name, data: r.data, TTL: r.TTL })),
      ...(txtRes.Answer || []).map((r: any) => ({ type: 'TXT', name: r.name, data: r.data, TTL: r.TTL })),
      ...(wwwCnameRes.Answer || []).filter((r: any) => r.type === 5).map((r: any) => ({ type: 'CNAME', name: r.name, data: r.data, TTL: r.TTL })),
    ];
    return {
      domain: clean,
      records,
      nameservers: (nsRes.Answer || [])
        .filter((r: any) => r.type === 2)
        .map((r: any) => String(r.data).replace(/\.$/, '').toLowerCase()),
      status: nsRes.Status ?? aRes.Status ?? 0,
      checkedAt: new Date().toISOString(),
    };
  }
}

export async function autoFetchDnsRecordsRealTime(payload: {
  domain: string;
  cloudflareToken?: string;
  zoneId?: string;
  desecToken?: string;
  dynv6Token?: string;
}): Promise<import('../types').AutoFetchDnsResult> {
  const clean = cleanDomainHost(payload.domain);
  try {
    return await fetchJson('/api/dns/auto-fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, domain: clean }),
    });
  } catch (err: any) {
    // Public DoH fallback if API endpoint is unavailable
    const live = await liveDnsCheckRealTime(clean);
    const records: import('../types').AutoFetchedDnsRecord[] = live.records.map((r, idx) => {
      const ansName = String(r.name || clean).replace(/\.$/, '').toLowerCase();
      const host = ansName === clean ? '@' : ansName.endsWith(`.${clean}`) ? ansName.slice(0, ansName.length - clean.length - 1) : ansName;
      let val = String(r.data || '').trim().replace(/\.$/, '');
      let priority: number | undefined;
      if (r.type === 'TXT' && val.startsWith('"') && val.endsWith('"')) {
        val = val.slice(1, -1);
      } else if (r.type === 'MX') {
        const m = val.match(/^(\d+)\s+(.+)$/);
        if (m) {
          priority = parseInt(m[1], 10);
          val = m[2].replace(/\.$/, '');
        }
      }
      return {
        id: `doh_${r.type}_${idx}`,
        type: r.type,
        host,
        value: val,
        ttl: r.TTL || 300,
        priority,
        source: 'Public Global DNS',
      };
    });

    const nsList = live.nameservers || [];
    const firstNs = nsList[0] || '';
    const detectedProvider = firstNs.includes('cloudflare')
      ? 'Cloudflare DNS'
      : firstNs.includes('vercel')
        ? 'Vercel DNS'
        : firstNs.includes('dynv6') || isDynv6DomainClient(clean)
          ? 'Dynv6 DNS'
          : firstNs.includes('desec') || isDesecDomainClient(clean)
            ? 'deSEC DNS'
            : firstNs
              ? `Custom DNS (${firstNs})`
              : err?.message || 'External DNS Provider';

    return {
      domain: clean,
      found: records.length > 0 || nsList.length > 0,
      source: 'public_dns',
      sourcesChecked: ['Google 8.8.8.8'],
      detectedProvider,
      nameservers: nsList,
      cloudflare: null,
      records,
      checkedAt: new Date().toISOString(),
    };
  }
}

export async function verifyNameserversRealTime(payload: {
  domain: string;
  mode: 'default' | 'custom';
  nameservers: string[];
  providerName?: string;
  apiToken?: string;
}): Promise<NameserverVerificationResult> {
  try {
    return await fetchJson('/api/dns/verify-nameservers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (err: any) {
    if (payload.apiToken) throw err;

    const validNs = payload.nameservers
      .map((n) => n.trim().toLowerCase().replace(/\.+$/, ''))
      .filter(Boolean);

    if (validNs.length === 0) {
      throw new Error('Enter at least one valid nameserver hostname assigned by your DNS provider.');
    }

    const nsChecks = await Promise.all(
      validNs.map(async (ns) => {
        try {
          const [aRes, aaaaRes, cfRes] = await Promise.allSettled([
            fetch(`https://dns.google/resolve?name=${encodeURIComponent(ns)}&type=A`).then((r) => r.json()),
            fetch(`https://dns.google/resolve?name=${encodeURIComponent(ns)}&type=AAAA`).then((r) => r.json()),
            fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(ns)}&type=A`, {
              headers: { accept: 'application/dns-json' },
            }).then((r) => r.json()),
          ]);
          const ips: string[] = [];
          for (const res of [aRes, aaaaRes, cfRes]) {
            if (res.status === 'fulfilled' && res.value?.Answer) {
              for (const ans of res.value.Answer) {
                const ip = String(ans.data || '').trim();
                if (ip && !ips.includes(ip)) ips.push(ip);
              }
            }
          }
          const parts = ns.split('.').filter(Boolean);
          const inferredProvider = ns.endsWith('.ns.cloudflare.com')
            ? 'Cloudflare DNS'
            : payload.providerName || (parts.length >= 2 ? `Custom DNS (${parts.slice(-2).join('.')})` : 'Custom DNS');
          return {
            nameserver: ns,
            reachable: ips.length > 0,
            ips: ips.slice(0, 3),
            isCloudflare: ns.endsWith('.ns.cloudflare.com'),
            provider: inferredProvider,
          };
        } catch {
          return {
            nameserver: ns,
            reachable: false,
            ips: [],
            isCloudflare: ns.endsWith('.ns.cloudflare.com'),
            provider: payload.providerName || 'Custom DNS',
          };
        }
      })
    );

    if (nsChecks.some((c) => !c.reachable)) {
      const bad = nsChecks.filter((c) => !c.reachable).map((c) => c.nameserver).join(', ');
      throw new Error(`Could not resolve nameserver(s): ${bad}. Verify the hostname spelling.`);
    }

    return {
      verified: true,
      domain: payload.domain,
      mode: 'custom',
      nameservers: validNs,
      nsChecks,
      detectedProvider: payload.providerName || nsChecks[0]?.provider || 'Custom DNS',
      liveDomainNs: [],
      liveMatched: false,
      usesCloudflareNs: nsChecks.some((c) => c.isCloudflare),
      cloudflareZone: null,
      checkedAt: new Date().toISOString(),
    };
  }
}

export async function getDnsRecordTypesRealTime(): Promise<{
  source: string;
  count: number;
  types: DnsRecordTypeOption[];
}> {
  try {
    const data = await fetchJson('/api/dns/record-types');
    if (data && Array.isArray(data.types) && data.types.length > 0) {
      return data;
    }
  } catch {
    // Fallback list below when offline
  }

  const fallback: DnsRecordTypeOption[] = [
    { type: 'A', code: 1, meaning: 'IPv4 host address', category: 'common' },
    { type: 'AAAA', code: 28, meaning: 'IPv6 host address', category: 'common' },
    { type: 'CNAME', code: 5, meaning: 'Canonical name alias', category: 'common' },
    { type: 'TXT', code: 16, meaning: 'Text & verification strings', category: 'common' },
    { type: 'MX', code: 15, meaning: 'Mail exchange server', category: 'common' },
    { type: 'NS', code: 2, meaning: 'Authoritative name server', category: 'common' },
    { type: 'SRV', code: 33, meaning: 'Service locator record', category: 'common' },
    { type: 'CAA', code: 257, meaning: 'Certification Authority Authorization', category: 'common' },
    { type: 'PTR', code: 12, meaning: 'Domain name pointer', category: 'common' },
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
    { type: 'AFSDB', code: 18, meaning: 'AFS Data Base location', category: 'iana' },
    { type: 'APL', code: 42, meaning: 'Address Prefix List', category: 'iana' },
    { type: 'CDNSKEY', code: 60, meaning: 'Child DNSKEY', category: 'iana' },
    { type: 'CDS', code: 59, meaning: 'Child DS', category: 'iana' },
    { type: 'CSYNC', code: 62, meaning: 'Child-To-Parent Synchronization', category: 'iana' },
    { type: 'DHCID', code: 49, meaning: 'DHCID identifier', category: 'iana' },
    { type: 'EUI48', code: 108, meaning: '48-bit MAC address', category: 'iana' },
    { type: 'EUI64', code: 109, meaning: '64-bit MAC address', category: 'iana' },
    { type: 'HINFO', code: 13, meaning: 'Host information', category: 'iana' },
    { type: 'HIP', code: 55, meaning: 'Host Identity Protocol', category: 'iana' },
    { type: 'IPSECKEY', code: 45, meaning: 'IPsec public key', category: 'iana' },
    { type: 'KX', code: 36, meaning: 'Key Exchanger', category: 'iana' },
    { type: 'NSEC', code: 47, meaning: 'Next Secure record', category: 'iana' },
    { type: 'NSEC3', code: 50, meaning: 'NSEC3 hashed denial of existence', category: 'iana' },
    { type: 'RP', code: 17, meaning: 'Responsible Person', category: 'iana' },
    { type: 'WALLET', code: 262, meaning: 'Blockchain wallet mapping', category: 'iana' },
    { type: 'ZONEMD', code: 63, meaning: 'Message Digest for DNS Zones', category: 'iana' },
  ];
  return {
    source: 'IANA DNS Parameters Registry',
    count: fallback.length,
    types: fallback,
  };
}

export async function verifyDnsRecordRealTime(payload: {
  domain: string;
  type: string;
  host: string;
  value: string;
}): Promise<import('../types').DnsRecordVerificationResult> {
  try {
    return await fetchJson('/api/dns/verify-record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    const cleanDomain = payload.domain.toLowerCase().trim();
    const cleanType = payload.type.toUpperCase().trim();
    const cleanHost = payload.host.toLowerCase().trim();
    const cleanValue = payload.value.trim();
    const fqdn =
      cleanHost === '@' || cleanHost === cleanDomain
        ? cleanDomain
        : cleanHost.endsWith(`.${cleanDomain}`)
          ? cleanHost
          : `${cleanHost}.${cleanDomain}`;

    const isDirectIp = cleanType === 'A' || cleanType === 'AAAA';
    const isHostTarget = ['CNAME', 'MX', 'NS', 'PTR', 'DNAME', 'SRV', 'HTTPS', 'SVCB'].includes(cleanType);
    const targetCandidate = cleanValue
      .replace(/^https?:\/\//i, '')
      .replace(/\/.*$/, '')
      .replace(/\.+$/, '')
      .trim();

    const [fqdnRes, cfRes, targetRes] = await Promise.all([
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(fqdn)}&type=${encodeURIComponent(cleanType)}`)
        .then((r) => r.json())
        .catch(() => ({ Status: 2, Answer: [] })),
      fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(fqdn)}&type=${encodeURIComponent(cleanType)}`, {
        headers: { accept: 'application/dns-json' },
      })
        .then((r) => r.json())
        .catch(() => ({ Status: 2, Answer: [] })),
      isHostTarget
        ? fetch(`https://dns.google/resolve?name=${encodeURIComponent(targetCandidate)}&type=A`)
            .then((r) => r.json())
            .catch(() => ({ Status: 2, Answer: [] }))
        : Promise.resolve(null),
    ]);

    const liveAnswers: string[] = Array.from(
      new Set(
        [...(fqdnRes.Answer || []), ...(cfRes.Answer || [])]
          .map((a: any) => String(a.data || '').replace(/^"+|"+$/g, '').replace(/\.$/, '').trim())
          .filter(Boolean)
      )
    );

    const normalizedExpected = cleanValue.replace(/^"+|"+$/g, '').replace(/\.$/, '').toLowerCase();
    const livePropagated = liveAnswers.some(
      (ans) => ans.toLowerCase() === normalizedExpected || ans.toLowerCase().includes(normalizedExpected)
    );

    const targetIps: string[] = isDirectIp
      ? [cleanValue]
      : (targetRes?.Answer || []).filter((a: any) => a.type === 1).map((a: any) => String(a.data));

    let rdapNetwork: { name?: string; handle?: string; cidr?: string; org?: string } | null = null;
    let resolvedProvider: string | undefined;
    const primaryIp = targetIps.find((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip));
    if (primaryIp) {
      try {
        const r = await fetch(`https://rdap.arin.net/registry/ip/${encodeURIComponent(primaryIp)}`, {
          headers: { accept: 'application/rdap+json, application/json' },
        });
        if (r.ok) {
          const j = await r.json();
          const fn = j.entities?.[0]?.vcardArray?.[1]?.find?.((v: any) => Array.isArray(v) && v[0] === 'fn')?.[3];
          rdapNetwork = { name: j.name, handle: j.handle, org: fn };
          resolvedProvider = fn || j.name;
        }
      } catch {
        // ignore browser rdap timeout
      }
    }

    return {
      fqdn,
      type: cleanType,
      livePropagated,
      targetReachable: isDirectIp ? Boolean(rdapNetwork || primaryIp) : targetIps.length > 0 || cleanType === 'TXT',
      targetIps: targetIps.slice(0, 4),
      resolvedProvider,
      rdapNetwork,
      liveAnswers,
      resolversChecked: ['Google 8.8.8.8', 'Cloudflare 1.1.1.1', 'ARIN RDAP Registry'],
      checkedAt: new Date().toISOString(),
    };
  }
}

export async function getDomainWhoisRealTime(domain: string): Promise<WhoisLookupResult> {
  try {
    return await fetchJson(`/api/domains/whois?domain=${encodeURIComponent(domain)}`);
  } catch {
    const cleanDomain = domain.toLowerCase().trim();
    const [nsRes, aRes, mxRes, txtRes] = await Promise.all([
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(cleanDomain)}&type=NS`).then((r) => r.json()).catch(() => ({ Answer: [], Status: 2 })),
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(cleanDomain)}&type=A`).then((r) => r.json()).catch(() => ({ Answer: [], Status: 2 })),
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(cleanDomain)}&type=MX`).then((r) => r.json()).catch(() => ({ Answer: [], Status: 2 })),
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(cleanDomain)}&type=TXT`).then((r) => r.json()).catch(() => ({ Answer: [], Status: 2 })),
    ]);
    const nameservers = (nsRes.Answer || []).filter((a: any) => a.type === 2).map((a: any) => String(a.data).replace(/\.$/, '').toLowerCase());
    const aRecords = (aRes.Answer || []).filter((a: any) => a.type === 1).map((a: any) => String(a.data));
    const mxRecords = (mxRes.Answer || []).filter((a: any) => a.type === 15).map((a: any) => String(a.data).replace(/\.$/, ''));
    const txtRecords = (txtRes.Answer || []).filter((a: any) => a.type === 16).map((a: any) => String(a.data).replace(/^"+|"+$/g, ''));
    return {
      domain: cleanDomain,
      registered: nsRes.Status === 0 || aRecords.length > 0,
      status: [],
      nameservers,
      aRecords,
      aaaaRecords: [],
      mxRecords,
      txtRecords,
      rdapSource: 'Google Public DNS',
      checkedAt: new Date().toISOString(),
    };
  }
}

export async function checkDomainSslRealTime(domain: string): Promise<SslCheckResult> {
  return await fetchJson(`/api/domains/ssl-check?domain=${encodeURIComponent(domain)}`);
}

export async function deprovisionLiveDomainRealTime(payload: {
  domain: string;
  desecToken?: string;
  dynv6Token?: string;
}): Promise<{ deprovisioned: boolean; provider?: string; message?: string }> {
  return await fetchJson('/api/domains/deprovision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export interface VercelProjectSummary {
  id: string;
  name: string;
  framework?: string;
  targets?: string[];
}

export interface VercelConnectResult {
  success: boolean;
  domain: string;
  verified: boolean;
  verification?: { type: string; domain: string; value: string }[];
  dnsSynced: boolean;
  dnsRecordsApplied: { type: string; host: string; value: string }[];
  projectId: string;
}

export async function getVercelProjectsRealTime(vercelToken?: string): Promise<{
  verified: boolean;
  projects: VercelProjectSummary[];
}> {
  return await fetchJson('/api/vercel/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vercelToken: vercelToken || '' }),
  });
}

export async function connectVercelDomainRealTime(payload: {
  domain: string;
  projectId: string;
  vercelToken?: string;
  desecToken?: string;
  dynv6Token?: string;
  cloudflareToken?: string;
  cloudflareZoneId?: string;
}): Promise<VercelConnectResult> {
  return await fetchJson('/api/vercel/connect-domain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export type SiteStyleOption = 'startup' | 'business' | 'portfolio' | 'coming_soon';

function escapeHtmlClientSafe(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildClientFallbackHtml(params: {
  domain: string;
  businessName: string;
  description: string;
  ownerName: string;
  style?: SiteStyleOption;
}): string {
  const safeTitle = escapeHtmlClientSafe(params.businessName || params.domain);
  const safeDomain = escapeHtmlClientSafe(params.domain);
  const safeDesc = escapeHtmlClientSafe(params.description || 'Mobile-ready cloud website with custom domain routing.');
  const safeOwner = escapeHtmlClientSafe(params.ownerName || 'Creator');
  const badge =
    params.style === 'portfolio'
      ? 'Creator Showcase'
      : params.style === 'coming_soon'
        ? 'Launching Soon'
        : params.style === 'business'
          ? 'Official Portal'
          : 'Cloud Platform';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — ${safeDomain}</title>
  <meta name="description" content="${safeDesc}" />
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 min-h-screen flex flex-col font-sans antialiased">
  <header class="border-b border-slate-800/80 bg-slate-950/90 sticky top-0 z-10">
    <div class="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
      <div class="flex items-center gap-2.5">
        <span class="w-8 h-8 rounded-lg bg-blue-600 text-white font-bold text-sm flex items-center justify-center">${safeTitle.slice(0, 1).toUpperCase() || 'O'}</span>
        <span class="font-bold tracking-tight text-white">${safeTitle}</span>
      </div>
      <span class="text-xs font-mono text-emerald-400">${safeDomain}</span>
    </div>
  </header>
  <main class="flex-1 max-w-5xl mx-auto w-full px-6 py-16 space-y-14">
    <section class="max-w-3xl space-y-5">
      <span class="inline-block px-3 py-1 rounded-md bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs font-semibold uppercase tracking-wider">${badge}</span>
      <h1 class="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">${safeTitle}</h1>
      <p class="text-base sm:text-lg text-slate-300 leading-relaxed">${safeDesc}</p>
      <div class="flex flex-wrap gap-3 pt-2">
        <a href="#features" class="px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-xl">Explore Features</a>
        <a href="/" class="px-6 py-3 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-sm font-semibold rounded-xl">Managed by ${safeOwner}</a>
      </div>
    </section>
    <section id="features" class="grid grid-cols-1 md:grid-cols-3 gap-5">
      <div class="p-6 bg-slate-900 border border-slate-800 rounded-2xl space-y-2">
        <div class="text-xs font-semibold text-blue-400 uppercase tracking-wider">Global DNS</div>
        <h2 class="text-lg font-bold text-white">Verified Domain Routing</h2>
        <p class="text-sm text-slate-400">Configured on ${safeDomain} with clean edge propagation and full HTTPS readiness.</p>
      </div>
      <div class="p-6 bg-slate-900 border border-slate-800 rounded-2xl space-y-2">
        <div class="text-xs font-semibold text-emerald-400 uppercase tracking-wider">Responsive</div>
        <h2 class="text-lg font-bold text-white">Mobile &amp; Desktop Fast</h2>
        <p class="text-sm text-slate-400">Lightweight single-document architecture built to load reliably everywhere.</p>
      </div>
      <div class="p-6 bg-slate-900 border border-slate-800 rounded-2xl space-y-2">
        <div class="text-xs font-semibold text-indigo-400 uppercase tracking-wider">Custom Domain</div>
        <h2 class="text-lg font-bold text-white">Always Connected</h2>
        <p class="text-sm text-slate-400">Managed continuously through OpenHost DNS and persistent cloud hosting.</p>
      </div>
    </section>
  </main>
  <footer class="border-t border-slate-800/80 py-6 text-center text-xs text-slate-500">
    &copy; ${new Date().getFullYear()} ${safeTitle} · ${safeDomain}
  </footer>
</body>
</html>`;
}

export async function buildWebsiteRealTime(payload: {
  domain: string;
  businessName: string;
  description: string;
  ownerName: string;
  style?: SiteStyleOption;
  customHtml?: string;
}): Promise<{
  success: boolean;
  siteUrl: string;
  domain: string;
  title: string;
  description: string;
  htmlContent: string;
  engine?: string;
}> {
  const cleanDomain = cleanDomainHost(payload.domain);
  const cleanTitle = (payload.businessName || cleanDomain).trim();
  const cleanDesc =
    (payload.description || 'Live open-world website hosted free with SSL and global edge readiness.').trim();

  try {
    return await fetchJson('/api/sites/build', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    const trimmedCustom = String(payload.customHtml || '').trim();
    const htmlContent =
      trimmedCustom.length >= 20
        ? trimmedCustom.toLowerCase().startsWith('<!doctype') || trimmedCustom.toLowerCase().startsWith('<html')
          ? trimmedCustom
          : `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${escapeHtmlClientSafe(cleanTitle)}</title></head><body>${trimmedCustom}</body></html>`
        : buildClientFallbackHtml({
            domain: cleanDomain,
            businessName: cleanTitle,
            description: cleanDesc,
            ownerName: payload.ownerName,
            style: payload.style,
          });
    return {
      success: true,
      siteUrl: `/site/${cleanDomain}`,
      domain: cleanDomain,
      title: cleanTitle,
      description: cleanDesc,
      htmlContent,
      engine: 'instant-fallback',
    };
  }
}

export async function savePublishedSiteToSupabase(
  supabase: any,
  params: {
    userId: string;
    domainId: string;
    domain: string;
    title: string;
    description: string;
    htmlContent: string;
    siteUrl: string;
  }
): Promise<{
  domainRow: any | null;
  siteRow: any | null;
  needsSqlMigration: boolean;
}> {
  const { data: domainRow, error: domErr } = await supabase
    .from('domains')
    .update({ site_url: params.siteUrl })
    .eq('id', params.domainId)
    .select('*')
    .single();
  if (domErr) throw domErr;

  let siteRow: any | null = null;
  let needsSqlMigration = false;
  try {
    const { data, error: siteErr } = await supabase
      .from('published_sites')
      .upsert(
        {
          domain: params.domain.toLowerCase().trim(),
          user_id: params.userId,
          domain_id: params.domainId,
          title: params.title,
          description: params.description,
          html_content: params.htmlContent,
        },
        { onConflict: 'domain' }
      )
      .select('*')
      .single();

    if (siteErr) {
      const code = String((siteErr as any).code || '');
      const msg = String(siteErr.message || '').toLowerCase();
      if (
        code === '42P01' ||
        code === 'PGRST205' ||
        msg.includes('published_sites') ||
        msg.includes('does not exist')
      ) {
        needsSqlMigration = true;
      } else {
        throw siteErr;
      }
    } else {
      siteRow = data;
    }
  } catch (err: any) {
    const msg = String(err?.message || '').toLowerCase();
    if (msg.includes('published_sites') || msg.includes('does not exist')) {
      needsSqlMigration = true;
    } else {
      throw err;
    }
  }

  return { domainRow, siteRow, needsSqlMigration };
}

export async function deletePublishedSiteFromSupabase(
  supabase: any,
  userId: string,
  domain: string
): Promise<void> {
  try {
    await supabase
      .from('published_sites')
      .delete()
      .eq('user_id', userId)
      .eq('domain', domain.toLowerCase().trim());
  } catch {
    // Safe ignore if table not yet migrated
  }
}

export async function updateDomainVercelSafe(
  supabase: any,
  domainId: string,
  fields: {
    vercelProjectId: string;
    vercelProjectName: string;
    vercelVerified: boolean;
  }
): Promise<{ domainRow: any | null; needsSqlMigration: boolean }> {
  const { data, error } = await supabase
    .from('domains')
    .update({
      vercel_project_id: fields.vercelProjectId,
      vercel_project_name: fields.vercelProjectName,
      vercel_verified: fields.vercelVerified,
    })
    .eq('id', domainId)
    .select('*')
    .single();

  if (!error) {
    return { domainRow: data, needsSqlMigration: false };
  }

  const msg = String(error.message || '').toLowerCase();
  const code = String((error as any).code || '');
  if (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('vercel_project') ||
    msg.includes('column')
  ) {
    const { data: fallbackRow } = await supabase
      .from('domains')
      .select('*')
      .eq('id', domainId)
      .single();
    return { domainRow: fallbackRow || null, needsSqlMigration: true };
  }

  throw error;
}

export interface ExtensionRegistrationGuide {
  registryName: string;
  portalUrl: string;
  portalLabel: string;
  kind: 'instant' | 'free_registry' | 'icann_registrar';
  summary: string;
  steps: string[];
}

export function getExtensionRegistrationGuide(
  tld: string,
  domain: string
): ExtensionRegistrationGuide {
  const cleanTld = (tld || '').toLowerCase().trim();
  const cleanDom = cleanDomainHost(domain);

  if (isDynv6DomainClient(cleanDom)) {
    return {
      registryName: 'Dynv6 Global DNS Registry',
      portalUrl: 'https://dynv6.com/zones',
      portalLabel: 'Open Dynv6 Zones',
      kind: 'instant',
      summary: `${cleanDom} is provisioned directly via Dynv6 API (${cleanTld}) with instant global DNS.`,
      steps: [
        'Use DNS Records below or Connect to Vercel to publish live A/CNAME/TXT records immediately.',
        'Delegated automatically on ns1.dynv6.com and ns2.dynv6.com.',
      ],
    };
  }

  if (isDesecDomainClient(cleanDom)) {
    return {
      registryName: 'deSEC Global DNS Registry',
      portalUrl: 'https://desec.io/domains',
      portalLabel: 'Open deSEC Portal',
      kind: 'instant',
      summary: `${cleanDom} is provisioned directly via deSEC API (.dedyn.io) with instant global DNSSEC.`,
      steps: [
        'Use DNS Records below or Connect to Vercel to publish live A/CNAME/TXT records immediately.',
        'Delegated automatically on ns1.desec.io and ns2.desec.org.',
      ],
    };
  }

  if (['.qzz.io', '.dpdns.org', '.us.kg', '.xx.kg'].includes(cleanTld)) {
    return {
      registryName: 'DigitalPlat Domain Registry',
      portalUrl: 'https://dash.domain.digitalplat.org/',
      portalLabel: 'Register at DigitalPlat',
      kind: 'free_registry',
      summary: `${cleanTld} is a free DigitalPlat public suffix that supports Cloudflare & Vercel custom nameservers.`,
      steps: [
        `Open DigitalPlat and claim "${cleanDom}" for free.`,
        'Set your Cloudflare or Vercel nameservers in the DigitalPlat dashboard (or connect Cloudflare first to get your 2 nameservers).',
        'Come back here and click "Auto-Fetch Live NS" to confirm propagation.',
      ],
    };
  }

  if (cleanTld === '.eu.org') {
    return {
      registryName: 'EU.org Free Domain Registry',
      portalUrl: 'https://nic.eu.org/arf/',
      portalLabel: 'Open EU.org NIC',
      kind: 'free_registry',
      summary: `${cleanTld} delegates free domains using your authoritative nameservers.`,
      steps: [
        `Prepare your DNS zone first (Cloudflare, Hurricane Electric, or Vercel DNS) for "${cleanDom}".`,
        'Submit your nameservers on nic.eu.org/arf/ and paste them below.',
        'Click "Auto-Fetch Live NS" once EU.org approves delegation.',
      ],
    };
  }

  if (cleanTld === '.is-a.dev') {
    return {
      registryName: 'is-a.dev GitHub Registry',
      portalUrl: 'https://is-a.dev/',
      portalLabel: 'Open is-a.dev Registry',
      kind: 'free_registry',
      summary: '.is-a.dev assigns free developer subdomains via a JSON pull request.',
      steps: [
        `Fork the is-a.dev repository and add "${cleanDom.replace(/\.is-a\.dev$/, '')}.json" with your A/CNAME/NS records.`,
        'Once merged, click "Auto-Fetch Live NS" or inspect propagation in Manage DNS.',
      ],
    };
  }

  if (cleanTld === '.pp.ua') {
    return {
      registryName: 'PP.UA Free Subdomain Registry',
      portalUrl: 'https://pp.ua/',
      portalLabel: 'Open PP.UA Registry',
      kind: 'free_registry',
      summary: '.pp.ua provides free annual subdomains activated with an ICANN-compliant registrar.',
      steps: [
        `Claim "${cleanDom}" via a supported .pp.ua registrar and verify activation.`,
        'Point nameservers to Cloudflare or your host and click "Auto-Fetch Live NS" below.',
      ],
    };
  }

  if (['.uk.to', '.us.to', '.fr.to', '.uk.ms', '.de.cool', '.ch.tc'].includes(cleanTld)) {
    return {
      registryName: 'FreeDNS Open Subdomain Registry',
      portalUrl: 'https://freedns.afraid.org/subdomain/',
      portalLabel: 'Open FreeDNS Registry',
      kind: 'free_registry',
      summary: `${cleanTld} is a free community DNS suffix managed through FreeDNS.`,
      steps: [
        `Claim "${cleanDom}" in FreeDNS and add your A or CNAME target (e.g. 216.198.79.1 or cname.vercel-dns.com).`,
        'Return here and click "Auto-Fetch Live NS" to sync live status.',
      ],
    };
  }

  if (cleanTld === '.ng' || cleanTld.endsWith('.ng')) {
    return {
      registryName: 'NiRA Accredited .ng Registrar',
      portalUrl: 'https://register.ng/',
      portalLabel: 'Browse .ng Registrars',
      kind: 'icann_registrar',
      summary: `${cleanTld} domains require official registration with a NiRA-accredited .ng registrar before global DNS resolves.`,
      steps: [
        `Register "${cleanDom}" through any NiRA-accredited registrar.`,
        'Set custom nameservers (Cloudflare or Vercel DNS) in your registrar dashboard.',
        'Paste those nameservers below or click "Auto-Fetch Live NS" once active.',
      ],
    };
  }

  if (cleanTld.endsWith('.pages.dev') || cleanTld.endsWith('.workers.dev') || cleanTld.endsWith('.vercel.app') || cleanTld.endsWith('.github.io') || cleanTld.endsWith('.netlify.app')) {
    return {
      registryName: 'Platform Hosting Subdomain',
      portalUrl: cleanTld.includes('vercel')
        ? 'https://vercel.com/dashboard'
        : cleanTld.includes('github')
          ? 'https://pages.github.com/'
          : cleanTld.includes('netlify')
            ? 'https://app.netlify.com/'
            : 'https://dash.cloudflare.com/',
      portalLabel: 'Open Platform Dashboard',
      kind: 'free_registry',
      summary: `${cleanDom} is hosted directly by the edge platform owning ${cleanTld}.`,
      steps: [
        `Deploy or assign "${cleanDom}" inside your platform project settings.`,
        'Use "Auto-Fetch Live NS" or "Manage DNS" to inspect live A/CNAME propagation.',
      ],
    };
  }

  return {
    registryName: 'Official ICANN Domain Registrar',
    portalUrl: 'https://www.cloudflare.com/products/registrar/',
    portalLabel: 'Register at Registrar (Cloudflare / Porkbun / Namecheap)',
    kind: 'icann_registrar',
    summary: `${cleanTld} is an official ICANN/IANA top-level domain registered externally at any accredited registrar.`,
    steps: [
      `Register "${cleanDom}" at Cloudflare Registrar, Porkbun, Namecheap, or your preferred registrar.`,
      'Point its nameservers to Cloudflare or Vercel DNS in your registrar control panel.',
      'Paste those nameservers below or click "Auto-Fetch Live NS" to manage records and SSL here.',
    ],
  };
}

export async function keepAliveAppRealTime(): Promise<{
  ok: boolean;
  supabaseActive?: boolean;
}> {
  try {
    return await fetchJson(`/api/health?keepalive=1&_t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
  } catch {
    return { ok: false, supabaseActive: false };
  }
}




