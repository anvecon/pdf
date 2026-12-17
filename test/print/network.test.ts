import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelCodes, unaddedNetworkPrinters, type FoundNetworkPrinter, type WindowsPrintQueue } from '../../src/core/print/index.ts';
import {
  DNS_TYPE,
  IPP_SERVICES,
  decodeDnsPacket,
  foldScanners,
  followUpQuestions,
  packetRecords,
  serviceQuery,
  type MdnsObservation,
} from '../../src/core/scan/index.ts';
import { parseQueues } from '../../src/main/print/network.ts';
import { announce, instanceName, packet, ptr } from '../scan/dns-builder.ts';

const obs = (bytes: Uint8Array, source?: string): MdnsObservation => ({
  records: packetRecords(decodeDnsPacket(bytes)),
  ...(source === undefined ? {} : { source }),
});

const PRINTER_TXT = ['txtvers=1', 'ty=Example Color LaserJet MFP M479fdw', 'UUID=00000000-0000-4000-8000-000000000479', 'rp=ipp/print'];

// ---------------------------------------------------------------------------
// mDNS: the same discovery core, another service type

test('mdns: serviceQuery asks for the plain and the TLS service of a pair', () => {
  const d = decodeDnsPacket(serviceQuery(IPP_SERVICES));
  assert.deepEqual(d.questions, [
    { name: '_ipp._tcp.local', type: DNS_TYPE.PTR, unicastResponse: true },
    { name: '_ipps._tcp.local', type: DNS_TYPE.PTR, unicastResponse: true },
  ]);
});

test('mdns: foldScanners with IPP_SERVICES folds printers and ignores scanners (and the reverse)', () => {
  const printer = obs(announce({ instance: 'Example M479 (E46F47)', service: '_ipp._tcp.local', host: 'NPIE46F47.local', port: 631, ipv4: '192.0.2.20', txt: PRINTER_TXT }));
  const printerTls = obs(announce({ instance: 'Example M479 (E46F47)', service: '_ipps._tcp.local', host: 'NPIE46F47.local', port: 443, ipv4: '192.0.2.20', txt: PRINTER_TXT }));
  const scanner = obs(announce({ instance: 'Example Scanner', host: 'scanner.local', port: 8080, ipv4: '192.0.2.30', txt: ['ty=Example Scanner', 'rs=eSCL'] }));

  const printers = foldScanners([printer, printerTls, scanner], IPP_SERVICES);
  assert.equal(printers.length, 1);
  assert.equal(printers[0]?.name, 'Example M479 (E46F47)');
  assert.equal(printers[0]?.host, 'NPIE46F47.local');
  assert.deepEqual(printers[0]?.addresses, ['192.0.2.20']);
  assert.equal(printers[0]?.model, 'Example Color LaserJet MFP M479fdw');

  const scanners = foldScanners([printer, printerTls, scanner]);
  assert.deepEqual(scanners.map((s) => s.name), ['Example Scanner']);
});

test('mdns: followUpQuestions with IPP_SERVICES asks SRV/TXT for printer instances only', () => {
  const ippInst = instanceName('Example Printer', '_ipp._tcp.local');
  const escl = instanceName('Example Scanner', '_uscan._tcp.local');
  const o = obs(packet({ answers: [ptr('_ipp._tcp.local', ippInst), ptr('_uscan._tcp.local', escl)] }));
  const asked = followUpQuestions([o], IPP_SERVICES).map((q) => `${q.type}:${q.name}`);
  assert.deepEqual(asked, [`${DNS_TYPE.SRV}:Example Printer._ipp._tcp.local`, `${DNS_TYPE.TXT}:Example Printer._ipp._tcp.local`]);
});

// ---------------------------------------------------------------------------
// Model codes

test('print network: modelCodes keeps model numbers and drops plain numbers and words', () => {
  assert.deepEqual(modelCodes('HP Color LaserJet MFP M479fdw'), ['m479']);
  assert.deepEqual(modelCodes('Brother MFC-J3530DW Printer'), ['mfcj3530', 'j3530']);
  assert.deepEqual(modelCodes('HP ColorLaserJet MFP M282-M285'), ['m282m285', 'm282', 'm285']);
  assert.deepEqual(modelCodes('HP LaserJet 400 MFP M425dw'), ['m425']);
  assert.deepEqual(modelCodes('Example 3530dw'), ['3530dw']);
  assert.deepEqual(modelCodes('Office Printer'), []);
});

// ---------------------------------------------------------------------------
// Matching against Windows queues

const M479: FoundNetworkPrinter = { name: 'Example M479 (E46F47)', host: 'NPIE46F47.local', addresses: ['192.0.2.20'], model: 'Example Color LaserJet MFP M479fdw' };
const OTHER: FoundNetworkPrinter = { name: 'Example M283 (A1B2C3)', host: 'NPIA1B2C3.local', addresses: ['192.0.2.21'], model: 'Example Color LaserJet MFP M283fdn' };
const PDF: WindowsPrintQueue = { name: 'Microsoft Print to PDF', driver: 'Microsoft Print To PDF', port: 'PORTPROMPT:', portDetails: [] };

test('print network: a printer without any matching queue is reported with its address', () => {
  assert.deepEqual(unaddedNetworkPrinters([M479], [PDF]), [{ name: M479.name, model: M479.model, address: '192.0.2.20' }]);
  assert.deepEqual(unaddedNetworkPrinters([M479], []), [{ name: M479.name, model: M479.model, address: '192.0.2.20' }]);
});

test('print network: a TCP/IP port with the same address counts as added', () => {
  const q: WindowsPrintQueue = { name: 'Office', driver: 'Generic PCL', port: 'IP_192.0.2.20', portDetails: ['192.0.2.20'] };
  assert.deepEqual(unaddedNetworkPrinters([M479], [q]), []);
  // The address must match whole: 192.0.2.2 is not 192.0.2.20.
  const near: WindowsPrintQueue = { name: 'Office', driver: 'Generic PCL', port: 'IP_192.0.2.2' };
  assert.equal(unaddedNetworkPrinters([M479], [near]).length, 1);
});

test('print network: an IPP device URL with the address counts as added', () => {
  const q: WindowsPrintQueue = { name: 'Front desk', driver: 'Microsoft IPP Class Driver', port: 'IPP port', portDetails: ['http://192.0.2.20:631/ipp/print'] };
  assert.deepEqual(unaddedNetworkPrinters([M479], [q]), []);
});

test('print network: a WSD queue named after the host or the model counts as added', () => {
  const byHost: WindowsPrintQueue = { name: 'NPIE46F47 (renamed)', driver: 'Microsoft IPP Class Driver', port: 'WSD-1234', portDetails: [] };
  assert.deepEqual(unaddedNetworkPrinters([M479], [byHost]), []);
  const byModel: WindowsPrintQueue = { name: 'Office color', driver: 'HP Color LaserJet MFP M479 PCL-6 (V4)', port: 'WSD-5678' };
  assert.deepEqual(unaddedNetworkPrinters([M479], [byModel]), []);
});

test('print network: the instance name helps when the model is a series name', () => {
  // Real HP announcement: ty names the series, the instance name the exact model.
  const m283: FoundNetworkPrinter = { name: 'HP Color LaserJet MFP M283fdn (E46F47)', host: 'printer.local', addresses: ['192.0.2.22'], model: 'HP ColorLaserJet MFP M282-M285' };
  const q: WindowsPrintQueue = { name: 'Accounting', driver: 'HP Color LaserJet MFP M283 PCL-6', port: 'WSD-9' };
  assert.deepEqual(unaddedNetworkPrinters([m283], [q]), []);
});

test('print network: only the unmatched printers are reported, sorted by name', () => {
  const q: WindowsPrintQueue = { name: 'NPIA1B2C3 (Example Color LaserJet MFP M283fdn)', port: 'WSD-1' };
  const z: FoundNetworkPrinter = { name: 'Zeta Printer', host: 'zeta.local', addresses: [] };
  assert.deepEqual(
    unaddedNetworkPrinters([z, OTHER, M479], [q, PDF]).map((p) => p.name),
    [M479.name, 'Zeta Printer'],
  );
});

// ---------------------------------------------------------------------------
// PowerShell output

test('print network: parseQueues reads one queue or a list, with details as string or list', () => {
  assert.deepEqual(parseQueues('{"name":"Office","driver":"D","port":"IP_192.0.2.20","details":"192.0.2.20"}'), [
    { name: 'Office', driver: 'D', port: 'IP_192.0.2.20', portDetails: ['192.0.2.20'] },
  ]);
  assert.deepEqual(parseQueues('[{"name":"\\u041f\\u0440\\u0438\\u043d\\u0442\\u0435\\u0440","driver":"","port":"WSD-1","details":[]}]'), [
    { name: 'Принтер', port: 'WSD-1', portDetails: [] },
  ]);
  assert.throws(() => parseQueues('[{"driver":"no name"}]'));
  assert.throws(() => parseQueues('not json'));
});
