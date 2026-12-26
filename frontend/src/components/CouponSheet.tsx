import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Loader2, Tag, X } from 'lucide-react'
import { api } from '../services/api'
import { useCart } from '../context/CartContext'
import type { Offer } from '../types'
import { OneBadge } from './OneBadge'

/** "Apply coupon" sheet: all offers with live eligibility for the current cart, plus a code box. */
export function CouponSheet({ onClose }: { onClose: () => void }) {
  const { cart, applyCoupon, busy } = useCart()
  const [offers, setOffers] = useState<Offer[] | null>(null)
  const [code, setCode] = useState('')
  useEffect(() => { api<{ offers: Offer[] }>('/api/offers').then(r => setOffers(r.offers)).catch(() => setOffers([])) }, [cart?.subtotal, cart?.is_member])

  async function apply(c: string) { if (await applyCoupon(c)) onClose() }

  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="Apply coupon">
      <div className="card flex max-h-[85vh] w-full max-w-md animate-slide-up flex-col rounded-b-none sm:rounded-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-black/5 px-5 py-4">
          <h2 className="text-lg font-extrabold">Apply coupon</h2>
          <button className="btn-ghost px-2" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <form className="flex gap-2 border-b border-black/5 p-4" onSubmit={e => { e.preventDefault(); if (code.trim()) apply(code.trim()) }}>
          <input className="input uppercase" placeholder="Enter coupon code" value={code} onChange={e => setCode(e.target.value)} aria-label="Coupon code" />
          <button className="btn-primary" disabled={!code.trim() || busy}>Apply</button>
        </form>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {offers === null ? <div className="flex justify-center py-8"><Loader2 className="animate-spin text-brand-500" /></div> : offers.map(o => {
            const applied = cart?.coupon?.code === o.code
            return (
              <div key={o.code} className={`rounded-xl border p-4 ${o.eligible ? 'border-black/10 bg-white' : 'border-dashed border-black/10 bg-black/[0.02]'}`}>
                <div className="flex items-start gap-3">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${o.eligible ? 'bg-brand-50 text-brand-600' : 'bg-black/5 text-ink/30'}`}><Tag size={18} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-extrabold">{o.title}{o.members_only && <OneBadge />}</p>
                    <p className="text-xs text-ink/50">{o.description}</p>
                    <p className="mt-1.5 inline-block rounded border border-dashed border-brand-300 px-2 py-0.5 font-mono text-xs font-bold text-brand-700">{o.code}</p>
                    {o.eligible
                      ? o.estimated_savings > 0 && <p className="mt-1.5 text-xs font-semibold text-green-700">Save ₹{o.estimated_savings} on this order</p>
                      : <p className="mt-1.5 text-xs text-ink/50">{o.reason}{o.members_only && <> <Link to="/one" className="font-semibold text-brand-600" onClick={onClose}>Join One</Link></>}</p>}
                  </div>
                  {applied
                    ? <span className="flex items-center gap-1 text-sm font-bold text-green-700"><Check size={16} />Applied</span>
                    : <button className="text-sm font-extrabold text-brand-600 disabled:text-ink/25" disabled={!o.eligible || busy} onClick={() => apply(o.code)}>APPLY</button>}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
