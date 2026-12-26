import { useEffect, useMemo, useState } from 'react'
import { Bike, ChefHat, Home, Store } from 'lucide-react'
import type { Order } from '../types'

type Pt = { x: number; y: number }
const W = 640, H = 300, PAD = 56

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371, rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** Small deterministic PRNG so an order always gets the same streets and route. */
function seeded(seed: string) {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296 }
}

function pathLength(pts: Pt[]) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); return L }

function pointAt(pts: Pt[], frac: number): { p: Pt; angle: number } {
  const total = pathLength(pts); let target = total * Math.min(1, Math.max(0, frac))
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    const angle = Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x) * 180 / Math.PI
    if (target <= seg || i === pts.length - 1) {
      const t = seg ? Math.min(1, target / seg) : 1
      return { p: { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }, angle }
    }
    target -= seg
  }
  return { p: pts[pts.length - 1], angle: 0 }
}

/** Minutes left until delivery, ticking every second from the order's server timestamps.
 * Falls back to the server's remaining_minutes when there's no tracking data. */
export function useLiveMinutes(order: Order | undefined): number | undefined {
  const t = order?.tracking
  const [now, setNow] = useState(() => Date.now())
  const skew = useMemo(() => (t ? new Date(t.server_time).getTime() - Date.now() : 0), [t?.server_time]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id) }, [])
  if (!order) return undefined
  if (!t) return order.remaining_minutes
  return Math.max(0, Math.ceil(((new Date(t.delivered_at).getTime() - (now + skew)) / 60000) * (t.simulation_speed || 1)))
}

/** Live delivery map drawn in SVG from the restaurant's and the customer's real coordinates.
 * The rider's position is simulated from the order's server timestamps (no GPS, no map service). */
export function LiveMap({ order, height = H }: { order: Order; height?: number }) {
  const t = order.tracking!
  const [now, setNow] = useState(() => Date.now())
  const skew = useMemo(() => new Date(t.server_time).getTime() - Date.now(), [t.server_time])
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id) }, [])

  const { route, streets, parks, start, end, km } = useMemo(() => {
    const rnd = seeded(order.order_id)
    // Project lat/lng onto the canvas (equirectangular, fine at city scale), keeping aspect ratio.
    const lat0 = (t.restaurant.lat + t.home.lat) / 2, k = Math.cos(lat0 * Math.PI / 180)
    const raw = [t.restaurant, t.home].map(p => ({ x: p.lng * k, y: -p.lat }))
    const dx = Math.abs(raw[1].x - raw[0].x) || 1e-6, dy = Math.abs(raw[1].y - raw[0].y) || 1e-6
    const scale = Math.min((W - 2 * PAD) / dx, (H - 2 * PAD) / dy)
    const cx = (raw[0].x + raw[1].x) / 2, cy = (raw[0].y + raw[1].y) / 2
    const proj = (p: Pt) => ({ x: W / 2 + (p.x - cx) * scale, y: H / 2 + (p.y - cy) * scale })
    const s = proj(raw[0]), e = proj(raw[1])
    // A city-street style route: alternate horizontal/vertical legs with a few random turns.
    const pts: Pt[] = [s]; const legs = 4 + Math.floor(rnd() * 3); let cur = s
    for (let i = 1; i < legs; i++) {
      const f = i / legs, jitter = (rnd() - 0.5) * 40
      const next = i % 2 ? { x: s.x + (e.x - s.x) * Math.min(1, f + 0.15) + jitter, y: cur.y } : { x: cur.x, y: s.y + (e.y - s.y) * f + jitter }
      pts.push(next); cur = next
    }
    pts.push({ x: e.x, y: cur.y }, e)
    const grid: { x1: number; y1: number; x2: number; y2: number; major: boolean }[] = []
    for (let x = -40 + rnd() * 30; x < W + 40; x += 34 + rnd() * 26) grid.push({ x1: x, y1: -10, x2: x + (rnd() - 0.5) * 20, y2: H + 10, major: rnd() > 0.78 })
    for (let y = -40 + rnd() * 30; y < H + 40; y += 30 + rnd() * 24) grid.push({ x1: -10, y1: y, x2: W + 10, y2: y + (rnd() - 0.5) * 20, major: rnd() > 0.78 })
    const green = Array.from({ length: 3 }, () => ({ x: rnd() * W, y: rnd() * H, w: 40 + rnd() * 60, h: 26 + rnd() * 40 }))
    return { route: pts, streets: grid, parks: green, start: s, end: e, km: haversineKm(t.restaurant, t.home) * 1.2 }
  }, [order.order_id, t.restaurant, t.home])

  const serverNow = now + skew
  const pickup = new Date(t.picked_up_at).getTime(), drop = new Date(t.delivered_at).getTime(), kitchen = new Date(t.kitchen_start_at).getTime()
  const delivered = order.status === 'DELIVERED' || serverNow >= drop
  const frac = delivered ? 1 : serverNow <= pickup ? 0 : (serverNow - pickup) / (drop - pickup)
  const rider = pointAt(route, frac)
  const travelled = route.slice(0, 1).concat(route.filter((_, i) => i > 0 && pathLength(route.slice(0, i + 1)) <= frac * pathLength(route)), [rider.p])
  const leftKm = Math.max(0, km * (1 - frac))
  const minsLeft = Math.max(0, Math.ceil(((drop - serverNow) / 60000) * (t.simulation_speed || 1)))
  // Words follow the order's status (same as the stepper below the map); the clock only moves the rider.
  const STATUS_PHASE: Record<string, string> = { PLACED: 'Waiting for the restaurant to accept', ACCEPTED: 'Restaurant accepted your order', PREPARING: 'Preparing your food', OUT_FOR_DELIVERY: 'On the way' }
  const phase = delivered ? 'Delivered' : serverNow < kitchen ? 'Scheduled' : STATUS_PHASE[order.status] ?? (serverNow < pickup ? 'Preparing your food' : 'On the way')
  const kitchenLabel = serverNow < kitchen ? 'Scheduled' : order.status === 'PREPARING' ? 'Cooking now' : 'Order received'
  const pts = (arr: Pt[]) => arr.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')

  return (
    <div className="overflow-hidden rounded-2xl border border-black/5 bg-[#f4f1ea]">
      <svg viewBox={`0 0 ${W} ${H}`} style={{ height }} className="block w-full" role="img" aria-label={`Map: ${phase}, ${leftKm.toFixed(1)} km to go`} preserveAspectRatio="xMidYMid slice">
        {parks.map((p, i) => <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx={10} fill="#dcebd2" />)}
        {streets.map((s, i) => <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke="#fff" strokeWidth={s.major ? 9 : 5} strokeLinecap="round" />)}
        <polyline points={pts(route)} fill="none" stroke="#cbbfb0" strokeWidth={5} strokeDasharray="2 9" strokeLinecap="round" strokeLinejoin="round" />
        <polyline points={pts(travelled)} fill="none" stroke="#f2622e" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
        <g transform={`translate(${start.x},${start.y})`}>
          <circle r={18} fill="#1f1a17" /><g transform="translate(-9,-9)" color="#fff"><Store size={18} /></g>
        </g>
        <g transform={`translate(${end.x},${end.y})`}>
          {!delivered && <circle r={26} fill="#f2622e" opacity={0.15}><animate attributeName="r" values="18;30;18" dur="2.4s" repeatCount="indefinite" /></circle>}
          <circle r={18} fill="#f2622e" /><g transform="translate(-9,-9)" color="#fff"><Home size={18} /></g>
        </g>
        {!delivered && frac > 0 && (
          <g transform={`translate(${rider.p.x},${rider.p.y})`} style={{ transition: 'transform 1s linear' }}>
            <circle r={20} fill="#16a34a" opacity={0.18} />
            <circle r={15} fill="#16a34a" stroke="#fff" strokeWidth={3} />
            <g transform="translate(-8,-8)" color="#fff"><Bike size={16} /></g>
          </g>
        )}
        {!delivered && frac === 0 && (
          <g transform={`translate(${start.x + 26},${start.y - 26})`}>
            <rect x={-4} y={-14} width={112} height={24} rx={12} fill="#fff" />
            <g transform="translate(2,-10)" color="#f2622e"><ChefHat size={16} /></g>
            <text x={22} y={3} fontSize={11} fontWeight={700} fill="#1f1a17">{kitchenLabel}</text>
          </g>
        )}
      </svg>
      <div className="flex items-center justify-between gap-3 bg-white px-4 py-3 text-sm">
        <span className="flex items-center gap-2 font-bold">
          <span className={`h-2.5 w-2.5 rounded-full ${delivered ? 'bg-green-600' : 'animate-pulse bg-brand-500'}`} />{phase}
        </span>
        <span className="text-ink/60">{delivered ? `${km.toFixed(1)} km delivered` : `${leftKm.toFixed(1)} km away · ~${minsLeft} min`}</span>
      </div>
    </div>
  )
}
