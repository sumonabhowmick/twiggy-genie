import { Link, useLocation } from 'react-router-dom'
import { ChevronRight, ShoppingBag } from 'lucide-react'
import { useCart } from '../context/CartContext'
import { useAuth } from '../context/AuthContext'
import { etaText } from '../lib/food'

const SHOW_ON = [/^\/home$/, /^\/restaurants(\/.*)?$/]

/** Sticky "View cart" bar shown while browsing, like food-delivery apps do. */
export function FloatingCartBar() {
  const { cart, carts } = useCart()
  const { user } = useAuth()
  const filled = carts.filter(c => c.items.length)
  const { pathname } = useLocation()
  if (!cart?.item_count || !SHOW_ON.some(r => r.test(pathname))) return null
  return (
    // On the cart's own restaurant page, wide screens already show it in the side panel.
    <div className={`pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 ${pathname === `/restaurants/${cart.restaurant?.restaurant_id}` ? 'lg:hidden' : ''}`}>
      <Link to="/cart" className="pointer-events-auto flex w-full max-w-xl animate-slide-up items-center gap-3 rounded-2xl bg-brand-500 px-5 py-3.5 text-white shadow-xl shadow-brand-500/30 transition hover:bg-brand-600">
        <ShoppingBag size={20} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">{cart.item_count} item{cart.item_count > 1 ? 's' : ''} · ₹{cart.subtotal}</p>
          <p className="truncate text-xs text-white/80">from {cart.restaurant?.name}{filled.length > 1 ? ` + ${filled.length - 1} more cart${filled.length > 2 ? 's' : ''}` : ''}{(() => { const t = etaText(cart.restaurant, cart.eta_minutes, user?.city); return t ? ` · ${t.startsWith('Delivers') ? 'd' + t.slice(1) : `arrives in ~${t}`}` : '' })()}</p>
        </div>
        <span className="flex items-center gap-1 text-sm font-bold">View cart <ChevronRight size={16} /></span>
      </Link>
    </div>
  )
}
