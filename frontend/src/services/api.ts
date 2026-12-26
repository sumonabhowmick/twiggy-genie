// Thin fetch wrapper. The JWT is sent as a bearer token; the backend derives identity from it.
export const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:8000'

const TOKEN_KEY = 'twiggy_token'
export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

/** Server messages are written for AI assistants and API clients ("call preview_order again").
 * Customers see plain wording instead; the server's own text is kept on `serverMessage`. */
const FRIENDLY: Record<string, string> = {
  CART_RESTAURANT_CONFLICT: 'Your cart has items from another restaurant.',
  CONFIRMATION_REQUIRED: 'Please review your order before placing it.',
  CONFIRMATION_INVALID: 'This order summary is no longer valid. Please review your order again.',
  CONFIRMATION_EXPIRED: 'Your order summary expired. Please review your order again.',
  CONFIRMATION_ALREADY_USED: 'This order has already been placed.',
  CART_CHANGED: 'Your cart changed, so please review your order again.',
  PROFILE_CHANGED: 'Your details changed, so please review your order again.',
  HIGH_VALUE_CONFIRMATION_REQUIRED: 'This is a large order. Please confirm the amount to continue.',
  BUDGET_CONFIRMATION_REQUIRED: 'This is above your usual budget. Please confirm to continue.',
  ALLERGEN_CONFLICT: "That dish contains something you're allergic to, so it wasn't added.",
  DIET_VIOLATION: "That dish doesn't match your food preference, so it wasn't added.",
  RATE_LIMITED: 'Too many attempts. Please wait a moment and try again.',
  INTERNAL_ERROR: 'Something went wrong on our side. Please try again.',
  LLM_UNAVAILABLE: 'Genie is taking a break right now. You can still browse and order from the menu.',
  BROWSING_ONLY: 'Showing you options first. Nothing was added.',
}
export function friendlyMessage(code: string | undefined, message: string): string {
  // Some messages arrive as "Rejected: CODE: details".
  const m = message.match(/^(?:Rejected:\s*)?([A-Z_]{4,}):\s*(.*)$/)
  const c = code || m?.[1]
  return (c && FRIENDLY[c]) || (m ? m[2] : message)
}

export class ApiError extends Error {
  code: string; status: number; details: unknown; serverMessage: string
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(friendlyMessage(code, message)); this.status = status; this.code = code; this.details = details; this.serverMessage = message
  }
}

export async function api<T>(path: string, options: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(options.headers)
  const token = tokenStore.get()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (options.json !== undefined) headers.set('Content-Type', 'application/json')
  const res = await fetch(`${API_BASE}${path}`, {
    ...options, headers, body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = data?.error ?? {}
    if (res.status === 401 && token) window.dispatchEvent(new Event('twiggy:unauthorized'))
    throw new ApiError(res.status, err.code ?? 'ERROR', err.message ?? `Request failed (${res.status})`, err.details)
  }
  return data as T
}

/**
 * Short-lived in-memory cache for catalog reads (restaurant search, menus). Keyed by URL + token.
 * Safe because results depend only on the user's profile, and the cache is cleared whenever the
 * profile, location or session changes (see AuthContext). Never used for carts, orders or chat.
 */
const CATALOG_TTL_MS = 2 * 60 * 1000
const catalogCache = new Map<string, { at: number; data: Promise<unknown> }>()
export function cachedApi<T>(path: string): Promise<T> {
  const key = `${tokenStore.get() ?? ''}|${path}`
  const hit = catalogCache.get(key)
  if (hit && Date.now() - hit.at < CATALOG_TTL_MS) return hit.data as Promise<T>
  const data = api<T>(path).catch(e => { catalogCache.delete(key); throw e })
  catalogCache.set(key, { at: Date.now(), data })
  return data
}
export const clearCatalogCache = () => catalogCache.clear()

/** Parse a text/event-stream response body (works for POST, unlike EventSource). */
export async function* readSSE(res: Response): AsyncGenerator<{ event: string; data: any }> {
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let idx: number
    while ((idx = buffer.indexOf('\n\n')) >= 0) {
      const raw = buffer.slice(0, idx); buffer = buffer.slice(idx + 2)
      let event = 'message'; let data = ''
      for (const line of raw.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) data += line.slice(5).trim()
      }
      try { yield { event, data: data ? JSON.parse(data) : {} } } catch { /* ignore malformed */ }
    }
  }
}

export async function streamRequest(path: string, body?: unknown, signal?: AbortSignal) {
  const headers: Record<string, string> = { Accept: 'text/event-stream' }
  const token = tokenStore.get()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(`${API_BASE}${path}`, {
    method: body !== undefined ? 'POST' : 'GET', headers, signal,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new ApiError(res.status, data?.error?.code ?? 'ERROR', data?.error?.message ?? 'Request failed')
  }
  return readSSE(res)
}
