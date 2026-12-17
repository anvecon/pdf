/**
 * Network printers that Windows has not added yet (pure, no DOM / Node).
 *
 * Printing goes through Windows print queues only. A printer that announces
 * itself on the network (IPP / AirPrint, found over mDNS) but has no queue
 * cannot be printed to, and the user does not know why it is missing from the
 * list. `unaddedNetworkPrinters` compares the two lists so the dialog can say
 * "found on the network, not added to Windows".
 *
 * The match is deliberately generous: a printer is reported only when no
 * queue matches it by address, host name or model code. A wrong "not added"
 * would send the user to add a printer they already have; a missed one only
 * leaves things as they were.
 */

/** A printer seen on the network (structurally a DiscoveredScanner from the mDNS core). */
export interface FoundNetworkPrinter {
  /** DNS-SD instance name, e.g. "HP Color LaserJet MFP M479fdw (E46F47)". */
  name: string;
  /** SRV target, e.g. "NPIE46F47.local". */
  host: string;
  addresses: readonly string[];
  /** TXT `ty` (make and model). */
  model?: string;
}

/** One Windows print queue with everything that may identify its device. */
export interface WindowsPrintQueue {
  name: string;
  driver?: string;
  port?: string;
  /** Port host address, host name or device URL, as Windows reports them. */
  portDetails?: readonly string[];
}

/** A network printer without a Windows queue, as the dialog shows it. */
export interface UnaddedNetworkPrinter {
  name: string;
  model?: string;
  /** First usable address (IPv4 preferred), for the user to add it by IP. */
  address?: string;
}

const MAX_RESULTS = 20;

/** Lower case, letters and digits only. */
function squash(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

const IPV4_IN_TEXT = /(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])/g;

/**
 * Model codes in a make-and-model string: tokens with at least three digits
 * and a letter, without the trailing feature letters ("M479fdw" → "m479",
 * "MFC-J3530DW" → "mfcj3530" and "j3530", "M282-M285" → "m282m285", "m282",
 * "m285"). A token that would be digits only keeps its letters ("3530dw"),
 * so a bare number never matches on its own.
 */
export function modelCodes(model: string): string[] {
  const codes = new Set<string>();
  for (const raw of model.split(/[\s()[\],;/]+/)) {
    for (const part of [raw, ...(raw.includes('-') ? raw.split('-') : [])]) {
      const token = squash(part);
      if ((token.match(/\d/g)?.length ?? 0) < 3 || !/\p{L}/u.test(token)) continue;
      const core = token.replace(/\p{L}+$/u, '');
      codes.add(/\p{L}/u.test(core) ? core : token);
    }
  }
  return [...codes];
}

interface QueueText {
  squashed: string;
  ipv4: Set<string>;
  lower: string;
}

function queueText(q: WindowsPrintQueue): QueueText {
  const raw = [q.name, q.driver ?? '', q.port ?? '', ...(q.portDetails ?? [])].join(' ');
  return { squashed: squash(raw), ipv4: new Set(raw.match(IPV4_IN_TEXT) ?? []), lower: raw.toLowerCase() };
}

function matches(p: FoundNetworkPrinter, q: QueueText): boolean {
  for (const a of p.addresses) {
    if (a.includes(':') ? q.lower.includes(a.toLowerCase()) : q.ipv4.has(a)) return true;
  }
  // HP and others name WSD queues after the device's host name ("NPIE46F47 (HP …)").
  const hostLabel = squash(p.host.replace(/\.local\.?$/i, '').split('.')[0] ?? '');
  if (hostLabel.length >= 4 && q.squashed.includes(hostLabel)) return true;
  // Codes from the model and from the instance name (which often carries the model and a serial).
  const codes = new Set([...modelCodes(p.model ?? ''), ...modelCodes(p.name)]);
  if ([...codes].some((c) => q.squashed.includes(c))) return true;
  return [p.model, p.name].some((t) => {
    const whole = squash(t ?? '');
    return whole.length >= 6 && q.squashed.includes(whole);
  });
}

/**
 * Network printers that no Windows queue matches, sorted by name. Call it
 * only with a queue list that was actually read: with an unknown list every
 * printer would look unadded.
 */
export function unaddedNetworkPrinters(found: readonly FoundNetworkPrinter[], queues: readonly WindowsPrintQueue[]): UnaddedNetworkPrinter[] {
  const texts = queues.map(queueText);
  const out: UnaddedNetworkPrinter[] = [];
  for (const p of found) {
    if (texts.some((q) => matches(p, q))) continue;
    const address = p.addresses[0];
    out.push({ name: p.name, ...(p.model ? { model: p.model } : {}), ...(address ? { address } : {}) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name)).slice(0, MAX_RESULTS);
}
