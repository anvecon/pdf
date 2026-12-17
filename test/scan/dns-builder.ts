/**
 * Tiny test-side DNS response encoder (independent of src/core/scan/mdns.ts)
 * for building synthetic mDNS packets. No compression unless written by hand
 * with `ptr()`.
 */

export type NamePart = string | { pointer: number };

export const TYPE = { A: 1, PTR: 12, TXT: 16, AAAA: 28, SRV: 33, NSEC: 47 } as const;

const enc = new TextEncoder();

/** Encodes labels (each array item is one label; `{ pointer }` ends the name with a pointer). */
export function nameBytes(labels: readonly NamePart[]): number[] {
  const out: number[] = [];
  for (const l of labels) {
    if (typeof l !== 'string') {
      out.push(0xc0 | (l.pointer >> 8), l.pointer & 0xff);
      return out;
    }
    const b = enc.encode(l);
    out.push(b.length, ...b);
  }
  out.push(0);
  return out;
}

export const labelsOf = (dotted: string): string[] => dotted.split('.').filter((l) => l !== '');

const u16 = (v: number): number[] => [(v >> 8) & 0xff, v & 0xff];
const u32 = (v: number): number[] => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];

export interface RawRecord {
  name: NamePart[];
  type: number;
  klass?: number;
  ttl?: number;
  rdata: number[];
}

export function recordBytes(r: RawRecord): number[] {
  return [...nameBytes(r.name), ...u16(r.type), ...u16(r.klass ?? 0x8001), ...u32(r.ttl ?? 120), ...u16(r.rdata.length), ...r.rdata];
}

export const ptr = (owner: string, target: string | NamePart[], ttl = 4500): RawRecord => ({
  name: labelsOf(owner),
  type: TYPE.PTR,
  klass: 1,
  ttl,
  rdata: nameBytes(typeof target === 'string' ? labelsOf(target) : target),
});

/** `instance` is the instance label (may contain dots); `service` e.g. _uscan._tcp.local. */
export const instanceName = (instance: string, service: string): string[] => [instance, ...labelsOf(service)];

export const srv = (owner: string[], port: number, target: string, ttl = 120): RawRecord => ({
  name: owner,
  type: TYPE.SRV,
  ttl,
  rdata: [...u16(0), ...u16(0), ...u16(port), ...nameBytes(labelsOf(target))],
});

export const txtRaw = (owner: string[], strings: (string | Uint8Array)[]): RawRecord => ({
  name: owner,
  type: TYPE.TXT,
  rdata: strings.flatMap((s) => {
    const b = typeof s === 'string' ? enc.encode(s) : s;
    return [b.length, ...b];
  }),
});

export const a = (host: string, address: string, ttl = 120): RawRecord => ({
  name: labelsOf(host),
  type: TYPE.A,
  ttl,
  rdata: address.split('.').map(Number),
});

/** `groups` is the full 8-group form, e.g. '2001:db8:0:0:0:0:0:1'. */
export const aaaa = (host: string, groups: string): RawRecord => ({
  name: labelsOf(host),
  type: TYPE.AAAA,
  rdata: groups.split(':').flatMap((g) => u16(parseInt(g, 16))),
});

export interface PacketSpec {
  id?: number;
  flags?: number;
  questions?: { name: string; type: number; klass?: number }[];
  answers?: RawRecord[];
  authorities?: RawRecord[];
  additionals?: RawRecord[];
}

export function packet(spec: PacketSpec): Uint8Array {
  const q = spec.questions ?? [];
  const an = spec.answers ?? [];
  const ns = spec.authorities ?? [];
  const ar = spec.additionals ?? [];
  const out = [...u16(spec.id ?? 0), ...u16(spec.flags ?? 0x8400), ...u16(q.length), ...u16(an.length), ...u16(ns.length), ...u16(ar.length)];
  for (const x of q) out.push(...nameBytes(labelsOf(x.name)), ...u16(x.type), ...u16(x.klass ?? 1));
  for (const r of [...an, ...ns, ...ar]) out.push(...recordBytes(r));
  return Uint8Array.from(out);
}

/** A complete synthetic eSCL announcement: PTR answer + SRV/TXT/A(/AAAA) additionals. */
export function announce(opts: {
  instance: string;
  secure?: boolean;
  /** Service type; default _uscan / _uscans by `secure`. */
  service?: string;
  host: string;
  port: number;
  ipv4?: string;
  ipv6?: string;
  txt: string[];
}): Uint8Array {
  const service = opts.service ?? (opts.secure ? '_uscans._tcp.local' : '_uscan._tcp.local');
  const inst = instanceName(opts.instance, service);
  return packet({
    answers: [ptr(service, inst)],
    additionals: [
      srv(inst, opts.port, opts.host),
      txtRaw(inst, opts.txt),
      ...(opts.ipv4 ? [a(opts.host, opts.ipv4)] : []),
      ...(opts.ipv6 ? [aaaa(opts.host, opts.ipv6)] : []),
    ],
  });
}
