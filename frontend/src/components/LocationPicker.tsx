import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, LocateFixed, MapPin, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { api, ApiError } from '../services/api'
import type { Profile, SavedAddress } from '../types'
import { CITIES } from './ProfileFields'
import { AddressForm } from './AddressForm'
import { ADDRESS_ICON, AddressLine } from './AddressBook'

/** "Deliver to" menu: pick a saved address, add one (with location detection), or just browse another city. */
export function LocationPicker() {
  const { user, setUser } = useAuth()
  const { refresh } = useCart()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<SavedAddress[]>([])
  const [form, setForm] = useState<null | { detect: boolean }>(null)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => { if (user) api<{ addresses: SavedAddress[] }>('/api/addresses').then(r => setSaved(r.addresses)).catch(() => {}) }, [open, user?.address, user?.city]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  if (!user) return null
  const isCurrent = (a: SavedAddress) => user.address === a.address && user.city === a.city
  const current = saved.find(isCurrent)

  async function run(fn: () => Promise<Profile>, ok: string) {
    setBusy(true)
    try { setUser(await fn()); await refresh(); toast(ok); setOpen(false); window.dispatchEvent(new Event('twiggy:location')) }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Something went wrong', 'error') }
    setBusy(false)
  }
  async function remove(a: SavedAddress) {
    try {
      setSaved((await api<{ addresses: SavedAddress[] }>(`/api/addresses/${a.id}`, { method: 'DELETE' })).addresses)
      if (isCurrent(a)) setUser(await api<Profile>('/api/auth/me'))
    } catch { /* ignore */ }
  }

  // Saved label ("Home") when known; otherwise the first part of the address that isn't just a house number.
  const fallback = user.address.split(',').map(x => x.trim()).find(x => x && !/^[\w-]{0,6}\d[\w-]*$/.test(x)) ?? user.address.split(',')[0]
  const heading = user.address ? `${current?.label ?? fallback}, ${user.city}` : user.city
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(o => !o)} className="flex max-w-[240px] items-center gap-1.5 rounded-lg px-2 py-1 text-left hover:bg-black/5" aria-expanded={open}>
        <MapPin size={16} className="shrink-0 text-brand-500" />
        <span className="min-w-0">
          <span className="block text-[11px] leading-none text-ink/50">{user.address ? 'Deliver to' : 'Browsing'}</span>
          <span className="block truncate text-sm font-semibold">{heading}</span>
        </span>
        <ChevronDown size={14} className={`shrink-0 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="card absolute left-0 top-full z-50 mt-2 max-h-[80vh] w-[22rem] animate-slide-up overflow-y-auto p-4">
          <button className="flex w-full items-center gap-2 rounded-xl border border-brand-200 px-3 py-2.5 text-sm font-bold text-brand-600 hover:bg-brand-50" onClick={() => { setForm({ detect: true }); setOpen(false) }}>
            <LocateFixed size={16} />Use my current location
          </button>
          <button className="mt-2 flex w-full items-center gap-2 rounded-xl border border-black/10 px-3 py-2.5 text-sm font-semibold hover:bg-black/5" onClick={() => { setForm({ detect: false }); setOpen(false) }}>
            <Plus size={16} className="text-brand-500" />Add new address
          </button>

          {saved.length > 0 && (
            <>
              <p className="mt-4 text-xs font-bold uppercase tracking-wide text-ink/40">Saved addresses ({saved.length})</p>
              <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto overscroll-contain pr-1">
                {saved.map(a => {
                  const Icon = ADDRESS_ICON[a.label] ?? MapPin, cur = isCurrent(a)
                  return (
                    <li key={a.id} className={`flex items-start gap-2 rounded-xl border p-2.5 ${cur ? 'border-brand-500 bg-brand-50' : 'border-black/10 hover:bg-black/[0.02]'}`}>
                      <Icon size={16} className="mt-0.5 shrink-0 text-brand-500" />
                      <button className="min-w-0 flex-1 text-left" disabled={busy || cur} onClick={() => run(() => api<Profile>(`/api/addresses/${a.id}/use`, { method: 'POST' }), `Delivering to ${a.label}`)}>
                        <span className="flex items-center gap-1 text-sm font-bold">{a.label}<span className="font-normal text-ink/45">· {a.city}</span>{cur && <Check size={13} className="text-brand-600" />}</span>
                        <AddressLine a={a} compact />
                      </button>
                      <button aria-label={`Delete ${a.label} address`} className="p-1 text-ink/30 hover:text-red-600" onClick={() => remove(a)}><Trash2 size={14} /></button>
                    </li>
                  )
                })}
              </ul>
            </>
          )}

          <p className="mt-4 text-xs font-bold uppercase tracking-wide text-ink/40">Just browsing another city?</p>
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {CITIES.map(c => (
              <button key={c} disabled={busy || (c === user.city && !user.address)}
                onClick={() => run(() => api<Profile>('/api/profile', { method: 'PATCH', json: { city: c } }), `Showing restaurants in ${c}. Add an address there to order.`)}
                className={c === user.city ? 'filter-chip-on justify-center px-2 text-xs' : 'filter-chip justify-center px-2 text-xs'}>{c}</button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-ink/45">Switching city clears your current delivery address.</p>
        </div>
      )}
      {form && <AddressForm autoDetect={form.detect} onClose={() => setForm(null)} />}
    </div>
  )
}
