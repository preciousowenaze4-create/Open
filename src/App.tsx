import React, { useState, useEffect, useCallback, useRef } from 'react';
import { User as SupabaseUser } from '@supabase/supabase-js';
import {
  ensureSupabaseInitialized,
  getSupabaseClient,
  isSupabaseConfigured,
  mapDomainRow,
  mapOrderRow,
  mapProfileRow,
  mapPublishedSiteRow,
  mapTicketRow,
  refreshSupabaseFromServer,
} from './supabase';
import {
  buildWebsiteRealTime,
  keepAliveAppRealTime,
  liveDnsCheckRealTime,
  provisionLiveDomainRealTime,
  savePublishedSiteToSupabase,
} from './utils/api';
import {
  DomainRecord,
  DomainSearchResult,
  PortalSection,
  PublishedSiteRecord,
  ShopOrder,
  SupportTicket,
  UserProfile,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PortalAuthGate } from './components/PortalAuthGate';
import { PortalHeader } from './components/PortalHeader';
import { PortalDrawer } from './components/PortalDrawer';
import { PortalDashboard } from './components/PortalDashboard';
import { MyDomainsView } from './components/MyDomainsView';
import { SearchView } from './components/SearchView';
import { CloudflareConnectModal } from './components/CloudflareConnectModal';
import { MobileTabBar } from './components/MobileTabBar';
import {
  ManageDomainView,
  ManageNameserversView,
  EditContactView,
  RegistrarLockView,
  DomainAddonsView,
  PrivateNameserversView,
  EppCodeView,
} from './components/DomainManagementViews';
import {
  ManageDnsView,
  RenewalsView,
  StoreOrdersView,
  SupportTicketsView,
  AffiliatesView,
  BillingView,
  ServicesView,
  AccountAndApisView,
} from './components/PortalSections';
import { CheckCircle2, ExternalLink, X } from 'lucide-react';

const PERSISTABLE_SECTIONS: Set<PortalSection> = new Set([
  'dashboard',
  'my_domains',
  'register_domain',
  'manage_domain',
  'manage_nameservers',
  'registrar_lock',
  'domain_addons',
  'edit_contact',
  'private_nameservers',
  'epp_code',
  'manage_dns',
  'renewals',
  'services',
  'billing',
  'support',
  'affiliates',
  'store',
  'account',
]);

function PortalAppContent() {
  const [supabaseReady, setSupabaseReady] = useState(isSupabaseConfigured());
  const [supabaseUser, setSupabaseUser] = useState<SupabaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [workspaceError, setWorkspaceError] = useState('');

  const [domains, setDomains] = useState<DomainRecord[]>([]);
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [publishedSites, setPublishedSites] = useState<PublishedSiteRecord[]>([]);

  const [activeSection, setActiveSection] = useState<PortalSection>('dashboard');
  const [activeDomainId, setActiveDomainId] = useState<string>('');
  const [sessionTokensByDomain, setSessionTokensByDomain] = useState<Record<string, string>>({});
  const [desecToken, setDesecToken] = useState('');
  const [dynv6Token, setDynv6Token] = useState('');
  const [duckdnsToken, setDuckdnsToken] = useState('');
  const [cloudflareAccountToken, setCloudflareAccountToken] = useState('');
  const [vercelToken, setVercelToken] = useState('');
  const [hydratedUserId, setHydratedUserId] = useState<string>('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [cloudflareModalDomain, setCloudflareModalDomain] = useState<DomainRecord | null | undefined>(
    undefined
  );
  const [cloudflareModalPrefill, setCloudflareModalPrefill] = useState<string>('');
  const [acquiringDomain, setAcquiringDomain] = useState<string | null>(null);
  const [claimError, setClaimError] = useState('');
  const [toast, setToast] = useState('');
  const [toastVariant, setToastVariant] = useState<'success' | 'error'>('success');
  const [toastLink, setToastLink] = useState('');

  const loadUserWorkspace = useCallback(async (userId: string) => {
    let supabase = getSupabaseClient();
    if (!supabase) return;
    setWorkspaceError('');

    let [profileRes, domainsRes, ordersRes, ticketsRes, sitesRes] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      supabase.from('domains').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      supabase.from('orders').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      supabase.from('tickets').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      supabase
        .from('published_sites')
        .select('*')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false }),
    ]);

    if (profileRes.error?.message?.toLowerCase().includes('api key')) {
      const refreshed = await refreshSupabaseFromServer();
      if (refreshed && refreshed !== supabase) {
        supabase = refreshed;
        [profileRes, domainsRes, ordersRes, ticketsRes, sitesRes] = await Promise.all([
          supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
          supabase.from('domains').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
          supabase.from('orders').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
          supabase.from('tickets').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
          supabase
            .from('published_sites')
            .select('*')
            .eq('user_id', userId)
            .order('updated_at', { ascending: false }),
        ]);
      }
    }

    if (profileRes.error) {
      const errText = profileRes.error.message || 'Could not load Supabase profile.';
      setWorkspaceError(
        errText.toLowerCase().includes('api key')
          ? 'Supabase rejected the API key. Make sure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY belong to the same Supabase project (and use the anon/publishable key, not the secret/service_role key), then redeploy.'
          : errText
      );
      setProfile(null);
    } else if (profileRes.data) {
      setProfile(mapProfileRow(profileRes.data));
    } else {
      setProfile(null);
    }
    setProfileLoaded(true);

    if (domainsRes.data) setDomains(domainsRes.data.map(mapDomainRow));
    if (ordersRes.data) setOrders(ordersRes.data.map(mapOrderRow));
    if (ticketsRes.data) setTickets(ticketsRes.data.map(mapTicketRow));
    if (!sitesRes.error && sitesRes.data) {
      setPublishedSites(sitesRes.data.map(mapPublishedSiteRow));
    }
  }, []);

  // Initialize Supabase (build-time or runtime public config) and listen for Auth state
  useEffect(() => {
    let active = true;
    let subscription: { unsubscribe: () => void } | null = null;

    async function init() {
      const supabase = await ensureSupabaseInitialized();
      if (!active) return;

      if (!supabase) {
        setSupabaseReady(false);
        setAuthReady(true);
        return;
      }

      setSupabaseReady(true);
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!active) return;
      const initialUser = session?.user ?? null;
      setSupabaseUser(initialUser);
      setAuthReady(true);

      if (initialUser) {
        loadUserWorkspace(initialUser.id);
      }

      const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
        const nextUser = nextSession?.user ?? null;
        setSupabaseUser(nextUser);
        setAuthReady(true);
        if (!nextUser) {
          setProfile(null);
          setProfileLoaded(false);
          setDomains([]);
          setOrders([]);
          setTickets([]);
          setPublishedSites([]);
          setSessionTokensByDomain({});
          setDesecToken('');
          setDynv6Token('');
          setDuckdnsToken('');
          setCloudflareAccountToken('');
          setVercelToken('');
          setHydratedUserId('');
        } else {
          loadUserWorkspace(nextUser.id);
        }
      });

      subscription = listener.subscription;
    }

    init();
    return () => {
      active = false;
      subscription?.unsubscribe();
    };
  }, [loadUserWorkspace]);

  // Restore saved workspace view & session tokens when signed in
  useEffect(() => {
    const uid = supabaseUser?.id || '';
    if (!uid) return;

    try {
      const savedView = localStorage.getItem(`openhost_state_${uid}`);
      if (savedView) {
        const parsed = JSON.parse(savedView);
        if (parsed?.activeSection && PERSISTABLE_SECTIONS.has(parsed.activeSection)) {
          setActiveSection(parsed.activeSection);
        }
        if (typeof parsed?.activeDomainId === 'string') {
          setActiveDomainId(parsed.activeDomainId);
        }
      }
    } catch {
      // ignore invalid storage
    }

    try {
      const savedTokens =
        localStorage.getItem(`openhost_tokens_${uid}`) ||
        sessionStorage.getItem(`openhost_tokens_${uid}`);
      if (savedTokens) {
        const parsed = JSON.parse(savedTokens);
        if (parsed?.sessionTokensByDomain && typeof parsed.sessionTokensByDomain === 'object') {
          setSessionTokensByDomain(parsed.sessionTokensByDomain);
        }
        if (typeof parsed?.desecToken === 'string') setDesecToken(parsed.desecToken);
        if (typeof parsed?.dynv6Token === 'string') setDynv6Token(parsed.dynv6Token);
        if (typeof parsed?.duckdnsToken === 'string') setDuckdnsToken(parsed.duckdnsToken);
        if (typeof parsed?.cloudflareAccountToken === 'string') {
          setCloudflareAccountToken(parsed.cloudflareAccountToken);
        }
        if (typeof parsed?.vercelToken === 'string') setVercelToken(parsed.vercelToken);
      }
    } catch {
      // ignore invalid token storage
    }

    setHydratedUserId(uid);
  }, [supabaseUser?.id]);

  // Save workspace view and user-owned provider tokens persistently to localStorage + sessionStorage
  useEffect(() => {
    if (!hydratedUserId) return;
    try {
      localStorage.setItem(
        `openhost_state_${hydratedUserId}`,
        JSON.stringify({ activeSection, activeDomainId })
      );
    } catch {
      // ignore quota error
    }
  }, [hydratedUserId, activeSection, activeDomainId]);

  useEffect(() => {
    if (!hydratedUserId) return;
    const serialized = JSON.stringify({
      sessionTokensByDomain,
      desecToken,
      dynv6Token,
      duckdnsToken,
      cloudflareAccountToken,
      vercelToken,
    });
    try {
      localStorage.setItem(`openhost_tokens_${hydratedUserId}`, serialized);
    } catch {
      // ignore quota error
    }
    try {
      sessionStorage.setItem(`openhost_tokens_${hydratedUserId}`, serialized);
    } catch {
      // ignore quota error
    }
  }, [
    hydratedUserId,
    sessionTokensByDomain,
    desecToken,
    dynv6Token,
    duckdnsToken,
    cloudflareAccountToken,
    vercelToken,
  ]);

  // Real-time Postgres change listeners scoped to the signed-in user
  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase || !authReady || !supabaseUser) return;

    const uid = supabaseUser.id;
    const channel = supabase
      .channel(`openhost-user-${uid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${uid}` },
        () => loadUserWorkspace(uid)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'domains', filter: `user_id=eq.${uid}` },
        () => loadUserWorkspace(uid)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `user_id=eq.${uid}` },
        () => loadUserWorkspace(uid)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tickets', filter: `user_id=eq.${uid}` },
        () => loadUserWorkspace(uid)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'published_sites', filter: `user_id=eq.${uid}` },
        () => loadUserWorkspace(uid)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [authReady, supabaseUser, loadUserWorkspace]);

  const domainsRef = useRef<DomainRecord[]>(domains);
  domainsRef.current = domains;

  // Always-Active Keep-Alive: keeps backend, Supabase DB, Auth session & pending domains active on scroll/touch/visibility
  useEffect(() => {
    const uid = supabaseUser?.id || '';
    if (!authReady) return;

    let lastPingAt = 0;
    let lastDomainCheckAt = 0;
    let inFlight = false;

    const runKeepAlive = async (reason: 'scroll' | 'interval' | 'resume') => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      const throttleMs = reason === 'resume' ? 8000 : 18000;
      if (inFlight || now - lastPingAt < throttleMs) return;

      inFlight = true;
      lastPingAt = now;
      try {
        await keepAliveAppRealTime();

        const supabase = getSupabaseClient();
        if (supabase && uid) {
          await Promise.all([
            supabase.auth.getSession().catch(() => null),
            supabase
              .from('domains')
              .select('id', { count: 'exact', head: true })
              .eq('user_id', uid)
              .then(() => null, () => null),
            supabase
              .from('published_sites')
              .select('domain', { count: 'exact', head: true })
              .eq('user_id', uid)
              .then(() => null, () => null),
          ]);

          if (reason === 'resume') {
            loadUserWorkspace(uid).catch(() => {});
          }

          if (now - lastDomainCheckAt >= 45000) {
            lastDomainCheckAt = now;
            const pendingList = domainsRef.current
              .filter((d) => d.status === 'pending_dns')
              .slice(0, 2);

            for (const dom of pendingList) {
              try {
                const live = await liveDnsCheckRealTime(dom.domain);
                const hasLiveSignals =
                  (live.nameservers && live.nameservers.length > 0) ||
                  (live.records && live.records.length > 0);
                if (hasLiveSignals) {
                  const updates: Record<string, any> = {
                    status: dom.cloudflareZoneId ? 'cloudflare_connected' : 'active',
                  };
                  // Respect user's explicit default nameserver choice
                  if (dom.nameserverMode !== 'default' && live.nameservers && live.nameservers.length > 0) {
                    updates.nameservers = live.nameservers;
                    updates.nameserver_mode = 'custom';
                  }
                  if (live.detectedProvider && !dom.cloudflareAccountLabel) {
                    updates.cloudflare_account_label = live.detectedProvider;
                  }
                  const { data: updatedRow } = await supabase
                    .from('domains')
                    .update(updates)
                    .eq('id', dom.id)
                    .select('*')
                    .single();
                  if (updatedRow) {
                    handleDomainUpdated(mapDomainRow(updatedRow));
                  }
                }
              } catch {
                // ignore background DNS transient check failures
              }
            }
          }
        }

        window.dispatchEvent(new CustomEvent('openhost:wake'));
      } finally {
        inFlight = false;
      }
    };

    const onScrollOrInteract = () => {
      void runKeepAlive('scroll');
    };
    const onVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void runKeepAlive('resume');
      }
    };

    void runKeepAlive('interval');
    const heartbeatTimer = window.setInterval(() => {
      void runKeepAlive('interval');
    }, 45000);

    window.addEventListener('scroll', onScrollOrInteract, { passive: true, capture: true });
    window.addEventListener('wheel', onScrollOrInteract, { passive: true });
    window.addEventListener('touchmove', onScrollOrInteract, { passive: true });
    window.addEventListener('pointerdown', onScrollOrInteract, { passive: true });
    window.addEventListener('keydown', onScrollOrInteract, { passive: true });
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    return () => {
      window.clearInterval(heartbeatTimer);
      window.removeEventListener('scroll', onScrollOrInteract, true);
      window.removeEventListener('wheel', onScrollOrInteract);
      window.removeEventListener('touchmove', onScrollOrInteract);
      window.removeEventListener('pointerdown', onScrollOrInteract);
      window.removeEventListener('keydown', onScrollOrInteract);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    };
  }, [authReady, supabaseUser?.id, loadUserWorkspace]);

  const activeDomainObj = domains.find((d) => d.id === activeDomainId) || domains[0] || null;

  const handleDomainUpdated = (updated: DomainRecord) => {
    setDomains((prev) =>
      prev.some((d) => d.id === updated.id)
        ? prev.map((d) => (d.id === updated.id ? updated : d))
        : [updated, ...prev]
    );
    setActiveDomainId((curr) => curr || updated.id);
  };

  const handleDomainDeleted = (domainId: string, domainName?: string) => {
    setDomains((prev) => prev.filter((d) => d.id !== domainId));
    if (domainName) {
      const low = domainName.toLowerCase();
      setOrders((prev) => prev.filter((o) => o.domain.toLowerCase() !== low));
      setPublishedSites((prev) => prev.filter((s) => s.domain.toLowerCase() !== low));
    }
    setActiveDomainId((curr) => (curr === domainId ? '' : curr));
  };

  const handleSitePublished = (site: PublishedSiteRecord) => {
    setPublishedSites((prev) =>
      prev.some((s) => s.domain === site.domain)
        ? prev.map((s) => (s.domain === site.domain ? site : s))
        : [site, ...prev]
    );
  };

  const handleSiteDeleted = (domainName: string) => {
    const low = domainName.toLowerCase();
    setPublishedSites((prev) => prev.filter((s) => s.domain.toLowerCase() !== low));
  };

  const handleOrderCreated = (order: ShopOrder) => {
    setOrders((prev) =>
      prev.some((o) => o.id === order.id) ? prev : [order, ...prev]
    );
  };

  const handleOrderUpdated = (order: ShopOrder) => {
    setOrders((prev) =>
      prev.some((o) => o.id === order.id)
        ? prev.map((o) => (o.id === order.id ? order : o))
        : [order, ...prev]
    );
  };

  const handleOrderDeleted = (orderId: string) => {
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
  };

  const handleTicketCreated = (ticket: SupportTicket) => {
    setTickets((prev) => [ticket, ...prev]);
  };

  const handleTicketUpdated = (ticket: SupportTicket) => {
    setTickets((prev) => prev.map((t) => (t.id === ticket.id ? ticket : t)));
  };

  const handleSaveSessionToken = (domainId: string, token: string) => {
    setSessionTokensByDomain((prev) => ({ ...prev, [domainId]: token }));
  };

  const handleSelectDomainAction = (domain: DomainRecord, section: PortalSection) => {
    setActiveDomainId(domain.id);
    setActiveSection(section);
  };

  // Tap "Get Domain" -> Provision live DNS zone remotely FIRST, then persist to Supabase
  const handleGetDomain = async (result: DomainSearchResult) => {
    setClaimError('');
    const supabase = getSupabaseClient();
    if (!supabase || !supabaseUser) {
      const msg = 'Please sign in first so OpenHost can save this domain to your dashboard.';
      setClaimError(msg);
      setToastVariant('error');
      setToast(msg);
      setTimeout(() => setToast(''), 6000);
      return;
    }

    const existing = domains.find((d) => d.domain.toLowerCase() === result.domain.toLowerCase());
    if (existing) {
      setToastVariant('success');
      setToast(`${existing.domain} is already in your account.`);
      setTimeout(() => setToast(''), 4000);
      setActiveDomainId(existing.id);
      setActiveSection('manage_nameservers');
      return;
    }

    if (result.registrationType !== 'live_api') {
      setCloudflareModalPrefill(result.domain);
      setCloudflareModalDomain(null);
      return;
    }

    setAcquiringDomain(result.domain);
    const domainId = `dom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nextYear = `${new Date().getFullYear() + 1}-12-31`;

    try {
      const prov = await provisionLiveDomainRealTime({
        domain: result.domain,
        desecToken: desecToken || undefined,
        dynv6Token: dynv6Token || undefined,
        duckdnsToken: duckdnsToken || undefined,
        cloudflareToken: cloudflareAccountToken || undefined,
      });

      if (!prov?.provisionedLive) {
        throw new Error(
          prov?.message ||
            `${result.domain} could not be registered live on global DNS. Try another available domain.`
        );
      }

      const liveNameservers: string[] = Array.isArray(prov.nameservers) ? prov.nameservers : [];
      const resolvedProvider = prov.provider || result.providerLabel;
      const cfRootZone = prov.cloudflareZoneName || prov.rootDomain || null;

      let domainRow: any = null;
      const fullInsert = await supabase
        .from('domains')
        .insert({
          id: domainId,
          user_id: supabaseUser.id,
          domain: result.domain,
          name: result.name,
          tld: result.tld,
          provider_label: resolvedProvider,
          status: 'active',
          cloudflare_zone_name: cfRootZone,
          cloudflare_nameservers: cfRootZone ? liveNameservers : [],
          nameserver_mode: 'default',
          nameservers: liveNameservers,
          cloudflare_account_label: resolvedProvider,
          registrar_lock: true,
          expires_at: nextYear,
          auto_renew: true,
        })
        .select('*')
        .single();

      if (!fullInsert.error && fullInsert.data) {
        domainRow = fullInsert.data;
      } else if (fullInsert.error?.code === '23505') {
        const existingLookup = await supabase
          .from('domains')
          .select('*')
          .eq('user_id', supabaseUser.id)
          .eq('domain', result.domain)
          .maybeSingle();
        if (existingLookup.data) {
          domainRow = existingLookup.data;
        } else {
          throw fullInsert.error;
        }
      } else {
        // Fallback minimal insert in case an older Supabase table schema lacks newer optional columns
        const minimalInsert = await supabase
          .from('domains')
          .insert({
            id: domainId,
            user_id: supabaseUser.id,
            domain: result.domain,
            name: result.name,
            tld: result.tld,
            provider_label: resolvedProvider,
            status: 'active',
            nameserver_mode: 'default',
            nameservers: liveNameservers,
            registrar_lock: true,
            expires_at: nextYear,
            auto_renew: true,
          })
          .select('*')
          .single();

        if (minimalInsert.error || !minimalInsert.data) {
          throw fullInsert.error || minimalInsert.error;
        }
        domainRow = minimalInsert.data;
      }

      const mappedDomain = mapDomainRow(domainRow);
      setDomains((prev) =>
        prev.some((d) => d.id === mappedDomain.id) ? prev : [mappedDomain, ...prev]
      );
      setActiveDomainId(mappedDomain.id);

      // Record $0 order cleanly without ever rolling back a live claimed domain
      try {
        const orderRes = await supabase
          .from('orders')
          .insert({
            id: orderId,
            user_id: supabaseUser.id,
            domain: result.domain,
            amount_label: '$0.00 Free',
            status: 'completed',
          })
          .select('*')
          .single();
        if (!orderRes.error && orderRes.data) {
          const mappedOrder = mapOrderRow(orderRes.data);
          setOrders((prev) =>
            prev.some((o) => o.id === mappedOrder.id) ? prev : [mappedOrder, ...prev]
          );
        }
      } catch {
        // Non-fatal order logging
      }

      setToastVariant('success');
      setToast(
        `${result.domain} is LIVE globally (${liveNameservers.join(', ')}). Added to your dashboard.`
      );
      setTimeout(() => setToast(''), 7000);
      setActiveSection('manage_dns');
    } catch (err: any) {
      const msg = err?.message || 'Could not register domain on live DNS right now.';
      setClaimError(msg);
      setToastVariant('error');
      setToast(msg);
      setTimeout(() => setToast(''), 7000);
    } finally {
      setAcquiringDomain(null);
    }
  };

  // Build free website directly from My Domains "Site" button
  const handleBuildSiteQuick = async (domain: DomainRecord) => {
    if (!profile) return;
    setToast(`Publishing website for ${domain.domain}...`);
    setToastLink('');
    try {
      const data = await buildWebsiteRealTime({
        domain: domain.domain,
        businessName: domain.name,
        description: `Website hosted on ${domain.domain}`,
        ownerName: profile.displayName,
      });

      const supabase = getSupabaseClient();
      if (supabase) {
        const saved = await savePublishedSiteToSupabase(supabase, {
          userId: profile.uid,
          domainId: domain.id,
          domain: domain.domain,
          title: data.title,
          description: data.description,
          htmlContent: data.htmlContent,
          siteUrl: data.siteUrl,
        });
        if (saved.domainRow) handleDomainUpdated(mapDomainRow(saved.domainRow));
        if (saved.siteRow) handleSitePublished(mapPublishedSiteRow(saved.siteRow));
      }

      setToast(`Website published for ${domain.domain}!`);
      setToastLink(data.siteUrl);
      setTimeout(() => {
        setToast('');
        setToastLink('');
      }, 8000);
    } catch (err: any) {
      setToast(err.message || 'Could not publish website.');
      setToastLink('');
      setTimeout(() => setToast(''), 4000);
    }
  };

  const handleSelectSection = (section: PortalSection) => {
    if (section === 'transfer_cloudflare') {
      setCloudflareModalDomain(activeDomainObj);
      return;
    }
    setActiveSection(section);
  };

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
  };

  if (!authReady || !supabaseReady || !supabaseUser || (profileLoaded && !profile)) {
    return (
      <PortalAuthGate
        supabaseUser={supabaseUser}
        profile={profile}
        authReady={authReady && (!supabaseReady || !supabaseUser || profileLoaded)}
        supabaseReady={supabaseReady}
        workspaceError={workspaceError}
        onProfileCreated={(created) => {
          setWorkspaceError('');
          setProfile(created);
        }}
      />
    );
  }

  if (!profile) {
    return (
      <PortalAuthGate
        supabaseUser={supabaseUser}
        profile={null}
        authReady={false}
        supabaseReady={supabaseReady}
        workspaceError={workspaceError}
        onProfileCreated={() => {}}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col pb-16 md:pb-0">
      <PortalHeader
        profile={profile}
        domains={domains}
        cartCount={orders.length}
        onToggleDrawer={() => setDrawerOpen(true)}
        onNavigate={handleSelectSection}
        onOpenCloudflareConnect={() => setCloudflareModalDomain(activeDomainObj)}
        onSelectDomainForAction={handleSelectDomainAction}
        onSignOut={handleSignOut}
      />

      <PortalDrawer
        isOpen={drawerOpen}
        activeSection={activeSection}
        domainsCount={domains.length}
        onSelectSection={handleSelectSection}
        onClose={() => setDrawerOpen(false)}
      />

      {toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-xl">
          <div
            className={`${
              toastVariant === 'error'
                ? 'bg-red-50 border-red-300 text-red-900'
                : 'bg-blue-50 border-blue-200 text-blue-900'
            } border px-4 py-3 rounded-xl shadow-lg flex items-center justify-between gap-3 text-xs font-medium`}
          >
            <span className="flex items-center gap-2 flex-wrap">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${
                  toastVariant === 'error' ? 'text-red-600' : 'text-blue-600'
                }`}
              />
              <span>{toast}</span>
              {toastLink && (
                <a
                  href={toastLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700"
                >
                  <span>Open Site</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                setToast('');
                setToastLink('');
              }}
              className="text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {activeSection === 'dashboard' && (
          <PortalDashboard
            profile={profile}
            domains={domains}
            tickets={tickets}
            onNavigate={handleSelectSection}
            onSelectDomainAction={handleSelectDomainAction}
            onOpenCloudflare={(d) => setCloudflareModalDomain(d || activeDomainObj)}
            onDomainUpdated={handleDomainUpdated}
            onSitePublished={handleSitePublished}
          />
        )}

        {activeSection === 'services' && (
          <ServicesView
            profile={profile}
            domains={domains}
            publishedSites={publishedSites}
            activeDomain={activeDomainObj}
            onSelectDomain={(d) => setActiveDomainId(d.id)}
            onNavigate={handleSelectSection}
            onDomainUpdated={handleDomainUpdated}
            onSitePublished={handleSitePublished}
            onSiteDeleted={handleSiteDeleted}
            sessionTokensByDomain={sessionTokensByDomain}
            cloudflareAccountToken={cloudflareAccountToken}
            desecToken={desecToken}
            dynv6Token={dynv6Token}
            duckdnsToken={duckdnsToken}
            vercelToken={vercelToken}
            onSaveVercelToken={setVercelToken}
          />
        )}

        {activeSection === 'my_domains' && (
          <MyDomainsView
            domains={domains}
            onAddNew={() => setActiveSection('register_domain')}
            onOpenCloudflare={(d) => {
              setActiveDomainId(d.id);
              setCloudflareModalDomain(d);
            }}
            onSelectDomainAction={handleSelectDomainAction}
            onNavigate={handleSelectSection}
            onBuildSite={handleBuildSiteQuick}
            onDomainUpdated={handleDomainUpdated}
            onDomainDeleted={handleDomainDeleted}
            desecToken={desecToken}
            dynv6Token={dynv6Token}
            duckdnsToken={duckdnsToken}
            cloudflareAccountToken={cloudflareAccountToken}
          />
        )}

        {activeSection === 'manage_domain' && (
          <ManageDomainView
            domains={domains}
            activeDomain={activeDomainObj}
            onSelectDomain={(d) => setActiveDomainId(d.id)}
            onOpenCloudflare={(d) => {
              setActiveDomainId(d.id);
              setCloudflareModalDomain(d);
            }}
            onNavigate={handleSelectSection}
            onBuildSite={handleBuildSiteQuick}
            onDomainUpdated={handleDomainUpdated}
            sessionToken={activeDomainObj ? sessionTokensByDomain[activeDomainObj.id] : undefined}
            cloudflareAccountToken={cloudflareAccountToken}
            desecToken={desecToken}
            onSaveDesecToken={setDesecToken}
            dynv6Token={dynv6Token}
            onSaveDynv6Token={setDynv6Token}
            duckdnsToken={duckdnsToken}
            vercelToken={vercelToken}
            onSaveVercelToken={setVercelToken}
          />
        )}

        {activeSection === 'manage_nameservers' && (
          <ManageNameserversView
            domains={domains}
            activeDomain={activeDomainObj}
            onSelectDomain={(d) => setActiveDomainId(d.id)}
            onOpenCloudflare={(d) => {
              setActiveDomainId(d.id);
              setCloudflareModalDomain(d);
            }}
            onNavigate={handleSelectSection}
            onDomainUpdated={handleDomainUpdated}
            sessionToken={activeDomainObj ? sessionTokensByDomain[activeDomainObj.id] : undefined}
            cloudflareAccountToken={cloudflareAccountToken}
            desecToken={desecToken}
            onSaveDesecToken={setDesecToken}
            dynv6Token={dynv6Token}
            onSaveDynv6Token={setDynv6Token}
            duckdnsToken={duckdnsToken}
          />
        )}

        {activeSection === 'edit_contact' && (
          <EditContactView
            domains={domains}
            activeDomain={activeDomainObj}
            defaultName={profile.displayName}
            defaultEmail={profile.email}
            onSelectDomain={(d) => setActiveDomainId(d.id)}
            onNavigate={handleSelectSection}
            onDomainUpdated={handleDomainUpdated}
          />
        )}

        {activeSection === 'registrar_lock' && (
          <RegistrarLockView
            domains={domains}
            activeDomain={activeDomainObj}
            onSelectDomain={(d) => setActiveDomainId(d.id)}
            onNavigate={handleSelectSection}
            onDomainUpdated={handleDomainUpdated}
          />
        )}

        {activeSection === 'domain_addons' && (
          <DomainAddonsView
            domains={domains}
            activeDomain={activeDomainObj}
            onSelectDomain={(d) => setActiveDomainId(d.id)}
            onOpenCloudflare={(d) => {
              setActiveDomainId(d.id);
              setCloudflareModalDomain(d);
            }}
            onBuildSite={handleBuildSiteQuick}
            onNavigate={handleSelectSection}
          />
        )}

        {activeSection === 'private_nameservers' && (
          <PrivateNameserversView
            domains={domains}
            activeDomain={activeDomainObj}
            onSelectDomain={(d) => setActiveDomainId(d.id)}
            onNavigate={handleSelectSection}
            onDomainUpdated={handleDomainUpdated}
          />
        )}

        {activeSection === 'epp_code' && (
          <EppCodeView
            domains={domains}
            activeDomain={activeDomainObj}
            onSelectDomain={(d) => setActiveDomainId(d.id)}
            onNavigate={handleSelectSection}
            onDomainUpdated={handleDomainUpdated}
          />
        )}

        {activeSection === 'register_domain' && (
          <SearchView
            onGetDomain={handleGetDomain}
            onConnectExistingDomain={(domainName) => {
              setCloudflareModalPrefill(domainName);
              setCloudflareModalDomain(null);
            }}
            acquiringDomain={acquiringDomain}
            claimError={claimError}
            onClearClaimError={() => setClaimError('')}
            onNavigate={handleSelectSection}
            ownedDomains={domains.map((d) => d.domain)}
            desecToken={desecToken}
            onSaveDesecToken={setDesecToken}
            dynv6Token={dynv6Token}
            onSaveDynv6Token={setDynv6Token}
            duckdnsToken={duckdnsToken}
            cloudflareToken={cloudflareAccountToken}
          />
        )}

        {activeSection === 'manage_dns' && (
          <ManageDnsView
            domains={domains}
            activeDomainName={activeDomainObj?.domain}
            onOpenCloudflare={(d) => {
              setActiveDomainId(d.id);
              setCloudflareModalDomain(d);
            }}
            onSelectDomainAction={handleSelectDomainAction}
            onNavigate={handleSelectSection}
            sessionTokensByDomain={sessionTokensByDomain}
            cloudflareAccountToken={cloudflareAccountToken}
            desecToken={desecToken}
            onSaveDesecToken={setDesecToken}
            dynv6Token={dynv6Token}
            onSaveDynv6Token={setDynv6Token}
            duckdnsToken={duckdnsToken}
          />
        )}

        {activeSection === 'renewals' && (
          <RenewalsView
            domains={domains}
            onNavigate={handleSelectSection}
            onDomainUpdated={handleDomainUpdated}
          />
        )}

        {activeSection === 'store' && (
          <StoreOrdersView
            orders={orders}
            domains={domains}
            onOpenCloudflare={(d) => {
              setActiveDomainId(d.id);
              setCloudflareModalDomain(d);
            }}
            onSelectDomainAction={handleSelectDomainAction}
            onNavigate={handleSelectSection}
            onOrderDeleted={handleOrderDeleted}
          />
        )}

        {activeSection === 'billing' && (
          <BillingView
            profile={profile}
            orders={orders}
            domains={domains}
            onNavigate={handleSelectSection}
            onSelectDomainAction={handleSelectDomainAction}
            onOrderCreated={handleOrderCreated}
          />
        )}

        {activeSection === 'support' && (
          <SupportTicketsView
            profile={profile}
            tickets={tickets}
            onNavigate={handleSelectSection}
            onTicketCreated={handleTicketCreated}
            onTicketUpdated={handleTicketUpdated}
          />
        )}

        {activeSection === 'affiliates' && (
          <AffiliatesView profile={profile} onNavigate={handleSelectSection} />
        )}

        {activeSection === 'account' && (
          <AccountAndApisView
            profile={profile}
            onProfileUpdated={setProfile}
            onNavigate={handleSelectSection}
            vercelToken={vercelToken}
            onSaveVercelToken={setVercelToken}
            cloudflareAccountToken={cloudflareAccountToken}
            onSaveCloudflareAccountToken={setCloudflareAccountToken}
            dynv6Token={dynv6Token}
            onSaveDynv6Token={setDynv6Token}
            duckdnsToken={duckdnsToken}
            onSaveDuckdnsToken={setDuckdnsToken}
            desecToken={desecToken}
            onSaveDesecToken={setDesecToken}
            onClearAllPersonalTokens={() => {
              setSessionTokensByDomain({});
              setVercelToken('');
              setCloudflareAccountToken('');
              setDynv6Token('');
              setDuckdnsToken('');
              setDesecToken('');
              const uid = hydratedUserId || supabaseUser?.id || '';
              if (uid) {
                try {
                  localStorage.removeItem(`openhost_tokens_${uid}`);
                  sessionStorage.removeItem(`openhost_tokens_${uid}`);
                } catch {
                  // ignore storage errors
                }
              }
            }}
          />
        )}
      </main>

      {cloudflareModalDomain !== undefined && (
        <CloudflareConnectModal
          domains={domains}
          initialDomain={cloudflareModalDomain}
          initialCustomDomain={cloudflareModalPrefill}
          sessionTokensByDomain={sessionTokensByDomain}
          cloudflareAccountToken={cloudflareAccountToken}
          desecToken={desecToken}
          dynv6Token={dynv6Token}
          duckdnsToken={duckdnsToken}
          onSaveSessionToken={handleSaveSessionToken}
          onOpenNameservers={(d) => handleSelectDomainAction(d, 'manage_nameservers')}
          onDomainUpdated={handleDomainUpdated}
          onOrderCreated={handleOrderCreated}
          onOrderUpdated={handleOrderUpdated}
          onClose={() => {
            setCloudflareModalDomain(undefined);
            setCloudflareModalPrefill('');
          }}
        />
      )}

      <MobileTabBar
        activeSection={activeSection}
        onNavigate={handleSelectSection}
        domainsCount={domains.length}
        cartCount={orders.length}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PortalAppContent />
    </ErrorBoundary>
  );
}
