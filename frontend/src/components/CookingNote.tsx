import { useEffect, useState } from 'react'
import { ChefHat } from 'lucide-react'
import { api, ApiError } from '../services/api'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import type { Cart } from '../types'

const QUICK = ['Less oil', 'Less spicy', 'No onion', 'No garlic', 'Extra crispy', "Don't send cutlery"]

/** Cooking instructions for the restaurant, like food apps. Shown in the order summary the user confirms. */
export function CookingNote({ cart }: { cart: Cart }) {
  const { setCart } = useCart()
  const toast = useToast()
  const [note, setNote] = useState(cart.cooking_note ?? '')
  const [saving, setSaving] = useState(false)
  useEffect(() => { setNote(cart.cooking_note ?? '') }, [cart.cart_id, cart.cooking_note])
  const dirty = note.trim() !== (cart.cooking_note ?? '')

  async function save(value = note) {
    setSaving(true)
    try { setCart(await api<Cart>('/api/cart/note', { method: 'POST', json: { note: value.trim() || null } })); if (value.trim()) toast('Note added for the restaurant') }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Could not save the note', 'error') }
    setSaving(false)
  }
  const addQuick = (q: string) => {
    if (note.toLowerCase().includes(q.toLowerCase())) return
    const next = (note.trim() ? `${note.trim().replace(/[,.]$/, '')}, ` : '') + q
    if (next.length <= 200) { setNote(next); save(next) }
  }

  return (
    <div className="card p-5">
      <h2 className="flex items-center gap-2 font-extrabold"><ChefHat size={18} className="text-brand-500" />Cooking instructions</h2>
      <p className="mt-0.5 text-xs text-ink/50">The restaurant will try to follow these. For allergies, set them in your profile: we only show dishes that are safe for you.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {QUICK.map(q => <button key={q} type="button" className="filter-chip text-xs" disabled={saving} onClick={() => addQuick(q)}>+ {q}</button>)}
      </div>
      <textarea aria-label="Cooking instructions" maxLength={200} rows={2} className="input mt-3 resize-none" placeholder="e.g. less oil, make it mild"
        value={note} onChange={e => setNote(e.target.value)} onBlur={() => dirty && save()} />
      <div className="mt-1 flex items-center justify-between text-xs text-ink/40">
        <span>{note.length}/200</span>
        {dirty ? <button className="font-semibold text-brand-600" disabled={saving} onClick={() => save()}>Save note</button>
          : cart.cooking_note ? <button className="font-semibold text-ink/50 hover:text-red-600" onClick={() => { setNote(''); save('') }}>Clear</button> : null}
      </div>
    </div>
  )
}
