import { AlertTriangle, ArrowRightLeft, Clock, Layers, Minus, Plus, ShieldCheck, ShoppingBag, Trash2 } from 'lucide-react'
import { useCart } from '../context/CartContext'
import { useAuth } from '../context/AuthContext'
import { coverPhoto, etaText } from '../lib/food'
import { Photo } from './Photo'
import { Link } from 'react-router-dom'
import type { Cart } from '../types'
import { BillLines } from './BillLines'
import { DIET_LABEL } from '../lib/food'
import { VegMark } from './Badges'

interface Props {
  cart: Cart | null
  busy?: boolean
  onQuantity: (dishId: string, qty: number) => void
  onRemove: (dishId: string) => void
  onCheckout?: () => void
}

/** The user's other restaurant carts. Genie works on one cart at a time; "Switch" makes another one the cart
 * Genie (and checkout) works on. Nothing in any cart changes. */
function OtherCartsList({ busy }: { busy?: boolean }) {
  const { carts, switchTo } = useCart()
  const { user } = useAuth()
  const others = carts.filter(c => !c.is_active && c.items.length)
  if (!others.length) return null
  return (
    <div className="border-t border-black/5 p-4">
      <p className="flex items-center gap-1.5 text-sm font-semibold"><Layers size={15} className="text-brand-500" />Your other carts ({others.length})</p>
      <p className="mt-0.5 text-xs text-ink/50">Genie works on one cart at a time. Switch to have Genie use another.</p>
      <ul className="mt-2 space-y-2">
        {others.map(c => (
          <li key={c.cart_id} className="flex items-center gap-2.5 rounded-xl border border-black/10 p-2.5">
            <Photo src={coverPhoto(c.items)} alt="" className="h-9 w-9 shrink-0 rounded-lg" fallback={<span className="h-9 w-9 shrink-0 rounded-lg bg-black/5" />} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{c.restaurant?.name}</span>
              <span className="block truncate text-xs text-ink/50">{c.items.map(i => `${i.quantity} × ${i.name}`).join(', ')} · ₹{c.total_amount}</span>
              {c.restaurant?.city && c.restaurant.city !== user?.city && <span className="block text-[11px] font-semibold text-red-600">Not deliverable to {user?.city}</span>}
            </span>
            <button className="btn-outline shrink-0 px-2.5 py-1 text-xs" disabled={busy} onClick={() => switchTo(c.restaurant!.restaurant_id)}><ArrowRightLeft size={13} />Switch</button>
          </li>
        ))}
      </ul>
      <Link to="/cart" className="mt-2 block text-center text-xs font-semibold text-brand-600">See all carts</Link>
    </div>
  )
}

export function CartPanel({ cart, busy, onQuantity, onRemove, onCheckout }: Props) {
  const empty = !cart || cart.items.length === 0
  const { carts } = useCart()
  const { user } = useAuth()
  const many = carts.filter(c => c.items.length).length > 1
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-black/5 px-4 py-3">
        <ShoppingBag size={18} className="text-brand-500" />
        <h2 className="font-semibold">{many ? "Genie's cart" : 'Your cart'}</h2>
        {cart && cart.item_count > 0 && <span className="chip bg-brand-50 text-brand-700">{cart.item_count}</span>}
      </div>
      {empty ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-ink/50">
          <ShoppingBag size={32} className="text-ink/20" />
          Cart is empty. Ask Genie for something tasty!
          <div className="mt-2 w-full text-left"><OtherCartsList busy={busy} /></div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4">
          <p className="mb-3 text-sm font-semibold">{cart!.restaurant?.name} <span className="font-normal text-ink/50">· {cart!.restaurant?.cuisine}</span></p>
          <ul className="space-y-3">
            {cart!.items.map(item => (
              <li key={item.dish_id} className="flex items-start gap-2">
                <VegMark type={item.veg_type} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium leading-tight">{item.name}</p>
                  <p className="text-xs text-ink/50">₹{item.unit_price} each</p>
                </div>
                <div className="flex items-center rounded-lg border border-black/10">
                  <button aria-label="decrease" className="px-1.5 py-1 disabled:opacity-40" disabled={busy}
                          onClick={() => item.quantity > 1 ? onQuantity(item.dish_id, item.quantity - 1) : onRemove(item.dish_id)}><Minus size={12} /></button>
                  <span className="w-5 text-center text-sm font-semibold">{item.quantity}</span>
                  <button aria-label="increase" className="px-1.5 py-1 disabled:opacity-40" disabled={busy}
                          onClick={() => onQuantity(item.dish_id, item.quantity + 1)}><Plus size={12} /></button>
                </div>
                <button aria-label="remove" className="p-1 text-ink/40 hover:text-red-600" disabled={busy} onClick={() => onRemove(item.dish_id)}><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-dashed border-black/10 pt-3"><BillLines bill={cart!} totalLabel="Total" compact /></div>
          {etaText(cart!.restaurant, cart!.eta_minutes, user?.city) && <p className="mt-2 flex items-center gap-1 text-xs text-ink/60"><Clock size={12} />{cart!.restaurant?.city !== user?.city ? etaText(cart!.restaurant, cart!.eta_minutes, user?.city) : `Arrives in ~${cart!.eta_minutes} min`}</p>}
          <div className={`mt-3 flex items-start gap-1.5 rounded-lg p-2 text-xs ${cart!.validation.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>
            <ShieldCheck size={14} className="mt-0.5 shrink-0" />
            {cart!.validation.ok
              ? <span>Fits your diet ({DIET_LABEL[cart!.constraints.diet] ?? cart!.constraints.diet}){cart!.constraints.excluded_allergens.length ? `, free of ${cart!.constraints.excluded_allergens.join(', ').replace(/_/g, ' ')}` : ''}.</span>
              : <span>{cart!.validation.problems.join(' ')}</span>}
          </div>
          {cart!.budget_warnings.map(w => (
            <p key={w} className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 p-2 text-xs text-amber-800"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{w}</p>
          ))}
        </div>
      )}
      {!empty && <OtherCartsList busy={busy} />}
      {!empty && onCheckout && (
        <div className="space-y-2 border-t border-black/5 p-4">
          <button className="btn-primary w-full" disabled={busy} onClick={onCheckout}>Review & confirm with Genie</button>
          <Link to={cart?.restaurant ? `/cart/${cart.restaurant.restaurant_id}` : '/cart'} className="btn-outline w-full">Go to checkout</Link>
        </div>
      )}
    </div>
  )
}
