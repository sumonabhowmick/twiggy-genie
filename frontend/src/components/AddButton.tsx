import { Minus, Plus } from 'lucide-react'
import { useCart } from '../context/CartContext'

/** ADD button that turns into a quantity stepper once the dish is in any of the user's carts. */
export function AddButton({ dish, disabled, size = 'sm' }: { dish: { dish_id: string; name: string }; disabled?: boolean; size?: 'sm' | 'md' }) {
  const { add, setQuantity, qtyOf, busy } = useCart()
  const qty = qtyOf(dish.dish_id)
  const box = size === 'md' ? 'w-24 py-1.5 text-sm' : 'w-[76px] py-1 text-xs'
  if (!qty) return (
    <button disabled={disabled || busy} onClick={() => add(dish)}
      className={`${box} rounded-lg border border-black/10 bg-white font-extrabold text-green-700 shadow-sm hover:bg-green-50 disabled:opacity-50`}>ADD</button>
  )
  return (
    <span className={`${box} flex items-center justify-between rounded-lg bg-green-600 font-extrabold text-white shadow-sm`}>
      <button aria-label={`Remove one ${dish.name}`} disabled={busy} className="px-2" onClick={() => setQuantity(dish.dish_id, qty - 1)}><Minus size={12} strokeWidth={3} /></button>
      <span aria-label={`${qty} in cart`}>{qty}</span>
      <button aria-label={`Add one ${dish.name}`} disabled={busy || disabled} className="px-2" onClick={() => setQuantity(dish.dish_id, qty + 1)}><Plus size={12} strokeWidth={3} /></button>
    </span>
  )
}
