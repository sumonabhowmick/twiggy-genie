import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Heart, Loader2, MapPin, Receipt, Salad, User } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { api, ApiError } from '../services/api'
import type { Profile } from '../types'
import { ProfileFields, type ProfileForm } from '../components/ProfileFields'
import { AddressBook } from '../components/AddressBook'
import { onboarding } from '../lib/food'

interface Prefs { has_history: boolean; delivered_orders: number; favourite_cuisine?: string; usual_dishes?: { name: string; restaurant_name: string; price: number }[]; typical_spend?: { avg: number } }

export default function ProfilePage() {
  const { hash } = useLocation()
  // "Saved addresses" in the account menu links to /profile#addresses.
  useEffect(() => { if (hash) setTimeout(() => document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth' }), 300) }, [hash])
  const { user, setUser } = useAuth()
  const { refresh } = useCart()
  const toast = useToast()
  const [name, setName] = useState(user!.name)
  const [form, setForm] = useState<ProfileForm>({ city: user!.city, address: user!.address, pincode: user!.pincode ?? '', phone: user!.phone ?? '', diet: user!.diet, allergens: user!.allergens, default_budget: user!.default_budget })
  const [busy, setBusy] = useState(false)
  const [prefs, setPrefs] = useState<Prefs | null>(null)
  useEffect(() => { api<Prefs>('/api/profile/preferences').then(setPrefs).catch(() => {}) }, [])

  const dirty = name !== user!.name || JSON.stringify(form) !== JSON.stringify({ city: user!.city, address: user!.address, pincode: user!.pincode ?? '', phone: user!.phone ?? '', diet: user!.diet, allergens: user!.allergens, default_budget: user!.default_budget })

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true)
    try {
      // Address, pincode and phone are managed through Saved addresses, not this form.
      const { city, diet, allergens, default_budget } = form
      const body: Record<string, unknown> = { name, city, diet, allergens, default_budget }
      setUser(await api<Profile>('/api/profile', { method: 'PATCH', json: body }))
      onboarding.mark(user!.id)
      refresh()
      toast('Saved. Any open order preview was cancelled to be safe.')
    } catch (err) { toast(err instanceof ApiError ? err.message : 'Save failed', 'error') }
    setBusy(false)
  }

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-6">
      <div className="mb-6 flex items-center gap-4">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-500 text-2xl font-extrabold text-white">{user!.name.trim()[0]?.toUpperCase()}</span>
        <div><h1 className="text-2xl font-extrabold tracking-tight">{user!.name}</h1><p className="text-sm text-ink/50">{user!.email}</p></div>
      </div>
      <div className="grid gap-6 md:grid-cols-[1fr_300px]">
        <form onSubmit={submit} className="space-y-5">
          <section className="card p-5">
            <h2 className="mb-4 flex items-center gap-2 font-extrabold"><User size={18} className="text-brand-500" />Account</h2>
            <label className="label" htmlFor="name">Name</label>
            <input id="name" className="input" value={name} onChange={e => setName(e.target.value)} required />
          </section>
          <section className="card p-5">
            <h2 className="mb-4 flex items-center gap-2 font-extrabold"><MapPin size={18} className="text-brand-500" />Delivery</h2>
            <ProfileFields section="delivery" value={form} onChange={setForm} />
          </section>
          <div id="addresses" className="scroll-mt-24"><AddressBook title="Saved addresses" /></div>
          <section className="card p-5">
            <h2 className="mb-4 flex items-center gap-2 font-extrabold"><Salad size={18} className="text-brand-500" />Food preferences</h2>
            <ProfileFields section="food" value={form} onChange={setForm} />
          </section>
          <div className={`sticky bottom-4 transition ${dirty ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
            <button className="btn-primary w-full py-3 text-base shadow-lg" disabled={busy || !dirty}>{busy ? <Loader2 size={18} className="animate-spin" /> : 'Save changes'}</button>
          </div>
        </form>
        <aside className="h-fit space-y-4">
          <div className="card p-5 text-sm">
            <h2 className="flex items-center gap-2 font-extrabold"><Heart size={16} className="text-brand-500" />What Genie remembers</h2>
            {!prefs?.has_history ? <p className="mt-2 text-ink/60">Once you've had an order delivered, Genie learns your usual and can reorder it in one line.</p> : (
              <div className="mt-2 space-y-2 text-ink/70">
                <p>{prefs.delivered_orders} delivered order(s) · loves <b>{prefs.favourite_cuisine}</b> · avg ₹{prefs.typical_spend?.avg}</p>
                {prefs.usual_dishes?.map(d => <p key={d.name}>⭐ {d.name} · {d.restaurant_name} · ₹{d.price}</p>)}
              </div>
            )}
          </div>
          <Link to="/orders" className="card flex items-center gap-2 p-4 text-sm font-semibold hover:border-brand-200"><Receipt size={16} className="text-brand-500" />Your orders</Link>
          <p className="px-1 text-xs text-ink/40">Allergen checks use the allergens each restaurant lists. They can't rule out cross-contamination in the kitchen.</p>
        </aside>
      </div>
    </div>
  )
}
