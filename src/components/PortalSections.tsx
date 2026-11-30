import React, { useState, useEffect } from 'react';
import { getSupabaseClient, mapDomainRow, mapOrderRow, mapPublishedSiteRow, mapTicketRow } from '../supabase';
import {
  buildWebsiteRealTime,
  cleanDomainHost,
  deletePublishedSiteFromSupabase,
  liveDnsCheckRealTime,
  savePublishedSiteToSupabase,
} from '../utils/api';
import {
  DomainRecord,
  LiveDnsLookupResult,
  PortalSection,
  PublishedSiteRecord,
  ShopOrder,
  SupportTicket,
  UserProfile,
} from '../types';
import { DnsRecordsEditor } from './DnsRecordsEditor';
import { DomainManageMenu, VercelConnectPanel } from './DomainManagementViews';
import { DomainDiagnosticsPanel } from './DomainDiagnosticsPanel';
import {
  RefreshCw,
  Cloud,
  ExternalLink,
  ShoppingBag,
  Trash2,
  CheckCircle2,
  Copy,
  Check,
  Send,
  Globe,
  Server,
  Sparkles,
  ShieldCheck,
  Zap,
  Loader2,
  Plus,
  FileText,
  Download,
} from 'lucide-react';

export const ManageDnsView: React.FC<{
  domains: DomainRecord[];
  activeDomainName?: string;
  onOpenCloudflare: (domain: DomainRecord) => void;
  onSelectDomainAction: (domain: DomainRecord, section: PortalSection) => void;
  onNavigate: (sec: PortalSection) => void;
  sessionTokensByDomain?: Record<string, string>;
  desecToken?: string;
  onSaveDesecToken?: (token: string) => void;
  dynv6Token?: string;
  onSaveDynv6Token?: (token: string) => void;
}> = ({
  domains,
  activeDomainName,
  onOpenCloudflare,
  onSelectDomainAction,
  onNavigate,
  sessionTokensByDomain,
  desecToken,
  onSaveDesecToken,
  dynv6Token,
  onSaveDynv6Token,
}) => {
  const [selectedDomain, setSelectedDomain] = useState(activeDomainName || domains[0]?.domain || '');
  const [customInput, setCustomInput] = useState('');
  const [useCustomLookup, setUseCustomLookup] = useState(domains.length === 0);
  const [liveDns, setLiveDns] = useState<LiveDnsLookupResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');

  useEffect(() => {
    if (activeDomainName && domains.some((d) => d.domain === activeDomainName)) {
      setSelectedDomain(activeDomainName);
      setUseCustomLookup(false);
    } else if (domains.length > 0 && !selectedDomain) {
      setSelectedDomain(domains[0].domain);
      setUseCustomLookup(false);
    } else if (domains.length === 0) {
      setUseCustomLookup(true);
    }
  }, [activeDomainName, domains, selectedDomain]);

  const activeLookupDomain = cleanDomainHost(useCustomLookup ? customInput : selectedDomain);

  const runLiveLookup = async (domainName: string) => {
    const clean = cleanDomainHost(domainName);
    if (!clean) return;
    setLoading(true);
    setLookupError('');
    try {
      const data = await liveDnsCheckRealTime(clean);
      setLiveDns(data);
    } catch (err: any) {
      setLookupError(err?.message || 'Could not inspect live DNS right now.');
    } finally {
      setLoading(false);
    }
  };

  const matched = domains.find((d) => d.domain === selectedDomain);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="text-xs text-slate-500 flex items-center gap-2">
        <button type="button" onClick={() => onNavigate('dashboard')} className="hover:text-blue-600 cursor-pointer">
          Portal Home
        </button>
        <span>/</span>
        <span>Domains</span>
        <span>/</span>
        <span className="text-blue-600 font-medium">Manage DNS</span>
      </div>

      <h1 className="text-2xl font-extrabold text-slate-900">Manage DNS</h1>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          {domains.length > 0 && !useCustomLookup ? (
            <select
              value={selectedDomain}
              onChange={(e) => {
                if (e.target.value === '__custom__') {
                  setUseCustomLookup(true);
                } else {
                  setSelectedDomain(e.target.value);
                }
              }}
              className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-blue-600"
            >
              {domains.map((d) => (
                <option key={d.id} value={d.domain}>
                  {d.domain}
                </option>
              ))}
              <option value="__custom__">+ Paste / Check any other domain...</option>
            </select>
          ) : (
            <div className="flex-1 flex gap-2">
              <input
                type="text"
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    runLiveLookup(customInput);
                  }
                }}
                placeholder="Paste any domain to locate DNS records (e.g. app.qzz.io, mysite.com)..."
                className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm"
              />
              {domains.length > 0 && (
                <button
                  type="button"
                  onClick={() => setUseCustomLookup(false)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  My Domains
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => runLiveLookup(activeLookupDomain)}
            disabled={loading || !activeLookupDomain}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Check DNS Propagation</span>
          </button>

          {matched && !useCustomLookup && (
            <>
              <button
                type="button"
                onClick={() => onSelectDomainAction(matched, 'manage_nameservers')}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Server className="w-3.5 h-3.5" />
                <span>Nameservers</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenCloudflare(matched)}
                className="px-4 py-2.5 bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Cloud className="w-4 h-4 text-amber-500 fill-amber-500" />
                <span>Connect / Auto-Fetch</span>
              </button>
            </>
          )}
        </div>

        {lookupError && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs">
            {lookupError}
          </div>
        )}

        {liveDns && (
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Domain: <strong className="text-blue-600">{liveDns.domain}</strong>
                {liveDns.detectedProvider && (
                  <>
                    {' · Provider: '}
                    <strong className="text-emerald-700">{liveDns.detectedProvider}</strong>
                  </>
                )}
              </span>
              <span className="tabular-nums">
                Checked {new Date(liveDns.checkedAt).toLocaleTimeString()}
              </span>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="p-3">Type</th>
                  <th className="p-3">Host</th>
                  <th className="p-3">Value</th>
                  <th className="p-3 text-right">TTL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {liveDns.records.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-4 text-center text-slate-400">
                      No public A, AAAA, CNAME, NS, MX, or TXT records propagating yet.
                    </td>
                  </tr>
                ) : (
                  liveDns.records.map((r, i) => (
                    <tr key={i}>
                      <td className="p-3 font-bold text-blue-700">{r.type}</td>
                      <td className="p-3 text-slate-700 font-medium">{r.name || liveDns.domain}</td>
                      <td className="p-3 break-all text-slate-700 font-mono">{r.data}</td>
                      <td className="p-3 text-right tabular-nums text-slate-500">{r.TTL}s</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {matched && (
        <>
          <DnsRecordsEditor
            domain={matched}
            sessionToken={sessionTokensByDomain?.[matched.id]}
            desecToken={desecToken}
            onSaveDesecToken={onSaveDesecToken}
            dynv6Token={dynv6Token}
            onSaveDynv6Token={onSaveDynv6Token}
          />
          <DomainDiagnosticsPanel domain={matched.domain} />
          <DomainManageMenu
            activeSection="manage_dns"
            activeDomain={matched}
            onNavigate={onNavigate}
          />
        </>
      )}
    </div>
  );
};

export const RenewalsView: React.FC<{
  domains: DomainRecord[];
  onNavigate: (sec: PortalSection) => void;
  onDomainUpdated: (domain: DomainRecord) => void;
}> = ({ domains, onNavigate, onDomainUpdated }) => {
  const [renewedMsg, setRenewedMsg] = useState('');

  const toggleRenew = async (d: DomainRecord) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const { data, error } = await supabase
      .from('domains')
      .update({ auto_renew: !d.autoRenew })
      .eq('id', d.id)
      .select('*')
      .single();
    if (!error && data) onDomainUpdated(mapDomainRow(data));
  };

  const handleRenewNow = async (d: DomainRecord) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const baseYear = d.expiresAt
      ? parseInt(d.expiresAt.slice(0, 4), 10) || new Date().getFullYear()
      : new Date().getFullYear();
    const nextExpiry = `${baseYear + 1}-12-31`;
    const { data, error } = await supabase
      .from('domains')
      .update({ expires_at: nextExpiry })
      .eq('id', d.id)
      .select('*')
      .single();
    if (!error && data) {
      onDomainUpdated(mapDomainRow(data));
      setRenewedMsg(`Renewed ${d.domain} for 1 year ($0.00). New expiry: ${nextExpiry}.`);
      setTimeout(() => setRenewedMsg(''), 4000);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="text-xs text-slate-500 flex items-center gap-2">
        <button type="button" onClick={() => onNavigate('dashboard')} className="hover:text-blue-600 cursor-pointer">
          Portal Home
        </button>
        <span>/</span>
        <span className="text-blue-600 font-medium">Domain Renewals</span>
      </div>

      <h1 className="text-2xl font-extrabold text-slate-900">Domain Renewals</h1>

      {renewedMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{renewedMsg}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-200">
        {domains.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No domains to renew yet.</div>
        ) : (
          domains.map((d) => (
            <div key={d.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                {d.siteUrl ? (
                  <a
                    href={d.siteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-bold text-blue-600 hover:underline underline-offset-2 inline-flex items-center gap-1"
                  >
                    <span>{d.domain}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  <span className="font-bold text-slate-900">{d.domain}</span>
                )}
                <div className="text-xs text-slate-500 mt-1">
                  Renewal Cost: <strong className="text-emerald-700">$0.00 / year</strong>
                  {d.expiresAt ? ` · Expires ${d.expiresAt}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => toggleRenew(d)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                    d.autoRenew
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-slate-50 border-slate-300 text-slate-600'
                  }`}
                >
                  Auto-Renew: {d.autoRenew ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => handleRenewNow(d)}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Renew 1 Year ($0)
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const StoreOrdersView: React.FC<{
  orders: ShopOrder[];
  domains: DomainRecord[];
  onOpenCloudflare: (domain: DomainRecord) => void;
  onSelectDomainAction: (domain: DomainRecord, section: PortalSection) => void;
  onNavigate: (sec: PortalSection) => void;
  onOrderDeleted: (orderId: string) => void;
}> = ({ orders, domains, onOpenCloudflare, onSelectDomainAction, onNavigate, onOrderDeleted }) => {
  const handleRemoveOrder = async (orderId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const { error } = await supabase.from('orders').delete().eq('id', orderId);
    if (!error) onOrderDeleted(orderId);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="text-xs text-slate-500 flex items-center gap-2">
        <button type="button" onClick={() => onNavigate('dashboard')} className="hover:text-blue-600 cursor-pointer">
          Portal Home
        </button>
        <span>/</span>
        <span className="text-blue-600 font-medium">Domain Shop</span>
      </div>

      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <ShoppingBag className="w-6 h-6 text-amber-500" />
            <span>Domain Shop</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Claimed domains &amp; receipts in your account ($0.00 Free Open-World Tier).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('billing')}
            className="px-4 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-blue-600" />
            <span>View Receipts ({orders.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('register_domain')}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl cursor-pointer"
          >
            Register Another Domain
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-200">
        {orders.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Globe className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-700">Your Domain Shop is empty</p>
            <button
              type="button"
              onClick={() => onNavigate('register_domain')}
              className="px-5 py-2.5 bg-blue-600 text-white text-xs font-semibold rounded-xl cursor-pointer"
            >
              Find a Domain
            </button>
          </div>
        ) : (
          orders.map((ord) => {
            const matchedDomain = domains.find(
              (d) => d.domain.toLowerCase() === ord.domain.toLowerCase()
            );
            const receiptDate = ord.createdAt
              ? new Date(String(ord.createdAt)).toLocaleDateString()
              : 'Today';
            return (
              <div key={ord.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  {matchedDomain?.siteUrl ? (
                    <a
                      href={matchedDomain.siteUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-blue-600 hover:underline underline-offset-2 text-base inline-flex items-center gap-1"
                    >
                      <span>{ord.domain}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : matchedDomain ? (
                    <button
                      type="button"
                      onClick={() => onSelectDomainAction(matchedDomain, 'manage_domain')}
                      className="font-bold text-blue-600 hover:underline underline-offset-2 text-base inline-flex items-center gap-1 cursor-pointer text-left"
                    >
                      <span>{ord.domain}</span>
                    </button>
                  ) : (
                    <span className="font-bold text-slate-900 text-base">{ord.domain}</span>
                  )}
                  <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span>Receipt <strong className="font-mono text-slate-700">{ord.id}</strong></span>
                    <span>·</span>
                    <span>{receiptDate}</span>
                    <span>·</span>
                    <strong className="text-emerald-700">{ord.amountLabel}</strong>
                    <span>·</span>
                    <span>
                      {matchedDomain?.cloudflareZoneId
                        ? `Cloudflare (${matchedDomain.cloudflareAccountLabel || 'Active'})`
                        : matchedDomain?.nameservers && matchedDomain.nameservers.length > 0
                          ? `DNS (${matchedDomain.nameservers[0]})`
                          : 'Pending DNS / Nameservers'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {matchedDomain && (
                    <>
                      <button
                        type="button"
                        onClick={() => onSelectDomainAction(matchedDomain, 'manage_dns')}
                        className="px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-xl cursor-pointer"
                      >
                        DNS Records
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectDomainAction(matchedDomain, 'manage_nameservers')}
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Server className="w-3.5 h-3.5" />
                        <span>Nameservers</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenCloudflare(matchedDomain)}
                        className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Cloud className="w-3.5 h-3.5 fill-white" />
                        <span>Connect Cloud</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveOrder(ord.id)}
                    className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                    title="Remove order entry"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export const SupportTicketsView: React.FC<{
  profile: UserProfile;
  tickets: SupportTicket[];
  onNavigate: (sec: PortalSection) => void;
  onTicketCreated: (ticket: SupportTicket) => void;
  onTicketUpdated: (ticket: SupportTicket) => void;
}> = ({ profile, tickets, onNavigate, onTicketCreated, onTicketUpdated }) => {
  const [subject, setSubject] = useState('');
  const [department, setDepartment] = useState<SupportTicket['department']>('Cloudflare DNS');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleOpenTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subject.trim().length < 3 || message.trim().length < 5) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setSubmitting(true);
    const id = `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      const { data, error } = await supabase
        .from('tickets')
        .insert({
          id,
          user_id: profile.uid,
          subject: subject.trim(),
          department,
          message: message.trim(),
          status: 'open',
        })
        .select('*')
        .single();
      if (!error && data) {
        onTicketCreated(mapTicketRow(data));
        setSubject('');
        setMessage('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseTicket = async (ticket: SupportTicket) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const { data, error } = await supabase
      .from('tickets')
      .update({ status: 'closed' })
      .eq('id', ticket.id)
      .select('*')
      .single();
    if (!error && data) onTicketUpdated(mapTicketRow(data));
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="text-xs text-slate-500 flex items-center gap-2">
        <button type="button" onClick={() => onNavigate('dashboard')} className="hover:text-blue-600 cursor-pointer">
          Portal Home
        </button>
        <span>/</span>
        <span className="text-blue-600 font-medium">Support Tickets</span>
      </div>

      <h1 className="text-2xl font-extrabold text-slate-900">Support Tickets</h1>

      <form onSubmit={handleOpenTicket} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <h2 className="text-sm font-bold text-slate-900">Open a New Ticket</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject (e.g. Cloudflare nameserver setup)"
            required
            minLength={3}
            className="bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900"
          />
          <select
            value={department}
            onChange={(e) => setDepartment(e.target.value as any)}
            className="bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900"
          >
            <option value="Cloudflare DNS">Cloudflare DNS</option>
            <option value="Domain Registry">Domain Registry</option>
            <option value="Free Hosting & SSL">Free Hosting & SSL</option>
            <option value="General Support">General Support</option>
          </select>
        </div>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Describe your question or issue..."
          required
          minLength={5}
          rows={3}
          className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 resize-none"
        />
        <button
          type="submit"
          disabled={submitting}
          className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-2 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{submitting ? 'Submitting...' : 'Submit Ticket'}</span>
        </button>
      </form>

      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-200">
        {tickets.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No support tickets submitted yet.</div>
        ) : (
          tickets.map((t) => (
            <div key={t.id} className="p-4 sm:p-5 flex items-start justify-between gap-4">
              <div>
                <div className="font-semibold text-sm text-slate-900">{t.subject}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {t.department} · Status: <strong className="uppercase">{t.status}</strong>
                </div>
                <p className="text-xs text-slate-600 mt-2">{t.message}</p>
              </div>
              {t.status !== 'closed' && (
                <button
                  type="button"
                  onClick={() => handleCloseTicket(t)}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg shrink-0 cursor-pointer"
                >
                  Close
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const AffiliatesView: React.FC<{
  profile: UserProfile;
  onNavigate: (sec: PortalSection) => void;
}> = ({ profile, onNavigate }) => {
  const [copied, setCopied] = useState(false);
  const shareLink = `${window.location.origin}/?ref=${profile.workspaceHandle}`;

  const copyLink = () => {
    navigator.clipboard.writeText(shareLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="text-xs text-slate-500 flex items-center gap-2">
        <button type="button" onClick={() => onNavigate('dashboard')} className="hover:text-blue-600 cursor-pointer">
          Portal Home
        </button>
        <span>/</span>
        <span className="text-blue-600 font-medium">Affiliates & Referral</span>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <h1 className="text-xl font-bold text-slate-900">Share OpenHost Portal</h1>
        <p className="text-sm text-slate-600">
          Invite creators and developers to register free domains and connect Cloudflare.
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            readOnly
            value={shareLink}
            className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-800"
          />
          <button
            type="button"
            onClick={copyLink}
            className="px-4 py-2.5 bg-blue-600 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Link'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export const BillingView: React.FC<{
  profile: UserProfile;
  orders: ShopOrder[];
  domains: DomainRecord[];
  onNavigate: (sec: PortalSection) => void;
  onSelectDomainAction: (domain: DomainRecord, section: PortalSection) => void;
  onOrderCreated?: (order: ShopOrder) => void;
}> = ({ profile, orders, domains, onNavigate, onSelectDomainAction, onOrderCreated }) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [syncingReceipts, setSyncingReceipts] = useState(false);

  const orderedDomainSet = new Set(orders.map((o) => o.domain.toLowerCase()));
  const missingReceiptDomains = domains.filter(
    (d) => !orderedDomainSet.has(d.domain.toLowerCase())
  );

  const handleSyncMissingReceipts = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || missingReceiptDomains.length === 0 || syncingReceipts) return;
    setSyncingReceipts(true);
    try {
      for (const dom of missingReceiptDomains) {
        const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const { data: ordRow } = await supabase
          .from('orders')
          .insert({
            id: orderId,
            user_id: profile.uid,
            domain: dom.domain,
            amount_label: '$0.00 Free',
            status: dom.cloudflareZoneId ? 'cloudflare_linked' : 'completed',
          })
          .select('*')
          .maybeSingle();
        if (ordRow && onOrderCreated) {
          onOrderCreated(mapOrderRow(ordRow));
        }
      }
    } finally {
      setSyncingReceipts(false);
    }
  };

  const formatReceiptDate = (raw: unknown): string => {
    if (!raw) return new Date().toLocaleString();
    const dt = new Date(String(raw));
    return Number.isNaN(dt.getTime()) ? String(raw) : dt.toLocaleString();
  };

  const handleCopyReceipt = (ord: ShopOrder, matchedDomain?: DomainRecord) => {
    const nsText =
      matchedDomain?.nameservers && matchedDomain.nameservers.length > 0
        ? matchedDomain.nameservers.join(', ')
        : 'Pending Nameservers';
    const text = [
      'OpenHost Domain Receipt',
      `Receipt ID: ${ord.id}`,
      `Date: ${formatReceiptDate(ord.createdAt)}`,
      `Account: ${profile.displayName} (${profile.email})`,
      `Domain: ${ord.domain}`,
      `Provider: ${matchedDomain?.cloudflareAccountLabel || matchedDomain?.providerLabel || 'OpenHost Free Tier'}`,
      `Nameservers: ${nsText}`,
      `Hosting URL: ${matchedDomain?.siteUrl || 'Not published yet'}`,
      `Status: ${ord.status === 'cloudflare_linked' ? 'Cloudflare Linked' : 'Completed · Active'}`,
      `Amount Paid: ${ord.amountLabel}`,
    ].join('\n');
    navigator.clipboard.writeText(text);
    setCopiedId(ord.id);
    setTimeout(() => setCopiedId((c) => (c === ord.id ? null : c)), 1800);
  };

  const handleDownloadReceipt = (ord: ShopOrder, matchedDomain?: DomainRecord) => {
    const esc = (v: string) =>
      v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const nsList =
      matchedDomain?.nameservers && matchedDomain.nameservers.length > 0
        ? matchedDomain.nameservers.join(', ')
        : 'Not delegated yet';
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Receipt ${esc(ord.id)} - ${esc(ord.domain)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; padding: 32px; }
  .card { max-width: 640px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px; }
  .row { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #f1f5f9; font-size: 14px; gap: 16px; }
  .label { color: #64748b; }
  .val { font-weight: 600; text-align: right; word-break: break-word; }
</style>
</head>
<body>
  <div class="card">
    <h1 style="margin:0 0 6px;font-size:20px;">OpenHost Receipt</h1>
    <p style="margin:0 0 20px;color:#64748b;font-size:13px;">Verified Domain Registration &amp; DNS Allocation Record</p>
    <div class="row"><span class="label">Receipt ID</span><span class="val">${esc(ord.id)}</span></div>
    <div class="row"><span class="label">Issued At</span><span class="val">${esc(formatReceiptDate(ord.createdAt))}</span></div>
    <div class="row"><span class="label">Account Holder</span><span class="val">${esc(profile.displayName)} (${esc(profile.email)})</span></div>
    <div class="row"><span class="label">Domain</span><span class="val">${esc(ord.domain)}</span></div>
    <div class="row"><span class="label">Provider</span><span class="val">${esc(matchedDomain?.cloudflareAccountLabel || matchedDomain?.providerLabel || 'OpenHost Free Open-World')}</span></div>
    <div class="row"><span class="label">Nameservers</span><span class="val">${esc(nsList)}</span></div>
    <div class="row"><span class="label">Status</span><span class="val">${esc(ord.status === 'cloudflare_linked' ? 'Cloudflare Linked' : 'Completed')}</span></div>
    <div class="row" style="border-bottom:none;"><span class="label">Total Paid</span><span class="val" style="color:#047857;">${esc(ord.amountLabel)}</span></div>
  </div>
</body>
</html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `openhost-receipt-${ord.domain}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="text-xs text-slate-500 flex items-center gap-2">
        <button type="button" onClick={() => onNavigate('dashboard')} className="hover:text-blue-600 cursor-pointer">
          Portal Home
        </button>
        <span>/</span>
        <span className="text-blue-600 font-medium">Billing &amp; Receipts</span>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Free Open-World Plan</h1>
          <p className="text-xs text-slate-500 mt-1">
            Account: <strong className="text-slate-700">{profile.displayName}</strong> ({profile.email}) · {domains.length} domain{domains.length === 1 ? '' : 's'} · {orders.length} receipt{orders.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {missingReceiptDomains.length > 0 && (
            <button
              type="button"
              onClick={handleSyncMissingReceipts}
              disabled={syncingReceipts}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            >
              {syncingReceipts && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Generate Missing Receipts ({missingReceiptDomains.length})</span>
            </button>
          )}
          <div className="text-2xl font-bold tabular-nums text-emerald-700">$0.00/mo</div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-200">
        {orders.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <FileText className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm text-slate-500">
              {missingReceiptDomains.length > 0
                ? `${missingReceiptDomains.length} domain(s) in your account can generate a verified receipt above.`
                : 'No receipts yet. Register or connect a domain to issue a receipt.'}
            </div>
            {missingReceiptDomains.length === 0 && (
              <button
                type="button"
                onClick={() => onNavigate('register_domain')}
                className="px-4 py-2 bg-blue-600 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                Find a Domain
              </button>
            )}
          </div>
        ) : (
          orders.map((o) => {
            const matchedDomain = domains.find(
              (d) => d.domain.toLowerCase() === o.domain.toLowerCase()
            );
            const isCopied = copiedId === o.id;
            return (
              <div key={o.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    {matchedDomain ? (
                      <button
                        type="button"
                        onClick={() => onSelectDomainAction(matchedDomain, 'manage_domain')}
                        className="text-sm font-bold text-blue-600 hover:underline cursor-pointer text-left"
                      >
                        {o.domain}
                      </button>
                    ) : (
                      <span className="text-sm font-bold text-slate-900">{o.domain}</span>
                    )}
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                      {o.status === 'cloudflare_linked' ? 'Cloudflare Linked' : 'Completed'}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">{o.id}</span>
                  </div>

                  <div className="text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>Issued: {formatReceiptDate(o.createdAt)}</span>
                    <span>·</span>
                    <span>
                      Provider:{' '}
                      <strong>
                        {matchedDomain?.cloudflareAccountLabel ||
                          matchedDomain?.providerLabel ||
                          'OpenHost Free Tier'}
                      </strong>
                    </span>
                    {matchedDomain?.nameservers && matchedDomain.nameservers.length > 0 && (
                      <>
                        <span>·</span>
                        <span>NS: {matchedDomain.nameservers.join(', ')}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-bold mr-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {o.amountLabel}
                  </span>
                  {matchedDomain?.siteUrl && (
                    <a
                      href={matchedDomain.siteUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold rounded-lg inline-flex items-center gap-1"
                    >
                      <span>Site</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {matchedDomain && (
                    <button
                      type="button"
                      onClick={() => onSelectDomainAction(matchedDomain, 'manage_dns')}
                      className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg cursor-pointer"
                    >
                      DNS
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleCopyReceipt(o, matchedDomain)}
                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    {isCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>{isCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadReceipt(o, matchedDomain)}
                    className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Receipt</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export const ServicesView: React.FC<{
  profile: UserProfile;
  domains: DomainRecord[];
  publishedSites: PublishedSiteRecord[];
  activeDomain: DomainRecord | null;
  onSelectDomain: (domain: DomainRecord) => void;
  onNavigate: (sec: PortalSection) => void;
  onDomainUpdated: (domain: DomainRecord) => void;
  onSitePublished: (site: PublishedSiteRecord) => void;
  onSiteDeleted: (domainName: string) => void;
  sessionTokensByDomain?: Record<string, string>;
  desecToken?: string;
  dynv6Token?: string;
  vercelToken?: string;
  onSaveVercelToken?: (token: string) => void;
}> = ({
  profile,
  domains,
  publishedSites,
  activeDomain,
  onSelectDomain,
  onNavigate,
  onDomainUpdated,
  onSitePublished,
  onSiteDeleted,
  sessionTokensByDomain,
  desecToken,
  dynv6Token,
  vercelToken,
  onSaveVercelToken,
}) => {
  const [selectedDomainId, setSelectedDomainId] = useState(
    activeDomain?.id || domains[0]?.id || ''
  );
  const [businessName, setBusinessName] = useState(profile.displayName || '');
  const [description, setDescription] = useState('');
  const [building, setBuilding] = useState(false);
  const [deletingSiteDomain, setDeletingSiteDomain] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (activeDomain?.id) {
      setSelectedDomainId(activeDomain.id);
    } else if (domains[0]?.id && !domains.some((d) => d.id === selectedDomainId)) {
      setSelectedDomainId(domains[0].id);
    }
  }, [activeDomain?.id, domains]);

  const currentDomain = domains.find((d) => d.id === selectedDomainId) || domains[0] || null;
  const activeSites = domains.filter((d) => Boolean(d.siteUrl));
  const vercelConnectedCount = domains.filter((d) => Boolean(d.vercelProjectId)).length;
  const sslReadyCount = domains.filter(
    (d) => Boolean(d.cloudflareZoneId || (d.nameservers && d.nameservers.length > 0))
  ).length;

  const handleBuildSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentDomain) {
      onNavigate('register_domain');
      return;
    }
    setBuilding(true);
    setError('');
    setNotice('');
    try {
      const built = await buildWebsiteRealTime({
        domain: currentDomain.domain,
        businessName: businessName.trim() || currentDomain.name,
        description:
          description.trim() || 'Live website with global edge SSL and custom domain hosting.',
        ownerName: profile.displayName,
      });

      const supabase = getSupabaseClient();
      if (supabase) {
        const saved = await savePublishedSiteToSupabase(supabase, {
          userId: profile.uid,
          domainId: currentDomain.id,
          domain: currentDomain.domain,
          title: built.title,
          description: built.description,
          htmlContent: built.htmlContent,
          siteUrl: built.siteUrl,
        });
        if (saved.domainRow) onDomainUpdated(mapDomainRow(saved.domainRow));
        if (saved.siteRow) {
          onSitePublished(mapPublishedSiteRow(saved.siteRow));
        }
        setNotice(
          saved.needsSqlMigration
            ? `Website built for ${currentDomain.domain}! Run supabase/schema.sql in Supabase SQL Editor to store site HTML permanently.`
            : `Website published and permanently saved for ${currentDomain.domain}.`
        );
      }
      setDescription('');
    } catch (err: any) {
      setError(err?.message || 'Could not publish website.');
    } finally {
      setBuilding(false);
    }
  };

  const handleRebuildQuick = async (dom: DomainRecord) => {
    const existingSite = publishedSites.find((s) => s.domain === dom.domain);
    setSelectedDomainId(dom.id);
    onSelectDomain(dom);
    setBuilding(true);
    setError('');
    setNotice('');
    try {
      const built = await buildWebsiteRealTime({
        domain: dom.domain,
        businessName: existingSite?.title || dom.name,
        description:
          existingSite?.description || 'Live website with global edge SSL and custom domain hosting.',
        ownerName: profile.displayName,
      });
      const supabase = getSupabaseClient();
      if (supabase) {
        const saved = await savePublishedSiteToSupabase(supabase, {
          userId: profile.uid,
          domainId: dom.id,
          domain: dom.domain,
          title: built.title,
          description: built.description,
          htmlContent: built.htmlContent,
          siteUrl: built.siteUrl,
        });
        if (saved.domainRow) onDomainUpdated(mapDomainRow(saved.domainRow));
        if (saved.siteRow) onSitePublished(mapPublishedSiteRow(saved.siteRow));
      }
      setNotice(`Rebuilt & saved website for ${dom.domain}.`);
    } catch (err: any) {
      setError(err?.message || 'Could not rebuild website.');
    } finally {
      setBuilding(false);
    }
  };

  const handleDeleteSite = async (dom: DomainRecord) => {
    const supabase = getSupabaseClient();
    if (!supabase || deletingSiteDomain) return;
    setDeletingSiteDomain(dom.domain);
    setError('');
    try {
      await deletePublishedSiteFromSupabase(supabase, profile.uid, dom.domain);
      const { data: updatedRow, error: domErr } = await supabase
        .from('domains')
        .update({ site_url: null })
        .eq('id', dom.id)
        .select('*')
        .single();
      if (!domErr && updatedRow) {
        onDomainUpdated(mapDomainRow(updatedRow));
      }
      onSiteDeleted(dom.domain);
      setNotice(`Removed hosted website for ${dom.domain}.`);
    } catch (err: any) {
      setError(err?.message || 'Could not remove website.');
    } finally {
      setDeletingSiteDomain(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="text-xs text-slate-500 flex items-center gap-2">
        <button type="button" onClick={() => onNavigate('dashboard')} className="hover:text-blue-600 cursor-pointer">
          Portal Home
        </button>
        <span>/</span>
        <span className="text-blue-600 font-medium">Free Websites & Services</span>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            Free Websites, SSL & Hosting Services
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Permanently hosted HTML websites synced with Supabase plus 1-click Vercel custom-domain hosting.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('register_domain')}
          className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Get New Domain</span>
        </button>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Sparkles className="w-5 h-5 text-indigo-600" />
            <span className="text-sm font-medium text-slate-700">Published Sites</span>
          </div>
          <span className="text-2xl font-light tabular-nums text-blue-600">
            {activeSites.length}
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Zap className="w-5 h-5 text-slate-900" />
            <span className="text-sm font-medium text-slate-700">Vercel Projects</span>
          </div>
          <span className="text-2xl font-light tabular-nums text-blue-600">
            {vercelConnectedCount}
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <span className="text-sm font-medium text-slate-700">DNS & SSL Ready</span>
          </div>
          <span className="text-2xl font-light tabular-nums text-blue-600">
            {sslReadyCount}
          </span>
        </div>
      </div>

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Quick Build / Publish Website Form */}
      <form onSubmit={handleBuildSite} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Build & Permanently Save Website</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Generated pages stay live at <span className="font-mono">/site/&lt;domain&gt;</span> and on your custom domain across redeploys.
            </p>
          </div>
        </div>

        {domains.length === 0 ? (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-600">Claim a free domain first to publish a website or attach Vercel hosting.</span>
            <button
              type="button"
              onClick={() => onNavigate('register_domain')}
              className="px-4 py-2 bg-blue-600 text-white font-semibold rounded-lg cursor-pointer shrink-0"
            >
              Find a Domain
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Target Domain</label>
              <select
                value={selectedDomainId}
                onChange={(e) => {
                  setSelectedDomainId(e.target.value);
                  const found = domains.find((d) => d.id === e.target.value);
                  if (found) onSelectDomain(found);
                }}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 font-semibold"
              >
                {domains.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.domain}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Business / App Name</label>
              <input
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g. Aicraft App"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Website Description</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what your site offers..."
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 resize-none"
              />
            </div>

            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={building}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl inline-flex items-center gap-2 cursor-pointer"
              >
                {building ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{building ? 'Publishing & Saving...' : 'Build & Publish Free Website'}</span>
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Hosted Websites List */}
      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-200">
        <div className="px-5 py-3.5 bg-slate-50/70 rounded-t-2xl flex items-center justify-between text-xs font-bold text-slate-700">
          <span>Your Hosted Websites</span>
          <span>{activeSites.length} active</span>
        </div>

        {activeSites.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No websites published yet. Pick a domain above and publish your first site for free.
          </div>
        ) : (
          activeSites.map((dom) => {
            const siteMeta = publishedSites.find((s) => s.domain === dom.domain);
            return (
              <div
                key={dom.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <a
                      href={dom.siteUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-blue-600 hover:underline inline-flex items-center gap-1 text-sm"
                    >
                      <span>{dom.domain}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    {siteMeta && (
                      <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[11px] font-semibold">
                        Saved in Supabase
                      </span>
                    )}
                    {dom.vercelProjectName && (
                      <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-full text-[11px] font-semibold">
                        Vercel: {dom.vercelProjectName}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-600 truncate">
                    {siteMeta ? `${siteMeta.title} — ${siteMeta.description}` : `Hosted at ${dom.siteUrl}`}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={dom.siteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1"
                  >
                    <span>Open Site</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    disabled={building}
                    onClick={() => handleRebuildQuick(dom)}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    Rebuild
                  </button>
                  <button
                    type="button"
                    disabled={deletingSiteDomain === dom.domain}
                    onClick={() => handleDeleteSite(dom)}
                    className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                    title="Delete hosted website"
                  >
                    {deletingSiteDomain === dom.domain ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 1-Click Vercel Project Hosting Connect for Current Domain */}
      {currentDomain && (
        <VercelConnectPanel
          domain={currentDomain}
          vercelToken={vercelToken}
          onSaveVercelToken={onSaveVercelToken}
          cloudflareToken={sessionTokensByDomain?.[currentDomain.id]}
          desecToken={desecToken}
          dynv6Token={dynv6Token}
          onDomainUpdated={onDomainUpdated}
        />
      )}
    </div>
  );
};

