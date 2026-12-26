import { useState } from 'react'
import { Loader2, Star } from 'lucide-react'
import { api, ApiError } from '../services/api'
import { useToast } from '../context/ToastContext'
import type { Order } from '../types'

const TAGS_GOOD = ['On time', 'Polite', 'Handled food with care', 'Followed instructions']
const TAGS_BAD = ['Late', 'Food spilled']

function Stars({ value, onChange, size = 28, label }: { value: number; onChange?: (v: number) => void; size?: number; label: string }) {
  return (
    <div className="flex gap-1" role={onChange ? 'radiogroup' : undefined} aria-label={label}>
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} type="button" disabled={!onChange} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => onChange?.(n)} className="transition active:scale-90 disabled:cursor-default">
          <Star size={size} className={n <= value ? 'fill-amber-400 text-amber-400' : 'text-ink/15'} />
        </button>
      ))}
    </div>
  )
}

/** Rate the food and the delivery partner once an order is delivered. */
export function OrderRating({ order, onRated }: { order: Order; onRated: (r: NonNullable<Order['rating']>) => void }) {
  const toast = useToast()
  const [food, setFood] = useState(0)
  const [partner, setPartner] = useState(0)
  const [tags, setTags] = useState<string[]>([])
  const [review, setReview] = useState('')
  const [busy, setBusy] = useState(false)
  const r = order.rating

  if (r) return (
    <div className="space-y-2 text-sm">
      <p className="font-extrabold">Your rating</p>
      <div className="flex items-center gap-3"><span className="w-28 text-ink/60">Food</span><Stars value={r.food_rating} size={18} label="Food rating" /></div>
      {r.partner_rating && <div className="flex items-center gap-3"><span className="w-28 text-ink/60">{order.delivery_partner?.name.split(' ')[0] ?? 'Delivery'}</span><Stars value={r.partner_rating} size={18} label="Delivery rating" /></div>}
      {r.partner_tags.length > 0 && <p className="text-xs text-ink/50">{r.partner_tags.join(' · ')}</p>}
      {r.review && <p className="rounded-lg bg-cream p-3 italic text-ink/70">“{r.review}”</p>}
    </div>
  )

  async function submit() {
    setBusy(true)
    try {
      onRated(await api(`/api/orders/${order.order_id}/rating`, { method: 'POST', json: { food_rating: food, partner_rating: partner || null, partner_tags: tags, review: review || null } }))
      toast('Thanks for rating!')
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Could not save rating', 'error') }
    setBusy(false)
  }
  const tagList = partner && partner <= 2 ? TAGS_BAD : TAGS_GOOD

  return (
    <div className="space-y-4">
      <div>
        <p className="font-extrabold">How was the food from {order.restaurant.name}?</p>
        <div className="mt-2"><Stars value={food} onChange={setFood} label="Food rating" /></div>
      </div>
      {order.delivery_partner && (
        <div>
          <p className="font-extrabold">Rate {order.delivery_partner.name.split(' ')[0]}, your delivery partner</p>
          <div className="mt-2"><Stars value={partner} onChange={v => { setPartner(v); setTags([]) }} label="Delivery partner rating" /></div>
          {partner > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {tagList.map(t => {
                const on = tags.includes(t)
                return <button key={t} type="button" onClick={() => setTags(on ? tags.filter(x => x !== t) : [...tags, t])} className={on ? 'filter-chip-on py-1 text-xs' : 'filter-chip py-1 text-xs'}>{t}</button>
              })}
            </div>
          )}
        </div>
      )}
      <textarea className="input min-h-20" maxLength={500} placeholder="Tell others what you liked (optional)" value={review} onChange={e => setReview(e.target.value)} aria-label="Review" />
      <button className="btn-primary w-full" disabled={!food || busy} onClick={submit}>{busy ? <Loader2 size={16} className="animate-spin" /> : 'Submit rating'}</button>
    </div>
  )
}
