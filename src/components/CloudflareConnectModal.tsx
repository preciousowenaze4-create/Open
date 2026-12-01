import React, { useState, useEffect } from 'react';
import { getSupabaseClient, mapDomainRow, mapOrderRow } from '../supabase';
import { autoFetchDnsRecordsRealTime, cleanDomainHost, fetchJson } from '../utils/api';
import { AutoFetchDnsResult, CloudflareDnsRecord, DomainRecord, ShopOrder } from '../types';
import {
  X,
  Cloud,
  Key,
  CheckCircle2,
  AlertCircle,
  Plus,
  Trash2,
  Loader2,
  Server,
  Search,
  Download,
} from 'lucide-react';

interface CloudflareConnectModalProps {
  domains: DomainRecord[];
  initialDomain?: DomainRecord | null;
  initialCustomDomain?: string;
  sessionTokensByDomain: Record<string, string>;
  cloudflareAccountToken?: string;
  desecToken?: string;
  dynv6Token?: string;
  duckdnsToken?: string;
  onSaveSessionToken: (domainId: string, token: string) => void;
  onOpenNameservers: (domain: DomainRecord) => void;
  onDomainUpdated: (domain: DomainRecord) => void;
  onOrderCreated?: (order: ShopOrder) => void;
  onOrderUpdated?: (order: ShopOrder) => void;
  onClose: () => void;
}

interface CfZone {
  id: string;
  name: string;
  status: string;
  nameservers: string[];
  planName: string;
  accountName?: string;
}

export const CloudflareConnectModal: React.FC<CloudflareConnectModalProps> = ({
  domains,
  initialDomain,
  initialCustomDomain,
  sessionTokensByDomain,
  cloudflareAccountToken,
  desecToken,
  dynv6Token,
  duckdnsToken,
  onSaveSessionToken,
  onOpenNameservers,
  onDomainUpdated,
  onOrderCreated,
  onOrderUpdated,
  onClose,
}) => {
  const [selectedDomainId, setSelectedDomainId] = useState<string>(
    initialDomain ? initialDomain.id : initialCustomDomain ? '' : domains[0]?.id || ''
  );
  const [customDomain, setCustomDomain] = useState<string>(
    initialDomain?.domain || initialCustomDomain || ''
  );
  const [accountLabel, setAccountLabel] = useState<string>(
    initialDomain?.cloudflareAccountLabel || ''
  );
  const [apiToken, setApiToken] = useState<string>(
    (initialDomain?.id && sessionTokensByDomain[initialDomain.id]) || cloudflareAccountToken || ''
  );
  const [zones, setZones] = useState<CfZone[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState('');
  const [verified, setVerified] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fetchingAuto, setFetchingAuto] = useState(false);
  const [savingImport, setSavingImport] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [canCreateZone, setCanCreateZone] = useState(false);

  const [autoFetchData, setAutoFetchData] = useState<AutoFetchDnsResult | null>(null);
  const [records, setRecords] = useState<CloudflareDnsRecord[]>([]);
  const [recType, setRecType] = useState<'A' | 'CNAME' | 'TXT'>('A');
  const [recName, setRecName] = useState('@');
  const [recContent, setRecContent] = useState('');
  const [recProxied, setRecProxied] = useState(true);

  const selectedDomainObj = domains.find((d) => d.id === selectedDomainId) || null;
  const activeDomainName = cleanDomainHost(selectedDomainObj?.domain || customDomain);

  useEffect(() => {
    if (selectedDomainObj) {
      setCustomDomain(selectedDomainObj.domain);
      setAccountLabel(selectedDomainObj.cloudflareAccountLabel || '');
      const savedToken =
        sessionTokensByDomain[selectedDomainObj.id] || cloudflareAccountToken || '';
      setApiToken(savedToken);
      setZones([]);
      setSelectedZoneId(selectedDomainObj.cloudflareZoneId || '');
      setVerified(false);
      setRecords([]);
      setAutoFetchData(null);
      setError('');
      setSuccess('');
      setCanCreateZone(false);

      if (savedToken && selectedDomainObj.cloudflareZoneId) {
        loadExistingRecords(selectedDomainObj.cloudflareZoneId, savedToken);
      }
    } else {
      setAutoFetchData(null);
      setRecords([]);
      setError('');
      setSuccess('');
    }
  }, [selectedDomainId, cloudflareAccountToken]);

  useEffect(() => {
    if (!initialDomain && initialCustomDomain) {
      const cleaned = cleanDomainHost(initialCustomDomain);
      if (cleaned) {
        setSelectedDomainId('');
        setCustomDomain(cleaned);
        void handleAutoFetchDns(cleaned);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCustomDomain, initialDomain]);

  const loadExistingRecords = async (zoneId: string, token: string) => {
    try {
      const data = await fetchJson('/api/cloudflare/dns/list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zoneId, apiToken: token }),
      });
      if (data.records) setRecords(data.records);
    } catch {
      // ignore initial list failure
    }
  };

  const handleAutoFetchDns = async (overrideDomain?: string) => {
    const target = cleanDomainHost(overrideDomain ?? activeDomainName);
    if (!target || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(target)) {
      setError('Enter or paste a valid domain name (e.g. yourdomain.tld).');
      return;
    }

    setFetchingAuto(true);
    setError('');
    setSuccess('');
    setCanCreateZone(false);

    try {
      const res = await autoFetchDnsRecordsRealTime({
        domain: target,
        cloudflareToken: (apiToken.trim() || cloudflareAccountToken?.trim()) || undefined,
        zoneId: selectedZoneId || undefined,
        desecToken: desecToken || undefined,
        dynv6Token: dynv6Token || undefined,
        duckdnsToken: duckdnsToken || undefined,
      });

      setAutoFetchData(res);
      if (res.detectedProvider && (!accountLabel.trim() || accountLabel === 'External DNS Provider')) {
        setAccountLabel(res.detectedProvider);
      }

      if (res.records.length > 0 || res.nameservers.length > 0) {
        setSuccess(
          `Found ${res.records.length} live DNS record${res.records.length === 1 ? '' : 's'} for ${res.domain} (${res.detectedProvider}).`
        );
      } else {
        setSuccess(
          `Checked ${res.domain}: no public DNS records are published yet. Register and delegate it at your registrar or add it to Cloudflare before importing.`
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Could not locate DNS records for this domain.');
    } finally {
      setFetchingAuto(false);
    }
  };

  const handleSaveProviderAndImport = async () => {
    if (!activeDomainName) return;
    setSavingImport(true);
    setError('');

    try {
      const supabase = getSupabaseClient();
      if (!supabase) throw new Error('Supabase client is not initialized.');

      const {
        data: { session },
      } = await supabase.auth.getSession();
      const userId = session?.user?.id || selectedDomainObj?.userId;
      if (!userId) throw new Error('Sign in required to save domain settings.');

      const resolvedProvider = (
        accountLabel.trim() ||
        autoFetchData?.detectedProvider ||
        'External DNS Provider'
      ).slice(0, 120);

      const resolvedNs =
        autoFetchData?.cloudflare?.nameservers?.length
          ? autoFetchData.cloudflare.nameservers
          : autoFetchData?.nameservers?.length
            ? autoFetchData.nameservers
            : autoFetchData?.parentNameservers?.length
              ? autoFetchData.parentNameservers
              : selectedDomainObj?.nameservers || [];

      const isCfProvider =
        Boolean(autoFetchData?.cloudflare?.zoneId) ||
        resolvedNs.some((ns) => ns.toLowerCase().includes('cloudflare'));

      let targetDomain: DomainRecord | null = selectedDomainObj;

      if (selectedDomainObj) {
        const { data: updatedRow, error: dbErr } = await supabase
          .from('domains')
          .update({
            status: isCfProvider
              ? 'cloudflare_connected'
              : autoFetchData?.found
                ? 'active'
                : selectedDomainObj.status,
            cloudflare_zone_id:
              autoFetchData?.cloudflare?.zoneId || selectedDomainObj.cloudflareZoneId || null,
            cloudflare_zone_name:
              autoFetchData?.cloudflare?.zoneName || selectedDomainObj.cloudflareZoneName || null,
            cloudflare_status:
              autoFetchData?.cloudflare?.status ||
              (autoFetchData?.found ? 'live_verified' : selectedDomainObj.cloudflareStatus || null),
            cloudflare_nameservers:
              autoFetchData?.cloudflare?.nameservers || selectedDomainObj.cloudflareNameservers || [],
            cloudflare_account_label: resolvedProvider,
            nameserver_mode:
              resolvedNs.length > 0 ? 'custom' : selectedDomainObj.nameserverMode || 'default',
            nameservers: resolvedNs.slice(0, 5),
          })
          .eq('id', selectedDomainObj.id)
          .select('*')
          .single();

        if (dbErr) throw dbErr;
        if (updatedRow) {
          targetDomain = mapDomainRow(updatedRow);
          onDomainUpdated(targetDomain);
        }
      } else {
        // Check if this domain already belongs to user or insert a new external/custom domain
        const existingMatch = domains.find(
          (d) => d.domain.toLowerCase() === activeDomainName.toLowerCase()
        );
        if (existingMatch) {
          const { data: updatedRow, error: dbErr } = await supabase
            .from('domains')
            .update({
              status: isCfProvider ? 'cloudflare_connected' : 'active',
              cloudflare_zone_id: autoFetchData?.cloudflare?.zoneId || existingMatch.cloudflareZoneId || null,
              cloudflare_zone_name: autoFetchData?.cloudflare?.zoneName || existingMatch.cloudflareZoneName || null,
              cloudflare_account_label: resolvedProvider,
              nameserver_mode: resolvedNs.length > 0 ? 'custom' : existingMatch.nameserverMode || 'default',
              nameservers: resolvedNs.slice(0, 5),
            })
            .eq('id', existingMatch.id)
            .select('*')
            .single();
          if (dbErr) throw dbErr;
          if (updatedRow) {
            targetDomain = mapDomainRow(updatedRow);
            onDomainUpdated(targetDomain);
          }
        } else {
          if (!autoFetchData?.found && !autoFetchData?.cloudflare?.zoneId && !selectedZoneId) {
            throw new Error(
              `${activeDomainName} is not live on global DNS yet. Register and delegate it at your registrar or connect a verified Cloudflare zone first.`
            );
          }
          const parts = activeDomainName.split('.');
          const namePart = parts[0] || activeDomainName;
          const tldPart = parts.length > 1 ? `.${parts.slice(1).join('.')}` : '.com';
          const domainId = `dom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          const nextYear = `${new Date().getFullYear() + 1}-12-31`;

          const { data: insertedRow, error: insErr } = await supabase
            .from('domains')
            .insert({
              id: domainId,
              user_id: userId,
              domain: activeDomainName,
              name: namePart,
              tld: tldPart,
              provider_label: resolvedProvider,
              status: isCfProvider ? 'cloudflare_connected' : 'active',
              cloudflare_zone_id: autoFetchData?.cloudflare?.zoneId || null,
              cloudflare_zone_name: autoFetchData?.cloudflare?.zoneName || null,
              cloudflare_status: autoFetchData?.cloudflare?.status || 'live_verified',
              cloudflare_nameservers: autoFetchData?.cloudflare?.nameservers || [],
              cloudflare_account_label: resolvedProvider,
              nameserver_mode: resolvedNs.length > 0 ? 'custom' : 'default',
              nameservers: resolvedNs.slice(0, 5),
              registrar_lock: true,
              expires_at: nextYear,
              auto_renew: true,
            })
            .select('*')
            .single();

          if (insErr) throw insErr;
          if (insertedRow) {
            targetDomain = mapDomainRow(insertedRow);
            onDomainUpdated(targetDomain);
            setSelectedDomainId(targetDomain.id);

            const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            const { data: ordRow } = await supabase
              .from('orders')
              .insert({
                id: orderId,
                user_id: userId,
                domain: activeDomainName,
                amount_label: '$0.00 Free',
                status: isCfProvider ? 'cloudflare_linked' : 'completed',
              })
              .select('*')
              .maybeSingle();
            if (ordRow && onOrderCreated) {
              onOrderCreated(mapOrderRow(ordRow));
            }
          }
        }
      }

      // Import discovered DNS records (skipping NS/SOA or already-saved duplicates)
      let importedCount = 0;
      if (targetDomain && autoFetchData && autoFetchData.records.length > 0) {
        const { data: existingRows } = await supabase
          .from('dns_records')
          .select('record_type, host, value')
          .eq('domain_id', targetDomain.id);

        const existingKeys = new Set(
          (existingRows || []).map(
            (r: any) =>
              `${String(r.record_type || '').toUpperCase()}|${String(r.host || '').toLowerCase()}|${String(r.value || '').trim().toLowerCase()}`
          )
        );

        const importable = autoFetchData.records.filter(
          (r) =>
            r.type !== 'SOA' &&
            r.type !== 'NS' &&
            !existingKeys.has(
              `${r.type.toUpperCase()}|${(r.host || '@').toLowerCase()}|${r.value.trim().toLowerCase()}`
            )
        );

        if (importable.length > 0) {
          const rowsToInsert = importable.map((r, idx) => ({
            id: `dns_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            user_id: userId,
            domain_id: targetDomain!.id,
            domain: targetDomain!.domain,
            record_type: r.type,
            host: r.host || '@',
            value: r.value,
            ttl: r.ttl || 300,
            priority: r.priority ?? null,
            proxied: Boolean(r.proxied),
            cloudflare_record_id: r.cloudflareRecordId ?? null,
            sync_status: r.cloudflareRecordId ? 'cloudflare_synced' : 'propagated',
          }));

          const { error: recErr } = await supabase.from('dns_records').insert(rowsToInsert);
          if (!recErr) {
            importedCount = rowsToInsert.length;
          }
        }
      }

      setSuccess(
        importedCount > 0
          ? `Connected ${activeDomainName} (${resolvedProvider}) and imported ${importedCount} live DNS record${importedCount === 1 ? '' : 's'} into your portal.`
          : `Connected ${activeDomainName} (${resolvedProvider}) and synced nameservers.`
      );
    } catch (err: any) {
      setError(err?.message || 'Could not save domain connection.');
    } finally {
      setSavingImport(false);
    }
  };

  const handleVerifyToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiToken.trim()) {
      setError('Paste a Cloudflare API Token for this domain first.');
      return;
    }

    setLoading(true);
    setError('');
    setSuccess('');

    try {
      const data = await fetchJson('/api/cloudflare/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiToken: apiToken.trim() }),
      });

      if (selectedDomainObj) {
        onSaveSessionToken(selectedDomainObj.id, apiToken.trim());
      }

      setVerified(true);
      setZones(data.zones || []);
      if (data.accountLabel && !accountLabel.trim()) {
        setAccountLabel(data.accountLabel);
      }

      const match = (data.zones || []).find(
        (z: CfZone) => z.name.toLowerCase() === activeDomainName.toLowerCase()
      );
      if (match) {
        setSelectedZoneId(match.id);
        if (match.accountName) setAccountLabel(match.accountName);
      } else if (data.zones?.length > 0) {
        setSelectedZoneId(data.zones[0].id);
      }

      setSuccess(
        `API Key verified (${data.zones?.length || 0} Cloudflare zones found${data.accountLabel ? ` under ${data.accountLabel}` : ''}).`
      );
    } catch (err: any) {
      setVerified(false);
      setError(err.message || 'Could not verify Cloudflare API key.');
    } finally {
      setLoading(false);
    }
  };

  const handleConnectDomain = async (createNewZone = false) => {
    if (!activeDomainName || !apiToken.trim()) {
      setError('Domain name and Cloudflare API Token are required.');
      return;
    }

    setLoading(true);
    setError('');
    setSuccess('');
    setCanCreateZone(false);

    try {
      const res = await fetch('/api/cloudflare/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: activeDomainName,
          apiToken: apiToken.trim(),
          zoneId: createNewZone ? undefined : selectedZoneId || undefined,
          createNewZone,
        }),
      });
      const rawText = await res.text();
      let data: any = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(`Cloudflare connect failed (HTTP ${res.status}).`);
      }
      if (!res.ok) {
        if (data.canCreateZone) setCanCreateZone(true);
        const msg = String(data.error || 'Could not connect Cloudflare zone.');
        if (/not a registered domain|invalid domain|failed to lookup registrar/i.test(msg)) {
          throw new Error(
            `${msg} Cloudflare can only manage domains registered at an external registrar or supported public suffix (e.g. .com, .us.kg, .qzz.io). For .dedyn.io or .dynv6.net domains, click "Auto-Fetch DNS" above — no Cloudflare token needed.`
          );
        }
        throw new Error(msg);
      }

      if (selectedDomainObj) {
        onSaveSessionToken(selectedDomainObj.id, apiToken.trim());
      }

      setRecords(data.dnsRecords || []);
      const resolvedAccountLabel =
        (accountLabel.trim() || data.cloudflare.accountLabel || 'Cloudflare Account').slice(0, 120);
      setAccountLabel(resolvedAccountLabel);

      const cfNameservers: string[] = (data.cloudflare.nameservers || []).slice(0, 5);

      if (selectedDomainObj) {
        const supabase = getSupabaseClient();
        if (supabase) {
          const { data: updatedRow, error: dbErr } = await supabase
            .from('domains')
            .update({
              status: 'cloudflare_connected',
              cloudflare_zone_id: data.cloudflare.zoneId,
              cloudflare_zone_name: data.cloudflare.zoneName,
              cloudflare_status: data.cloudflare.status,
              cloudflare_nameservers: cfNameservers,
              cloudflare_account_label: resolvedAccountLabel,
              nameserver_mode:
                cfNameservers.length > 0 ? 'custom' : selectedDomainObj.nameserverMode || 'default',
              nameservers: cfNameservers.length > 0 ? cfNameservers : selectedDomainObj.nameservers || [],
            })
            .eq('id', selectedDomainObj.id)
            .select('*')
            .single();

          if (dbErr) throw dbErr;
          if (updatedRow) onDomainUpdated(mapDomainRow(updatedRow));

          const { data: existingOrd } = await supabase
            .from('orders')
            .select('*')
            .eq('user_id', selectedDomainObj.userId)
            .eq('domain', selectedDomainObj.domain)
            .maybeSingle();

          if (existingOrd) {
            const { data: updOrd } = await supabase
              .from('orders')
              .update({ status: 'cloudflare_linked' })
              .eq('id', existingOrd.id)
              .select('*')
              .maybeSingle();
            if (updOrd && onOrderUpdated) onOrderUpdated(mapOrderRow(updOrd));
          } else {
            const { data: newOrd } = await supabase
              .from('orders')
              .insert({
                id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                user_id: selectedDomainObj.userId,
                domain: selectedDomainObj.domain,
                amount_label: '$0.00 Free',
                status: 'cloudflare_linked',
              })
              .select('*')
              .maybeSingle();
            if (newOrd && onOrderCreated) onOrderCreated(mapOrderRow(newOrd));
          }
        }
      }

      setSuccess(
        `Connected ${activeDomainName} to ${resolvedAccountLabel} (${data.cloudflare.zoneName}) and synced nameservers.`
      );
    } catch (err: any) {
      setError(err.message || 'Connection failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAddRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    const zoneId = selectedDomainObj?.cloudflareZoneId || selectedZoneId;
    if (!zoneId || !apiToken.trim() || !recName.trim() || !recContent.trim()) return;

    setLoading(true);
    setError('');
    try {
      const data = await fetchJson('/api/cloudflare/dns/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          zoneId,
          apiToken: apiToken.trim(),
          type: recType,
          name: recName.trim(),
          content: recContent.trim(),
          proxied: recType !== 'TXT' ? recProxied : false,
        }),
      });

      setRecords((prev) => [data.record, ...prev]);
      setRecContent('');
      setSuccess('DNS record published to Cloudflare.');
    } catch (err: any) {
      setError(err.message || 'Failed to create record.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteRecord = async (recordId: string) => {
    const zoneId = selectedDomainObj?.cloudflareZoneId || selectedZoneId;
    if (!zoneId || !apiToken.trim()) return;

    setLoading(true);
    try {
      await fetchJson('/api/cloudflare/dns/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zoneId, apiToken: apiToken.trim(), recordId }),
      });
      setRecords((prev) => prev.filter((r) => r.id !== recordId));
    } catch (err: any) {
      setError(err.message || 'Failed to delete record.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Cloud className="w-6 h-6 text-amber-500 fill-amber-500" />
            <div>
              <h2 className="text-base font-bold text-slate-900">DNS & Cloud Account Connect</h2>
              <p className="text-xs text-slate-500">
                Paste any domain to auto-fetch live DNS records (Cloudflare, Dynv6, deSEC, Vercel, Netlify, etc.)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p>{error}</p>
                {canCreateZone && (
                  <button
                    type="button"
                    onClick={() => handleConnectDomain(true)}
                    className="px-3 py-1.5 bg-red-700 text-white font-semibold rounded-lg text-xs cursor-pointer"
                  >
                    Add {activeDomainName} to Cloudflare Now
                  </button>
                )}
              </div>
            </div>
          )}

          {success && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {/* Switch Between Domains + Enter Any Custom Domain */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {domains.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Select Saved Domain ({domains.length})
                  </label>
                  <select
                    value={selectedDomainId}
                    onChange={(e) => setSelectedDomainId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-semibold text-blue-600"
                  >
                    {domains.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.domain}
                        {d.cloudflareAccountLabel ? ` · ${d.cloudflareAccountLabel}` : ''}
                      </option>
                    ))}
                    <option value="">+ Paste another domain name</option>
                  </select>
                </div>
              )}

              <div className={domains.length > 0 ? '' : 'sm:col-span-2'}>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Provider / Account Label
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={accountLabel}
                  onChange={(e) => setAccountLabel(e.target.value)}
                  placeholder="Auto-detected or custom name (Vercel, Cloudflare, Dynv6...)"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs text-slate-900"
                />
              </div>
            </div>

            {(!selectedDomainId || domains.length === 0) && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Paste Domain Name (No API Key Needed)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={customDomain}
                    onChange={(e) => setCustomDomain(e.target.value)}
                    placeholder="e.g. myapp.dynv6.net, app.qzz.io, mysite.com"
                    className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    disabled={fetchingAuto || !activeDomainName}
                    onClick={() => handleAutoFetchDns()}
                    className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    {fetchingAuto ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    <span>Auto-Fetch DNS</span>
                  </button>
                </div>
              </div>
            )}

            {selectedDomainId && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl">
                <div className="text-xs text-slate-700">
                  Locate live records & provider automatically for{' '}
                  <strong className="text-blue-700">{activeDomainName}</strong>
                </div>
                <button
                  type="button"
                  disabled={fetchingAuto || !activeDomainName}
                  onClick={() => handleAutoFetchDns()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {fetchingAuto ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>Auto-Fetch Live DNS</span>
                </button>
              </div>
            )}
          </div>

          {/* Universal Auto-Fetch Results */}
          {autoFetchData && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5 text-xs">
                  <div className="font-bold text-slate-900">
                    {autoFetchData.domain} ·{' '}
                    <span className="text-emerald-700">{autoFetchData.detectedProvider}</span>
                  </div>
                  {(autoFetchData.nameservers.length > 0 ||
                    (autoFetchData.parentNameservers && autoFetchData.parentNameservers.length > 0)) && (
                    <div className="text-[11px] text-slate-600">
                      Nameservers:{' '}
                      {(autoFetchData.nameservers.length > 0
                        ? autoFetchData.nameservers
                        : autoFetchData.parentNameservers || []
                      ).join(', ')}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={savingImport}
                  onClick={handleSaveProviderAndImport}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  {savingImport ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {autoFetchData.records.length > 0
                      ? `Save & Import ${autoFetchData.records.length} Record${autoFetchData.records.length === 1 ? '' : 's'}`
                      : 'Connect Domain to Portal'}
                  </span>
                </button>
              </div>

              {autoFetchData.records.length > 0 ? (
                <div className="border border-slate-200 bg-white rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="p-2.5">Type</th>
                        <th className="p-2.5">Host</th>
                        <th className="p-2.5">Value</th>
                        <th className="p-2.5 text-right">Source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {autoFetchData.records.map((r) => (
                        <tr key={r.id}>
                          <td className="p-2.5 font-bold text-blue-700">{r.type}</td>
                          <td className="p-2.5 font-medium text-slate-800">{r.host}</td>
                          <td className="p-2.5 font-mono text-slate-600 break-all max-w-[200px]">
                            {r.value}
                          </td>
                          <td className="p-2.5 text-right text-[11px] text-slate-500 whitespace-nowrap">
                            {r.source}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-xs text-slate-500 bg-white border border-slate-200 rounded-xl p-3">
                  No A, CNAME, MX, or TXT records have propagated publicly yet for{' '}
                  <strong>{autoFetchData.domain}</strong>.
                </div>
              )}
            </div>
          )}

          {/* Optional Cloudflare API Token Input */}
          <form onSubmit={handleVerifyToken} className="space-y-2.5 pt-2 border-t border-slate-100">
            <label className="block text-xs font-semibold text-slate-700">
              Optional: Cloudflare API Token for {activeDomainName || 'this domain'} (Zone:Edit · Write Sync)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Key className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="password"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder="Paste Cloudflare API Token (only needed for Cloudflare Zone editing)..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2.5 text-xs text-slate-900"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !apiToken.trim()}
                className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Verify Key</span>
              </button>
            </div>
          </form>

          {/* Zone Selection & Connect */}
          {verified && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="text-xs font-semibold text-slate-800">
                Select Cloudflare Zone ({zones.length} available)
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={selectedZoneId}
                  onChange={(e) => setSelectedZoneId(e.target.value)}
                  className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900"
                >
                  <option value="">-- Match {activeDomainName} --</option>
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} ({z.status})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleConnectDomain(false)}
                  disabled={loading}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  Connect Zone
                </button>
              </div>
            </div>
          )}

          {/* Connected Zone & Nameservers */}
          {selectedDomainObj && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                {selectedDomainObj.cloudflareZoneId ? (
                  <>
                    <div className="font-bold text-emerald-800">
                      Connected Zone: {selectedDomainObj.cloudflareZoneName} (
                      {selectedDomainObj.cloudflareAccountLabel || 'Cloudflare'})
                    </div>
                    {selectedDomainObj.cloudflareNameservers &&
                      selectedDomainObj.cloudflareNameservers.length > 0 && (
                        <div className="text-slate-600">
                          Nameservers: {selectedDomainObj.cloudflareNameservers.join(', ')}
                        </div>
                      )}
                  </>
                ) : (
                  <div className="text-slate-600">
                    Already know your provider nameservers (Cloudflare, Vercel, Dynv6, etc.)?
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenNameservers(selectedDomainObj);
                }}
                className="px-3.5 py-2 bg-white border border-slate-300 hover:border-blue-600 text-blue-600 font-semibold rounded-xl inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Server className="w-3.5 h-3.5" />
                <span>Edit Nameservers</span>
              </button>
            </div>
          )}

          {/* Live Cloudflare DNS Records */}
          {records.length > 0 && (
            <div className="space-y-3">
              <div className="text-xs font-bold text-slate-800">Cloudflare DNS Records</div>
              <form onSubmit={handleAddRecord} className="grid grid-cols-12 gap-2">
                <select
                  value={recType}
                  onChange={(e) => setRecType(e.target.value as any)}
                  className="col-span-3 bg-slate-50 border border-slate-300 rounded-lg px-2 py-2 text-xs font-semibold"
                >
                  <option value="A">A</option>
                  <option value="CNAME">CNAME</option>
                  <option value="TXT">TXT</option>
                </select>
                <input
                  type="text"
                  value={recName}
                  onChange={(e) => setRecName(e.target.value)}
                  placeholder="Name"
                  className="col-span-3 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-2 text-xs"
                />
                <input
                  type="text"
                  value={recContent}
                  onChange={(e) => setRecContent(e.target.value)}
                  placeholder="IPv4 / Target"
                  className="col-span-4 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={loading || !recContent.trim()}
                  className="col-span-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </form>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="p-2.5">Type</th>
                      <th className="p-2.5">Name</th>
                      <th className="p-2.5">Content</th>
                      <th className="p-2.5 text-right">Del</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {records.map((r) => (
                      <tr key={r.id}>
                        <td className="p-2.5 font-bold">{r.type}</td>
                        <td className="p-2.5 truncate max-w-[120px]">{r.name}</td>
                        <td className="p-2.5 truncate max-w-[160px]">{r.content}</td>
                        <td className="p-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord(r.id)}
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
