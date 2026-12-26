import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, ApiError } from '../services/api'
import type { Cart } from '../types'
import { useAuth } from './AuthContext'
import { useToast } from './ToastContext'

interface CartState {
  cart: Cart | null
  busy: boolean
  refresh: () => Promise<void>
  setCart: (c: Cart) => void
  add: (dish: { dish_id: string; name: string }, quantity?: number) => Promise<boolean>
  setQuantity: (dishId: string, quantity: number) => Promise<void>
  remove: (dishId: string) => Promise<void>
  qtyOf: (dishId: string) => number
  applyCoupon: (code: string) => Promise<boolean>
  removeCoupon: () => Promise<void>
  carts: CartWithFlag[]           // active cart first, then parked carts from other restaurants
  maxCarts: number
  switchTo: (restaurantId: string) => Promise<boolean>
  removeCart: (cartId: string) => Promise<void>
}

export type CartWithFlag = Cart & { is_active: boolean; added_at: string | null }

const CartContext = createContext<CartState | null>(null)

export function CartProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const toast = useToast()
  const [cart, setCart] = useState<Cart | null>(null)
  const [busy, setBusy] = useState(false)
  // Shown only when all cart slots are full: offer to replace the cart that was started first.
  const [limit, setLimit] = useState<{ dish: { dish_id: string; name: string }; oldest: string; resolve: (replace: boolean) => void } | null>(null)
  const [carts, setCarts] = useState<CartWithFlag[]>([])
  const [maxCarts, setMaxCarts] = useState(3)

  const loadCarts = useCallback(async () => {
    if (!user) { setCarts([]); return }
    try { const r = await api<{ carts: CartWithFlag[]; max_carts: number }>('/api/carts'); setCarts(r.carts); setMaxCarts(r.max_carts) } catch { /* ignore */ }
  }, [user])
  const refresh = useCallback(async () => {
    if (!user) { setCart(null); setCarts([]); return }
    try { setCart(await api<Cart>('/api/cart')) } catch { /* ignore */ }
    await loadCarts()
  }, [user, loadCarts])
  useEffect(() => { refresh() }, [refresh])
  // Keep the list of carts in sync whenever the active cart changes (also when Genie changes it).
  useEffect(() => { loadCarts() }, [loadCarts, cart?.cart_id, cart?.cart_version])

  async function activate(restaurantId: string, replaceOldest = false) {
    const r = await api<{ carts: CartWithFlag[] }>('/api/carts/activate', { method: 'POST', json: { restaurant_id: restaurantId, replace_oldest: replaceOldest } })
    setCarts(r.carts); setCart(r.carts.find(c => c.is_active) ?? null)
  }
  async function switchTo(restaurantId: string) {
    setBusy(true)
    try { await activate(restaurantId); return true }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Could not switch cart', 'error'); return false }
    finally { setBusy(false) }
  }
  async function removeCart(cartId: string) {
    try {
      const r = await api<{ carts: CartWithFlag[] }>(`/api/carts/${cartId}`, { method: 'DELETE' })
      setCarts(r.carts); setCart(r.carts.find(c => c.is_active) ?? null); toast('Cart removed')
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Could not remove cart', 'error') }
  }

  async function run(fn: () => Promise<Cart>, okText?: string) {
    setBusy(true)
    try { setCart(await fn()); if (okText) toast(okText); return true }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Something went wrong', 'error'); return false }
    finally { setBusy(false) }
  }

  const post = (dish_id: string, quantity: number) => api<Cart>('/api/cart/items', { method: 'POST', json: { dish_id, quantity } })

  /** Add a dish. A dish from another restaurant simply goes into that restaurant's own cart (up to maxCarts);
   * only when every slot is full do we ask whether to replace the cart that was started first. */
  async function add(dish: { dish_id: string; name: string }, quantity = 1): Promise<boolean> {
    setBusy(true)
    try {
      setCart(await post(dish.dish_id, quantity)); toast(`${dish.name} added to cart`); return true
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'CART_RESTAURANT_CONFLICT')) {
        toast(e instanceof ApiError ? e.message : 'Could not add this item', 'error'); return false
      }
      const rid = (e.details as { dish_restaurant_id?: string } | undefined)?.dish_restaurant_id
      if (!rid) return false
      try {
        await activate(rid)
      } catch (err) {
        if (!(err instanceof ApiError && err.code === 'CART_LIMIT')) { toast(err instanceof ApiError ? err.message : 'Could not add this item', 'error'); return false }
        const oldest = (err.details as { oldest_restaurant_name?: string } | undefined)?.oldest_restaurant_name ?? 'your oldest cart'
        setBusy(false)
        const replace = await new Promise<boolean>(resolve => setLimit({ dish, oldest, resolve }))
        setLimit(null)
        if (!replace) return false
        setBusy(true)
        try { await activate(rid, true) } catch (err2) { toast(err2 instanceof ApiError ? err2.message : 'Could not add this item', 'error'); return false }
        toast(`Removed the ${oldest} cart`)
      }
      try { setCart(await post(dish.dish_id, quantity)); toast(`${dish.name} added to a separate cart`); return true }
      catch (err) { toast(err instanceof ApiError ? err.message : 'Could not add this item', 'error'); await loadCarts(); return false }
    } finally { setBusy(false) }
  }

  // Quantity steppers work for a dish in any cart: switch to its cart first if it is parked.
  const cartWith = (dishId: string) => carts.find(c => c.items.some(i => i.dish_id === dishId))
  const setQuantity = async (dishId: string, quantity: number) => {
    if (!cart?.items.some(i => i.dish_id === dishId)) {
      const owner = cartWith(dishId)
      if (!owner?.restaurant || !(await switchTo(owner.restaurant.restaurant_id))) return
    }
    await run(() => quantity > 0
      ? api<Cart>(`/api/cart/items/${dishId}`, { method: 'PATCH', json: { quantity } })
      : api<Cart>(`/api/cart/items/${dishId}`, { method: 'DELETE' }))
  }
  const remove = async (dishId: string) => { await run(() => api<Cart>(`/api/cart/items/${dishId}`, { method: 'DELETE' })) }
  const applyCoupon = (code: string) =>
    run(() => api<Cart>('/api/cart/coupon', { method: 'POST', json: { code } }), `${code.toUpperCase()} applied`)
  const removeCoupon = async () => { await run(() => api<Cart>('/api/cart/coupon', { method: 'DELETE' }), 'Coupon removed') }
  const qtyOf = (dishId: string) => (cart?.items.find(i => i.dish_id === dishId) ?? cartWith(dishId)?.items.find(i => i.dish_id === dishId))?.quantity ?? 0

  return (
    <CartContext.Provider value={{ cart, busy, refresh, setCart, add, setQuantity, remove, qtyOf, applyCoupon, removeCoupon, carts, maxCarts, switchTo, removeCart }}>
      {children}
      {limit && (
        <div className="fixed inset-0 z-[70] flex animate-fade-in items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Cart limit reached">
          <div className="card w-full max-w-sm animate-slide-up p-5">
            <h2 className="text-lg font-bold">You have {maxCarts} carts already</h2>
            <p className="mt-1 text-sm text-ink/60">
              To add <b>{limit.dish.name}</b>, we'll remove your oldest cart, from <b>{limit.oldest}</b>. Your other carts stay as they are.
            </p>
            <div className="mt-5 space-y-2">
              <button className="btn-primary w-full" onClick={() => limit.resolve(true)}>Replace {limit.oldest} cart</button>
              <button className="btn-ghost w-full" onClick={() => limit.resolve(false)}>Keep my carts</button>
            </div>
          </div>
        </div>
      )}
    </CartContext.Provider>
  )
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used inside CartProvider')
  return ctx
}
