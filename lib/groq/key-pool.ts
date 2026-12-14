/**
 * HealthPulse Server-Side Groq API Key Pool (Round-Robin + Auto-Failover)
 * VitaSync Consultancy (Group 18) | Lab 2 DevSecOps Secret Policy Compliant
 *
 * - Discovers numbered keys GROQ_API1, GROQ_API2, GROQ_API3, ... (sorted numerically)
 *   plus backwards-compatible GROQ_API_KEY if unique.
 * - Rotates evenly across healthy keys via a globalThis singleton pointer.
 * - Automatically places rate-limited (429), invalid (401/403), or transient-error
 *   slots into cooldown and immediately fails over to the next healthy key.
 * - NEVER exposes raw API keys or secret prefixes outside server runtime memory.
 */

import fs from "node:fs"
import path from "node:path"

export interface GroqKeyEntry {
  slot: string
  apiKey: string
}

export interface GroqKeySlotStatus {
  slot: string
  status: "READY" | "COOLDOWN"
  cooldownRemainingSec: number
}

export interface GroqPoolHealthSnapshot {
  poolSize: number
  readyCount: number
  activeSlots: GroqKeySlotStatus[]
  defaultModel: string
}

export type GroqFailureCategory =
  | "RATE_LIMIT"
  | "AUTH_INVALID"
  | "UPSTREAM_TRANSIENT"

export interface GroqFailureClassification {
  category: GroqFailureCategory
  status?: number
  cooldownMs: number
}

interface GroqPoolInternalState {
  nextIndex: number
  cooldownUntilBySlot: Map<string, number>
}

declare global {
  var __healthpulseGroqKeyPoolState: GroqPoolInternalState | undefined
}

const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 60_000
const MIN_RATE_LIMIT_COOLDOWN_MS = 5_000
const MAX_RATE_LIMIT_COOLDOWN_MS = 300_000
const AUTH_INVALID_COOLDOWN_MS = 300_000
const TRANSIENT_ERROR_COOLDOWN_MS = 15_000

const PLACEHOLDER_KEY_PATTERN =
  /your[_-]?groq|placeholder|example|replace[_-]?me|changeme|dummy|sample|xxxx/i

function getPoolState(): GroqPoolInternalState {
  if (!globalThis.__healthpulseGroqKeyPoolState) {
    globalThis.__healthpulseGroqKeyPoolState = {
      nextIndex: 0,
      cooldownUntilBySlot: new Map<string, number>(),
    }
  }
  return globalThis.__healthpulseGroqKeyPoolState
}

/** Reset singleton rotation & cooldown state (primarily for deterministic testing). */
export function resetGroqKeyPoolState(): void {
  globalThis.__healthpulseGroqKeyPoolState = {
    nextIndex: 0,
    cooldownUntilBySlot: new Map<string, number>(),
  }
}

/** Validate that a string looks like a real Groq key and not an example placeholder. */
export function isUsableGroqKey(rawValue: string | undefined): boolean {
  if (!rawValue) return false
  const trimmed = rawValue.trim()
  if (trimmed.length < 20) return false
  if (!trimmed.startsWith("gsk_")) return false
  if (PLACEHOLDER_KEY_PATTERN.test(trimmed)) return false
  return true
}

let parentEnvChecked = false

function hydrateParentGroqEnvIfMissing(
  env: Record<string, string | undefined>
): void {
  if (process.env.VERCEL || parentEnvChecked || env !== process.env) return
  parentEnvChecked = true
  const hasAny = Object.keys(env).some(
    (k) => k === "GROQ_API_KEY" || /^GROQ_API\d+$/.test(k)
  )
  if (hasAny) return

  try {
    const parentEnvPath = path.resolve(process.cwd(), "..", ".env.local")
    if (!fs.existsSync(parentEnvPath)) return
    const raw = fs.readFileSync(parentEnvPath, "utf8")
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith("#")) continue
      const eq = trimmed.indexOf("=")
      if (eq <= 0) continue
      const k = trimmed.slice(0, eq).trim()
      if (k !== "GROQ_API_KEY" && k !== "GROQ_MODEL" && !/^GROQ_API\d+$/.test(k)) {
        continue
      }
      if (!env[k]) {
        const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "")
        env[k] = v
      }
    }
  } catch {
    // Gracefully stay in offline fallback mode if unreadable
  }
}

/**
 * Scan environment variables for GROQ_API1, GROQ_API2, ... sorted numerically,
 * followed by legacy GROQ_API_KEY (deduplicated by value).
 */
export function discoverGroqKeys(
  env: Record<string, string | undefined> = process.env
): GroqKeyEntry[] {
  hydrateParentGroqEnvIfMissing(env)
  const numbered: Array<{ order: number; slot: string; apiKey: string }> = []

  for (const [key, value] of Object.entries(env)) {
    const match = /^GROQ_API(\d+)$/.exec(key)
    if (!match) continue
    if (!isUsableGroqKey(value)) continue
    numbered.push({
      order: Number.parseInt(match[1], 10),
      slot: key,
      apiKey: value!.trim(),
    })
  }

  numbered.sort((a, b) => a.order - b.order)

  const seenKeys = new Set<string>()
  const entries: GroqKeyEntry[] = []

  for (const item of numbered) {
    if (seenKeys.has(item.apiKey)) continue
    seenKeys.add(item.apiKey)
    entries.push({ slot: item.slot, apiKey: item.apiKey })
  }

  const legacyKey = env.GROQ_API_KEY
  if (isUsableGroqKey(legacyKey)) {
    const trimmedLegacy = legacyKey!.trim()
    if (!seenKeys.has(trimmedLegacy)) {
      seenKeys.add(trimmedLegacy)
      entries.push({ slot: "GROQ_API_KEY", apiKey: trimmedLegacy })
    }
  }

  return entries
}

function purgeExpiredCooldowns(state: GroqPoolInternalState, nowMs: number): void {
  for (const [slot, until] of state.cooldownUntilBySlot.entries()) {
    if (until <= nowMs) {
      state.cooldownUntilBySlot.delete(slot)
    }
  }
}

/** Mark a key slot temporarily unavailable after an upstream failure. */
export function markSlotCooldown(
  slot: string,
  cooldownMs: number,
  nowMs: number = Date.now()
): void {
  const state = getPoolState()
  state.cooldownUntilBySlot.set(slot, nowMs + Math.max(1_000, cooldownMs))
}

/** Inspect upstream Groq error object and return cooldown policy. */
export function classifyGroqFailure(error: unknown): GroqFailureClassification {
  const errObj = error as {
    status?: number
    statusCode?: number
    headers?: Headers | Record<string, string | undefined>
  } | null

  const status =
    typeof errObj?.status === "number"
      ? errObj.status
      : typeof errObj?.statusCode === "number"
        ? errObj.statusCode
        : undefined

  if (status === 429) {
    let retryAfterRaw: string | null | undefined
    if (errObj?.headers) {
      if (typeof (errObj.headers as Headers).get === "function") {
        retryAfterRaw = (errObj.headers as Headers).get("retry-after")
      } else {
        const record = errObj.headers as Record<string, string | undefined>
        retryAfterRaw = record["retry-after"] ?? record["Retry-After"]
      }
    }

    const parsedSeconds = retryAfterRaw ? Number.parseFloat(retryAfterRaw) : Number.NaN
    const cooldownMs = Number.isFinite(parsedSeconds) && parsedSeconds > 0
      ? Math.min(
          MAX_RATE_LIMIT_COOLDOWN_MS,
          Math.max(MIN_RATE_LIMIT_COOLDOWN_MS, Math.round(parsedSeconds * 1000))
        )
      : DEFAULT_RATE_LIMIT_COOLDOWN_MS

    return {
      category: "RATE_LIMIT",
      status: 429,
      cooldownMs,
    }
  }

  if (status === 401 || status === 403) {
    return {
      category: "AUTH_INVALID",
      status,
      cooldownMs: AUTH_INVALID_COOLDOWN_MS,
    }
  }

  return {
    category: "UPSTREAM_TRANSIENT",
    status,
    cooldownMs: TRANSIENT_ERROR_COOLDOWN_MS,
  }
}

/**
 * Return healthy candidates ordered by the Round-Robin ring starting at nextIndex,
 * and advance the ring pointer fairly for subsequent requests.
 */
export function getRoundRobinCandidates(
  env: Record<string, string | undefined> = process.env,
  nowMs: number = Date.now()
): { candidates: GroqKeyEntry[]; poolSize: number } {
  const entries = discoverGroqKeys(env)
  const poolSize = entries.length
  if (poolSize === 0) {
    return { candidates: [], poolSize: 0 }
  }

  const state = getPoolState()
  purgeExpiredCooldowns(state, nowMs)

  const startIndex = ((state.nextIndex % poolSize) + poolSize) % poolSize
  const healthy: Array<{ entry: GroqKeyEntry; origIndex: number }> = []

  for (let offset = 0; offset < poolSize; offset += 1) {
    const idx = (startIndex + offset) % poolSize
    const entry = entries[idx]
    const cooldownUntil = state.cooldownUntilBySlot.get(entry.slot) ?? 0
    if (cooldownUntil <= nowMs) {
      healthy.push({ entry, origIndex: idx })
    }
  }

  if (healthy.length > 0) {
    state.nextIndex = (healthy[0].origIndex + 1) % poolSize
  } else {
    state.nextIndex = (startIndex + 1) % poolSize
  }

  return {
    candidates: healthy.map((h) => h.entry),
    poolSize,
  }
}

/** Safe read-only status snapshot for health endpoints and UI (zero secrets). */
export function getGroqPoolHealthSnapshot(
  defaultModel: string,
  env: Record<string, string | undefined> = process.env,
  nowMs: number = Date.now()
): GroqPoolHealthSnapshot {
  const entries = discoverGroqKeys(env)
  const state = getPoolState()
  purgeExpiredCooldowns(state, nowMs)

  const activeSlots: GroqKeySlotStatus[] = entries.map((entry) => {
    const until = state.cooldownUntilBySlot.get(entry.slot) ?? 0
    const remainingMs = Math.max(0, until - nowMs)
    return {
      slot: entry.slot,
      status: remainingMs > 0 ? "COOLDOWN" : "READY",
      cooldownRemainingSec: remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0,
    }
  })

  return {
    poolSize: entries.length,
    readyCount: activeSlots.filter((s) => s.status === "READY").length,
    activeSlots,
    defaultModel,
  }
}

export type GroqPoolExecutionOutcome<T> =
  | {
      succeeded: true
      result: T
      keySlotUsed: string
      poolSize: number
      failoverAttempts: number
    }
  | {
      succeeded: false
      poolSize: number
      failoverAttempts: number
    }

/**
 * Execute a Groq inference attempt using optional Session BYOK first,
 * then the server-side Round-Robin pool with bounded automatic failover.
 */
export async function executeWithGroqKeyPool<T>(params: {
  sessionApiKey?: string
  runAttempt: (apiKey: string, slot: string) => Promise<T>
  env?: Record<string, string | undefined>
  nowMs?: number
}): Promise<GroqPoolExecutionOutcome<T>> {
  const nowMs = params.nowMs ?? Date.now()
  const { candidates, poolSize } = getRoundRobinCandidates(params.env, nowMs)

  let failoverAttempts = 0

  // Optional session-only BYOK demo override (never written to server cooldown map)
  if (isUsableGroqKey(params.sessionApiKey)) {
    try {
      const result = await params.runAttempt(
        params.sessionApiKey!.trim(),
        "SESSION_BYOK"
      )
      return {
        succeeded: true,
        result,
        keySlotUsed: "SESSION_BYOK",
        poolSize,
        failoverAttempts: 0,
      }
    } catch {
      failoverAttempts += 1
    }
  }

  // Server-side Round-Robin pool with bounded failover across healthy slots
  for (const candidate of candidates) {
    try {
      const result = await params.runAttempt(candidate.apiKey, candidate.slot)
      return {
        succeeded: true,
        result,
        keySlotUsed: candidate.slot,
        poolSize,
        failoverAttempts,
      }
    } catch (error) {
      const failure = classifyGroqFailure(error)
      markSlotCooldown(candidate.slot, failure.cooldownMs, nowMs)
      failoverAttempts += 1
    }
  }

  return {
    succeeded: false,
    poolSize,
    failoverAttempts,
  }
}
