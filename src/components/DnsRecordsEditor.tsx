import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { getSupabaseClient, mapDnsRecordRow } from '../supabase';
import {
  autoFetchDnsRecordsRealTime,
  deleteCloudflareSubdomainDnsRealTime,
  deleteDesecDnsRecordRealTime,
  deleteDuckdnsDnsRecordRealTime,
  deleteDynv6DnsRecordRealTime,
  fetchJson,
  getDnsRecordTypesRealTime,
  getDomainCapabilitiesRealTime,
  isDesecDomainClient,
  isDuckdnsDomainClient,
  isDynv6DomainClient,
  syncCloudflareSubdomainDnsRealTime,
  syncDesecDnsRecordRealTime,
  syncDuckdnsDnsRecordRealTime,
  syncDynv6DnsRecordRealTime,
  verifyDnsRecordRealTime,
} from '../utils/api';
import { parseRawDnsText, ParsedDnsInput, validateDnsRecordInput } from '../utils/dnsParser';
import { DnsRecordItem, DnsRecordType, DnsRecordTypeOption, DnsRecordVerificationResult, DomainRecord } from '../types';
import {
  Plus,
  Trash2,
  Edit3,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  Check,
  ClipboardPaste,
  RefreshCw,
  FileCode2,
  ChevronDown,
  Search,
  Globe,
  Download,
  Zap,
  X,
} from 'lucide-react';

interface DnsRecordsEditorProps {
  domain: DomainRecord;
  sessionToken?: string;
  cloudflareAccountToken?: string;
  desecToken?: string;
  onSaveDesecToken?: (token: string) => void;
  dynv6Token?: string;
  onSaveDynv6Token?: (token: string) => void;
  duckdnsToken?: string;
  compact?: boolean;
}

function getValuePlaceholder(type: string): string {
  switch (type.toUpperCase()) {
    case 'A':
      return 'IPv4 address from your host (e.g. 216.198.79.1)';
    case 'AAAA':
      return 'IPv6 address from your host';
    case 'CNAME':
      return 'Target hostname from your hosting provider';
    case 'MX':
      return 'Mail server hostname from your email host';
    case 'NS':
      return 'Authoritative nameserver hostname from your provider';
    case 'TXT':
    case 'SPF':
      return 'Verification token or SPF/TXT string';
    case 'SRV':
      return 'Priority Weight Port Target (e.g. 10 5 5060 target.tld)';
    case 'CAA':
      return '0 issue "letsencrypt.org"';
    case 'PTR':
      return 'Canonical target hostname';
    case 'HTTPS':
    case 'SVCB':
      return '1 . alpn="h2,h3"';
    case 'TLSA':
      return '3 1 1 <hex certificate hash>';
    case 'SSHFP':
      return '4 2 <hex fingerprint>';
    case 'DS':
      return 'KeyTag Algorithm DigestType Digest';
    case 'URI':
      return 'Priority Weight "https://target-url"';
    default:
      return `Enter ${type} record value / data...`;
  }
}

interface HostingPreset {
  id: string;
  label: string;
  records: { type: DnsRecordType; host: string; value: string; priority?: number }[];
}

const HOSTING_PRESETS: HostingPreset[] = [
  {
    id: 'vercel',
    label: 'Vercel',
    records: [
      { type: 'A', host: '@', value: '216.198.79.1' },
      { type: 'CNAME', host: 'www', value: 'cname.vercel-dns.com' },
    ],
  },
  {
    id: 'netlify',
    label: 'Netlify',
    records: [
      { type: 'A', host: '@', value: '75.2.60.5' },
      { type: 'CNAME', host: 'www', value: 'apex-loadbalancer.netlify.com' },
    ],
  },
  {
    id: 'render',
    label: 'Render',
    records: [{ type: 'A', host: '@', value: '216.24.57.1' }],
  },
  {
    id: 'github',
    label: 'GitHub Pages',
    records: [
      { type: 'A', host: '@', value: '185.199.108.153' },
      { type: 'A', host: '@', value: '185.199.109.153' },
    ],
  },
  {
    id: 'google_mx',
    label: 'Google Workspace MX',
    records: [
      { type: 'MX', host: '@', value: 'smtp.google.com', priority: 1 },
      { type: 'TXT', host: '@', value: 'v=spf1 include:_spf.google.com ~all' },
    ],
  },
];

export const DnsRecordsEditor: React.FC<DnsRecordsEditorProps> = ({
  domain,
  sessionToken,
  cloudflareAccountToken = '',
  desecToken = '',
  onSaveDesecToken,
  dynv6Token = '',
  onSaveDynv6Token,
  duckdnsToken = '',
  compact = false,
}) => {
  const [records, setRecords] = useState<DnsRecordItem[]>([]);
  const [availableTypes, setAvailableTypes] = useState<DnsRecordTypeOption[]>([
    { type: 'A', code: 1, meaning: 'IPv4 host address', category: 'common' },
    { type: 'AAAA', code: 28, meaning: 'IPv6 host address', category: 'common' },
    { type: 'CNAME', code: 5, meaning: 'Canonical name alias', category: 'common' },
    { type: 'TXT', code: 16, meaning: 'Text & verification strings', category: 'common' },
    { type: 'MX', code: 15, meaning: 'Mail exchange server', category: 'common' },
  ]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [recType, setRecType] = useState<DnsRecordType>('A');
  const [typePickerOpen, setTypePickerOpen] = useState(false);
  const [typeSearch, setTypeSearch] = useState('');
  const typePickerRef = useRef<HTMLDivElement | null>(null);

  const [host, setHost] = useState('@');
  const [value, setValue] = useState('');
  const [priority, setPriority] = useState<number>(10);
  const [proxied, setProxied] = useState(false);

  const [showPasteBox, setShowPasteBox] = useState(false);
  const [rawPasteText, setRawPasteText] = useState('');
  const [parsedBatch, setParsedBatch] = useState<ParsedDnsInput[]>([]);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedDomainHeader, setCopiedDomainHeader] = useState(false);
  const [checkingAll, setCheckingAll] = useState(false);
  const [fetchingLive, setFetchingLive] = useState(false);
  const [liveChecks, setLiveChecks] = useState<Record<string, DnsRecordVerificationResult>>({});
  const [serverDesecReady, setServerDesecReady] = useState(false);
  const [serverDynv6Ready, setServerDynv6Ready] = useState(false);
  const [serverDuckdnsReady, setServerDuckdnsReady] = useState(false);
  const [cloudflareSharedRoots, setCloudflareSharedRoots] = useState<string[]>([]);
  const capabilitiesPromiseRef = useRef<Promise<{
    desecConfigured: boolean;
    dynv6Configured: boolean;
    duckdnsConfigured: boolean;
    cloudflareSharedDomains: string[];
  }> | null>(null);
  const autoFetchedDomainIdsRef = useRef<Set<string>>(new Set());
  const autoPollRoundsRef = useRef(0);
  const recordsRef = useRef<DnsRecordItem[]>([]);
  recordsRef.current = records;

  const isDesecDomain = isDesecDomainClient(domain.domain);
  const isDynv6Domain = isDynv6DomainClient(domain.domain);
  const isDuckdnsDomain = isDuckdnsDomainClient(domain.domain);
  const hasCloudflareToken = Boolean(domain.cloudflareZoneId && (sessionToken?.trim() || cloudflareAccountToken.trim()));
  const isCloudflareSubdomain =
    !hasCloudflareToken &&
    !isDesecDomain &&
    !isDynv6Domain &&
    !isDuckdnsDomain &&
    (cloudflareSharedRoots.some((root) => domain.domain.toLowerCase().endsWith(`.${root.toLowerCase()}`)) ||
      Boolean(
        domain.cloudflareZoneName &&
          domain.domain.toLowerCase().endsWith(`.${domain.cloudflareZoneName.toLowerCase()}`)
      ));

  useEffect(() => {
    void onSaveDesecToken;
    void onSaveDynv6Token;
    const p = getDomainCapabilitiesRealTime({
      cloudflareToken: cloudflareAccountToken.trim() || undefined,
    })
      .then((c) => {
        const res = {
          desecConfigured: Boolean(c.desecConfigured),
          dynv6Configured: Boolean(c.dynv6Configured),
          duckdnsConfigured: Boolean(c.duckdnsConfigured),
          cloudflareSharedDomains: Array.isArray(c.cloudflareSharedDomains) ? c.cloudflareSharedDomains : [],
        };
        setServerDesecReady(res.desecConfigured);
        setServerDynv6Ready(res.dynv6Configured);
        setServerDuckdnsReady(res.duckdnsConfigured);
        setCloudflareSharedRoots(res.cloudflareSharedDomains);
        return res;
      })
      .catch(() => ({
        desecConfigured: false,
        dynv6Configured: false,
        duckdnsConfigured: false,
        cloudflareSharedDomains: [],
      }));
    capabilitiesPromiseRef.current = p;
  }, [domain.id, cloudflareAccountToken, onSaveDesecToken, onSaveDynv6Token]);

  useEffect(() => {
    getDnsRecordTypesRealTime()
      .then((res) => {
        if (res.types && res.types.length > 0) {
          setAvailableTypes(res.types);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!typePickerOpen) return;
    const onOutsideClick = (ev: MouseEvent) => {
      if (typePickerRef.current && !typePickerRef.current.contains(ev.target as Node)) {
        setTypePickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [typePickerOpen]);

  const filteredTypeOptions = useMemo(() => {
    const q = typeSearch.trim().toLowerCase();
    if (!q) return availableTypes;
    return availableTypes.filter(
      (opt) =>
        opt.type.toLowerCase().includes(q) ||
        opt.meaning.toLowerCase().includes(q) ||
        String(opt.code) === q
    );
  }, [availableTypes, typeSearch]);

  const selectedTypeMeta = useMemo(
    () =>
      availableTypes.find((t) => t.type.toUpperCase() === recType.toUpperCase()) || {
        type: recType,
        code: 0,
        meaning: 'Custom DNS record type',
        category: 'iana' as const,
      },
    [availableTypes, recType]
  );

  const importLiveFetchedRecords = useCallback(
    async (silent = false, currentList: DnsRecordItem[] = []) => {
      setFetchingLive(true);
      if (!silent) {
        setError('');
        setNotice('');
      }

      try {
        const res = await autoFetchDnsRecordsRealTime({
          domain: domain.domain,
          cloudflareToken: (sessionToken || cloudflareAccountToken) || undefined,
          zoneId: domain.cloudflareZoneId || undefined,
          desecToken: desecToken || undefined,
          dynv6Token: dynv6Token || undefined,
          duckdnsToken: duckdnsToken || undefined,
        });

        const existingKeys = new Set(
          currentList.map(
            (r) =>
              `${r.type.toUpperCase()}|${(r.host || '@').toLowerCase()}|${r.value.trim().toLowerCase()}`
          )
        );

        const toImport = res.records.filter(
          (r) =>
            r.type !== 'SOA' &&
            r.type !== 'NS' &&
            !existingKeys.has(
              `${r.type.toUpperCase()}|${(r.host || '@').toLowerCase()}|${r.value.trim().toLowerCase()}`
            )
        );

        if (toImport.length === 0) {
          if (!silent) {
            setNotice(
              res.records.length > 0
                ? `All ${res.records.length} live DNS records from ${res.detectedProvider} are already synced.`
                : `Checked live DNS for ${domain.domain} (${res.detectedProvider}): no published records found yet.`
            );
            setTimeout(() => setNotice(''), 5500);
          }
          return;
        }

        const supabase = getSupabaseClient();
        if (!supabase) return;
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const userId = session?.user?.id || domain.userId;

        const rowsToInsert = toImport.map((r, idx) => ({
          id: `dns_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          user_id: userId,
          domain_id: domain.id,
          domain: domain.domain,
          record_type: r.type,
          host: r.host || '@',
          value: r.value,
          ttl: r.ttl || 300,
          priority: r.priority ?? null,
          proxied: Boolean(r.proxied),
          cloudflare_record_id: r.cloudflareRecordId ?? null,
          sync_status: r.cloudflareRecordId ? 'cloudflare_synced' : 'propagated',
        }));

        const { data: inserted, error: insErr } = await supabase
          .from('dns_records')
          .insert(rowsToInsert)
          .select('*');

        if (insErr) throw insErr;

        if (inserted && inserted.length > 0) {
          const mapped = inserted.map(mapDnsRecordRow);
          setRecords((prev) => {
            const seenIds = new Set(prev.map((x) => x.id));
            return [...mapped.filter((m) => !seenIds.has(m.id)), ...prev];
          });
          setNotice(
            `Auto-fetched & synced ${mapped.length} live DNS record${mapped.length === 1 ? '' : 's'} from ${res.detectedProvider}.`
          );
          setTimeout(() => setNotice(''), 6000);
        }
      } catch (err: any) {
        if (!silent) {
          setError(err?.message || 'Could not auto-fetch live DNS records.');
        }
      } finally {
        setFetchingLive(false);
      }
    },
    [
      domain.id,
      domain.domain,
      domain.cloudflareZoneId,
      domain.userId,
      sessionToken,
      cloudflareAccountToken,
      desecToken,
      dynv6Token,
      duckdnsToken,
    ]
  );

  const loadRecords = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    try {
      const { data, error: dbErr } = await supabase
        .from('dns_records')
        .select('*')
        .eq('domain_id', domain.id)
        .order('created_at', { ascending: false });

      if (dbErr) {
        if (dbErr.code === '42P01' || dbErr.code === 'PGRST205') {
          setError(
            'Run the DNS Records SQL setup in your Supabase SQL Editor to enable saved DNS records.'
          );
        }
        setLoading(false);
        return;
      }

      const mapped = (data || []).map(mapDnsRecordRow);
      setRecords(mapped);

      if (mapped.length === 0 && !autoFetchedDomainIdsRef.current.has(domain.id)) {
        autoFetchedDomainIdsRef.current.add(domain.id);
        void importLiveFetchedRecords(true, mapped);
      }
    } catch {
      // ignore transient load failures
    } finally {
      setLoading(false);
    }
  }, [domain.id, importLiveFetchedRecords]);

  useEffect(() => {
    setLoading(true);
    setEditingId(null);
    setError('');
    setNotice('');
    setParsedBatch([]);
    setRawPasteText('');
    autoPollRoundsRef.current = 0;
    loadRecords();

    const supabase = getSupabaseClient();
    if (!supabase) return;

    const channel = supabase
      .channel(`openhost-dns-${domain.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'dns_records', filter: `domain_id=eq.${domain.id}` },
        () => loadRecords()
      )
      .subscribe();

    const handleWake = () => {
      autoPollRoundsRef.current = 0;
      if (recordsRef.current.some((r) => r.syncStatus !== 'propagated')) {
        loadRecords();
      }
    };
    window.addEventListener('openhost:wake', handleWake);

    return () => {
      window.removeEventListener('openhost:wake', handleWake);
      supabase.removeChannel(channel);
    };
  }, [domain.id, loadRecords]);

  // Real-time background DNS propagation tracker for pending records
  useEffect(() => {
    const hasPending = records.some((r) => r.syncStatus !== 'propagated');
    if (!hasPending || autoPollRoundsRef.current >= 6) return;

    const timer = setTimeout(async () => {
      autoPollRoundsRef.current += 1;
      const pending = recordsRef.current.filter((r) => r.syncStatus !== 'propagated').slice(0, 6);
      const supabase = getSupabaseClient();

      for (const rec of pending) {
        try {
          const res = await verifyDnsRecordRealTime({
            domain: domain.domain,
            type: rec.type,
            host: rec.host,
            value: rec.value,
          });

          setLiveChecks((prev) => ({ ...prev, [rec.id]: res }));

          const nextStatus: DnsRecordItem['syncStatus'] = res.livePropagated
            ? 'propagated'
            : rec.cloudflareRecordId
              ? 'cloudflare_synced'
              : 'saved';

          if (supabase && nextStatus === 'propagated' && rec.syncStatus !== 'propagated') {
            await supabase
              .from('dns_records')
              .update({
                sync_status: 'propagated',
                resolved_provider: res.resolvedProvider ?? null,
                resolved_ips: res.targetIps ?? [],
                reverse_ptr: res.reversePtr ?? null,
                last_verified_at: res.checkedAt,
              })
              .eq('id', rec.id);
          }

          setRecords((prev) =>
            prev.map((r) =>
              r.id === rec.id
                ? {
                    ...r,
                    syncStatus: nextStatus,
                    resolvedProvider: res.resolvedProvider,
                    resolvedIps: res.targetIps,
                    reversePtr: res.reversePtr,
                    lastVerifiedAt: res.checkedAt,
                  }
                : r
            )
          );
        } catch {
          // ignore transient DNS check timeouts during silent polling
        }
      }
    }, 8000);

    return () => clearTimeout(timer);
  }, [domain.domain, records]);

  const handleParsePaste = (textToParse: string) => {
    setRawPasteText(textToParse);
    setError('');
    const parsed = parseRawDnsText(
      textToParse,
      domain.domain,
      availableTypes.map((t) => t.type)
    );
    setParsedBatch(parsed);

    if (parsed.length > 0) {
      const first = parsed[0];
      setRecType(first.type);
      setHost(first.host || '@');
      setValue(first.value);
      if (typeof first.priority === 'number') setPriority(first.priority);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setRecType('A');
    setHost('@');
    setValue('');
    setPriority(10);
    setProxied(false);
  };

  const persistSingleRecord = async (input: {
    type: DnsRecordType;
    host: string;
    value: string;
    priority?: number;
    proxied?: boolean;
    editRecord?: DnsRecordItem | null;
  }) => {
    const validation = validateDnsRecordInput(
      {
        type: input.type,
        host: input.host,
        value: input.value,
        priority: input.priority,
      },
      domain.domain
    );
    if (!validation.valid || !validation.normalized) {
      throw new Error(validation.error || 'Invalid DNS record.');
    }

    const norm = validation.normalized;
    const supabase = getSupabaseClient();
    if (!supabase) throw new Error('Supabase client is not initialized.');

    const {
      data: { session },
    } = await supabase.auth.getSession();
    const userId = session?.user?.id || domain.userId;

    let cloudflareRecordId = input.editRecord?.cloudflareRecordId;
    let syncStatus: DnsRecordItem['syncStatus'] = 'saved';

    const activeCfToken = sessionToken?.trim() || cloudflareAccountToken.trim();
    if (hasCloudflareToken && domain.cloudflareZoneId && activeCfToken) {
      if (cloudflareRecordId) {
        const cfRes = await fetchJson('/api/cloudflare/dns/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zoneId: domain.cloudflareZoneId,
            apiToken: activeCfToken,
            recordId: cloudflareRecordId,
            type: norm.type,
            name: norm.host === '@' ? domain.domain : norm.host,
            content: norm.value,
            priority: norm.priority,
            proxied: Boolean(input.proxied),
          }),
        });
        cloudflareRecordId = cfRes?.record?.id || cloudflareRecordId;
        syncStatus = 'cloudflare_synced';
      } else {
        const cfRes = await fetchJson('/api/cloudflare/dns/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zoneId: domain.cloudflareZoneId,
            apiToken: activeCfToken,
            type: norm.type,
            name: norm.host === '@' ? domain.domain : norm.host,
            content: norm.value,
            priority: norm.priority,
            proxied: Boolean(input.proxied),
          }),
        });
        cloudflareRecordId = cfRes?.record?.id;
        syncStatus = 'cloudflare_synced';
      }
    }

    const resolvedCaps = capabilitiesPromiseRef.current
      ? await capabilitiesPromiseRef.current
      : {
          desecConfigured: serverDesecReady,
          dynv6Configured: serverDynv6Ready,
          duckdnsConfigured: serverDuckdnsReady,
          cloudflareSharedDomains: cloudflareSharedRoots,
        };

    if (isDesecDomain) {
      try {
        await syncDesecDnsRecordRealTime({
          domain: domain.domain,
          type: norm.type,
          host: norm.host,
          value: norm.value,
          priority: norm.priority,
          desecToken: desecToken || undefined,
        });
        syncStatus = 'propagated';
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (resolvedCaps.desecConfigured || desecToken || !msg.toLowerCase().includes('missing in server environment')) {
          throw err;
        }
      }
    }

    if (isDynv6Domain) {
      try {
        await syncDynv6DnsRecordRealTime({
          domain: domain.domain,
          type: norm.type,
          host: norm.host,
          value: norm.value,
          previousValue: input.editRecord?.value,
          priority: norm.priority,
          dynv6Token: dynv6Token || undefined,
        });
        syncStatus = 'propagated';
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (resolvedCaps.dynv6Configured || dynv6Token || !msg.toLowerCase().includes('missing in server environment')) {
          throw err;
        }
      }
    }

    if (isDuckdnsDomain) {
      try {
        await syncDuckdnsDnsRecordRealTime({
          domain: domain.domain,
          type: norm.type,
          host: norm.host,
          value: norm.value,
          duckdnsToken: duckdnsToken || undefined,
        });
        syncStatus = 'propagated';
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (
          resolvedCaps.duckdnsConfigured ||
          duckdnsToken ||
          !msg.toLowerCase().includes('token missing')
        ) {
          throw err;
        }
      }
    }

    if (
      !hasCloudflareToken &&
      !isDesecDomain &&
      !isDynv6Domain &&
      !isDuckdnsDomain &&
      (isCloudflareSubdomain ||
        resolvedCaps.cloudflareSharedDomains.some((root) =>
          domain.domain.toLowerCase().endsWith(`.${root.toLowerCase()}`)
        ))
    ) {
      const cfSubRes = await syncCloudflareSubdomainDnsRealTime({
        domain: domain.domain,
        type: norm.type,
        host: norm.host,
        value: norm.value,
        previousValue: input.editRecord?.value,
        priority: norm.priority,
        proxied: Boolean(input.proxied),
        cloudflareToken: cloudflareAccountToken.trim() || undefined,
      });
      cloudflareRecordId = cfSubRes?.recordId || cloudflareRecordId;
      syncStatus = 'cloudflare_synced';
    }

    const verifyResult = await verifyDnsRecordRealTime({
      domain: domain.domain,
      type: norm.type,
      host: norm.host,
      value: norm.value,
    }).catch(() => null);

    if (syncStatus === 'saved' && verifyResult?.livePropagated) {
      syncStatus = 'propagated';
    }

    let savedRecord: DnsRecordItem;
    if (input.editRecord) {
      const { data: updatedRow, error: updErr } = await supabase
        .from('dns_records')
        .update({
          record_type: norm.type,
          host: norm.host,
          value: norm.value,
          priority: norm.priority ?? null,
          proxied: Boolean(input.proxied),
          cloudflare_record_id: cloudflareRecordId ?? null,
          sync_status: syncStatus,
        })
        .eq('id', input.editRecord.id)
        .select('*')
        .single();

      if (updErr) throw updErr;
      savedRecord = mapDnsRecordRow(updatedRow);
    } else {
      const recordId = `dns_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const { data: insertedRow, error: insErr } = await supabase
        .from('dns_records')
        .insert({
          id: recordId,
          user_id: userId,
          domain_id: domain.id,
          domain: domain.domain,
          record_type: norm.type,
          host: norm.host,
          value: norm.value,
          ttl: 300,
          priority: norm.priority ?? null,
          proxied: Boolean(input.proxied),
          cloudflare_record_id: cloudflareRecordId ?? null,
          sync_status: syncStatus,
        })
        .select('*')
        .single();

      if (insErr) throw insErr;
      savedRecord = mapDnsRecordRow(insertedRow);
    }

    if (verifyResult) {
      setLiveChecks((prev) => ({ ...prev, [savedRecord.id]: verifyResult }));
      savedRecord = {
        ...savedRecord,
        resolvedProvider: verifyResult.resolvedProvider,
        resolvedIps: verifyResult.targetIps,
        reversePtr: verifyResult.reversePtr,
        lastVerifiedAt: verifyResult.checkedAt,
      };

      // Best-effort metadata persistence if user has run the latest Supabase upgrade SQL
      void supabase
        .from('dns_records')
        .update({
          resolved_provider: verifyResult.resolvedProvider ?? null,
          resolved_ips: verifyResult.targetIps ?? [],
          reverse_ptr: verifyResult.reversePtr ?? null,
          last_verified_at: verifyResult.checkedAt,
        })
        .eq('id', savedRecord.id);
    }

    if (input.editRecord) {
      setRecords((prev) => prev.map((r) => (r.id === savedRecord.id ? savedRecord : r)));
    } else {
      setRecords((prev) => [savedRecord, ...prev.filter((r) => r.id !== savedRecord.id)]);
    }

    return savedRecord;
  };

  const handleSubmitRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);

    try {
      const editTarget = editingId ? records.find((r) => r.id === editingId) || null : null;
      const saved = await persistSingleRecord({
        type: recType,
        host,
        value,
        priority,
        proxied,
        editRecord: editTarget,
      });

      resetForm();
      setParsedBatch([]);
      setRawPasteText('');
      setShowPasteBox(false);
      const isExternalReadOnly =
        !hasCloudflareToken &&
        !isDesecDomain &&
        !isDynv6Domain &&
        !isDuckdnsDomain &&
        !isCloudflareSubdomain &&
        saved.syncStatus === 'saved';
      setNotice(
        isExternalReadOnly
          ? `${saved.type} record (${saved.host} -> ${saved.value}) saved for tracking. Connect a Cloudflare Zone API Token or add this record at your external DNS host to propagate globally.`
          : `${saved.type} record (${saved.host} -> ${saved.value}) ${
              editTarget ? 'updated' : 'saved'
            }${saved.resolvedProvider ? ` · Verified target: ${saved.resolvedProvider}` : ''}.`
      );
      setTimeout(() => setNotice(''), 6500);
    } catch (err: any) {
      setError(err?.message || 'Could not save DNS record.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAllParsed = async () => {
    if (parsedBatch.length === 0) return;
    setError('');
    setNotice('');
    setSaving(true);

    let savedCount = 0;
    try {
      for (const item of parsedBatch) {
        await persistSingleRecord({
          type: item.type,
          host: item.host,
          value: item.value,
          priority: item.priority,
          proxied: false,
        });
        savedCount += 1;
      }

      resetForm();
      setParsedBatch([]);
      setRawPasteText('');
      setShowPasteBox(false);
      setNotice(`Saved ${savedCount} DNS record${savedCount > 1 ? 's' : ''} for ${domain.domain}.`);
      setTimeout(() => setNotice(''), 5000);
    } catch (err: any) {
      setError(
        savedCount > 0
          ? `Saved ${savedCount} record(s), stopped on error: ${err?.message}`
          : err?.message || 'Failed to save pasted records.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleStartEdit = (rec: DnsRecordItem) => {
    setEditingId(rec.id);
    setRecType(rec.type);
    setHost(rec.host);
    setValue(rec.value);
    setPriority(rec.priority ?? 10);
    setProxied(Boolean(rec.proxied));
    setError('');
    setNotice('');
  };

  const handleDeleteRecord = async (rec: DnsRecordItem) => {
    setError('');
    setNotice('');
    const supabase = getSupabaseClient();
    if (!supabase) return;

    try {
      const activeCfToken = sessionToken?.trim() || cloudflareAccountToken.trim();
      if (rec.cloudflareRecordId && domain.cloudflareZoneId && activeCfToken) {
        await fetchJson('/api/cloudflare/dns/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zoneId: domain.cloudflareZoneId,
            apiToken: activeCfToken,
            recordId: rec.cloudflareRecordId,
          }),
        }).catch(() => {});
      }

      if (isDesecDomain) {
        await deleteDesecDnsRecordRealTime({
          domain: domain.domain,
          type: rec.type,
          host: rec.host,
          value: rec.value,
          priority: rec.priority,
          desecToken: desecToken || undefined,
        }).catch(() => {});
      }

      if (isDynv6Domain) {
        await deleteDynv6DnsRecordRealTime({
          domain: domain.domain,
          type: rec.type,
          host: rec.host,
          value: rec.value,
          dynv6Token: dynv6Token || undefined,
        }).catch(() => {});
      }

      if (isDuckdnsDomain) {
        await deleteDuckdnsDnsRecordRealTime({
          domain: domain.domain,
          type: rec.type,
          duckdnsToken: duckdnsToken || undefined,
        }).catch(() => {});
      }

      if (isCloudflareSubdomain) {
        await deleteCloudflareSubdomainDnsRealTime({
          domain: domain.domain,
          type: rec.type,
          host: rec.host,
          value: rec.value,
          cloudflareToken: cloudflareAccountToken.trim() || undefined,
        }).catch(() => {});
      }

      const { error: delErr } = await supabase.from('dns_records').delete().eq('id', rec.id);
      if (delErr) throw delErr;
      setRecords((prev) => prev.filter((r) => r.id !== rec.id));
      if (editingId === rec.id) resetForm();
    } catch (err: any) {
      setError(err?.message || 'Could not delete DNS record.');
    }
  };

  const handleVerifyLive = async (rec: DnsRecordItem, silent = false) => {
    setCheckingId(rec.id);
    if (!silent) setError('');
    try {
      const res = await verifyDnsRecordRealTime({
        domain: domain.domain,
        type: rec.type,
        host: rec.host,
        value: rec.value,
      });

      setLiveChecks((prev) => ({ ...prev, [rec.id]: res }));

      const nextStatus: DnsRecordItem['syncStatus'] = res.livePropagated
        ? 'propagated'
        : rec.cloudflareRecordId
          ? 'cloudflare_synced'
          : 'saved';

      const supabase = getSupabaseClient();
      if (supabase) {
        if (nextStatus !== rec.syncStatus) {
          await supabase
            .from('dns_records')
            .update({ sync_status: nextStatus })
            .eq('id', rec.id);
        }
        void supabase
          .from('dns_records')
          .update({
            resolved_provider: res.resolvedProvider ?? null,
            resolved_ips: res.targetIps ?? [],
            reverse_ptr: res.reversePtr ?? null,
            last_verified_at: res.checkedAt,
          })
          .eq('id', rec.id);

        setRecords((prev) =>
          prev.map((r) =>
            r.id === rec.id
              ? {
                  ...r,
                  syncStatus: nextStatus,
                  resolvedProvider: res.resolvedProvider,
                  resolvedIps: res.targetIps,
                  reversePtr: res.reversePtr,
                  lastVerifiedAt: res.checkedAt,
                }
              : r
          )
        );
      }

      if (!silent) {
        const providerPart = res.resolvedProvider ? ` (${res.resolvedProvider})` : '';
        const ipPart = res.targetIps.length > 0 ? ` → ${res.targetIps.join(', ')}` : '';
        setNotice(
          res.livePropagated
            ? `Live on global DNS (8.8.8.8 & 1.1.1.1): ${res.fqdn} (${rec.type})${providerPart}${ipPart}.`
            : res.targetReachable
              ? `Internet Target Verified${providerPart}${ipPart}. Public DNS propagation on ${res.fqdn} is pending.`
              : `Saved for ${res.fqdn}. Target address did not respond on public registries — double check the value.`
        );
        setTimeout(() => setNotice(''), 6500);
      }
    } catch (err: any) {
      if (!silent) setError(err?.message || 'Live verification check failed.');
    } finally {
      setCheckingId(null);
    }
  };

  const handleCheckAllLive = async () => {
    if (records.length === 0 || checkingAll) return;
    setCheckingAll(true);
    setError('');
    setNotice('');
    try {
      for (const rec of records) {
        await handleVerifyLive(rec, true);
      }
      setNotice(`Cross-checked ${records.length} DNS record${records.length > 1 ? 's' : ''} against Google 8.8.8.8, Cloudflare 1.1.1.1, and ARIN RDAP.`);
      setTimeout(() => setNotice(''), 6000);
    } finally {
      setCheckingAll(false);
    }
  };

  const handleCopyValue = (rec: DnsRecordItem) => {
    navigator.clipboard.writeText(rec.value);
    setCopiedId(rec.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleCopyDomainHost = () => {
    navigator.clipboard.writeText(domain.domain);
    setCopiedDomainHeader(true);
    setTimeout(() => setCopiedDomainHeader(false), 1800);
  };

  const handleApplyPreset = async (preset: HostingPreset) => {
    setError('');
    setNotice('');
    setSaving(true);
    let added = 0;
    try {
      for (const item of preset.records) {
        await persistSingleRecord({
          type: item.type,
          host: item.host,
          value: item.value,
          priority: item.priority,
          proxied: false,
        });
        added += 1;
      }
      setNotice(
        `Applied ${preset.label} DNS preset (${added} record${added > 1 ? 's' : ''}) for ${domain.domain}.`
      );
      setTimeout(() => setNotice(''), 6000);
    } catch (err: any) {
      setError(
        added > 0
          ? `Applied ${added} record(s) from ${preset.label}, stopped on error: ${err?.message}`
          : err?.message || `Could not apply ${preset.label} preset.`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleExportZoneFile = () => {
    if (records.length === 0) return;
    const lines = [
      `; BIND Zone File exported from OpenHost`,
      `$ORIGIN ${domain.domain}.`,
      `$TTL 300`,
      '',
      ...records.map((r) => {
        const hostCol = r.host === '@' ? '@' : r.host;
        const prioCol =
          r.type.toUpperCase() === 'MX' || r.type.toUpperCase() === 'SRV'
            ? `${r.priority ?? 10} `
            : '';
        const valCol =
          r.type.toUpperCase() === 'TXT' && !r.value.startsWith('"')
            ? `"${r.value}"`
            : r.value;
        return `${hostCol}\t${r.ttl || 300}\tIN\t${r.type.toUpperCase()}\t${prioCol}${valCol}`;
      }),
      '',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${domain.domain}-zone.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const showsPriority =
    recType.toUpperCase() === 'MX' ||
    recType.toUpperCase() === 'SRV' ||
    recType.toUpperCase() === 'URI' ||
    recType.toUpperCase() === 'KX';

  const supportsCloudflareProxy =
    hasCloudflareToken &&
    (recType.toUpperCase() === 'A' ||
      recType.toUpperCase() === 'AAAA' ||
      recType.toUpperCase() === 'CNAME');

  return (
    <div className={`bg-white border border-slate-200 rounded-2xl ${compact ? 'p-5' : 'p-6'} space-y-4`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <FileCode2 className="w-4 h-4 text-blue-600 shrink-0" />
            <h2 className="text-base font-bold text-slate-900">
              DNS Records ({records.length})
            </h2>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
              {hasCloudflareToken ? 'Cloudflare + Supabase Live' : 'Realtime Sync'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Supports {availableTypes.length}+ IANA record types for <strong>{domain.domain}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleCopyDomainHost}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            title={`Copy ${domain.domain}`}
          >
            {copiedDomainHeader ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-600" />
            )}
            <span>{copiedDomainHeader ? 'Copied Domain' : 'Copy Domain'}</span>
          </button>
          <button
            type="button"
            onClick={() => importLiveFetchedRecords(false, records)}
            disabled={fetchingLive}
            className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${fetchingLive ? 'animate-spin' : ''}`} />
            <span>{fetchingLive ? 'Fetching Live...' : 'Auto-Fetch Live DNS'}</span>
          </button>
          {records.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleCheckAllLive}
                disabled={checkingAll}
                className="px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Globe className={`w-3.5 h-3.5 ${checkingAll ? 'animate-spin' : ''}`} />
                <span>{checkingAll ? 'Checking Internet...' : 'Track All Live DNS'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportZoneFile}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                title="Download standard BIND zone file (.txt)"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Zone</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-blue-600" />
            <span>{showPasteBox ? 'Hide Paste Box' : 'Paste Raw DNS Text'}</span>
          </button>
        </div>
      </div>

      {/* 1-Click Hosting DNS Presets */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="font-semibold text-slate-500 inline-flex items-center gap-1 mr-1">
          <Zap className="w-3 h-3 text-blue-600" />
          1-Click Host Presets:
        </span>
        {HOSTING_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            disabled={saving}
            onClick={() => handleApplyPreset(preset)}
            className="px-2.5 py-1 bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-700 hover:text-blue-700 font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            + {preset.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}



      {/* Raw DNS Paste Box */}
      {showPasteBox && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="text-xs font-semibold text-slate-800">
              Paste copied DNS record text (from any hosting or DNS provider)
            </label>
            <div className="flex items-center gap-2">
              {parsedBatch.length > 0 && (
                <span className="text-xs font-semibold text-blue-600">
                  Detected {parsedBatch.length} record{parsedBatch.length > 1 ? 's' : ''}
                </span>
              )}
              {rawPasteText && (
                <button
                  type="button"
                  onClick={() => {
                    setRawPasteText('');
                    setParsedBatch([]);
                  }}
                  className="px-2.5 py-1 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          </div>
          <textarea
            rows={3}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={rawPasteText}
            onChange={(e) => handleParsePaste(e.target.value)}
            placeholder={
              'Paste DNS record lines here (Type Name Value)...'
            }
            className="w-full bg-white border border-slate-300 focus:border-blue-600 rounded-xl p-3 text-xs text-slate-900 font-mono focus:outline-none"
          />

          {parsedBatch.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-[11px] text-slate-600">
                First record auto-filled below, or save all {parsedBatch.length} records at once:
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveAllParsed}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl cursor-pointer inline-flex items-center gap-1.5"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save All {parsedBatch.length} Records</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Single Record Form */}
      <form onSubmit={handleSubmitRecord} className="space-y-3 bg-slate-50/70 border border-slate-200 rounded-xl p-4">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          {/* Searchable IANA Record Type Selector */}
          <div className="sm:col-span-4 relative" ref={typePickerRef}>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-semibold text-slate-600">Record Type</label>
              <span className="text-[10px] font-medium text-blue-600">
                {availableTypes.length} IANA types
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setTypePickerOpen((open) => !open);
                setTypeSearch('');
              }}
              className="w-full bg-white border border-slate-300 focus:border-blue-600 rounded-xl px-3 py-2.5 text-left flex items-center justify-between gap-2 cursor-pointer"
            >
              <div className="min-w-0 flex items-center gap-2">
                <span className="text-xs font-extrabold text-slate-900 shrink-0">{selectedTypeMeta.type}</span>
                <span className="text-[11px] text-slate-500 truncate">{selectedTypeMeta.meaning}</span>
              </div>
              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
            </button>

            {typePickerOpen && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-2xl z-40 overflow-hidden">
                <div className="p-2 border-b border-slate-100 bg-slate-50">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      autoFocus
                      value={typeSearch}
                      onChange={(e) => setTypeSearch(e.target.value)}
                      placeholder="Find type (TXT, AAAA, CNAME, SRV, CAA...)"
                      className="w-full bg-white border border-slate-300 focus:border-blue-600 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-900 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {filteredTypeOptions.length === 0 ? (
                    <div className="p-3 text-center text-xs text-slate-500">
                      No matching IANA record type found.
                    </div>
                  ) : (
                    filteredTypeOptions.map((opt) => {
                      const active = opt.type.toUpperCase() === recType.toUpperCase();
                      return (
                        <button
                          key={opt.type}
                          type="button"
                          onClick={() => {
                            setRecType(opt.type);
                            setTypePickerOpen(false);
                          }}
                          className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            active ? 'bg-blue-50 text-blue-700' : 'hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold flex items-center gap-1.5">
                              <span>{opt.type}</span>
                              {opt.category === 'common' && (
                                <span className="text-[10px] font-medium px-1.5 py-0.2 bg-slate-100 text-slate-600 rounded">
                                  Popular
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">{opt.meaning}</div>
                          </div>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            #{opt.code}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="sm:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Name / Host
            </label>
            <div className="relative">
              <input
                type="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="@ or www"
                className="w-full bg-white border border-slate-300 focus:border-blue-600 rounded-xl pl-3 pr-8 py-2.5 text-xs text-slate-900 focus:outline-none"
              />
              {host && (
                <button
                  type="button"
                  onClick={() => setHost('')}
                  aria-label="Clear host name"
                  className="p-1 text-slate-400 hover:text-slate-700 absolute right-1.5 top-2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className={showsPriority ? 'sm:col-span-3' : 'sm:col-span-5'}>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Value / Target
            </label>
            <div className="relative">
              <input
                type="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={getValuePlaceholder(recType)}
                className="w-full bg-white border border-slate-300 focus:border-blue-600 rounded-xl pl-3 pr-8 py-2.5 text-xs text-slate-900 focus:outline-none"
              />
              {value && (
                <button
                  type="button"
                  onClick={() => setValue('')}
                  aria-label="Clear value"
                  className="p-1 text-slate-400 hover:text-slate-700 absolute right-1.5 top-2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {showsPriority && (
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Priority</label>
              <input
                type="number"
                min={0}
                max={65535}
                value={priority}
                onChange={(e) => setPriority(parseInt(e.target.value, 10) || 10)}
                className="w-full bg-white border border-slate-300 focus:border-blue-600 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {supportsCloudflareProxy ? (
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={proxied}
                onChange={(e) => setProxied(e.target.checked)}
                className="accent-amber-500 rounded cursor-pointer"
              />
              <span>Proxy via Cloudflare CDN</span>
            </label>
          ) : (
            <span className="text-[11px] text-slate-500">
              Tip: Use <strong>@</strong> for root domain or paste from Vercel / Cloudflare / Render
            </span>
          )}

          <div className="flex items-center gap-2">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-3.5 py-2 bg-white border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={saving || !value.trim()}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>{editingId ? 'Update Record' : 'Save DNS Record'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Saved Records List */}
      {loading ? (
        <div className="py-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          <span>Loading DNS records...</span>
        </div>
      ) : records.length === 0 ? (
        <div className="py-5 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
          No custom DNS records added yet for <strong>{domain.domain}</strong>. Add any IANA record type above or paste from Vercel / Cloudflare.
        </div>
      ) : (
        <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
          {records.map((rec) => {
            const liveMeta = liveChecks[rec.id];
            const detectedProvider = liveMeta?.resolvedProvider || rec.resolvedProvider;
            const resolvedIps = (liveMeta?.targetIps && liveMeta.targetIps.length > 0 ? liveMeta.targetIps : rec.resolvedIps) || [];
            const ptr = liveMeta?.reversePtr || rec.reversePtr;

            return (
              <div
                key={rec.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-md text-[11px] font-bold">
                      {rec.type}
                    </span>
                    <span className="text-xs font-bold text-slate-900">{rec.host}</span>
                    {typeof rec.priority === 'number' && (
                      <span className="text-[11px] text-slate-500">Priority {rec.priority}</span>
                    )}
                    <span
                      className={`text-[11px] font-semibold ${
                        rec.syncStatus === 'propagated' || rec.syncStatus === 'cloudflare_synced'
                          ? 'text-emerald-700'
                          : detectedProvider
                            ? 'text-blue-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {rec.syncStatus === 'propagated'
                        ? 'Live on Global DNS'
                        : rec.syncStatus === 'cloudflare_synced'
                          ? 'Cloudflare Synced'
                          : detectedProvider
                            ? 'Internet Target Verified'
                            : 'Saved'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs text-slate-600 font-mono break-all">
                    <span>{rec.value}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyValue(rec)}
                      className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer shrink-0"
                      title="Copy value"
                    >
                      {copiedId === rec.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {(detectedProvider || resolvedIps.length > 0 || ptr) && (
                    <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-0.5">
                      {detectedProvider && (
                        <span className="font-semibold text-emerald-700">
                          Network: {detectedProvider}
                        </span>
                      )}
                      {resolvedIps.length > 0 && (
                        <span className="font-mono text-slate-500">
                          IP: {resolvedIps.slice(0, 2).join(', ')}
                        </span>
                      )}
                      {ptr && <span className="text-slate-500">PTR: {ptr}</span>}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleVerifyLive(rec)}
                    disabled={checkingId === rec.id}
                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    title="Check real-time internet DNS & RDAP"
                  >
                    <RefreshCw className={`w-3 h-3 ${checkingId === rec.id ? 'animate-spin text-blue-600' : ''}`} />
                    <span>Check</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartEdit(rec)}
                    className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    title="Edit record"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteRecord(rec)}
                    className="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    title="Delete record"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
