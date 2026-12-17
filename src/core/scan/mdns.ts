/**
 * The small part of DNS / mDNS (RFC 1035, RFC 6762, RFC 6763) needed to
 * discover eSCL scanners: query encoding, response decoding (PTR, SRV, TXT,
 * A, AAAA) and folding the records into scanner entries.
 *
 * Pure: Uint8Array in, plain objects out. No Node APIs, no DOM. Sockets live
 * in src/main/scan/discovery.ts.
 *
 * Names are dotted strings. A dot or backslash inside a label (instance names
 * are free text) is escaped as `\.` / `\\`, so `splitDnsName` can recover the
 * labels. Name comparison is ASCII case-insensitive.
 */

/** eSCL over http. */
export const USCAN_SERVICE = '_uscan._tcp.local';
/** eSCL over https. */
export const USCANS_SERVICE = '_uscans._tcp.local';
/** IPP printing over http (AirPrint / Mopria printers). */
export const IPP_SERVICE = '_ipp._tcp.local';
/** IPP printing over https. */
export const IPPS_SERVICE = '_ipps._tcp.local';

/** A DNS-SD service type in its plain and TLS form; discovery folds both into one entry per device. */
export interface ServicePair {
  plain: string;
  secure: string;
}
/** eSCL scanners (the default everywhere in this module). */
export const ESCL_SERVICES: Readonly<ServicePair> = Object.freeze({ plain: USCAN_SERVICE, secure: USCANS_SERVICE });
/** IPP printers. */
export const IPP_SERVICES: Readonly<ServicePair> = Object.freeze({ plain: IPP_SERVICE, secure: IPPS_SERVICE });
export const MDNS_IPV4_GROUP = '224.0.0.251';
export const MDNS_IPV6_GROUP = 'ff02::fb';
export const MDNS_PORT = 5353;

export const DNS_TYPE = { A: 1, PTR: 12, TXT: 16, AAAA: 28, SRV: 33 } as const;
const CLASS_IN = 1;
/** Top bit of the question class (QU: unicast response wanted) / record class (cache flush). */
const CLASS_TOP_BIT = 0x8000;

const MAX_NAME_LENGTH = 255;
const MAX_LABEL_LENGTH = 63;
/** A packet cannot hold more records than this anyway (each needs >= 11 bytes). */
const MAX_PACKET_BYTES = 9000;

export class DnsDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DnsDecodeError';
  }
}

// ---------------------------------------------------------------------------
// Names

function escapeLabel(label: string): string {
  return label.replace(/[\\.]/g, (c) => `\\${c}`);
}

/** Splits a dotted name into labels, honouring `\.` and `\\` escapes. Trailing dot ignored. */
export function splitDnsName(name: string): string[] {
  const labels: string[] = [];
  let cur = '';
  for (let i = 0; i < name.length; i++) {
    const c = name[i] as string;
    if (c === '\\' && i + 1 < name.length) {
      cur += name[++i];
    } else if (c === '.') {
      labels.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  if (cur !== '') labels.push(cur);
  return labels;
}

/** Joins labels into a dotted name, escaping dots/backslashes inside labels. */
export function joinDnsName(labels: readonly string[]): string {
  return labels.map(escapeLabel).join('.');
}

/** ASCII case-insensitive key for name comparison (DNS ignores ASCII case only). */
export function dnsNameKey(name: string): string {
  return name.replace(/[A-Z]/g, (c) => c.toLowerCase()).replace(/\.$/, '');
}

// ---------------------------------------------------------------------------
// Encoding

export interface DnsQuestion {
  name: string;
  /** One of DNS_TYPE. */
  type: number;
  /** Set the QU bit (ask for a unicast response). Default false. */
  unicastResponse?: boolean;
}

const utf8Encoder = new TextEncoder();

function encodeName(name: string, out: number[]): void {
  const labels = splitDnsName(name);
  let length = 1;
  for (const label of labels) {
    const bytes = utf8Encoder.encode(label);
    if (bytes.length === 0) throw new RangeError(`empty label in ${JSON.stringify(name)}`);
    if (bytes.length > MAX_LABEL_LENGTH) throw new RangeError(`label longer than 63 bytes in ${JSON.stringify(name)}`);
    length += bytes.length + 1;
    out.push(bytes.length, ...bytes);
  }
  if (length > MAX_NAME_LENGTH) throw new RangeError(`name longer than 255 bytes: ${JSON.stringify(name)}`);
  out.push(0);
}

function push16(out: number[], v: number): void {
  out.push((v >> 8) & 0xff, v & 0xff);
}

/**
 * Encodes a standard query. `id` defaults to 0 (the mDNS convention); a
 * non-zero id is echoed by responders answering a legacy unicast query.
 */
export function encodeDnsQuery(questions: readonly DnsQuestion[], options: { id?: number } = {}): Uint8Array {
  if (questions.length === 0 || questions.length > 0xffff) throw new RangeError('query needs 1..65535 questions');
  const id = options.id ?? 0;
  if (!Number.isInteger(id) || id < 0 || id > 0xffff) throw new RangeError(`bad query id ${id}`);
  const out: number[] = [];
  push16(out, id);
  push16(out, 0); // flags: standard query
  push16(out, questions.length);
  push16(out, 0);
  push16(out, 0);
  push16(out, 0);
  for (const q of questions) {
    if (!Number.isInteger(q.type) || q.type <= 0 || q.type > 0xffff) throw new RangeError(`bad question type ${q.type}`);
    encodeName(q.name, out);
    push16(out, q.type);
    push16(out, CLASS_IN | (q.unicastResponse ? CLASS_TOP_BIT : 0));
  }
  return Uint8Array.from(out);
}

/** PTR questions for both service types of a pair. */
export function serviceQuery(services: ServicePair, options: { unicastResponse?: boolean; id?: number } = {}): Uint8Array {
  const unicastResponse = options.unicastResponse ?? true;
  return encodeDnsQuery(
    [
      { name: services.plain, type: DNS_TYPE.PTR, unicastResponse },
      { name: services.secure, type: DNS_TYPE.PTR, unicastResponse },
    ],
    options.id === undefined ? {} : { id: options.id },
  );
}

/** PTR questions for both eSCL service types. */
export function scannerQuery(options: { unicastResponse?: boolean; id?: number } = {}): Uint8Array {
  return serviceQuery(ESCL_SERVICES, options);
}

// ---------------------------------------------------------------------------
// Decoding

interface RecordBase {
  name: string;
  ttl: number;
  /** mDNS cache-flush bit. */
  cacheFlush: boolean;
}

export interface PtrRecord extends RecordBase {
  type: 'PTR';
  target: string;
}

export interface SrvRecord extends RecordBase {
  type: 'SRV';
  priority: number;
  weight: number;
  port: number;
  target: string;
}

export interface TxtRecord extends RecordBase {
  type: 'TXT';
  /** Raw character-strings. */
  strings: Uint8Array[];
  /** Parsed key/value pairs, see {@link parseTxt}. */
  txt: Record<string, string>;
}

export interface AddressRecord extends RecordBase {
  type: 'A' | 'AAAA';
  address: string;
}

export type DnsRecord = PtrRecord | SrvRecord | TxtRecord | AddressRecord;

export interface DecodedQuestion {
  name: string;
  type: number;
  unicastResponse: boolean;
}

export interface DnsPacket {
  id: number;
  flags: number;
  isResponse: boolean;
  questions: DecodedQuestion[];
  answers: DnsRecord[];
  authorities: DnsRecord[];
  additionals: DnsRecord[];
}

const utf8Decoder = new TextDecoder('utf-8');

class Reader {
  constructor(
    readonly buf: Uint8Array,
    public pos = 0,
  ) {}

  need(n: number, what: string): void {
    if (n < 0 || this.pos + n > this.buf.length) throw new DnsDecodeError(`truncated packet reading ${what} at ${this.pos}`);
  }

  u8(what: string): number {
    this.need(1, what);
    return this.buf[this.pos++] as number;
  }

  u16(what: string): number {
    this.need(2, what);
    const v = ((this.buf[this.pos] as number) << 8) | (this.buf[this.pos + 1] as number);
    this.pos += 2;
    return v;
  }

  u32(what: string): number {
    this.need(4, what);
    const b = this.buf;
    const p = this.pos;
    const v = (b[p] as number) * 0x1000000 + (((b[p + 1] as number) << 16) | ((b[p + 2] as number) << 8) | (b[p + 3] as number));
    this.pos += 4;
    return v;
  }

  /**
   * Reads a possibly compressed name starting at `pos`. A compression pointer
   * must point strictly before the start of the segment being read (the name
   * itself, or the previous pointer's target), so every jump moves further
   * back and the walk always terminates.
   */
  name(): string {
    const labels: string[] = [];
    let p = this.pos;
    let segmentStart = p;
    let end = -1;
    let length = 1;
    for (;;) {
      if (p >= this.buf.length) throw new DnsDecodeError(`truncated name at ${p}`);
      const len = this.buf[p] as number;
      if (len === 0) {
        p += 1;
        break;
      }
      const kind = len & 0xc0;
      if (kind === 0xc0) {
        if (p + 1 >= this.buf.length) throw new DnsDecodeError(`truncated compression pointer at ${p}`);
        const target = ((len & 0x3f) << 8) | (this.buf[p + 1] as number);
        if (target >= segmentStart) throw new DnsDecodeError(`forward or looping compression pointer at ${p}`);
        if (end < 0) end = p + 2;
        p = target;
        segmentStart = target;
        continue;
      }
      if (kind !== 0) throw new DnsDecodeError(`unsupported label type 0x${kind.toString(16)} at ${p}`);
      if (p + 1 + len > this.buf.length) throw new DnsDecodeError(`truncated label at ${p}`);
      length += len + 1;
      if (length > MAX_NAME_LENGTH) throw new DnsDecodeError(`name longer than 255 bytes at ${this.pos}`);
      labels.push(utf8Decoder.decode(this.buf.subarray(p + 1, p + 1 + len)));
      p += 1 + len;
    }
    this.pos = end < 0 ? p : end;
    return joinDnsName(labels);
  }
}

/**
 * Parses TXT character-strings into key/value pairs (RFC 6763 §6):
 * keys are case-insensitive (returned lower-case), the first occurrence of a
 * key wins, a key without `=` maps to '', empty strings and strings starting
 * with `=` are ignored. Values are decoded as UTF-8 (invalid bytes become
 * U+FFFD).
 */
export function parseTxt(strings: readonly Uint8Array[]): Record<string, string> {
  const txt: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const s of strings) {
    if (s.length === 0) continue;
    const eq = s.indexOf(0x3d);
    const keyBytes = eq < 0 ? s : s.subarray(0, eq);
    if (keyBytes.length === 0) continue;
    // Keys are printable US-ASCII (0x20-0x7E) excluding '='.
    let printable = true;
    for (const b of keyBytes) if (b < 0x20 || b > 0x7e) printable = false;
    if (!printable) continue;
    const key = String.fromCharCode(...keyBytes).toLowerCase();
    if (Object.prototype.hasOwnProperty.call(txt, key)) continue;
    txt[key] = eq < 0 ? '' : utf8Decoder.decode(s.subarray(eq + 1));
  }
  return { ...txt };
}

function ipv6ToString(b: Uint8Array): string {
  const groups: number[] = [];
  for (let i = 0; i < 16; i += 2) groups.push(((b[i] as number) << 8) | (b[i + 1] as number));
  // Longest run of zero groups (length >= 2) becomes '::' (RFC 5952).
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) {
      bestStart = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = groups.map((g) => g.toString(16));
  if (bestLen < 2) return hex.join(':');
  return `${hex.slice(0, bestStart).join(':')}::${hex.slice(bestStart + bestLen).join(':')}`;
}

function readRecord(r: Reader): DnsRecord | null {
  const name = r.name();
  const type = r.u16('record type');
  const klass = r.u16('record class');
  const ttl = r.u32('record ttl');
  const rdlength = r.u16('record length');
  r.need(rdlength, 'record data');
  const start = r.pos;
  const end = start + rdlength;
  const cacheFlush = (klass & CLASS_TOP_BIT) !== 0;
  const base = { name, ttl, cacheFlush };
  let rec: DnsRecord | null = null;
  if ((klass & ~CLASS_TOP_BIT) === CLASS_IN) {
    // Names inside rdata may point anywhere earlier in the packet; the reader
    // must stay within this record's rdata, checked below.
    switch (type) {
      case DNS_TYPE.PTR:
        rec = { ...base, type: 'PTR', target: r.name() };
        break;
      case DNS_TYPE.SRV: {
        const priority = r.u16('SRV priority');
        const weight = r.u16('SRV weight');
        const port = r.u16('SRV port');
        rec = { ...base, type: 'SRV', priority, weight, port, target: r.name() };
        break;
      }
      case DNS_TYPE.TXT: {
        const strings: Uint8Array[] = [];
        while (r.pos < end) {
          const len = r.u8('TXT length');
          if (r.pos + len > end) throw new DnsDecodeError(`TXT string overruns record at ${r.pos}`);
          strings.push(r.buf.slice(r.pos, r.pos + len));
          r.pos += len;
        }
        rec = { ...base, type: 'TXT', strings, txt: parseTxt(strings) };
        break;
      }
      case DNS_TYPE.A:
        if (rdlength !== 4) throw new DnsDecodeError(`A record with ${rdlength} bytes`);
        rec = { ...base, type: 'A', address: Array.from(r.buf.subarray(start, end)).join('.') };
        break;
      case DNS_TYPE.AAAA:
        if (rdlength !== 16) throw new DnsDecodeError(`AAAA record with ${rdlength} bytes`);
        rec = { ...base, type: 'AAAA', address: ipv6ToString(r.buf.subarray(start, end)) };
        break;
      default:
        break;
    }
  }
  if (rec && r.pos > end) throw new DnsDecodeError(`record data overrun at ${start}`);
  r.pos = end;
  return rec;
}

/**
 * Decodes a DNS message. Records of other types or classes are skipped.
 * Throws {@link DnsDecodeError} on malformed input (truncation, overruns,
 * forward/looping compression pointers, over-long names); never reads out of
 * range and always terminates.
 */
export function decodeDnsPacket(bytes: Uint8Array): DnsPacket {
  if (bytes.length > MAX_PACKET_BYTES) throw new DnsDecodeError(`packet larger than ${MAX_PACKET_BYTES} bytes`);
  const r = new Reader(bytes);
  const id = r.u16('header');
  const flags = r.u16('header');
  const qd = r.u16('header');
  const an = r.u16('header');
  const ns = r.u16('header');
  const ar = r.u16('header');
  const questions: DecodedQuestion[] = [];
  for (let i = 0; i < qd; i++) {
    const name = r.name();
    const type = r.u16('question type');
    const klass = r.u16('question class');
    questions.push({ name, type, unicastResponse: (klass & CLASS_TOP_BIT) !== 0 });
  }
  const section = (count: number): DnsRecord[] => {
    const out: DnsRecord[] = [];
    for (let i = 0; i < count; i++) {
      const rec = readRecord(r);
      if (rec) out.push(rec);
    }
    return out;
  };
  const answers = section(an);
  const authorities = section(ns);
  const additionals = section(ar);
  return { id, flags, isResponse: (flags & 0x8000) !== 0, questions, answers, authorities, additionals };
}

/** All records of a packet (answers, authorities, additionals). */
export function packetRecords(packet: DnsPacket): DnsRecord[] {
  return [...packet.answers, ...packet.authorities, ...packet.additionals];
}

// ---------------------------------------------------------------------------
// Folding records into scanners

export interface DiscoveredScanner {
  /** Service instance label, e.g. "HP Laser MFP 136nw (A1B2C3)". */
  name: string;
  /** Target host name from SRV, e.g. "example-scanner.local". */
  host: string;
  /** Port of the default `url`. */
  port: number;
  /** True if the default `url` is https (only an `_uscans` instance was seen). */
  secure: boolean;
  /** Usable addresses, preferred first (IPv4, then global/ULA IPv6). */
  addresses: string[];
  /** TXT key/value pairs (lower-case keys) of the default instance. */
  txt: Record<string, string>;
  /** TXT `ty` (make and model). */
  model?: string;
  /** TXT `note` (location). */
  note?: string;
  /** TXT `UUID`. */
  uuid?: string;
  /** TXT `rs` without leading/trailing slashes; 'eSCL' if absent. */
  resourcePath: string;
  /** eSCL base URL, http preferred: http(s)://<address>:<port>/<rs>. */
  url: string;
  /** https base URL if the device also advertises `_uscans`. */
  secureUrl?: string;
}

/** Records as they arrived in one packet, with the sender's address if known. */
export interface MdnsObservation {
  records: readonly DnsRecord[];
  /** Source address of the packet; used only when no A/AAAA is known for a host. */
  source?: string;
}

interface Instance {
  fullName: string;
  label: string;
  secure: boolean;
  srv?: SrvRecord;
  srvSource?: string;
  txt?: Record<string, string>;
}

function serviceOf(fullName: string, services: ServicePair): { label: string; secure: boolean } | null {
  const labels = splitDnsName(fullName);
  if (labels.length < 4) return null;
  const service = dnsNameKey(joinDnsName(labels.slice(1)));
  if (service === dnsNameKey(services.plain)) return { label: labels[0] as string, secure: false };
  if (service === dnsNameKey(services.secure)) return { label: labels[0] as string, secure: true };
  return null;
}

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isUsableIpv4(a: string): boolean {
  const m = IPV4_RE.exec(a);
  if (!m) return false;
  const o = m.slice(1).map(Number);
  if (o.some((x) => x > 255)) return false;
  // 0.0.0.0/8, 127/8 and multicast/broadcast are not a device address.
  return o[0] !== 0 && o[0] !== 127 && (o[0] as number) < 224;
}

function isUsableIpv6(a: string): boolean {
  if (!a.includes(':') || a.includes('%')) return false;
  const lower = a.toLowerCase();
  // Link-local (fe80::/10) needs a zone index that a URL cannot carry
  // portably; loopback, unspecified and multicast are not device addresses.
  if (/^fe[89ab]/.test(lower)) return false;
  if (lower === '::1' || lower === '::' || lower.startsWith('ff')) return false;
  return true;
}

function urlHost(address: string): string {
  return address.includes(':') ? `[${address}]` : address;
}

/** Normalises TXT `rs`: no leading/trailing slashes, segments percent-encoded; 'eSCL' if absent. */
export function normalizeResourcePath(rs: string | undefined): string {
  if (rs === undefined) return 'eSCL';
  return rs
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s !== '' && s !== '.' && s !== '..')
    .map((s) => encodeURIComponent(s))
    .join('/');
}

function normalizeUuid(uuid: string): string {
  return uuid.toLowerCase().replace(/^urn:uuid:/, '').replace(/[{}\s-]/g, '');
}

interface Candidate {
  inst: Instance;
  srv: SrvRecord;
  host: string;
  addresses: string[];
  txt: Record<string, string>;
  url: string;
  rs: string;
}

/**
 * Folds records from many packets into scanners (or, with `services`, into
 * entries of another DNS-SD service such as IPP printers). Instances are keyed by
 * service instance name; later records replace earlier ones and a PTR with
 * TTL 0 (goodbye) drops the instance. The same device seen as `_uscan` and
 * `_uscans` (same UUID, or same host if no UUID) becomes one entry: http is
 * the default `url`, https is `secureUrl`. Instances without SRV or without
 * any address/host are left out. Sorted by model (or name), then name.
 */
export function foldScanners(observations: readonly MdnsObservation[], services: ServicePair = ESCL_SERVICES): DiscoveredScanner[] {
  const instances = new Map<string, Instance>();
  const srvByName = new Map<string, { srv: SrvRecord; source?: string }>();
  const txtByName = new Map<string, Record<string, string>>();
  const addrByHost = new Map<string, Set<string>>();
  const gone = new Set<string>();

  for (const obs of observations) {
    for (const rec of obs.records) {
      const key = dnsNameKey(rec.name);
      if (rec.type === 'PTR') {
        const svc = serviceOf(rec.target, services);
        const instKey = dnsNameKey(rec.target);
        if (!svc || dnsNameKey(rec.name) !== dnsNameKey(joinDnsName(splitDnsName(rec.target).slice(1)))) continue;
        if (rec.ttl === 0) {
          instances.delete(instKey);
          gone.add(instKey);
          continue;
        }
        gone.delete(instKey);
        if (!instances.has(instKey)) instances.set(instKey, { fullName: rec.target, label: svc.label, secure: svc.secure });
      } else if (rec.type === 'SRV') {
        srvByName.set(key, obs.source === undefined ? { srv: rec } : { srv: rec, source: obs.source });
      } else if (rec.type === 'TXT') {
        txtByName.set(key, rec.txt);
      } else {
        let set = addrByHost.get(key);
        if (!set) addrByHost.set(key, (set = new Set()));
        if (rec.ttl === 0) set.delete(rec.address);
        else set.add(rec.address);
      }
    }
  }

  // An instance announced only through SRV (e.g. answer to a direct SRV query) still counts.
  for (const name of srvByName.keys()) {
    if (instances.has(name) || gone.has(name)) continue;
    const entry = srvByName.get(name);
    const svc = entry ? serviceOf(entry.srv.name, services) : null;
    if (svc && entry) instances.set(name, { fullName: entry.srv.name, label: svc.label, secure: svc.secure });
  }

  const candidates: Candidate[] = [];
  for (const [key, inst] of instances) {
    const srvEntry = srvByName.get(key);
    if (!srvEntry || srvEntry.srv.ttl === 0) continue;
    const srv = srvEntry.srv;
    if (srv.port < 1 || srv.port > 65535) continue;
    const host = srv.target.replace(/\.$/, '');
    const known = [...(addrByHost.get(dnsNameKey(host)) ?? [])];
    if (known.length === 0 && srvEntry.source !== undefined) known.push(srvEntry.source);
    const v4 = known.filter(isUsableIpv4).sort();
    const v6 = known.filter(isUsableIpv6).sort();
    const addresses = [...v4, ...v6];
    // Fall back to the .local name only without any address (Windows resolves .local unreliably).
    const target = addresses[0] ?? (host !== '' ? host : undefined);
    if (target === undefined) continue;
    const txt = txtByName.get(key) ?? {};
    const rs = normalizeResourcePath(txt['rs']);
    const scheme = inst.secure ? 'https' : 'http';
    candidates.push({ inst, srv, host, addresses, txt, rs, url: `${scheme}://${urlHost(target)}:${srv.port}/${rs}` });
  }

  // Group by UUID, else by host; union-find over both keys so that an entry
  // with a UUID and one without on the same host still merge.
  const groups: Candidate[][] = [];
  const byKey = new Map<string, Candidate[]>();
  for (const c of candidates) {
    const keys = [`host:${dnsNameKey(c.host)}`];
    const uuid = c.txt['uuid'];
    if (uuid) keys.push(`uuid:${normalizeUuid(uuid)}`);
    const hit = keys.map((k) => byKey.get(k)).filter((g): g is Candidate[] => g !== undefined);
    let group: Candidate[];
    if (hit.length === 0) {
      group = [];
      groups.push(group);
    } else {
      group = hit[0] as Candidate[];
      for (const other of hit.slice(1)) {
        if (other === group) continue;
        group.push(...other);
        groups.splice(groups.indexOf(other), 1);
        for (const [k, g] of byKey) if (g === other) byKey.set(k, group);
      }
    }
    group.push(c);
    for (const k of keys) byKey.set(k, group);
  }

  const scanners: DiscoveredScanner[] = [];
  for (const group of groups) {
    const plain = group.filter((c) => !c.inst.secure).sort((a, b) => a.url.localeCompare(b.url));
    const secure = group.filter((c) => c.inst.secure).sort((a, b) => a.url.localeCompare(b.url));
    const main = plain[0] ?? (secure[0] as Candidate);
    const secureOne = secure[0];
    const txt = { ...main.txt };
    const model = txt['ty'] || secureOne?.txt['ty'];
    const note = txt['note'] || secureOne?.txt['note'];
    const uuid = txt['uuid'] || secureOne?.txt['uuid'];
    const addresses = [...new Set([...main.addresses, ...(secureOne?.addresses ?? [])])];
    scanners.push({
      name: main.inst.label,
      host: main.host,
      port: main.srv.port,
      secure: main.inst.secure,
      addresses,
      txt,
      ...(model ? { model } : {}),
      ...(note ? { note } : {}),
      ...(uuid ? { uuid } : {}),
      resourcePath: main.rs,
      url: main.url,
      ...(secureOne ? { secureUrl: secureOne.url } : {}),
    });
  }
  const label = (s: DiscoveredScanner): string => s.model ?? s.name;
  return scanners.sort((a, b) => label(a).localeCompare(label(b)) || a.name.localeCompare(b.name) || a.url.localeCompare(b.url));
}

/**
 * Questions still needed to complete what has been seen: SRV and TXT for
 * every eSCL instance lacking them, A and AAAA for SRV targets without any
 * address. Feed the result to {@link encodeDnsQuery}.
 */
export function followUpQuestions(observations: readonly MdnsObservation[], services: ServicePair = ESCL_SERVICES): DnsQuestion[] {
  const instances = new Map<string, string>();
  const srv = new Map<string, string>();
  const txt = new Set<string>();
  const hosts = new Set<string>();
  for (const obs of observations) {
    for (const rec of obs.records) {
      const key = dnsNameKey(rec.name);
      if (rec.type === 'PTR' && rec.ttl > 0 && serviceOf(rec.target, services)) instances.set(dnsNameKey(rec.target), rec.target);
      else if (rec.type === 'SRV') srv.set(key, rec.target);
      else if (rec.type === 'TXT') txt.add(key);
      else if (rec.type === 'A' || rec.type === 'AAAA') hosts.add(key);
    }
  }
  const out: DnsQuestion[] = [];
  for (const [key, name] of instances) {
    if (!srv.has(key)) out.push({ name, type: DNS_TYPE.SRV });
    if (!txt.has(key)) out.push({ name, type: DNS_TYPE.TXT });
  }
  const asked = new Set<string>();
  for (const [key, target] of srv) {
    // Only SRV records of the wanted service (other services' SRVs may ride along).
    if (!serviceOf(key, services)) continue;
    const hostKey = dnsNameKey(target);
    if (hostKey === '' || hosts.has(hostKey) || asked.has(hostKey)) continue;
    asked.add(hostKey);
    out.push({ name: target, type: DNS_TYPE.A }, { name: target, type: DNS_TYPE.AAAA });
  }
  return out;
}
