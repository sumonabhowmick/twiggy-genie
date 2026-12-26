import { useAuth } from '../context/AuthContext'
import type { Diet } from '../types'
import { pretty } from '../lib/food'

export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']
export const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish']
export const DIETS: { value: Diet; label: string }[] = [
  { value: 'nonveg', label: 'Eats everything' }, { value: 'veg', label: 'Vegetarian' },
  { value: 'eggetarian', label: 'Eggetarian' }, { value: 'jain', label: 'Jain' },
]

export interface ProfileForm { city: string; address: string; pincode: string; phone: string; diet: Diet; allergens: string[]; default_budget: number }

export function ProfileFields({ value, onChange, section }: { value: ProfileForm; onChange: (v: ProfileForm) => void; section: 'delivery' | 'food' }) {
  const budgetUnset = useAuth().user?.budget_set === false
  const set = (patch: Partial<ProfileForm>) => onChange({ ...value, ...patch })
  if (section === 'delivery') return (
    <div className="space-y-4">
      <div>
        <span className="label">City</span>
        <div className="flex flex-wrap gap-2">
          {CITIES.map(c => <button type="button" key={c} onClick={() => set({ city: c })} className={value.city === c ? 'filter-chip-on' : 'filter-chip'}>{c}</button>)}
        </div>
      </div>
      <p className="text-xs text-ink/50">Your delivery addresses, pincodes and contact numbers are in <b>Saved addresses</b> below. Changing city here only changes where you browse, and clears the current delivery address.</p>
    </div>
  )
  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="label">Diet</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {DIETS.map(d => (
            <button type="button" key={d.value} onClick={() => set({ diet: d.value })}
              className={`flex items-center justify-center rounded-xl border p-3 text-sm font-semibold transition ${value.diet === d.value ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-black/10 bg-white hover:border-black/20'}`}>
              {d.label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="label">Allergies <span className="font-normal text-ink/50">(we never add dishes that list these)</span></legend>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map(a => {
            const on = value.allergens.includes(a)
            return (
              <button type="button" key={a} aria-pressed={on}
                onClick={() => set({ allergens: on ? value.allergens.filter(x => x !== a) : [...value.allergens, a] })}
                className={on ? 'filter-chip border-red-500 bg-red-50 text-red-700 hover:border-red-500' : 'filter-chip'}>{pretty(a)}</button>
            )
          })}
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="budget">Usual budget per order (₹)</label>
        <input id="budget" type="number" min={50} max={100000} className="input max-w-40" value={value.default_budget}
          onChange={e => set({ default_budget: Number(e.target.value) })} required />
        <p className="mt-1 text-xs text-ink/50">{budgetUnset ? "Not set yet, so we won't warn you about price. Change it to get a check above your budget." : 'We ask again before placing an order above this.'}</p>
      </div>
    </div>
  )
}
