/**
 * eSCL scanner discovery over mDNS / DNS-SD (`_uscan._tcp`, `_uscans._tcp`).
 *
 * One UDP socket per usable interface, each bound to an ephemeral port (never
 * 5353: the OS or another responder owns it, and binding it would raise
 * firewall prompts). Queries go to the mDNS group with the QU bit; because
 * our source port is not 5353, responders also treat them as "legacy
 * unicast" queries (RFC 6762 §6.7) and answer straight to our port.
 * Missing SRV / TXT / A records are asked for within the same window.
 *
 * Packet handling is in the pure core (src/core/scan/mdns.ts); this file only
 * owns sockets and timing.
 */
import dgram from 'node:dgram'
import os from 'node:os'
// Module paths, not the core index (the index pulls in pdf-lib).
import { ScanError } from '../../core/scan/errors'
import {
  type DiscoveredScanner,
  type DnsQuestion,
  type MdnsObservation,
  type ServicePair,
  ESCL_SERVICES,
  MDNS_IPV4_GROUP,
  MDNS_IPV6_GROUP,
  MDNS_PORT,
  decodeDnsPacket,
  encodeDnsQuery,
  foldScanners,
  followUpQuestions,
  packetRecords,
  serviceQuery
} from '../../core/scan/mdns'

export type { DiscoveredScanner } from '../../core/scan/mdns'

/** Where one discovery socket is bound and sends to. */
export interface DiscoveryTarget {
  family: 4 | 6
  /** OS interface name (for diagnostics). */
  interfaceName: string
  /** Local address to bind (port 0). */
  bindAddress: string
  /** Value for setMulticastInterface: the IPv4 address, or `::%<scope>` for IPv6. */
  multicastInterface: string
  /** Destination group, e.g. 224.0.0.251 or ff02::fb%<scope>. */
  group: string
}

/** Minimal socket used by discovery; the default wraps node:dgram. */
export interface DiscoverySocket {
  /** Binds and configures the socket; rejects if that fails. */
  start(onMessage: (bytes: Uint8Array, from: string) => void, onError: (err: Error) => void): Promise<void>
  send(bytes: Uint8Array): Promise<void>
  close(): void
}

export interface DiscoverOptions {
  /** Total listening window. Default 2500 ms. */
  timeoutMs?: number
  /** Abort → rejects with ScanError('scan.cancelled'). */
  signal?: AbortSignal
  /** DNS-SD service to look for. Default: eSCL scanners. */
  services?: ServicePair
  /** Also query over IPv6 link-local multicast. Default true. */
  ipv6?: boolean
  /** When the PTR query is (re)sent, ms after start; times past the window are dropped. Default [0, 350, 1100]. */
  resendAtMs?: readonly number[]
  /** Diagnostics (socket errors, packets, decode failures). May contain local/device addresses: do not persist. */
  debug?: (message: string) => void
  /** Test seam: interfaces to use. Default: from os.networkInterfaces(). */
  listTargets?: () => DiscoveryTarget[]
  /** Test seam: socket factory. Default: node:dgram. */
  createSocket?: (target: DiscoveryTarget) => DiscoverySocket
}

const MAX_OBSERVATIONS = 2000
const MAX_QUESTIONS_PER_PACKET = 24
const FOLLOW_UP_RETRY_MS = 400

/** IPv4: every non-internal address. IPv6: one socket per interface that has a scoped link-local address. */
export function defaultDiscoveryTargets(ipv6 = true): DiscoveryTarget[] {
  const targets: DiscoveryTarget[] = []
  const seen = new Set<string>()
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (!addrs) continue
    for (const a of addrs) {
      if (a.internal) continue
      if (a.family === 'IPv4') {
        if (seen.has(a.address)) continue
        seen.add(a.address)
        targets.push({ family: 4, interfaceName: name, bindAddress: a.address, multicastInterface: a.address, group: MDNS_IPV4_GROUP })
      } else if (ipv6 && a.family === 'IPv6' && /^fe80:/i.test(a.address) && a.scopeid) {
        const key = `v6%${a.scopeid}`
        if (seen.has(key)) continue
        seen.add(key)
        targets.push({
          family: 6,
          interfaceName: name,
          bindAddress: '::',
          multicastInterface: `::%${a.scopeid}`,
          group: `${MDNS_IPV6_GROUP}%${a.scopeid}`
        })
      }
    }
  }
  return targets
}

/** node:dgram implementation of {@link DiscoverySocket}. */
export function createDgramSocket(target: DiscoveryTarget): DiscoverySocket {
  const sock = dgram.createSocket({ type: target.family === 6 ? 'udp6' : 'udp4', reuseAddr: false })
  let closed = false
  return {
    start(onMessage, onError) {
      return new Promise<void>((resolve, reject) => {
        const onBindError = (err: Error): void => reject(err)
        sock.once('error', onBindError)
        sock.on('message', (msg, rinfo) => onMessage(new Uint8Array(msg), rinfo.address))
        sock.bind({ port: 0, address: target.bindAddress, exclusive: true }, () => {
          sock.off('error', onBindError)
          sock.on('error', onError)
          try {
            sock.setMulticastInterface(target.multicastInterface)
            sock.setMulticastTTL(255)
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)))
            return
          }
          resolve()
        })
      })
    },
    send(bytes) {
      return new Promise<void>((resolve, reject) => {
        sock.send(bytes, MDNS_PORT, target.group, (err) => (err ? reject(err) : resolve()))
      })
    },
    close() {
      if (closed) return
      closed = true
      try {
        sock.close()
      } catch {
        // already closed or never bound
      }
    }
  }
}

const questionKey = (q: DnsQuestion): string => `${q.type}|${q.name.toLowerCase()}`

/**
 * Looks for eSCL scanners (or `options.services`) on the local network for `timeoutMs` and returns
 * them folded and de-duplicated (see foldScanners), sorted by model/name.
 * Interfaces that fail are skipped; with none working the result is empty.
 * Rejects only for invalid options, or with scan.cancelled on abort.
 */
export function discoverScanners(options: DiscoverOptions = {}): Promise<DiscoveredScanner[]> {
  const timeoutMs = options.timeoutMs ?? 2500
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return Promise.reject(new TypeError(`timeoutMs must be a positive number: ${timeoutMs}`))
  const signal = options.signal
  if (signal?.aborted) return Promise.reject(new ScanError('scan.cancelled', 'discovery'))
  const debug = options.debug ?? ((): void => {})
  const services = options.services ?? ESCL_SERVICES
  const createSocket = options.createSocket ?? createDgramSocket
  const resendAt = (options.resendAtMs ?? [0, 350, 1100]).filter((t) => t >= 0 && t < timeoutMs)
  if (resendAt.length === 0) resendAt.push(0)

  let targets: DiscoveryTarget[]
  try {
    targets = options.listTargets ? options.listTargets() : defaultDiscoveryTargets(options.ipv6 ?? true)
  } catch (err) {
    debug(`listing interfaces failed: ${String(err)}`)
    targets = []
  }

  return new Promise<DiscoveredScanner[]>((resolve, reject) => {
    const observations: MdnsObservation[] = []
    const opened: DiscoverySocket[] = []
    const timers = new Set<ReturnType<typeof setTimeout>>()
    /** Follow-up question key → times sent. */
    const asked = new Map<string, number>()
    let done = false
    const ptrQuery = serviceQuery(services, { unicastResponse: true })

    const later = (ms: number, fn: () => void): void => {
      const t = setTimeout(() => {
        timers.delete(t)
        if (!done) fn()
      }, ms)
      timers.add(t)
    }

    const cleanup = (): void => {
      done = true
      for (const t of timers) clearTimeout(t)
      timers.clear()
      signal?.removeEventListener('abort', onAbort)
      for (const s of opened) {
        try {
          s.close()
        } catch {
          // ignore
        }
      }
    }

    const onAbort = (): void => {
      if (done) return
      cleanup()
      reject(new ScanError('scan.cancelled', 'discovery'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    const send = (sock: DiscoverySocket, info: DiscoveryTarget, bytes: Uint8Array, what: string): void => {
      sock.send(bytes).then(
        () => debug(`sent ${what} on ${info.interfaceName} (${info.bindAddress})`),
        (err: unknown) => debug(`send ${what} on ${info.interfaceName} (${info.bindAddress}) failed: ${String(err)}`)
      )
    }

    const askFollowUps = (sock: DiscoverySocket, info: DiscoveryTarget): void => {
      const pending = followUpQuestions(observations, services).filter((q) => (asked.get(questionKey(q)) ?? 0) < 2)
      if (pending.length === 0) return
      for (let i = 0; i < pending.length; i += MAX_QUESTIONS_PER_PACKET) {
        const batch = pending.slice(i, i + MAX_QUESTIONS_PER_PACKET)
        for (const q of batch) asked.set(questionKey(q), (asked.get(questionKey(q)) ?? 0) + 1)
        let bytes: Uint8Array
        try {
          bytes = encodeDnsQuery(batch.map((q) => ({ ...q, unicastResponse: true })))
        } catch (err) {
          debug(`cannot encode follow-up: ${String(err)}`)
          continue
        }
        send(sock, info, bytes, `follow-up (${batch.length} question(s))`)
      }
      // One retry for whatever is still missing after a short wait.
      later(FOLLOW_UP_RETRY_MS, () => askFollowUps(sock, info))
    }

    const onMessage = (sock: DiscoverySocket, info: DiscoveryTarget) => (bytes: Uint8Array, from: string): void => {
      if (done || observations.length >= MAX_OBSERVATIONS) return
      let packet
      try {
        packet = decodeDnsPacket(bytes)
      } catch (err) {
        debug(`undecodable packet (${bytes.length} bytes) from ${from} on ${info.interfaceName}: ${String(err)}`)
        return
      }
      if (!packet.isResponse) return
      const records = packetRecords(packet)
      debug(`response from ${from} on ${info.interfaceName}: ${records.map((r) => r.type).join(',') || 'no usable records'}`)
      if (records.length === 0) return
      observations.push({ records, source: from })
      askFollowUps(sock, info)
    }

    later(timeoutMs, () => {
      cleanup()
      // foldScanners is pure and bounded; a throw here would be a bug.
      try {
        resolve(foldScanners(observations, services))
      } catch (err) {
        reject(err)
      }
    })

    for (const info of targets) {
      let sock: DiscoverySocket
      try {
        sock = createSocket(info)
      } catch (err) {
        debug(`socket for ${info.interfaceName} (${info.bindAddress}) not created: ${String(err)}`)
        continue
      }
      opened.push(sock)
      sock
        .start(onMessage(sock, info), (err) => debug(`socket error on ${info.interfaceName}: ${String(err)}`))
        .then(
          () => {
            if (done) return
            debug(`listening on ${info.interfaceName} (${info.bindAddress})`)
            for (const at of resendAt) later(at, () => send(sock, info, ptrQuery, 'PTR query'))
          },
          (err: unknown) => {
            debug(`interface ${info.interfaceName} (${info.bindAddress}) unusable: ${String(err)}`)
            if (done) return // cleanup already closed it
            opened.splice(opened.indexOf(sock), 1)
            try {
              sock.close()
            } catch {
              // ignore
            }
          }
        )
    }
  })
}
