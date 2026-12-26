import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, Layers, Loader2, MapPin, MapPinOff, Trash2, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { api, ApiError } from '../services/api'
import { useCart, type CartWithFlag } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import type { Preview } from '../types'
import { Photo } from './Photo'
import { BillLines } from './BillLines'
import { coverPhoto, etaText } from '../lib/food'
import { askNotificationPermission } from '../lib/notify'

/** Cart page when the user has carts from several restaurants: one card per restaurant, opened one at a time,
 * plus a single checkout for all of them (each restaurant is still its own order with its own confirmation). */
export function CartsOverview() {
  const { carts, removeCart, maxCarts } = useCart()
  const { user } = useAuth()
  const navigate = useNavigate()
  const filled = [...carts.filter(c => c.items.length)].sort((a, b) => (a.added_at ?? '').localeCompare(b.added_at ?? ''))
  // Restaurants deliver only in their own city: carts from another city are shown but can't be ordered.
  const delivers = (c: CartWithFlag) => !c.restaurant?.city || c.restaurant.city === user?.city
  const ready = filled.filter(delivers)
  const itemsTotal = ready.reduce((s, c) => s + c.subtotal, 0)
  const grand = ready.reduce((s, c) => s + c.total_amount, 0)
  return (
    <div className="mx-auto grid max-w-5xl gap-5 px-4 pb-32 pt-6 lg:grid-cols-[1fr_340px]">
      <div>
        <h1 className="text-2xl font-extrabold">Your carts</h1>
        <p className="mt-1 text-sm text-ink/55">{filled.length} restaurants · up to {maxCarts} carts. Open one to check it out alone, or place all orders together.</p>
        <ul className="mt-4 space-y-3">
          {filled.map(c => (
            <li key={c.cart_id} className={`card group cursor-pointer p-4 transition hover:-translate-y-0.5 hover:shadow-lg ${delivers(c) ? '' : 'border-red-200 bg-red-50/30'}`} onClick={() => navigate(`/cart/${c.restaurant!.restaurant_id}`)}>
              {!delivers(c) && <p className="mb-3 flex items-center gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"><MapPinOff size={14} />Not deliverable to {user?.city}. {c.restaurant?.name} only delivers in {c.restaurant?.city}.</p>}
              <div className="flex items-center gap-4">
                <Photo src={coverPhoto(c.items)} alt="" className="h-16 w-16 shrink-0 rounded-xl" fallback={<span className="h-16 w-16 rounded-xl bg-black/5" />} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-extrabold">{c.restaurant?.name}</p>
                  <p className="text-sm text-ink/50">{c.restaurant?.cuisine}{etaText(c.restaurant, c.eta_minutes, user?.city) ? ` · ${etaText(c.restaurant, c.eta_minutes, user?.city)}` : ''}</p>
                  <p className="mt-1 line-clamp-1 text-sm text-ink/70">{c.items.map(i => `${i.quantity} × ${i.name}`).join(', ')}</p>
                </div>
                <div className={`shrink-0 text-right ${delivers(c) ? '' : 'opacity-50'}`}>
                  <p className="text-lg font-extrabold">₹{c.total_amount}</p>
                  <p className="text-xs text-ink/45">{c.item_count} item{c.item_count > 1 ? 's' : ''}</p>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-2 border-t border-black/5 pt-3">
                {delivers(c)
                  ? <button className="btn-primary flex-1 py-2" onClick={e => { e.stopPropagation(); navigate(`/cart/${c.restaurant!.restaurant_id}`) }}>View cart & checkout<ChevronRight size={16} /></button>
                  : <button className="btn-outline flex-1 py-2" onClick={e => { e.stopPropagation(); navigate('/profile#addresses') }}><MapPin size={15} />Deliver to a {c.restaurant?.city} address</button>}
                <button aria-label={`Remove cart from ${c.restaurant?.name}`} className="btn-ghost px-3 py-2 text-ink/40 hover:text-red-600"
                  onClick={e => { e.stopPropagation(); if (confirm(`Remove your ${c.restaurant?.name} cart?`)) removeCart(c.cart_id) }}><Trash2 size={16} /></button>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <aside className="h-fit space-y-4 lg:sticky lg:top-20">
        <div className="card p-5 text-sm">
          <h2 className="flex items-center gap-2 font-extrabold"><Layers size={17} className="text-brand-500" />All carts</h2>
          <ul className="mt-3 space-y-2">
            {filled.map(c => <li key={c.cart_id} className={`flex justify-between ${delivers(c) ? '' : 'text-ink/35 line-through'}`}><span className="truncate pr-3 text-ink/70">{c.restaurant?.name}</span><span>₹{c.total_amount}</span></li>)}
          </ul>
          <p className="mt-3 flex justify-between border-t border-dashed border-black/10 pt-3 text-ink/60"><span>Items total</span><span>₹{itemsTotal}</span></p>
          <p className="mt-1 flex justify-between text-base font-extrabold"><span>To pay</span><span>₹{grand}</span></p>
          {ready.length < filled.length && <p className="mt-2 text-xs text-red-600">{filled.length - ready.length} cart{filled.length - ready.length > 1 ? 's' : ''} can't be delivered to {user?.city} and {filled.length - ready.length > 1 ? "aren't" : "isn't"} included.</p>}
          <div className="mt-4">
            {ready.length >= 2 ? <CheckoutAllButton primary />
              : ready.length === 1 ? <button className="btn-primary w-full py-3 text-base" onClick={() => navigate(`/cart/${ready[0].restaurant!.restaurant_id}`)}>Checkout {ready[0].restaurant?.name} · ₹{ready[0].total_amount}</button>
              : <button className="btn-outline w-full py-3" onClick={() => navigate('/profile#addresses')}><MapPin size={15} />Change delivery address</button>}
          </div>
          <p className="mt-2 text-center text-xs text-ink/40">Each restaurant delivers separately. You'll confirm every order before it's placed.</p>
        </div>
      </aside>
    </div>
  )
}

/** One review for every cart: each restaurant gets its own order summary, confirmed together. */
export function CheckoutAllButton({ primary = false }: { primary?: boolean }) {
  const { carts, refresh } = useCart()
  // Talk to the API directly while looping, so the page doesn't re-render (and lose this sheet) between carts.
  const activate = (rid: string) => api('/api/carts/activate', { method: 'POST', json: { restaurant_id: rid } })
  const { user } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const filled = carts.filter(c => c.items.length && (!c.restaurant?.city || c.restaurant.city === user?.city))  // deliverable only
  const [previews, setPreviews] = useState<{ cart: CartWithFlag; preview: Preview }[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [highAck, setHighAck] = useState(false)
  const [budgetAck, setBudgetAck] = useState(false)
  if (filled.length < 2) return null
  const grand = filled.reduce((s, c) => s + c.total_amount, 0)

  async function review() {
    if (!user?.address || !user.phone) {
      toast('Add a delivery address and contact number first', 'error')
      navigate(`/cart/${filled[0].restaurant!.restaurant_id}`); return
    }
    setLoading(true)
    const out: { cart: CartWithFlag; preview: Preview }[] = []
    try {
      for (const c of filled) {
        await activate(c.restaurant!.restaurant_id)
        out.push({ cart: c, preview: await api<Preview>('/api/orders/preview', { method: 'POST' }) })
      }
      setPreviews(out)
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Could not prepare your orders', 'error'); await refresh() }
    setLoading(false)
  }
  async function placeAll() {
    setPlacing(true)
    let placed = 0
    try {
      for (const { cart, preview } of previews!) {
        await activate(cart.restaurant!.restaurant_id)
        await api('/api/orders/place', { method: 'POST', json: { confirmation_id: preview.confirmation_id, high_value_acknowledged: highAck, budget_acknowledged: budgetAck } })
        placed++
      }
      toast(`${placed} orders placed!`); askNotificationPermission(); setPreviews(null); await refresh(); navigate('/orders')
    } catch (e) {
      toast(`${placed ? `${placed} placed. ` : ''}${e instanceof ApiError ? e.message : 'Could not place all orders'}`, 'error')
      setPreviews(null); await refresh()
    }
    setPlacing(false)
  }
  const needHigh = previews?.some(p => p.preview.requires_high_value_confirmation)
  const needBudget = previews?.some(p => p.preview.exceeds_default_budget)
  const total = previews?.reduce((s, p) => s + p.preview.total_amount, 0) ?? 0

  return (
    <>
      <button className={`${primary ? 'btn-primary text-base' : 'btn-outline'} w-full py-3`} disabled={loading} onClick={review}>
        {loading ? <Loader2 size={16} className="animate-spin" /> : <><Layers size={16} />Place all {filled.length} orders · ₹{grand}</>}
      </button>
      {previews && (
        <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={() => { setPreviews(null); refresh() }} role="dialog" aria-modal="true" aria-label="Confirm all orders">
          <div className="card max-h-[90vh] w-full max-w-md animate-slide-up overflow-y-auto rounded-b-none sm:rounded-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-black/5 px-5 py-4">
              <div><h2 className="text-lg font-extrabold">Confirm {previews.length} orders</h2><p className="text-xs text-ink/50">Each restaurant delivers separately</p></div>
              <button className="btn-ghost px-2" onClick={() => { setPreviews(null); refresh() }} aria-label="Close"><X size={18} /></button>
            </div>
            <div className="space-y-4 p-5 text-sm">
              {previews.map(({ preview }) => (
                <div key={preview.confirmation_id} className="rounded-xl border border-black/10 p-4">
                  <p className="font-extrabold">{preview.restaurant?.name}</p>
                  <ul className="mt-1 text-ink/70">{preview.items.map(i => <li key={i.dish_id}>{i.quantity} × {i.name}</li>)}</ul>
                  <div className="mt-2 border-t border-dashed border-black/10 pt-2"><BillLines bill={preview} compact totalLabel="Order total" /></div>
                </div>
              ))}
              <p className="flex justify-between text-lg font-extrabold"><span>Grand total</span><span>₹{total}</span></p>
              {needHigh && <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900"><input type="checkbox" className="mt-0.5 accent-brand-500" checked={highAck} onChange={e => setHighAck(e.target.checked)} /><span>One of these is a large order. I confirm the amounts.</span></label>}
              {needBudget && <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900"><input type="checkbox" className="mt-0.5 accent-brand-500" checked={budgetAck} onChange={e => setBudgetAck(e.target.checked)} /><span>Some orders are above my usual budget. I'm okay with that.</span></label>}
            </div>
            <div className="sticky bottom-0 border-t border-black/5 bg-white p-4">
              <button className="btn-primary w-full py-3 text-base" disabled={placing || (needHigh && !highAck) || (needBudget && !budgetAck)} onClick={placeAll}>
                {placing ? <Loader2 size={18} className="animate-spin" /> : `Place ${previews.length} orders · ₹${total}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
