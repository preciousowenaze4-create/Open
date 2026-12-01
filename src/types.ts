export interface UserProfile {
  uid: string;
  displayName: string;
  workspaceHandle: string;
  email: string;
  plan: 'Free Open-World';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateNameserverEntry {
  hostname: string;
  ip: string;
}

export interface DomainRecord {
  id: string;
  userId: string;
  domain: string;
  name: string;
  tld: string;
  providerLabel: string;
  status: 'active' | 'cloudflare_connected' | 'pending_dns';
  cloudflareZoneId?: string;
  cloudflareZoneName?: string;
  cloudflareStatus?: string;
  cloudflareNameservers?: string[];
  cloudflareAccountLabel?: string;
  nameserverMode?: 'default' | 'custom';
  nameservers?: string[];
  privateNameservers?: PrivateNameserverEntry[];
  eppCode?: string;
  registrarLock?: boolean;
  expiresAt?: string;
  contactName?: string;
  contactOrg?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactCountry?: string;
  siteUrl?: string;
  vercelProjectId?: string;
  vercelProjectName?: string;
  vercelVerified?: boolean;
  autoRenew: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShopOrder {
  id: string;
  userId: string;
  domain: string;
  amountLabel: string;
  status: 'completed' | 'cloudflare_linked';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SupportTicket {
  id: string;
  userId: string;
  subject: string;
  department: 'Domain Registry' | 'Cloudflare DNS' | 'Free Hosting & SSL' | 'General Support';
  message: string;
  status: 'open' | 'answered' | 'closed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DomainSearchResult {
  domain: string;
  name: string;
  tld: string;
  available: boolean;
  isFree: boolean;
  registrationType?: 'live_api' | 'external_free' | 'icann_registrar';
  providerLabel: string;
  dnsStatus: string;
  nameservers: string[];
  latencyMs: number;
  lookupSource: string;
}

export type DnsRecordType = string;

export interface DnsRecordTypeOption {
  type: string;
  code: number;
  meaning: string;
  category: 'common' | 'iana';
}

export interface DnsRecordItem {
  id: string;
  userId: string;
  domainId: string;
  domain: string;
  type: DnsRecordType;
  host: string;
  value: string;
  ttl: number;
  priority?: number;
  proxied?: boolean;
  cloudflareRecordId?: string;
  syncStatus: 'saved' | 'propagated' | 'cloudflare_synced';
  resolvedProvider?: string;
  resolvedIps?: string[];
  reversePtr?: string;
  lastVerifiedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DnsRecordVerificationResult {
  fqdn: string;
  type: string;
  livePropagated: boolean;
  targetReachable: boolean;
  targetIps: string[];
  resolvedProvider?: string;
  reversePtr?: string;
  rdapNetwork?: {
    name?: string;
    handle?: string;
    cidr?: string;
    org?: string;
  } | null;
  liveAnswers: string[];
  liveDomainNameservers?: string[];
  resolversChecked?: string[];
  checkedAt: string;
}

export interface CloudflareDnsRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  ttl: number;
  proxied?: boolean;
}

export interface LiveDnsLookupResult {
  domain: string;
  records: {
    type: string;
    name: string;
    data: string;
    TTL: number;
  }[];
  nameservers: string[];
  detectedProvider?: string;
  status: number;
  checkedAt: string;
}

export interface AutoFetchedDnsRecord {
  id: string;
  type: string;
  host: string;
  value: string;
  ttl: number;
  priority?: number;
  proxied?: boolean;
  cloudflareRecordId?: string;
  source: string;
}

export interface AutoFetchDnsResult {
  domain: string;
  found: boolean;
  source: 'cloudflare_api' | 'dynv6_api' | 'duckdns_api' | 'desec_api' | 'public_dns';
  sourcesChecked: string[];
  detectedProvider: string;
  nameservers: string[];
  parentNameservers?: string[];
  cloudflare?: {
    zoneId: string;
    zoneName: string;
    status: string;
    nameservers: string[];
    accountLabel?: string;
  } | null;
  records: AutoFetchedDnsRecord[];
  checkedAt: string;
}

export interface NameserverVerificationResult {
  verified: boolean;
  domain: string;
  mode: 'default' | 'custom';
  nameservers: string[];
  nsChecks: {
    nameserver: string;
    reachable: boolean;
    ips: string[];
    isCloudflare: boolean;
    provider?: string;
  }[];
  detectedProvider: string;
  liveDomainNs: string[];
  liveMatched: boolean;
  usesCloudflareNs: boolean;
  cloudflareZone?: {
    zoneId: string;
    zoneName: string;
    status: string;
    nameservers: string[];
    accountLabel?: string;
  } | null;
  checkedAt: string;
}

export type PortalSection =
  | 'dashboard'
  | 'my_domains'
  | 'register_domain'
  | 'manage_domain'
  | 'manage_nameservers'
  | 'registrar_lock'
  | 'domain_addons'
  | 'edit_contact'
  | 'private_nameservers'
  | 'epp_code'
  | 'manage_dns'
  | 'renewals'
  | 'transfer_cloudflare'
  | 'services'
  | 'billing'
  | 'support'
  | 'affiliates'
  | 'store'
  | 'account';

export type DomainSearchCategory =
  | 'all_free'
  | 'instant_live'
  | 'open_free'
  | 'global_icann'
  | 'dynv6_core'
  | 'army_zones'
  | 'navy_zones'
  | 'duckdns_live'
  | 'desec_live'
  | 'cloudflare_sub';

export interface WhoisLookupResult {
  domain: string;
  registered: boolean;
  registrar?: string;
  status: string[];
  createdDate?: string;
  expiryDate?: string;
  updatedDate?: string;
  nameservers: string[];
  aRecords: string[];
  aaaaRecords: string[];
  mxRecords: string[];
  txtRecords: string[];
  soaRecord?: string;
  rdapSource?: string;
  checkedAt: string;
}

export interface SslCheckResult {
  domain: string;
  tlsConnected: boolean;
  authorized: boolean;
  authorizationError?: string;
  issuer?: string;
  subject?: string;
  validFrom?: string;
  validTo?: string;
  daysRemaining?: number;
  protocol?: string;
  altnames?: string[];
  error?: string;
  checkedAt: string;
}

export interface PublishedSiteRecord {
  domain: string;
  userId: string;
  domainId?: string;
  title: string;
  description: string;
  htmlContent: string;
  visits: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

