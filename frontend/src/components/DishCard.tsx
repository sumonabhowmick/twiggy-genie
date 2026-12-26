import { Clock, Flame, Leaf, Minus, Plus, ShieldAlert, Star, UtensilsCrossed } from 'lucide-react'
import type { Dish } from '../types'
import { VegMark } from './Badges'
import { useCart } from '../context/CartContext'
import { useState } from 'react'
import { dishPhoto, pretty, blockedForYou } from '../lib/food'
import { dishInfo } from '../lib/dishInfo'
import { Photo } from './Photo'
import { HeartButton } from './HeartButton'

/** Menu row with an ADD button that turns into a − qty + stepper. */
export function DishCard({ dish, restaurantOpen = true, tag, cuisine }: { dish: Dish; restaurantOpen?: boolean; tag?: 'Bestseller' | 'Must try'; cuisine?: string }) {
  const { add, setQuantity, qtyOf, busy } = useCart()
  const blocked = blockedForYou(dish)
  const qty = qtyOf(dish.dish_id)
  const info = dishInfo(dish.name, cuisine)
  const [expanded, setExpanded] = useState(false)
  return (
    <div className={`flex gap-4 border-b border-black/5 py-5 last:border-0 ${blocked ? 'opacity-55' : ''}`}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <VegMark type={dish.veg_type} />
          {tag && <span className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${tag === 'Must try' ? 'bg-amber-100 text-amber-800' : 'bg-rose-50 text-rose-600'}`}>{tag === 'Must try' ? '★ Must try' : 'Bestseller'}</span>}
        </div>
        <p className="mt-1 flex items-center gap-1.5 font-bold">{dish.name}<HeartButton dishId={dish.dish_id} label={dish.name} className="h-7 w-7 text-ink/30 hover:text-ink/60" /></p>
        <p className="font-semibold">₹{dish.price}</p>
        {info.comboIncludes && (
          <p className="mt-1.5 flex flex-wrap items-center gap-1 text-xs">
            <span className="rounded bg-brand-50 px-1.5 py-0.5 font-bold uppercase tracking-wide text-brand-700">Combo includes</span>
            <span className="text-ink/65">{info.comboIncludes.join(' + ')}</span>
          </p>
        )}
        {(info.description || info.variantNote) && (
          <div className="mt-1.5 max-w-prose text-sm leading-snug text-ink/55">
            {info.description && <p className={expanded ? '' : 'line-clamp-2'}>{info.description}</p>}
            {info.variantNote && expanded && <p className="mt-1 text-xs text-ink/45">{info.variantNote}</p>}
            <button type="button" className="mt-0.5 text-xs font-semibold text-ink/60 hover:text-ink" onClick={() => setExpanded(e => !e)}>{expanded ? 'less' : 'more'}</button>
          </div>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink/60">
          <span className="flex items-center gap-1 font-semibold text-green-700"><Star size={11} className="fill-current" />{dish.rating.toFixed(1)}</span>
          {dish.spice_level > 0
            ? <span className="flex items-center gap-0.5 text-red-500" title={`Spice ${dish.spice_level}/5`}>{Array.from({ length: dish.spice_level }).map((_, i) => <Flame key={i} size={11} />)}</span>
            : <span className="text-sky-700">Mild</span>}
          <span className="flex items-center gap-1"><Clock size={11} />{dish.eta_minutes} min</span>
          {dish.jain_friendly && <span className="flex items-center gap-1 text-emerald-700"><Leaf size={11} />Jain</span>}
        </div>
        {dish.allergens.length > 0 && <p className="mt-1 text-xs text-amber-700">Contains: {dish.allergens.map(pretty).join(', ')}</p>}
        {blocked && <p className="mt-1.5 flex items-start gap-1 text-xs font-medium text-red-600"><ShieldAlert size={13} className="mt-px shrink-0" />{dish.ineligible_reasons?.filter(r => !/closed|doesn't deliver/i.test(r)).join(' ') || 'Not available for your profile.'}</p>}
        {blocked && restaurantOpen && <p className="mt-1 text-xs text-ink/50">Ordering for someone else? Start a group order from your cart so they can add it from their account.</p>}
      </div>
      <div className="flex w-32 shrink-0 flex-col items-center">
        <Photo src={dishPhoto(dish.name)} alt={dish.name} className="h-28 w-32 rounded-xl"
          fallback={<div className="flex h-28 w-32 items-center justify-center rounded-xl bg-black/[0.04] text-ink/20"><UtensilsCrossed size={28} /></div>} />
        {!blocked && restaurantOpen && (
          qty === 0 ? (
            <button disabled={busy} onClick={() => add(dish)}
              className="-mt-5 w-24 rounded-lg border border-black/10 bg-white py-2 text-sm font-extrabold text-green-700 shadow-md transition hover:bg-green-50 active:scale-95 disabled:opacity-60">ADD</button>
          ) : (
            <div className="-mt-5 flex w-24 animate-pop items-center justify-between rounded-lg border border-black/10 bg-white text-green-700 shadow-md">
              <button aria-label={`Remove one ${dish.name}`} disabled={busy} className="px-2.5 py-2 disabled:opacity-50" onClick={() => setQuantity(dish.dish_id, qty - 1)}><Minus size={14} strokeWidth={3} /></button>
              <span className="text-sm font-extrabold">{qty}</span>
              <button aria-label={`Add one ${dish.name}`} disabled={busy} className="px-2.5 py-2 disabled:opacity-50" onClick={() => setQuantity(dish.dish_id, qty + 1)}><Plus size={14} strokeWidth={3} /></button>
            </div>
          )
        )}
        {!blocked && !restaurantOpen && <span className="-mt-5 w-24 rounded-lg border border-black/10 bg-white py-2 text-center text-xs font-bold text-ink/40 shadow-sm">Unavailable</span>}
      </div>
    </div>
  )
}
