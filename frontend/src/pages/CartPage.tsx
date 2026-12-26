import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, ChefHat, ChevronRight, Clock, Crown, Loader2, MapPin, Minus, Phone, Plus, ShieldCheck, ShoppingBag, Sparkles, Tag, Wallet, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { api, ApiError } from '../services/api'
import type { Order, Preview, Profile } from '../types'
import { VegMark } from '../components/Badges'
import { coverPhoto, cuisineStyle, DIET_LABEL, etaText, dishPhoto, formatAddress, formatPhone, initials, orderRestrictions, pretty } from '../lib/food'
import { AddressBook } from '../components/AddressBook'
import { dishInfo } from '../lib/dishInfo'
import { Photo } from '../components/Photo'
import { BillLines } from '../components/BillLines'
import { CouponSheet } from '../components/CouponSheet'
import { GroupOrderCard, SchedulePicker, TipPicker } from '../components/CheckoutExtras'
import { CartsOverview } from '../components/MultiCart'
import { CookingNote } from '../components/CookingNote'
import { askNotificationPermission } from '../lib/notify'

function useCountdown(expiresAt?: string) {
  const [left, setLeft] = useState(0)
  useEffect(() => {
    if (!expiresAt) return
    const tick = () => setLeft(Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000)))
    tick(); const t = setInterval(tick, 1000); return () => clearInterval(t)
  }, [expiresAt])
  return left
}

/** Review sheet. The server issues the confirmation id; the order is placed only with it, plus explicit
 * acknowledgements when the total is above ₹2,000 or above the user's usual budget. */
function ReviewSheet({ preview, onClose, onPlaced }: { preview: Preview; onClose: () => void; onPlaced: (o: Order) => void }) {
  const toast = useToast()
  const [highAck, setHighAck] = useState(false)
  const [budgetAck, setBudgetAck] = useState(false)
  const [busy, setBusy] = useState(false)
  const left = useCountdown(preview.expires_at)
  const ready = (!preview.requires_high_value_confirmation || highAck) && (!preview.exceeds_default_budget || budgetAck) && left > 0

  async function place() {
    setBusy(true)
    try {
      onPlaced(await api<Order>('/api/orders/place', { method: 'POST', json: { confirmation_id: preview.confirmation_id, high_value_acknowledged: highAck, budget_acknowledged: budgetAck } }))
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Could not place the order', 'error'); onClose() }
    setBusy(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="Confirm your order">
      <div className="card max-h-[90vh] w-full max-w-md animate-slide-up overflow-y-auto rounded-b-none sm:rounded-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-black/5 px-5 py-4">
          <div><h2 className="text-lg font-extrabold">Confirm your order</h2><p className="text-xs text-ink/50">{preview.restaurant?.name}</p></div>
          <button className="btn-ghost px-2" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="space-y-3 p-5 text-sm">
          <ul className="space-y-1.5">
            {preview.items.map(i => <li key={i.dish_id} className="flex justify-between gap-3"><span className="flex items-center gap-2"><VegMark type={i.veg_type} />{i.quantity} × {i.name}</span><span className="font-medium">₹{i.line_total}</span></li>)}
          </ul>
          <div className="border-t border-dashed border-black/10 pt-3"><BillLines bill={preview} /></div>
          <div className="rounded-xl bg-cream p-3 text-ink/70">
            <p className="flex items-start gap-2"><MapPin size={15} className="mt-0.5 shrink-0" />{formatAddress(preview.delivery_address, preview.restaurant?.city, preview.delivery_pincode)}</p>
            {preview.contact_phone && <p className="mt-1 flex items-center gap-2 text-xs"><Phone size={13} />{formatPhone(preview.contact_phone)}</p>}
          </div>
          <p className="flex items-center gap-2 text-ink/60"><Clock size={15} />{preview.scheduled_for
            ? <>Scheduled for <b className="text-ink">{new Date(preview.scheduled_for).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</b></>
            : <>Arrives in ~{preview.eta_minutes} min</>}</p>
          {preview.cooking_note && <p className="flex items-start gap-2 text-ink/60"><ChefHat size={15} className="mt-0.5 shrink-0" />Note for the restaurant: <span className="text-ink">{preview.cooking_note}</span></p>}
          <p className="flex items-center gap-2 text-ink/60"><Wallet size={15} />Pay on delivery (demo, no payment taken)</p>
          {preview.requires_high_value_confirmation && (
            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900">
              <input type="checkbox" className="mt-0.5 accent-brand-500" checked={highAck} onChange={e => setHighAck(e.target.checked)} />
              <span><b>Large order.</b> I confirm I want to place this ₹{preview.total_amount} order.</span>
            </label>
          )}
          {preview.exceeds_default_budget && (
            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900">
              <input type="checkbox" className="mt-0.5 accent-brand-500" checked={budgetAck} onChange={e => setBudgetAck(e.target.checked)} />
              <span>This is above your usual budget. I'm okay with that.</span>
            </label>
          )}
        </div>
        <div className="sticky bottom-0 border-t border-black/5 bg-white p-4">
          <button className="btn-primary w-full py-3 text-base" disabled={!ready || busy} onClick={place}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : left > 0 ? `Place order · ₹${preview.total_amount}` : 'Preview expired, close and retry'}
          </button>
          <p className="mt-2 text-center text-xs text-ink/40">{left > 0 ? `Price held for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Previews last 5 minutes.'}</p>
        </div>
      </div>
    </div>
  )
}

export default function CartPage() {
  const { user, setUser } = useAuth()
  const { cart, busy, setQuantity, refresh, removeCoupon, carts, setCart, switchTo } = useCart()
  const { restaurantId } = useParams()
  const filled = carts.filter(c => c.items.length)
  const otherCarts = filled.filter(c => !c.is_active).length
  const toast = useToast()
  const navigate = useNavigate()
  const [phone, setPhone] = useState(user!.phone ?? '')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [couponOpen, setCouponOpen] = useState(false)

  useEffect(() => { refresh() }, [refresh])
  // /cart/:restaurantId opens that restaurant's cart (making it the one being checked out).
  const wanted = restaurantId?.toUpperCase()
  const hasWanted = filled.some(c => c.restaurant?.restaurant_id === wanted)
  useEffect(() => {
    if (wanted && hasWanted && cart?.restaurant?.restaurant_id !== wanted) switchTo(wanted)
  }, [wanted, hasWanted]) // eslint-disable-line react-hooks/exhaustive-deps
  // The current cart is empty but exactly one other cart has items: just open that one.
  const onlyOther = !wanted && filled.length === 1 && !cart?.items.length ? filled[0].restaurant?.restaurant_id : undefined
  useEffect(() => { if (onlyOther) switchTo(onlyOther) }, [onlyOther]) // eslint-disable-line react-hooks/exhaustive-deps

  async function savePhone() {
    try { setUser(await api<Profile>('/api/profile', { method: 'PATCH', json: { phone } })); toast('Contact number saved') }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Could not save number', 'error') }
  }

  async function review() {
    if (!user!.address) { document.getElementById('deliver-to')?.scrollIntoView({ behavior: 'smooth' }); toast('Add a delivery address first', 'error'); return }
    if (!user!.phone) { toast('Add a contact number so the rider can reach you', 'error'); return }
    setPreviewing(true)
    try { setPreview(await api<Preview>('/api/orders/preview', { method: 'POST' })) }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Could not prepare your order', 'error'); refresh() }
    setPreviewing(false)
  }

  if (!wanted && filled.length >= 2) return <CartsOverview />
  if (wanted && hasWanted && cart?.restaurant?.restaurant_id !== wanted)
    return <div className="mx-auto max-w-5xl space-y-4 px-4 py-8"><div className="skeleton h-40" /><div className="skeleton h-24" /></div>

  if (!cart || cart.items.length === 0) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-4 py-20 text-center">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-brand-50 text-brand-500"><ShoppingBag size={36} /></span>
        <h1 className="mt-4 text-2xl font-extrabold">{otherCarts ? 'This cart is empty' : 'Your cart is empty'}</h1>
        {otherCarts > 0 && <Link to="/cart" className="mt-4 font-semibold text-brand-600">See your other carts</Link>}
        <p className="mt-1 text-ink/60">Browse restaurants, or just tell Genie what you feel like eating.</p>
        <div className="mt-6 flex gap-2">
          <Link to="/restaurants" className="btn-outline px-5 py-2.5">Browse restaurants</Link>
          <Link to="/chat" className="btn-primary px-5 py-2.5"><Sparkles size={16} />Ask Genie</Link>
        </div>
      </div>
    )
  }

  const style = cuisineStyle(cart.restaurant?.cuisine)
  return (
    <div className="mx-auto grid max-w-5xl gap-5 px-4 pb-32 pt-6 lg:grid-cols-[1fr_360px]">
      <div className="space-y-4">
        {otherCarts > 0 && (
          <Link to="/cart" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink/60 hover:text-ink"><ArrowLeft size={16} />All carts ({filled.length})</Link>
        )}
        <div className="card p-5">
          <Link to={`/restaurants/${cart.restaurant?.restaurant_id}`} className="flex items-center gap-3">
            <Photo src={coverPhoto(cart.items)} alt={cart.restaurant?.name ?? ''} className="h-12 w-12 rounded-xl"
              fallback={<span className={`flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br text-lg font-black text-white ${style.tint}`}>{initials(cart.restaurant?.name ?? '')}</span>} />
            <span className="flex-1"><span className="block font-extrabold">{cart.restaurant?.name}</span><span className="text-sm text-ink/50">{cart.restaurant?.cuisine}{etaText(cart.restaurant, cart.eta_minutes, user?.city) ? ` · ${etaText(cart.restaurant, cart.eta_minutes, user?.city)}` : ''}</span></span>
            <ChevronRight size={18} className="text-ink/30" />
          </Link>
          <ul className="mt-4 divide-y divide-black/5">
            {cart.items.map(item => (
              <li key={item.dish_id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 sm:flex-nowrap">
                <Photo src={dishPhoto(item.name)} alt={item.name} className="h-12 w-12 shrink-0 rounded-lg" fallback={<span className="h-12 w-12 shrink-0 rounded-lg bg-black/5" />} />
                <span className="min-w-0 flex-1 basis-[calc(100%-4.5rem)] sm:basis-auto"><span className="flex items-center gap-1.5 font-medium"><VegMark type={item.veg_type} />{item.name}</span><span className="text-xs text-ink/50">₹{item.unit_price} each{item.allergens.length ? ` · contains ${item.allergens.map(pretty).join(', ')}` : ''}</span>
                  {dishInfo(item.name, cart.restaurant?.cuisine).comboIncludes && <span className="block text-xs text-brand-700">Includes {dishInfo(item.name, cart.restaurant?.cuisine).comboIncludes!.join(' + ')}</span>}</span>
                <span className="ml-[3.75rem] flex items-center rounded-lg border border-black/10 text-green-700 sm:ml-0">
                  <button aria-label={`Remove one ${item.name}`} className="px-2 py-1.5 disabled:opacity-40" disabled={busy} onClick={() => setQuantity(item.dish_id, item.quantity - 1)}><Minus size={13} strokeWidth={3} /></button>
                  <span className="w-6 text-center text-sm font-bold">{item.quantity}</span>
                  <button aria-label={`Add one ${item.name}`} className="px-2 py-1.5 disabled:opacity-40" disabled={busy} onClick={() => setQuantity(item.dish_id, item.quantity + 1)}><Plus size={13} strokeWidth={3} /></button>
                </span>
                <span className="ml-auto w-16 text-right font-semibold sm:ml-0">₹{item.line_total}</span>
              </li>
            ))}
          </ul>
          <Link to={`/restaurants/${cart.restaurant?.restaurant_id}`} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-brand-600"><Plus size={14} />Add more items</Link>
        </div>

        <div className={`flex items-start gap-2 rounded-2xl p-4 text-sm ${cart.validation.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>
          <ShieldCheck size={18} className="shrink-0" />
          {cart.validation.ok
            ? <span>Checked against your profile: <b>{DIET_LABEL[cart.constraints.diet] ?? cart.constraints.diet}</b>{cart.constraints.excluded_allergens.length ? <>, free of <b>{cart.constraints.excluded_allergens.map(pretty).join(', ')}</b></> : ''}.</span>
            : <span>{cart.validation.problems.join(' ')}</span>}
        </div>
        {orderRestrictions({}, cart, user).length > 0 && (
          <p className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-700">
            <span className="font-semibold">Also for this order (from your chat):</span>{orderRestrictions({}, cart, user).join(' · ')}
            <button className="ml-auto font-bold hover:underline" onClick={async () => { try { setCart(await api('/api/cart/constraints', { method: 'DELETE' })); toast('Order restrictions cleared. Your profile still applies.') } catch { toast('Could not clear', 'error') } }}>Clear</button>
          </p>
        )}
        {cart.budget_warnings.map(w => <p key={w} className="flex items-start gap-2 rounded-2xl bg-amber-50 p-4 text-sm text-amber-800"><AlertTriangle size={18} className="shrink-0" />{w}</p>)}

        <div className="card p-5">
          <h2 className="flex items-center gap-2 font-extrabold"><Tag size={18} className="text-brand-500" />Offers & benefits</h2>
          {cart.coupon ? (
            <div className={`mt-3 flex items-center gap-3 rounded-xl border border-dashed p-3 ${cart.coupon.applied ? 'border-green-300 bg-green-50' : 'border-amber-300 bg-amber-50'}`}>
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-sm font-bold">{cart.coupon.code}</span>
                <span className={`text-xs ${cart.coupon.applied ? 'text-green-700' : 'text-amber-800'}`}>{cart.coupon.message}</span>
              </span>
              <button className="text-sm font-bold text-red-600" disabled={busy} onClick={removeCoupon}>Remove</button>
            </div>
          ) : (
            <button className="mt-3 flex w-full items-center gap-3 rounded-xl border border-black/10 p-3 text-left hover:border-brand-300" onClick={() => setCouponOpen(true)}>
              <span className="flex-1 text-sm font-semibold">Apply a coupon</span><span className="text-sm font-bold text-brand-600">View offers</span><ChevronRight size={16} className="text-brand-600" />
            </button>
          )}
          {cart.coupon && <button className="mt-2 text-xs font-semibold text-brand-600" onClick={() => setCouponOpen(true)}>See other offers</button>}
          {!cart.is_member ? (
            <Link to="/one" className="mt-3 flex items-center gap-3 rounded-xl bg-gradient-to-r from-amber-50 to-orange-50 p-3 text-sm">
              <Crown size={18} className="shrink-0 text-amber-600" />
              <span className="flex-1">Save ₹{cart.delivery_fee_original} on delivery with <b>Twiggy One</b></span>
              <span className="font-bold text-brand-600">Join</span>
            </Link>
          ) : cart.free_delivery_gap ? (
            <p className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><Crown size={16} className="text-amber-600" />Add ₹{cart.free_delivery_gap} more for free delivery with One</p>
          ) : (
            <p className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><Crown size={16} className="text-amber-600" />Free delivery unlocked with Twiggy One</p>
          )}
        </div>

        <CookingNote cart={cart} />
        <SchedulePicker cart={cart} />
        <TipPicker cart={cart} />
        <GroupOrderCard />

        <div id="deliver-to"><AddressBook /></div>
        {user!.address && !user!.phone && (
          <div className="card flex flex-wrap items-center gap-2 p-4 text-sm">
            <span className="flex items-center gap-1.5 font-semibold"><Phone size={15} className="text-brand-500" />Contact number for the rider</span>
            <input className="input max-w-52 py-1.5" type="tel" placeholder="10-digit mobile" value={phone} onChange={e => setPhone(e.target.value)} aria-label="Contact number" />
            <button className="btn-primary py-1.5" onClick={savePhone}>Save</button>
          </div>
        )}
      </div>

      <div className="h-fit space-y-4 lg:sticky lg:top-20">
        <div className="card p-5 text-sm">
          <h2 className="font-extrabold">Bill details</h2>
          <div className="mt-3"><BillLines bill={cart} compact /></div>
          <button className="btn-primary mt-4 w-full py-3 text-base" disabled={busy || previewing || !cart.validation.ok} onClick={review}>
            {previewing ? <Loader2 size={18} className="animate-spin" /> : <>Review order · ₹{cart.total_amount}</>}
          </button>
          <p className="mt-2 text-center text-xs text-ink/40">You'll see a final summary before anything is ordered.</p>
          {otherCarts > 0 && <Link to="/cart" className="mt-3 block text-center text-sm font-semibold text-brand-600">You have {otherCarts} more cart{otherCarts > 1 ? 's' : ''} · place all together</Link>}
        </div>
        <Link to={`/chat?q=${encodeURIComponent('Please show me the order preview for my cart.')}`} className="card flex items-center gap-3 p-4 text-sm hover:border-brand-200">
          <Sparkles size={18} className="text-brand-500" /><span className="flex-1">Prefer chatting? <b>Check out with Genie</b></span><ChevronRight size={16} className="text-ink/30" />
        </Link>
      </div>

      {couponOpen && <CouponSheet onClose={() => setCouponOpen(false)} />}
      {preview && (
        <ReviewSheet preview={preview} onClose={() => { setPreview(null); refresh() }}
          onPlaced={o => { setPreview(null); toast('Order placed!'); askNotificationPermission(); refresh(); navigate(`/orders/${o.order_id}`) }} />
      )}
    </div>
  )
}
