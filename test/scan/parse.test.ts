/**
 * eSCL core: XML reader, capabilities/status parsing, ScanSettings request.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ScanError,
  buildScanRequest,
  findJob,
  mmToEscl,
  parseCapabilities,
  parseStatus,
  parseXml,
  statusErrorCode,
  supportedResolutions,
  type ScanSettings,
} from '../../src/core/scan/index.ts';
import { fixture } from './fake-escl.ts';

const HP = parseCapabilities(fixture('capabilities-laser-mfp.xml'));
const RANGE = parseCapabilities(fixture('capabilities-range-prefixes.xml'));

test('xml: prefixes, entities, CDATA, comments, self-closing, attributes', () => {
  const root = parseXml(
    '﻿<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><a:Root xmlns:a="urn:x" k=\'v&amp;w\'><!-- c --><b:Item>1 &lt; 2 &#x41;&#66;</b:Item><Empty/><c:T><![CDATA[<raw>]]></c:T></a:Root>',
  );
  assert.equal(root.name, 'Root');
  assert.equal(root.qname, 'a:Root');
  assert.equal(root.attrs['k'], 'v&w');
  assert.deepEqual(root.children.map((c) => c.name), ['Item', 'Empty', 'T']);
  assert.equal(root.children[0]?.text, '1 < 2 AB');
  assert.equal(root.children[2]?.text, '<raw>');
  assert.throws(() => parseXml('<a><b></a>'));
  assert.throws(() => parseXml('<a>'));
  assert.throws(() => parseXml('<a/><b/>'));
});

test('capabilities: laser MFP fixture', () => {
  assert.equal(HP.version, '2.63');
  assert.equal(HP.makeAndModel, 'Example LaserJet MFP X100 & Co');
  assert.equal(HP.serialNumber, 'FAKE0000SN');
  assert.equal(HP.uuid, '00000000-0000-4000-8000-000000000000');
  const { platen, adfSimplex, adfDuplex } = HP.sources;
  assert.ok(platen && adfSimplex && adfDuplex);
  assert.deepEqual([platen.minWidth, platen.maxWidth, platen.minHeight, platen.maxHeight], [8, 2550, 8, 3508]);
  assert.deepEqual([adfSimplex.maxWidth, adfSimplex.maxHeight], [2550, 4200]);
  assert.deepEqual([adfDuplex.maxWidth, adfDuplex.maxHeight], [2550, 4200]);
  for (const s of [platen, adfSimplex, adfDuplex]) {
    assert.deepEqual(s.colorModes, ['BlackAndWhite1', 'Grayscale8', 'RGB24']);
    assert.deepEqual(supportedResolutions(s), [75, 100, 150, 200, 300, 400, 600, 1200]);
    assert.deepEqual(s.documentFormats, ['image/jpeg', 'application/pdf', 'application/octet-stream']);
    assert.deepEqual(s.intents, ['Document', 'Photo', 'Preview', 'TextAndGraphic']);
    assert.deepEqual(s.contentTypes, ['Photo', 'Text', 'TextAndPhoto']);
    assert.equal(s.resolutionRanges.length, 0);
    assert.equal(s.maxOpticalXResolution, 1200);
  }
  assert.deepEqual(HP.adf, { options: ['DetectPaperLoaded', 'Duplex'], duplex: true, feederCapacity: 50 });
});

test('capabilities: other prefixes, resolution range, duplex from AdfOptions only', () => {
  assert.equal(RANGE.makeAndModel, 'Example Flatbed 9000');
  const platen = RANGE.sources.platen;
  assert.ok(platen);
  assert.deepEqual(platen.colorModes, ['Grayscale8', 'RGB24']);
  assert.deepEqual(platen.resolutionRanges, [{ x: { min: 50, max: 600, step: 1, normal: 300 }, y: { min: 50, max: 600, step: 1, normal: 300 } }]);
  assert.deepEqual(platen.documentFormats, ['image/jpeg', 'image/png']);
  const res = supportedResolutions(platen);
  assert.ok(res.includes(50) && res.includes(300) && res.includes(600) && !res.includes(1200));
  assert.ok(RANGE.sources.adfDuplex, 'Duplex AdfOption implies duplex caps');
  assert.equal(RANGE.sources.adfDuplex?.maxHeight, 4200);
  assert.equal(RANGE.adf?.duplex, true);
  assert.equal(RANGE.adf?.feederCapacity, undefined);
  // Odd resolution inside the range is accepted.
  assert.equal(buildScanRequest({ source: 'platen', colorMode: 'RGB24', resolution: 333 }, RANGE).ok, true);
  assert.equal(buildScanRequest({ source: 'platen', colorMode: 'RGB24', resolution: 1200 }, RANGE).ok, false);
});

test('capabilities: malformed or wrong document → scan.protocol', () => {
  for (const bad of ['<scan:ScannerCapabilities>', 'not xml', fixture('status-idle.xml')]) {
    assert.throws(() => parseCapabilities(bad), (e: unknown) => e instanceof ScanError && e.code === 'scan.protocol');
  }
});

test('status: idle with job, adf empty, jam with other prefixes', () => {
  const idle = parseStatus(fixture('status-idle.xml'));
  assert.equal(idle.state, 'Idle');
  assert.equal(idle.adfState, 'ScannerAdfLoaded');
  assert.equal(idle.jobs.length, 1);
  assert.deepEqual(idle.jobs[0], {
    jobUri: '/eSCL/ScanJobs/11111111-1111-4111-8111-111111111111',
    jobUuid: '11111111-1111-4111-8111-111111111111',
    age: 42,
    imagesCompleted: 2,
    imagesToTransfer: 0,
    jobState: 'Completed',
    jobStateReasons: ['JobCompletedSuccessfully'],
  });
  assert.ok(findJob(idle, 'http://other.invalid:80/eSCL/ScanJobs/11111111-1111-4111-8111-111111111111/'));
  assert.equal(statusErrorCode(idle, true), null);

  const empty = parseStatus(fixture('status-adf-empty.xml'));
  assert.equal(statusErrorCode(empty, true), 'scan.adfEmpty');
  assert.equal(statusErrorCode(empty, false), null, 'ADF state is irrelevant for the platen');

  const jam = parseStatus(fixture('status-adf-jam.xml'));
  assert.equal(jam.state, 'Processing');
  assert.equal(statusErrorCode(jam, true), 'scan.adfJam');
  assert.equal(statusErrorCode(jam, false), 'scan.busy');
  assert.equal(parseStatus('<ScannerStatus><State>Weird</State></ScannerStatus>').state, 'Unknown');
});

test('request: A4 platen document scan round-trips through the parser', () => {
  const settings: ScanSettings = { source: 'platen', colorMode: 'RGB24', resolution: 300, region: { pageSize: 'A4' }, intent: 'Document' };
  const r = buildScanRequest(settings, HP);
  assert.ok(r.ok);
  const doc = parseXml(r.xml);
  assert.equal(doc.qname, 'scan:ScanSettings');
  const t = (name: string): string | undefined => doc.children.find((c) => c.name === name)?.text;
  assert.equal(t('Version'), '2.63');
  assert.equal(t('Intent'), 'Document');
  assert.equal(t('InputSource'), 'Platen');
  assert.equal(t('Duplex'), undefined, 'no Duplex element for the platen');
  assert.equal(t('ColorMode'), 'RGB24');
  assert.equal(t('XResolution'), '300');
  assert.equal(t('YResolution'), '300');
  assert.equal(t('DocumentFormat'), 'image/jpeg');
  assert.equal(t('DocumentFormatExt'), 'image/jpeg');
  const region = doc.children.find((c) => c.name === 'ScanRegions')?.children[0];
  const rt = (name: string): string | undefined => region?.children.find((c) => c.name === name)?.text;
  assert.equal(rt('ContentRegionUnits'), 'escl:ThreeHundredthsOfInches');
  assert.equal(rt('Width'), '2480');
  assert.equal(rt('Height'), '3508');
  assert.equal(rt('XOffset'), '0');
  assert.equal(r.resolved.regionClamped, false);
  assert.ok(r.xml.includes('xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03"'));
  assert.ok(r.xml.includes('xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm"'));
});

test('request: feeder duplex, default region = source maximum, Legal clamped on the platen', () => {
  const duplex = buildScanRequest({ source: 'adf', duplex: true, colorMode: 'Grayscale8', resolution: 200 }, HP);
  assert.ok(duplex.ok);
  assert.equal(duplex.resolved.sourceKey, 'adfDuplex');
  assert.ok(duplex.xml.includes('<pwg:InputSource>Feeder</pwg:InputSource>'));
  assert.ok(duplex.xml.includes('<scan:Duplex>true</scan:Duplex>'));
  assert.deepEqual(duplex.resolved.region, { x: 0, y: 0, width: 2550, height: 4200 });

  const simplex = buildScanRequest({ source: 'adf', colorMode: 'BlackAndWhite1', resolution: 300, region: { pageSize: 'Legal' } }, HP);
  assert.ok(simplex.ok);
  assert.ok(simplex.xml.includes('<scan:Duplex>false</scan:Duplex>'));
  assert.equal(simplex.resolved.regionClamped, false);
  assert.equal(simplex.resolved.region.height, mmToEscl(355.6));

  const legal = buildScanRequest({ source: 'platen', colorMode: 'RGB24', resolution: 300, region: { pageSize: 'Legal' } }, HP);
  assert.ok(legal.ok);
  assert.equal(legal.resolved.regionClamped, true);
  assert.deepEqual(legal.resolved.region, { x: 0, y: 0, width: 2550, height: 3508 });

  const mm = buildScanRequest({ source: 'platen', colorMode: 'RGB24', resolution: 150, region: { unit: 'mm', x: 10, y: 20, width: 100, height: 50 } }, HP);
  assert.ok(mm.ok);
  assert.deepEqual(mm.resolved.region, { x: 118, y: 236, width: 1181, height: 591 });
});

test('request: unsupported combinations → scan.unsupported', () => {
  const bad: ScanSettings[] = [
    { source: 'platen', colorMode: 'RGB24', resolution: 250 },
    { source: 'platen', colorMode: 'RGB48', resolution: 300 },
    { source: 'platen', duplex: true, colorMode: 'RGB24', resolution: 300 },
    { source: 'platen', colorMode: 'RGB24', resolution: 300, documentFormat: 'image/png' },
    { source: 'platen', colorMode: 'RGB24', resolution: 300, intent: 'BusinessCard' },
    { source: 'platen', colorMode: 'RGB24', resolution: 300, region: { unit: 'escl', width: 0, height: 100 } },
    { source: 'platen', colorMode: 'RGB24', resolution: 300, region: { unit: 'escl', width: 4, height: 4 } },
  ];
  for (const s of bad) {
    const r = buildScanRequest(s, HP);
    assert.equal(r.ok, false, JSON.stringify(s));
    if (!r.ok) assert.equal(r.code, 'scan.unsupported');
  }
  const platenOnly = { ...HP, sources: { platen: HP.sources.platen! } };
  const r = buildScanRequest({ source: 'adf', colorMode: 'RGB24', resolution: 300 }, platenOnly);
  assert.ok(!r.ok && r.code === 'scan.unsupported');
});
