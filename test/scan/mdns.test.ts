/**
 * mDNS / DNS-SD core: query encoding, response decoding, TXT parsing and
 * folding records into scanners. All packets are synthetic (192.0.2.x,
 * 2001:db8::/32, *.invalid / example-scanner.local).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DNS_TYPE,
  DnsDecodeError,
  type DnsRecord,
  type MdnsObservation,
  decodeDnsPacket,
  encodeDnsQuery,
  foldScanners,
  followUpQuestions,
  joinDnsName,
  normalizeResourcePath,
  packetRecords,
  parseTxt,
  scannerQuery,
  splitDnsName,
} from '../../src/core/scan/index.ts';
import { TYPE, a, aaaa, announce, instanceName, nameBytes, packet, ptr, recordBytes, srv, txtRaw } from './dns-builder.ts';

const HP_TXT = ['txtvers=1', 'ty=Example LaserJet MFP', 'note=2nd floor', 'UUID=00000000-0000-4000-8000-000000000001', 'rs=eSCL', 'pdl=image/jpeg,application/pdf'];

const obs = (bytes: Uint8Array, source?: string): MdnsObservation => ({
  records: packetRecords(decodeDnsPacket(bytes)),
  ...(source === undefined ? {} : { source }),
});

const decodeFails = (bytes: Uint8Array | number[], re?: RegExp) =>
  assert.throws(
    () => decodeDnsPacket(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes)),
    (e: unknown) => {
      assert.ok(e instanceof DnsDecodeError, String(e));
      if (re) assert.match(e.message, re);
      return true;
    },
  );

// ---------------------------------------------------------------------------
// Encoding

test('mdns: scanner query encodes two PTR questions with the QU bit', () => {
  const q = scannerQuery();
  const d = decodeDnsPacket(q);
  assert.equal(d.id, 0);
  assert.equal(d.isResponse, false);
  assert.deepEqual(d.questions, [
    { name: '_uscan._tcp.local', type: DNS_TYPE.PTR, unicastResponse: true },
    { name: '_uscans._tcp.local', type: DNS_TYPE.PTR, unicastResponse: true },
  ]);
  // Exact wire bytes of the first question.
  assert.deepEqual([...q.subarray(0, 12)], [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([...q.subarray(12, 12 + 19)], nameBytes(['_uscan', '_tcp', 'local']));
  assert.deepEqual([...q.subarray(31, 35)], [0, 12, 0x80, 1]);
});

test('mdns: QU bit selectable, id and other types round-trip', () => {
  const q = encodeDnsQuery(
    [
      { name: 'printer._uscan._tcp.local', type: DNS_TYPE.SRV },
      { name: 'example-scanner.local', type: DNS_TYPE.AAAA, unicastResponse: true },
    ],
    { id: 0xbeef },
  );
  const d = decodeDnsPacket(q);
  assert.equal(d.id, 0xbeef);
  assert.deepEqual(d.questions, [
    { name: 'printer._uscan._tcp.local', type: DNS_TYPE.SRV, unicastResponse: false },
    { name: 'example-scanner.local', type: DNS_TYPE.AAAA, unicastResponse: true },
  ]);
  assert.equal(decodeDnsPacket(scannerQuery({ unicastResponse: false })).questions[0]?.unicastResponse, false);
});

test('mdns: instance labels with dots, spaces and UTF-8 round-trip through escaping', () => {
  const label = 'Büro Scanner v2.1 (A\\B)';
  const name = joinDnsName([label, '_uscan', '_tcp', 'local']);
  assert.equal(name, 'Büro Scanner v2\\.1 (A\\\\B)._uscan._tcp.local');
  assert.deepEqual(splitDnsName(name), [label, '_uscan', '_tcp', 'local']);
  const d = decodeDnsPacket(encodeDnsQuery([{ name, type: DNS_TYPE.TXT }]));
  assert.equal(d.questions[0]?.name, name);
  assert.deepEqual(splitDnsName('a.b.'), ['a', 'b']);
});

test('mdns: encoder rejects bad input', () => {
  assert.throws(() => encodeDnsQuery([]), RangeError);
  assert.throws(() => encodeDnsQuery([{ name: 'a..b', type: 1 }]), RangeError);
  assert.throws(() => encodeDnsQuery([{ name: `${'x'.repeat(64)}.local`, type: 1 }]), RangeError);
  assert.throws(() => encodeDnsQuery([{ name: Array(130).fill('ab').join('.'), type: 1 }]), RangeError);
  assert.throws(() => encodeDnsQuery([{ name: 'a.local', type: 0 }]), RangeError);
  assert.throws(() => encodeDnsQuery([{ name: 'a.local', type: 1 }], { id: 70000 }), RangeError);
});

// ---------------------------------------------------------------------------
// Decoding

test('mdns: decodes PTR / SRV / TXT / A / AAAA from answers and additionals', () => {
  const bytes = announce({
    instance: 'Example MFP',
    host: 'example-scanner.local',
    port: 8080,
    ipv4: '192.0.2.10',
    ipv6: '2001:db8:0:0:0:0:0:a',
    txt: HP_TXT,
  });
  const d = decodeDnsPacket(bytes);
  assert.equal(d.isResponse, true);
  assert.equal(d.answers.length, 1);
  assert.deepEqual(d.answers[0], { name: '_uscan._tcp.local', ttl: 4500, cacheFlush: false, type: 'PTR', target: 'Example MFP._uscan._tcp.local' });
  const [s, t, v4, v6] = d.additionals;
  assert.deepEqual(s, { name: 'Example MFP._uscan._tcp.local', ttl: 120, cacheFlush: true, type: 'SRV', priority: 0, weight: 0, port: 8080, target: 'example-scanner.local' });
  assert.equal(t?.type, 'TXT');
  if (t?.type === 'TXT') {
    assert.equal(t.strings.length, HP_TXT.length);
    assert.equal(t.txt['ty'], 'Example LaserJet MFP');
    assert.equal(t.txt['uuid'], '00000000-0000-4000-8000-000000000001');
  }
  assert.deepEqual(v4, { name: 'example-scanner.local', ttl: 120, cacheFlush: true, type: 'A', address: '192.0.2.10' });
  assert.equal(v6?.type === 'AAAA' ? v6.address : '', '2001:db8::a');
});

test('mdns: IPv6 text form follows RFC 5952', () => {
  const addr = (g: string): string => {
    const d = decodeDnsPacket(packet({ answers: [aaaa('h.local', g)] }));
    const r = d.answers[0];
    return r?.type === 'AAAA' ? r.address : '';
  };
  assert.equal(addr('2001:db8:0:0:1:0:0:1'), '2001:db8::1:0:0:1');
  assert.equal(addr('2001:db8:0:1:1:1:1:1'), '2001:db8:0:1:1:1:1:1');
  assert.equal(addr('0:0:0:0:0:0:0:1'), '::1');
  assert.equal(addr('fe80:0:0:0:0:0:0:0'), 'fe80::');
});

test('mdns: compression pointers in owner names and rdata', () => {
  // Header (12) + question "_uscan._tcp.local" at offset 12.
  const q = nameBytes(['_uscan', '_tcp', 'local']);
  const head = [0, 0, 0x84, 0, 0, 1, 0, 2, 0, 0, 0, 0, ...q, 0, 12, 0, 1];
  const serviceAt = 12;
  const localAt = 12 + 1 + 6 + 1 + 4; // offset of "local"
  // Answer 1: owner = pointer to service; rdata = "Scanner" + pointer to service.
  const ans1 = recordBytes({ name: [{ pointer: serviceAt }], type: TYPE.PTR, klass: 1, rdata: nameBytes(['Scanner', { pointer: serviceAt }]) });
  const instanceAt = head.length + 2 + 10; // after owner pointer (2) and fixed fields (10)
  // Answer 2: SRV owner = pointer to the instance name inside ans1's rdata; target = "host" + pointer to "local".
  const ans2 = recordBytes({ name: [{ pointer: instanceAt }], type: TYPE.SRV, rdata: [0, 0, 0, 0, 0x1f, 0x90, ...nameBytes(['host', { pointer: localAt }])] });
  const d = decodeDnsPacket(Uint8Array.from([...head, ...ans1, ...ans2]));
  assert.equal(d.questions[0]?.name, '_uscan._tcp.local');
  assert.deepEqual(
    d.answers.map((r) => [r.name, r.type === 'PTR' || r.type === 'SRV' ? r.target : '']),
    [
      ['_uscan._tcp.local', 'Scanner._uscan._tcp.local'],
      ['Scanner._uscan._tcp.local', 'host.local'],
    ],
  );
});

test('mdns: pointer loops and forward pointers are rejected', () => {
  const hdr = [0, 0, 0x84, 0, 0, 1, 0, 0, 0, 0, 0, 0];
  // Pointer to itself.
  decodeFails([...hdr, 0xc0, 12, 0, 1, 0, 1], /pointer/);
  // Forward pointer.
  decodeFails([...hdr, 0xc0, 14, 1, 0x61, 0, 0, 1, 0, 1], /pointer/);
  // Label then pointer back to the label start: a → a → ... loop.
  decodeFails([...hdr, 1, 0x61, 0xc0, 12, 0, 1, 0, 1], /pointer/);
  // Two pointers at each other (second question at 19 -> 21 -> 19): the forward hop is refused.
  const twoQ = [0, 0, 0x84, 0, 0, 2, 0, 0, 0, 0, 0, 0, 1, 0x62, 0, 0, 1, 0, 1, 0xc0, 21, 0xc0, 19, 0, 1, 0, 1];
  decodeFails(twoQ, /pointer/);
});

test('mdns: truncated and hostile packets fail cleanly at every cut', () => {
  const full = announce({ instance: 'Example MFP', secure: true, host: 'example-scanner.local', port: 443, ipv4: '192.0.2.11', txt: HP_TXT });
  assert.doesNotThrow(() => decodeDnsPacket(full));
  for (let n = 0; n < full.length; n++) decodeFails(full.subarray(0, n));
  // Bad label type (0x40), A record with wrong length, rdlength past the end, TXT string overrun.
  const hdr1 = [0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0];
  decodeFails([...hdr1, 0x41, 0x61, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0], /label type/);
  decodeFails([...hdr1, ...recordBytes({ name: ['h'], type: TYPE.A, rdata: [192, 0, 2] })], /A record/);
  decodeFails([...hdr1, ...nameBytes(['h']), 0, 1, 0, 1, 0, 0, 0, 1, 0, 50, 1, 2], /truncated/);
  decodeFails([...hdr1, ...recordBytes({ name: ['h'], type: TYPE.TXT, rdata: [5, 0x61] })], /TXT|truncated/);
  // SRV whose target name runs past its rdlength into the next bytes.
  const srvBad = recordBytes({ name: ['h'], type: TYPE.SRV, rdata: [0, 0, 0, 0, 0, 80, 4, 0x68, 0x6f, 0x73] });
  decodeFails([...hdr1, ...srvBad, 0x74, 0], /overrun|truncated/);
  // Huge counts with no data.
  decodeFails([0, 0, 0x84, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  // Over-long name made of many labels.
  const longName = Array.from({ length: 130 }, () => [1, 0x61]).flat();
  decodeFails([0, 0, 0x84, 0, 0, 1, 0, 0, 0, 0, 0, 0, ...longName, 0, 0, 1, 0, 1], /255/);
});

test('mdns: unknown types and non-IN classes are skipped, not fatal', () => {
  const inst = instanceName('X', '_uscan._tcp.local');
  const d = decodeDnsPacket(
    packet({
      answers: [{ name: inst, type: TYPE.NSEC, rdata: [0, 1, 2, 3] }, { ...a('h.local', '192.0.2.1'), klass: 3 }, a('h.local', '192.0.2.2')],
      authorities: [srv(inst, 80, 'h.local')],
    }),
  );
  assert.deepEqual(d.answers.map((r) => r.type), ['A']);
  assert.equal(d.authorities[0]?.type, 'SRV');
});

test('mdns: random bytes never hang or throw anything but DnsDecodeError', () => {
  let seed = 12345;
  const rnd = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) & 0xff;
  const base = announce({ instance: 'Fuzz', host: 'example-scanner.local', port: 80, ipv4: '192.0.2.12', txt: HP_TXT });
  for (let i = 0; i < 3000; i++) {
    const b = Uint8Array.from(base);
    for (let k = 0; k < 1 + (i % 6); k++) b[12 + (rnd() * 7) % (b.length - 12)] = rnd();
    try {
      decodeDnsPacket(i % 3 === 0 ? b.subarray(0, 12 + (rnd() % (b.length - 12))) : b);
    } catch (e) {
      assert.ok(e instanceof DnsDecodeError, String(e));
    }
  }
});

// ---------------------------------------------------------------------------
// TXT

test('mdns: TXT parsing rules', () => {
  const enc = new TextEncoder();
  const t = parseTxt([
    new Uint8Array(0),
    enc.encode('TY=First'),
    enc.encode('ty=Second'),
    enc.encode('duplex'),
    enc.encode('empty='),
    enc.encode('=novalue'),
    enc.encode('eq=a=b'),
    Uint8Array.from([0x6e, 0x6f, 0x74, 0x65, 0x3d, 0xff, 0xfe, 0x41]), // note=<invalid utf-8>A
    Uint8Array.from([0x01, 0x3d, 0x41]), // non-printable key
    enc.encode('__proto__=x'),
  ]);
  assert.deepEqual(Object.entries(t), [
    ['ty', 'First'],
    ['duplex', ''],
    ['empty', ''],
    ['eq', 'a=b'],
    ['note', '��A'],
    ['__proto__', 'x'],
  ]);
  assert.equal(Object.getPrototypeOf(t), Object.prototype);
  // Via the wire: an empty TXT (single zero-length string) is fine.
  const d = decodeDnsPacket(packet({ answers: [txtRaw(['x', 'local'], [''])] }));
  assert.deepEqual(d.answers[0]?.type === 'TXT' ? d.answers[0].txt : null, {});
});

test('mdns: resource path normalisation', () => {
  assert.equal(normalizeResourcePath(undefined), 'eSCL');
  assert.equal(normalizeResourcePath('/eSCL/'), 'eSCL');
  assert.equal(normalizeResourcePath('//scan//eSCL'), 'scan/eSCL');
  assert.equal(normalizeResourcePath(''), '');
  assert.equal(normalizeResourcePath('/../a b/?x'), 'a%20b/%3Fx');
});

// ---------------------------------------------------------------------------
// Folding

test('fold: one complete announcement becomes one scanner', () => {
  const list = foldScanners([obs(announce({ instance: 'Example MFP', host: 'example-scanner.local', port: 8080, ipv4: '192.0.2.10', txt: HP_TXT }))]);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0], {
    name: 'Example MFP',
    host: 'example-scanner.local',
    port: 8080,
    secure: false,
    addresses: ['192.0.2.10'],
    txt: { txtvers: '1', ty: 'Example LaserJet MFP', note: '2nd floor', uuid: '00000000-0000-4000-8000-000000000001', rs: 'eSCL', pdl: 'image/jpeg,application/pdf' },
    model: 'Example LaserJet MFP',
    note: '2nd floor',
    uuid: '00000000-0000-4000-8000-000000000001',
    resourcePath: 'eSCL',
    url: 'http://192.0.2.10:8080/eSCL',
  });
});

test('fold: http and https of one device merge (by UUID), http is the default url', () => {
  const http = announce({ instance: 'Example MFP', host: 'example-scanner.local', port: 8080, ipv4: '192.0.2.10', txt: HP_TXT });
  const https = announce({ instance: 'Example MFP', secure: true, host: 'example-scanner.local', port: 443, ipv4: '192.0.2.10', txt: [...HP_TXT.filter((s) => !s.startsWith('rs=')), 'rs=/eSCL/'] });
  for (const order of [[http, https], [https, http]]) {
    const list = foldScanners(order.map((p) => obs(p)));
    assert.equal(list.length, 1);
    assert.equal(list[0]?.url, 'http://192.0.2.10:8080/eSCL');
    assert.equal(list[0]?.secureUrl, 'https://192.0.2.10:443/eSCL');
    assert.equal(list[0]?.secure, false);
    assert.equal(list[0]?.port, 8080);
  }
  // Same UUID on different host names (e.g. renamed host) still merges; UUID case/format ignored.
  const other = announce({ instance: 'Example MFP', secure: true, host: 'other.local', port: 443, ipv4: '192.0.2.10', txt: ['ty=Example LaserJet MFP', 'UUID={00000000-0000-4000-8000-000000000001}'] });
  assert.equal(foldScanners([obs(http), obs(other)]).length, 1);
});

test('fold: without UUID, same host merges; https-only keeps https as url', () => {
  const noUuid = (secure: boolean) =>
    announce({ instance: 'NoUuid', secure, host: 'example-scanner.local', port: secure ? 443 : 80, ipv4: '192.0.2.20', txt: ['ty=Example Scanner'] });
  const merged = foldScanners([obs(noUuid(true)), obs(noUuid(false))]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]?.url, 'http://192.0.2.20:80/eSCL');
  assert.equal(merged[0]?.secureUrl, 'https://192.0.2.20:443/eSCL');
  const onlyTls = foldScanners([obs(noUuid(true))]);
  assert.equal(onlyTls[0]?.url, 'https://192.0.2.20:443/eSCL');
  assert.equal(onlyTls[0]?.secure, true);
  assert.equal(onlyTls[0]?.secureUrl, 'https://192.0.2.20:443/eSCL');
});

test('fold: address preference and fallbacks', () => {
  const host = 'example-scanner.local';
  const inst = instanceName('Pref', '_uscan._tcp.local');
  const base = [ptr('_uscan._tcp.local', inst), srv(inst, 8080, host), txtRaw(inst, ['ty=Pref'])];
  const fold = (extra: Parameters<typeof packet>[0]['additionals'], source?: string) =>
    foldScanners([obs(packet({ answers: base, additionals: extra ?? [] }), source)])[0];

  // IPv4 preferred over IPv6, link-local IPv6 dropped.
  const both = fold([aaaa(host, '2001:db8:0:0:0:0:0:5'), aaaa(host, 'fe80:0:0:0:0:0:0:5'), a(host, '192.0.2.5')]);
  assert.deepEqual(both?.addresses, ['192.0.2.5', '2001:db8::5']);
  assert.equal(both?.url, 'http://192.0.2.5:8080/eSCL');
  // IPv6 only: bracketed literal.
  assert.equal(fold([aaaa(host, '2001:db8:0:0:0:0:0:5')])?.url, 'http://[2001:db8::5]:8080/eSCL');
  // Only link-local IPv6: falls back to the .local name.
  const ll = fold([aaaa(host, 'fe80:0:0:0:0:0:0:5')]);
  assert.deepEqual(ll?.addresses, []);
  assert.equal(ll?.url, 'http://example-scanner.local:8080/eSCL');
  // No address record: the packet's source address is used.
  assert.equal(fold([], '192.0.2.77')?.url, 'http://192.0.2.77:8080/eSCL');
  // A scoped link-local source is not usable.
  assert.equal(fold([], 'fe80::1%12')?.url, 'http://example-scanner.local:8080/eSCL');
  // Records in different packets combine; address names compare case-insensitively.
  const split = foldScanners([obs(packet({ answers: base })), obs(packet({ answers: [a('EXAMPLE-Scanner.local', '192.0.2.6')] }))]);
  assert.equal(split[0]?.url, 'http://192.0.2.6:8080/eSCL');
});

test('fold: incomplete, foreign, goodbye and bad-port instances', () => {
  const inst = instanceName('Gone', '_uscan._tcp.local');
  const full = announce({ instance: 'Gone', host: 'example-scanner.local', port: 80, ipv4: '192.0.2.30', txt: ['ty=Gone'] });
  // PTR only (no SRV yet): not listed.
  assert.deepEqual(foldScanners([obs(packet({ answers: [ptr('_uscan._tcp.local', inst)] }))]), []);
  // Goodbye (TTL 0) removes it.
  assert.deepEqual(foldScanners([obs(full), obs(packet({ answers: [ptr('_uscan._tcp.local', inst, 0)] }))]), []);
  // Other services (e.g. IPP) are ignored, also a PTR whose owner does not match the target's service.
  const ipp = instanceName('Printer', '_ipp._tcp.local');
  const foreign = packet({ answers: [ptr('_ipp._tcp.local', ipp), ptr('_uscan._tcp.local', instanceName('Mismatch', '_ipp._tcp.local'))], additionals: [srv(ipp, 631, 'example-scanner.local'), a('example-scanner.local', '192.0.2.31')] });
  assert.deepEqual(foldScanners([obs(foreign)]), []);
  // Port 0: dropped.
  const zero = announce({ instance: 'Zero', host: 'example-scanner.local', port: 0, ipv4: '192.0.2.32', txt: [] });
  assert.deepEqual(foldScanners([obs(zero)]), []);
  // SRV without PTR (answer to a direct SRV query) still counts; rs default eSCL.
  const lone = instanceName('Lone', '_uscan._tcp.local');
  const srvOnly = foldScanners([obs(packet({ answers: [srv(lone, 80, 'lone.invalid'), a('lone.invalid', '192.0.2.33')] }))]);
  assert.equal(srvOnly[0]?.url, 'http://192.0.2.33:80/eSCL');
  assert.equal(srvOnly[0]?.model, undefined);
});

test('fold: distinct devices stay separate and sort by model then name', () => {
  const list = foldScanners([
    obs(announce({ instance: 'Zeta', host: 'z.local', port: 80, ipv4: '192.0.2.42', txt: ['ty=Beta Scanner', 'UUID=2'] })),
    obs(announce({ instance: 'Alpha', host: 'a.local', port: 80, ipv4: '192.0.2.41', txt: ['ty=Beta Scanner', 'UUID=1'] })),
    obs(announce({ instance: 'NoModel', host: 'n.local', port: 80, ipv4: '192.0.2.43', txt: [] })),
    obs(announce({ instance: 'Gamma', host: 'g.local', port: 80, ipv4: '192.0.2.44', txt: ['ty=Alpha Scanner'] })),
  ]);
  assert.deepEqual(
    list.map((s) => s.name),
    ['Gamma', 'Alpha', 'Zeta', 'NoModel'],
  );
});

test('followUpQuestions: asks SRV/TXT for bare instances and A/AAAA for unresolved hosts', () => {
  const inst = instanceName('Bare', '_uscans._tcp.local');
  const instName = joinDnsName(inst);
  const step1: MdnsObservation[] = [obs(packet({ answers: [ptr('_uscans._tcp.local', inst)] }))];
  assert.deepEqual(followUpQuestions(step1), [
    { name: instName, type: DNS_TYPE.SRV },
    { name: instName, type: DNS_TYPE.TXT },
  ]);
  const step2 = [...step1, obs(packet({ answers: [srv(inst, 443, 'example-scanner.local'), txtRaw(inst, ['ty=X'])] }))];
  assert.deepEqual(followUpQuestions(step2), [
    { name: 'example-scanner.local', type: DNS_TYPE.A },
    { name: 'example-scanner.local', type: DNS_TYPE.AAAA },
  ]);
  const step3 = [...step2, obs(packet({ answers: [aaaa('example-scanner.local', '2001:db8:0:0:0:0:0:9')] }))];
  assert.deepEqual(followUpQuestions(step3), []);
  // SRVs of other services are not followed.
  const ipp = instanceName('P', '_ipp._tcp.local');
  assert.deepEqual(followUpQuestions([obs(packet({ answers: [srv(ipp, 631, 'p.invalid')] }))]), []);
});

test('fold: input records are plain data (DnsRecord union is exhaustive)', () => {
  const r: DnsRecord = { type: 'A', name: 'h.local', ttl: 1, cacheFlush: false, address: '192.0.2.1' };
  assert.equal(foldScanners([{ records: [r] }]).length, 0);
});
