import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Crown, Tag } from 'lucide-react'
import { api } from '../services/api'
import type { Offer } from '../types'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { OneBadge } from './OneBadge'

const TINTS = ['from-brand-500 to-rose-500', 'from-violet-500 to-indigo-500', 'from-emerald-500 to-teal-500', 'from-amber-500 to-orange-500', 'from-sky-500 to-blue-600']

/** Horizontally scrolling coupon cards. Tapping one copies the code. */
export function OffersStrip({ compact }: { compact?: boolean }) {
  const { user } = useAuth()
  const toast = useToast()
  const [offers, setOffers] = useState<Offer[]>([])
  useEffect(() => { api<{ offers: Offer[] }>('/api/offers').then(r => setOffers(r.offers)).catch(() => {}) }, [user?.is_member])
  const visible = offers.filter(o => !o.members_only || user?.is_member)

  function copy(code: string) {
    navigator.clipboard?.writeText(code).catch(() => {})
    toast(`${code} copied. Apply it in your cart.`)
  }

  if (!offers.length) return null
  return (
    <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
      {!user?.is_member && !compact && (
        <Link to="/one" className="relative flex w-72 shrink-0 flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-zinc-900 to-amber-900 p-4 text-white">
          <span className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-amber-400/25 blur-xl" />
          <OneBadge className="w-fit" />
          <span className="mt-2 text-lg font-extrabold leading-tight">Free delivery on every order</span>
          <span className="mt-1 flex items-center gap-1 text-sm font-semibold text-amber-300">Join Twiggy One<ChevronRight size={14} /></span>
        </Link>
      )}
      {visible.map((o, i) => (
        <button key={o.code} onClick={() => copy(o.code)}
          className={compact
            ? 'flex shrink-0 items-center gap-2.5 rounded-xl border border-black/10 bg-white px-3.5 py-2.5 text-left hover:border-brand-300'
            : `relative flex w-64 shrink-0 flex-col overflow-hidden rounded-2xl bg-gradient-to-br p-4 text-left text-white ${TINTS[i % TINTS.length]}`}>
          {compact ? (
            <>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 text-brand-600">{o.members_only ? <Crown size={15} /> : <Tag size={15} />}</span>
              <span><span className="block text-sm font-extrabold">{o.title}</span><span className="text-xs text-ink/50">USE {o.code} · {o.description.replace(/^On /, '')}</span></span>
            </>
          ) : (
            <>
              <span className="text-xs font-bold uppercase tracking-wide text-white/80">{o.members_only ? 'Members only' : o.first_order_only ? 'New user' : 'Offer'}</span>
              <span className="mt-1 text-xl font-extrabold leading-tight">{o.title}</span>
              <span className="text-sm text-white/80">{o.description}</span>
              <span className="mt-3 w-fit rounded-lg border border-dashed border-white/60 px-2 py-0.5 font-mono text-xs font-bold">{o.code}</span>
            </>
          )}
        </button>
      ))}
    </div>
  )
}
