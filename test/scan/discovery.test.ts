/**
 * discoverScanners with injected fake sockets (no real network).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DNS_TYPE, ScanError, decodeDnsPacket } from '../../src/core/scan/index.ts';
import { type DiscoverySocket, type DiscoveryTarget, discoverScanners } from '../../src/main/scan/index.ts';
import { a, announce, instanceName, packet, ptr, srv, txtRaw } from './dns-builder.ts';

const T1: DiscoveryTarget = { family: 4, interfaceName: 'lan', bindAddress: '192.0.2.1', multicastInterface: '192.0.2.1', group: '224.0.0.251' };
const T2: DiscoveryTarget = { family: 4, interfaceName: 'vpn', bindAddress: '198.51.100.1', multicastInterface: '198.51.100.1', group: '224.0.0.251' };

type Responder = (query: ReturnType<typeof decodeDnsPacket>, reply: (bytes: Uint8Array, from: string) => void) => void;

interface FakeNet {
  sent: { target: string; query: ReturnType<typeof decodeDnsPacket> }[];
  closed: string[];
  started: string[];
  createSocket: (t: DiscoveryTarget) => DiscoverySocket;
}

function fakeNet(responders: Record<string, Responder>, failStart: string[] = []): FakeNet {
  const net: FakeNet = {
    sent: [],
    closed: [],
    started: [],
    createSocket: (t) => {
      let onMessage: ((b: Uint8Array, from: string) => void) | undefined;
      return {
        start(m) {
          if (failStart.includes(t.interfaceName)) return Promise.reject(new Error('EADDRNOTAVAIL'));
          onMessage = m;
          net.started.push(t.interfaceName);
          return Promise.resolve();
        },
        send(bytes) {
          const query = decodeDnsPacket(bytes);
          net.sent.push({ target: t.interfaceName, query });
          const r = responders[t.interfaceName];
          if (r) setImmediate(() => r(query, (b, from) => onMessage?.(b, from)));
          return Promise.resolve();
        },
        close() {
          net.closed.push(t.interfaceName);
        },
      };
    },
  };
  return net;
}

const HP_TXT = ['ty=Example LaserJet MFP', 'UUID=00000000-0000-4000-8000-0000000000aa', 'note=Lobby'];

test('discovery: finds a scanner announced with full additionals; sockets closed', async () => {
  const net = fakeNet({
    lan: (q, reply) => {
      if (q.questions.some((x) => x.name === '_uscan._tcp.local' && x.type === DNS_TYPE.PTR)) {
        reply(announce({ instance: 'Example MFP', host: 'example-scanner.local', port: 8080, ipv4: '192.0.2.10', txt: HP_TXT }), '192.0.2.10');
        reply(announce({ instance: 'Example MFP', secure: true, host: 'example-scanner.local', port: 443, ipv4: '192.0.2.10', txt: HP_TXT }), '192.0.2.10');
      }
    },
  });
  const list = await discoverScanners({ timeoutMs: 150, resendAtMs: [0, 40], listTargets: () => [T1, T2], createSocket: net.createSocket });
  assert.equal(list.length, 1);
  assert.equal(list[0]?.model, 'Example LaserJet MFP');
  assert.equal(list[0]?.url, 'http://192.0.2.10:8080/eSCL');
  assert.equal(list[0]?.secureUrl, 'https://192.0.2.10:443/eSCL');
  // PTR query sent twice on both interfaces, with QU bits.
  const ptrSends = net.sent.filter((s) => s.query.questions[0]?.type === DNS_TYPE.PTR);
  assert.equal(ptrSends.length, 4);
  assert.ok(ptrSends.every((s) => s.query.questions.every((q) => q.unicastResponse)));
  assert.deepEqual(net.closed.sort(), ['lan', 'vpn']);
});

test('discovery: asks for SRV, TXT and A when the responder sends only PTR', async () => {
  const inst = instanceName('Shy Scanner', '_uscan._tcp.local');
  const net = fakeNet({
    lan: (q, reply) => {
      for (const x of q.questions) {
        if (x.type === DNS_TYPE.PTR && x.name === '_uscan._tcp.local') reply(packet({ answers: [ptr('_uscan._tcp.local', inst)] }), '192.0.2.50');
        if (x.type === DNS_TYPE.SRV) reply(packet({ answers: [srv(inst, 8080, 'shy.invalid')] }), '192.0.2.50');
        if (x.type === DNS_TYPE.TXT) reply(packet({ answers: [txtRaw(inst, ['ty=Shy', 'rs=/scan/eSCL/'])] }), '192.0.2.50');
        if (x.type === DNS_TYPE.A) reply(packet({ answers: [a('shy.invalid', '192.0.2.51')] }), '192.0.2.50');
      }
    },
  });
  const list = await discoverScanners({ timeoutMs: 200, resendAtMs: [0], listTargets: () => [T1], createSocket: net.createSocket });
  assert.equal(list.length, 1);
  assert.equal(list[0]?.url, 'http://192.0.2.51:8080/scan/eSCL');
  assert.equal(list[0]?.model, 'Shy');
  const types = net.sent.flatMap((s) => s.query.questions.map((q) => q.type));
  assert.ok(types.includes(DNS_TYPE.SRV) && types.includes(DNS_TYPE.TXT) && types.includes(DNS_TYPE.A), String(types));
});

test('discovery: garbage and query packets are ignored; failing interface does not fail discovery', async () => {
  const net = fakeNet(
    {
      lan: (q, reply) => {
        reply(Uint8Array.from([1, 2, 3]), '192.0.2.99');
        reply(Uint8Array.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0xc0, 12, 0, 12, 0, 1]), '192.0.2.99');
        if (q.questions[0]?.type === DNS_TYPE.PTR) reply(announce({ instance: 'Ok', host: 'ok.invalid', port: 80, ipv4: '192.0.2.60', txt: ['ty=Ok'] }), '192.0.2.60');
      },
    },
    ['vpn'],
  );
  const logs: string[] = [];
  const list = await discoverScanners({ timeoutMs: 100, listTargets: () => [T2, T1], createSocket: net.createSocket, debug: (m) => logs.push(m) });
  assert.deepEqual(list.map((s) => s.name), ['Ok']);
  assert.ok(logs.some((m) => /unusable/.test(m)));
  assert.ok(logs.some((m) => /undecodable/.test(m)));
  assert.deepEqual(net.closed.sort(), ['lan', 'vpn']);
});

test('discovery: no interfaces or all failing → empty list', async () => {
  assert.deepEqual(await discoverScanners({ timeoutMs: 30, listTargets: () => [] }), []);
  const net = fakeNet({}, ['lan']);
  assert.deepEqual(await discoverScanners({ timeoutMs: 30, listTargets: () => [T1], createSocket: net.createSocket }), []);
  const throwing = await discoverScanners({
    timeoutMs: 30,
    listTargets: () => [T1],
    createSocket: () => {
      throw new Error('boom');
    },
  });
  assert.deepEqual(throwing, []);
});

test('discovery: abort rejects with scan.cancelled and closes sockets', async () => {
  const net = fakeNet({});
  const ac = new AbortController();
  const p = discoverScanners({ timeoutMs: 5000, signal: ac.signal, listTargets: () => [T1], createSocket: net.createSocket });
  setTimeout(() => ac.abort(), 20);
  await assert.rejects(p, (e: unknown) => e instanceof ScanError && e.code === 'scan.cancelled');
  assert.deepEqual(net.closed, ['lan']);
  const pre = new AbortController();
  pre.abort();
  await assert.rejects(discoverScanners({ signal: pre.signal, listTargets: () => [T1], createSocket: net.createSocket }), (e: unknown) => e instanceof ScanError && e.code === 'scan.cancelled');
});

test('discovery: invalid timeout is a programmer error', async () => {
  await assert.rejects(discoverScanners({ timeoutMs: 0 }), TypeError);
  await assert.rejects(discoverScanners({ timeoutMs: Number.NaN }), TypeError);
});
