import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, Loader2, MapPin } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { api, ApiError } from '../services/api'
import type { Diet, Profile } from '../types'
import { ALLERGENS, CITIES } from '../components/ProfileFields'
import { Logo } from '../components/Logo'
import { formatAddress, formatPhone, onboarding, pretty } from '../lib/food'
import { AddressForm } from '../components/AddressForm'

const DIET_CARDS: { value: Diet; label: string; hint: string }[] = [
  { value: 'nonveg', label: 'I eat everything', hint: 'Show me all dishes' },
  { value: 'veg', label: 'Vegetarian', hint: 'No meat, fish or egg' },
  { value: 'eggetarian', label: 'Eggetarian', hint: 'Vegetarian + eggs' },
  { value: 'jain', label: 'Jain', hint: 'No onion, garlic or root veg' },
]
const BUDGETS = [300, 500, 800, 1200]

/** Optional 3-step setup after signup. Every step can be skipped and changed later in Profile. */
export default function OnboardingPage() {
  const { user, setUser } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from
  const [step, setStep] = useState(0)
  const [city, setCity] = useState(user!.city)
  const [addressForm, setAddressForm] = useState(false)
  const [diet, setDiet] = useState<Diet>(user!.diet)
  const [allergens, setAllergens] = useState<string[]>(user!.allergens)
  const [budget, setBudget] = useState(user!.default_budget)
  const [busy, setBusy] = useState(false)

  async function finish(patch: Record<string, unknown>) {
    setBusy(true)
    try {
      if (Object.keys(patch).length) setUser(await api<Profile>('/api/profile', { method: 'PATCH', json: patch }))
      onboarding.mark(user!.id)
      navigate(from || '/home', { replace: true })
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Could not save', 'error') }
    setBusy(false)
  }
  const where = () => (user!.address ? {} : { city })
  const all = () => ({ ...where(), diet, allergens, default_budget: budget })
  const next = () => (step < 2 ? setStep(step + 1) : finish(all()))
  // Skipping keeps whatever was already entered on earlier/current steps.
  const skipAll = () => finish(step === 2 ? { ...where(), diet } : where())

  return (
    <div className="flex min-h-screen flex-col bg-cream">
      <div className="mx-auto flex w-full max-w-xl items-center justify-between px-4 pt-6">
        <div className="flex items-center gap-2">
          {step > 0 ? <button className="btn-ghost px-2" onClick={() => setStep(step - 1)} aria-label="Back"><ArrowLeft size={18} /></button> : <Logo />}
          <div className="flex gap-1.5">{[0, 1, 2].map(i => <span key={i} className={`h-1.5 rounded-full transition-all ${i <= step ? 'w-8 bg-brand-500' : 'w-4 bg-black/10'}`} />)}</div>
        </div>
        <button className="text-sm font-semibold text-ink/50 hover:text-ink" onClick={skipAll} disabled={busy}>Skip for now</button>
      </div>

      <div key={step} className="mx-auto w-full max-w-xl flex-1 animate-slide-up px-4 py-8">
        {step === 0 && (
          <>
            <p className="text-sm font-semibold text-brand-600">Hi {user!.name.split(' ')[0]}</p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight">Where should we deliver?</h1>
            <p className="mt-1 text-ink/60">We'll show restaurants near you.</p>
            {user!.address ? (
              <div className="mt-6 rounded-2xl border border-brand-500 bg-brand-50 p-4">
                <p className="flex items-center gap-1.5 font-bold"><Check size={16} className="text-brand-600" />Delivering to</p>
                <p className="mt-1 text-sm text-ink/70">{formatAddress(user!.address, user!.city, user!.pincode)}</p>
                {user!.phone && <p className="text-xs text-ink/50">{formatPhone(user!.phone)}</p>}
                <button type="button" className="mt-2 text-sm font-semibold text-brand-600" onClick={() => setAddressForm(true)}>Add another address</button>
              </div>
            ) : (
              <>
                <button type="button" className="btn-primary mt-6 w-full py-3" onClick={() => setAddressForm(true)}><MapPin size={16} />Add your delivery address</button>
                <p className="mt-2 text-center text-xs text-ink/50">Pincode, house number and phone. You can also detect your location.</p>
                <p className="mt-6 text-sm font-semibold text-ink/70">Or just browse a city for now</p>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {CITIES.map(c => (
                    <button key={c} onClick={() => setCity(c)} className={`card flex items-center justify-between px-4 py-3 text-left font-semibold transition ${city === c ? 'border-brand-500 ring-2 ring-brand-100' : 'hover:border-black/15'}`}>
                      {c}{city === c && <Check size={16} className="text-brand-500" />}
                    </button>
                  ))}
                </div>
              </>
            )}
            {addressForm && <AddressForm onClose={() => setAddressForm(false)} />}
          </>
        )}
        {step === 1 && (
          <>
            <h1 className="text-3xl font-extrabold tracking-tight">What do you like to eat?</h1>
            <p className="mt-1 text-ink/60">Genie and search will only suggest dishes that match.</p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {DIET_CARDS.map(d => (
                <button key={d.value} onClick={() => setDiet(d.value)} className={`card flex items-center gap-3 p-4 text-left transition ${diet === d.value ? 'border-brand-500 ring-2 ring-brand-100' : 'hover:border-black/15'}`}>
                  <span className="flex-1"><span className="block font-bold">{d.label}</span><span className="text-xs text-ink/50">{d.hint}</span></span>
                  {diet === d.value && <Check size={18} className="text-brand-500" />}
                </button>
              ))}
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <h1 className="text-3xl font-extrabold tracking-tight">Any food allergies?</h1>
            <p className="mt-1 text-ink/60">We'll never add a dish that lists these. Pick none if you have none.</p>
            <div className="mt-6 flex flex-wrap gap-2">
              <button onClick={() => setAllergens([])} className={allergens.length === 0 ? 'filter-chip-on' : 'filter-chip'}>None</button>
              {ALLERGENS.map(a => {
                const on = allergens.includes(a)
                return (
                  <button key={a} aria-pressed={on} onClick={() => setAllergens(on ? allergens.filter(x => x !== a) : [...allergens, a])}
                    className={on ? 'filter-chip border-red-500 bg-red-50 text-red-700 hover:border-red-500' : 'filter-chip'}>
                    {pretty(a)}
                  </button>
                )
              })}
            </div>
            <h2 className="mt-8 font-bold">Usual spend per order</h2>
            <p className="text-sm text-ink/50">Genie double-checks with you before going over it.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {BUDGETS.map(b => <button key={b} onClick={() => setBudget(b)} className={budget === b ? 'filter-chip-on' : 'filter-chip'}>₹{b}</button>)}
              <input type="number" min={50} max={100000} aria-label="Custom budget" className="input w-28 py-1.5" value={budget} onChange={e => setBudget(Number(e.target.value) || 0)} />
            </div>
          </>
        )}
      </div>

      <div className="sticky bottom-0 border-t border-black/5 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-xl gap-2 px-4 py-4">
          <button className="btn-primary flex-1 py-3 text-base" onClick={next} disabled={busy || (step === 2 && budget < 50)}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : step < 2 ? 'Continue' : 'Start ordering'}
          </button>
        </div>
      </div>
    </div>
  )
}
