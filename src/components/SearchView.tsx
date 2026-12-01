import React, { useState, useEffect, useRef, useMemo } from 'react';
import { DomainSearchCategory, DomainSearchResult, PortalSection } from '../types';
import {
  getTldCatalogRealTime,
  searchDomainsRealTime,
  TldCatalogResponse,
} from '../utils/api';
import { getSupabaseClient } from '../supabase';
import {
  Search,
  Globe,
  Check,
  ArrowRight,
  Loader2,
  Zap,
  Copy,
  ChevronDown,
  Link2,
  X,
} from 'lucide-react';

interface SearchViewProps {
  onGetDomain: (result: DomainSearchResult) => Promise<void>;
  onConnectExistingDomain?: (domainName: string) => void;
  acquiringDomain: string | null;
  claimError?: string;
  onClearClaimError?: () => void;
  onNavigate: (sec: PortalSection) => void;
  ownedDomains?: string[];
  desecToken?: string;
  onSaveDesecToken?: (token: string) => void;
  dynv6Token?: string;
  onSaveDynv6Token?: (token: string) => void;
  duckdnsToken?: string;
  cloudflareToken?: string;
}

export const SearchView: React.FC<SearchViewProps> = ({
  onGetDomain,
  onConnectExistingDomain,
  acquiringDomain,
  claimError = '',
  onClearClaimError,
  onNavigate,
  ownedDomains = [],
  desecToken = '',
  onSaveDesecToken,
  dynv6Token = '',
  onSaveDynv6Token,
  duckdnsToken = '',
  cloudflareToken = '',
}) => {
  const [appName, setAppName] = useState('');
  const [tldFilter, setTldFilter] = useState('');
  const [searchCategory, setSearchCategory] = useState<DomainSearchCategory | ''>('');
  const [catalog, setCatalog] = useState<TldCatalogResponse | null>(null);
  const [results, setResults] = useState<DomainSearchResult[]>([]);
  const [selectedPreview, setSelectedPreview] = useState<DomainSearchResult | null>(null);
  const [copiedDomain, setCopiedDomain] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [nextCursor, setNextCursor] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [totalExtensions, setTotalExtensions] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const loadMoreTriggerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void onSaveDesecToken;
    void onSaveDynv6Token;

    let active = true;
    getTldCatalogRealTime({
      cloudflareToken: cloudflareToken || undefined,
      duckdnsToken: duckdnsToken || undefined,
      desecToken: desecToken || undefined,
    })
      .then((res) => {
        if (!active) return;
        setCatalog(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [cloudflareToken, duckdnsToken, desecToken, onSaveDesecToken, onSaveDynv6Token]);

  const allDropdownTlds = useMemo(() => {
    if (!catalog) return new Set<string>();
    return new Set([
      ...catalog.instant.map((t) => t.tld),
      ...catalog.openFree.map((t) => t.tld),
      ...catalog.globalIcann.map((t) => t.tld),
    ]);
  }, [catalog]);

  const normalizedFilter = useMemo(() => {
    const clean = tldFilter.trim().toLowerCase().replace(/^https?:\/\//i, '');
    if (!clean) return '';
    return clean.startsWith('.') ? clean : `.${clean}`;
  }, [tldFilter]);

  const dropdownValue = useMemo(() => {
    if (!normalizedFilter) {
      if (searchCategory === 'instant_live') return '__instant__';
      if (searchCategory === 'open_free') return '__open_free__';
      if (searchCategory === 'global_icann') return '__global__';
      if (searchCategory === 'cloudflare_sub') return '__cf_sub__';
      if (searchCategory === 'duckdns_live') return '__duckdns__';
      if (searchCategory === 'dynv6_core') return '__dynv6__';
      return '';
    }
    return allDropdownTlds.has(normalizedFilter) ? normalizedFilter : '__custom__';
  }, [normalizedFilter, searchCategory, allDropdownTlds]);

  const effectiveMode: 'free' | 'all' =
    searchCategory === 'instant_live' && !normalizedFilter ? 'free' : 'all';

  useEffect(() => {
    const clean = appName.trim().toLowerCase().replace(/[^a-z0-9.-]/g, '');
    const basePart = clean.split('.')[0] || '';
    if (basePart.length < 2) {
      setResults([]);
      setSelectedPreview(null);
      setError('');
      setHasMore(false);
      setNextCursor(0);
      return;
    }

    const timer = setTimeout(() => {
      runSearch(clean, effectiveMode, 1, 0, normalizedFilter, searchCategory, false);
    }, 260);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    appName,
    normalizedFilter,
    effectiveMode,
    searchCategory,
    dynv6Token,
    duckdnsToken,
    desecToken,
    cloudflareToken,
  ]);

  const filterOutClaimedDomains = async (items: DomainSearchResult[]) => {
    const ownedSet = new Set(ownedDomains.map((d) => d.toLowerCase()));
    let filtered = items.filter((item) => item.available && !ownedSet.has(item.domain.toLowerCase()));

    const supabase = getSupabaseClient();
    if (supabase && filtered.length > 0) {
      try {
        const candidates = filtered.map((f) => f.domain.toLowerCase());
        const { data, error: rpcErr } = await supabase.rpc('filter_claimed_domains', {
          candidates,
        });
        if (!rpcErr && Array.isArray(data) && data.length > 0) {
          const claimedSet = new Set(
            data.map((row: any) => String(row.claimed_domain || '').toLowerCase()).filter(Boolean)
          );
          filtered = filtered.filter((item) => !claimedSet.has(item.domain.toLowerCase()));
        }
      } catch {
        // RPC optional
      }
    }

    return filtered;
  };

  const runSearch = async (
    query: string,
    searchMode: 'free' | 'all',
    targetPage: number,
    cursor: number,
    filter: string,
    category: DomainSearchCategory | '',
    append: boolean
  ) => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (append) setLoadingMore(true);
    else setLoading(true);
    setError('');

    try {
      const data = await searchDomainsRealTime({
        query,
        mode: searchMode,
        domainType: category || undefined,
        page: targetPage,
        cursor,
        limit: 24,
        tldFilter: filter,
        signal: controller.signal,
        dynv6Token: dynv6Token || undefined,
        duckdnsToken: duckdnsToken || undefined,
        desecToken: desecToken || undefined,
        cloudflareToken: cloudflareToken || undefined,
      });

      const cleanBatch = await filterOutClaimedDomains(data.results || []);
      const nextIdx = data.nextCursor ?? cursor + 24;

      setResults((prev) => {
        const base = append ? prev : [];
        const seen = new Set(base.map((b) => b.domain.toLowerCase()));
        const uniqueNew = cleanBatch.filter((c) => {
          const key = c.domain.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        return [...base, ...uniqueNew];
      });
      setPage(targetPage);
      setNextCursor(nextIdx);
      setHasMore(Boolean(data.hasMore));
      setTotalExtensions(data.totalExtensions || 0);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Unable to check domain availability right now.');
      }
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  const handleLoadMore = () => {
    const clean = appName.trim().toLowerCase().replace(/[^a-z0-9.-]/g, '');
    const basePart = clean.split('.')[0] || '';
    if (basePart.length >= 2 && hasMore && !loadingMore && !loading) {
      runSearch(clean, effectiveMode, page + 1, nextCursor, normalizedFilter, searchCategory, true);
    }
  };

  // Auto-continue loading available domains whenever user scrolls near bottom
  useEffect(() => {
    const target = loadMoreTriggerRef.current;
    if (!target || !hasMore || loadingMore || loading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          handleLoadMore();
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(target);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, loadingMore, loading, nextCursor, page, appName, effectiveMode, normalizedFilter, searchCategory]);

  const handleCopyDomain = (domainName: string) => {
    navigator.clipboard.writeText(domainName);
    setCopiedDomain(domainName);
    setTimeout(() => setCopiedDomain((curr) => (curr === domainName ? null : curr)), 1800);
  };

  const renderResultActions = (item: DomainSearchResult) => {
    const isAcquiring = acquiringDomain === item.domain;
    if (item.registrationType === 'live_api') {
      return (
        <button
          type="button"
          onClick={() => {
            onClearClaimError?.();
            void onGetDomain(item);
          }}
          disabled={Boolean(acquiringDomain)}
          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          {isAcquiring ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Claiming Live...</span>
            </>
          ) : (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>Get Domain</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      );
    }

    return (
      <div className="flex flex-wrap items-center gap-2">
        {onConnectExistingDomain && (
          <button
            type="button"
            onClick={() => onConnectExistingDomain(item.domain)}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Connect Inside OpenHost</span>
          </button>
        )}
      </div>
    );
  };

  const hasCloudflareRoots = (catalog?.cloudflareSharedDomains?.length || 0) > 0;
  const hasDuckdns = Boolean(duckdnsToken.trim());

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="text-xs text-slate-500 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="hover:text-blue-600 cursor-pointer"
        >
          Portal Home
        </button>
        <span>/</span>
        <button
          type="button"
          onClick={() => onNavigate('my_domains')}
          className="hover:text-blue-600 cursor-pointer"
        >
          Domains
        </button>
        <span>/</span>
        <span className="text-blue-600 font-medium">Find Domain</span>
      </div>

      {/* Unified Live Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
              Find &amp; Claim a Free Live Domain
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              1-click free domains claimed and managed 100% inside OpenHost with live global DNS &amp; nameservers.
            </p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            {results.length > 0 && (
              <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                {results.length} ready to claim
              </span>
            )}
            {onConnectExistingDomain && (
              <button
                type="button"
                onClick={() => onConnectExistingDomain(appName.trim().includes('.') ? appName.trim() : '')}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5 text-blue-600" />
                <span>Already own a domain? Connect Inside OpenHost</span>
              </button>
            )}
          </div>
        </div>

        {/* Single Unified Search Bar: Domain Name + Extension Dropdown + Custom Lookup */}
        <div className="flex flex-col md:flex-row items-stretch bg-slate-50 border border-slate-300 focus-within:border-blue-600 focus-within:bg-white rounded-2xl overflow-hidden transition-colors">
          {/* 1. Domain / Brand Name */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-blue-600 absolute left-3.5 top-3.5 pointer-events-none" />
            <input
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="url"
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              placeholder="Enter domain or app name (e.g. mybrand, shopflow)..."
              className="w-full bg-transparent pl-10 pr-12 py-3 text-sm text-slate-900 placeholder-slate-400 focus:outline-none"
            />
            {loading ? (
              <Loader2 className="w-4 h-4 text-blue-600 animate-spin absolute right-3 top-3.5" />
            ) : (
              appName && (
                <button
                  type="button"
                  onClick={() => setAppName('')}
                  aria-label="Clear domain name"
                  className="p-1 text-slate-400 hover:text-slate-700 absolute right-2.5 top-2.5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )
            )}
          </div>

          <div className="h-px md:h-auto md:w-px bg-slate-200" />

          {/* 2. Dynamic Extension Dropdown (In-App Live Claimable Only) */}
          <div className="relative md:w-56 shrink-0 bg-white/70 md:bg-transparent">
            <select
              aria-label="Select extension"
              value={dropdownValue}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__custom__') return;
                if (val === '__instant__') {
                  setTldFilter('');
                  setSearchCategory('instant_live');
                  return;
                }
                if (val === '__open_free__') {
                  setTldFilter('');
                  setSearchCategory('open_free');
                  return;
                }
                if (val === '__global__') {
                  setTldFilter('');
                  setSearchCategory('global_icann');
                  return;
                }
                if (val === '__cf_sub__') {
                  setTldFilter('');
                  setSearchCategory('cloudflare_sub');
                  return;
                }
                if (val === '__duckdns__') {
                  setTldFilter('');
                  setSearchCategory('duckdns_live');
                  return;
                }
                if (val === '__dynv6__') {
                  setTldFilter('');
                  setSearchCategory('dynv6_core');
                  return;
                }
                setSearchCategory('');
                setTldFilter(val);
              }}
              className="w-full h-full appearance-none bg-transparent pl-3.5 pr-8 py-3 text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none cursor-pointer"
            >
              <option value="">All Extensions (1,500+ Free &amp; Global)</option>
              <option value="__instant__">Instant 1-Click Free ($0 Claim Now)</option>
              <option value="__open_free__">Free Open Suffixes (.qzz.io, .us.kg, .eu.org...)</option>
              <option value="__global__">Global TLDs (.com, .dev, .ng, .io...)</option>
              <option value="__dynv6__">Dynv6 Zones (.dynv6.net &amp; more)</option>
              {hasDuckdns && <option value="__duckdns__">Your DuckDNS (.duckdns.org)</option>}
              {hasCloudflareRoots && <option value="__cf_sub__">Cloudflare Subdomains</option>}
              {catalog && catalog.instant.length > 0 && (
                <optgroup label="Instant 1-Click Live DNS ($0)">
                  {catalog.instant.map((item) => (
                    <option key={`inst-${item.tld}`} value={item.tld}>
                      {item.tld} ($0 Instant)
                    </option>
                  ))}
                </optgroup>
              )}
              {catalog && catalog.openFree.length > 0 && (
                <optgroup label="Free Open Domain Registries ($0)">
                  {catalog.openFree.map((item) => (
                    <option key={`open-${item.tld}`} value={item.tld}>
                      {item.tld} ($0 Open)
                    </option>
                  ))}
                </optgroup>
              )}
              {catalog && catalog.globalIcann.length > 0 && (
                <optgroup label="Global Extensions (.com, .dev, .ng...)">
                  {catalog.globalIcann.map((item) => (
                    <option key={`glob-${item.tld}`} value={item.tld}>
                      {item.tld}
                    </option>
                  ))}
                </optgroup>
              )}
              {dropdownValue === '__custom__' && (
                <option value="__custom__">{normalizedFilter}</option>
              )}
            </select>
            <ChevronDown className="w-4 h-4 text-slate-500 absolute right-3 top-3.5 pointer-events-none" />
          </div>

          <div className="h-px md:h-auto md:w-px bg-slate-200" />

          {/* 3. Filter Extension or Check Owned External Domain */}
          <div className="relative md:w-48 shrink-0">
            <input
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-label="Filter extension"
              value={tldFilter}
              onChange={(e) => {
                setSearchCategory('');
                setTldFilter(e.target.value);
              }}
              placeholder="Filter .dev, .ng, .dynv6.net"
              className="w-full bg-transparent pl-3.5 pr-8 py-3 text-xs sm:text-sm font-medium text-slate-900 placeholder-slate-400 focus:outline-none"
            />
            {tldFilter && (
              <button
                type="button"
                onClick={() => setTldFilter('')}
                aria-label="Clear extension"
                className="p-1 text-slate-400 hover:text-slate-700 absolute right-2 top-2.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {(claimError || error) && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs flex items-start justify-between gap-3">
          <span>{claimError || error}</span>
          {claimError && onClearClaimError && (
            <button
              type="button"
              onClick={onClearClaimError}
              className="text-red-500 hover:text-red-800 cursor-pointer shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Selected Domain Action Bar */}
      {selectedPreview && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-semibold text-blue-800">Selected Domain</div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-base font-extrabold text-slate-900 break-all">
                {selectedPreview.name}
                <span className="text-blue-600">{selectedPreview.tld}</span>
              </span>
              <button
                type="button"
                onClick={() => handleCopyDomain(selectedPreview.domain)}
                className="px-2 py-1 bg-white border border-blue-200 hover:bg-blue-50 text-slate-700 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                title={`Copy ${selectedPreview.domain}`}
              >
                {copiedDomain === selectedPreview.domain ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    <span className="text-emerald-700">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
              <span className="text-xs text-slate-600">· {selectedPreview.providerLabel}</span>
            </div>
          </div>
          {renderResultActions(selectedPreview)}
        </div>
      )}

      {!appName.trim() && results.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-2.5">
          <Globe className="w-9 h-9 text-blue-600 mx-auto" />
          <div className="text-base font-bold text-slate-900">Instant In-App Domain Claim</div>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Type any name above to claim a free live domain inside OpenHost (
            <strong>.dynv6.net</strong>, <strong>.v6.rocks</strong>, <strong>.dns.army</strong>,{' '}
            {hasDuckdns && <><strong>.duckdns.org</strong>, </>}
            {hasCloudflareRoots && catalog?.cloudflareSharedDomains?.slice(0, 2).map((root) => (
              <React.Fragment key={root}>
                <strong>.{root}</strong>,{' '}
              </React.Fragment>
            ))}
            and more) — or connect an existing domain without leaving your portal.
          </p>
        </div>
      )}

      {!loading && appName.trim().length >= 2 && results.length === 0 && !error && (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <div className="text-sm font-semibold text-slate-800">
            No unclaimed free domains matched this filter.
          </div>
          {onConnectExistingDomain && (
            <button
              type="button"
              onClick={() => onConnectExistingDomain(appName.trim().includes('.') ? appName.trim() : '')}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 text-blue-600" />
              <span>Connect an Owned Domain Inside OpenHost</span>
            </button>
          )}
          {hasMore && (
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl cursor-pointer"
            >
              {loadingMore ? 'Checking more extensions...' : 'Check Next Batch of Extensions'}
            </button>
          )}
        </div>
      )}

      {results.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-200">
          {results.map((item) => {
            const isCopied = copiedDomain === item.domain;
            const isInstant = item.registrationType === 'live_api';
            const isOpenFree = item.registrationType === 'external_free';
            return (
              <div
                key={item.domain}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setSelectedPreview(item)}
                      className="text-base font-extrabold text-left cursor-pointer break-all hover:opacity-80"
                    >
                      <span className="text-slate-900">{item.name}</span>
                      <span className="text-blue-600">{item.tld}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyDomain(item.domain)}
                      className="p-1 text-slate-400 hover:text-blue-600 rounded-md cursor-pointer"
                      title={`Copy ${item.domain}`}
                      aria-label={`Copy ${item.domain}`}
                    >
                      {isCopied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {isInstant && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                        <Zap className="w-3 h-3" />
                        Instant Free Live
                      </span>
                    )}
                    {isOpenFree && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                        Free Open Registry
                      </span>
                    )}
                    <span className="text-xs text-slate-500">· {item.providerLabel}</span>
                  </div>
                  <div className="text-xs mt-1 flex items-center gap-2 flex-wrap">
                    <span className={isInstant ? 'text-emerald-700 font-semibold' : 'text-slate-600 font-medium'}>
                      {item.dnsStatus}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 justify-between sm:justify-end flex-wrap">
                  <span
                    className={`text-xs font-bold ${
                      isInstant || isOpenFree ? 'text-emerald-700' : 'text-slate-600'
                    }`}
                  >
                    {isInstant
                      ? '$0.00 / Instant Free'
                      : isOpenFree
                        ? '$0.00 Free'
                        : 'Global TLD'}
                  </span>
                  {renderResultActions(item)}
                </div>
              </div>
            );
          })}

          {hasMore && (
            <div ref={loadMoreTriggerRef} className="p-4 bg-slate-50 text-center">
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="px-5 py-2.5 bg-white border border-slate-300 hover:border-slate-400 text-slate-800 text-xs font-semibold rounded-xl cursor-pointer inline-flex items-center gap-2"
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />}
                <span>
                  {loadingMore
                    ? 'Checking more live domains...'
                    : totalExtensions > nextCursor
                      ? `Load More Available Domains (${(totalExtensions - nextCursor).toLocaleString()} left)`
                      : 'Load More Available Domains'}
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
