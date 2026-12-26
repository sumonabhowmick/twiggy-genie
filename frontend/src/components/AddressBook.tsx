import { useEffect, useState } from 'react'
import { Briefcase, Heart, Home, LocateFixed, MapPin, Phone, Plus, Trash2 } from 'lucide-react'
import { api, ApiError } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import type { Profile, SavedAddress } from '../types'
import { formatAddress, formatPhone } from '../lib/food'
import { AddressForm } from './AddressForm'

export const ADDRESS_ICON = { Home, Work: Briefcase, 'Friends & Family': Heart, Other: MapPin }

/** One saved address, shown the same way everywhere. */
export function AddressLine({ a, compact }: { a: SavedAddress; compact?: boolean }) {
  return (
    <>
      <span className={`block ${compact ? 'line-clamp-2 text-xs' : 'text-sm'} text-ink/70`}>{formatAddress(a.address, a.city, a.pincode)}</span>
      {!compact && (a.receiver_name || a.phone) && (
        <span className="flex items-center gap-1 text-xs text-ink/50"><Phone size={11} />{[a.receiver_name, formatPhone(a.phone)].filter(Boolean).join(' · ')}</span>
      )}
      {!compact && a.location_source && <span className={`flex items-center gap-1 text-xs ${a.location_source === 'gps' || a.location_source === 'address' ? 'text-green-700' : 'text-ink/45'}`}><LocateFixed size={11} />{({ gps: 'Exact location (GPS)', address: 'Located from street address', pincode: 'Located from pincode area', approximate: 'Approximate location' } as const)[a.location_source]}</span>}
    </>
  )
}

/** Saved delivery addresses. Pick one to deliver there; add new ones with the full address form. */
export function AddressBook({ title = 'Deliver to' }: { title?: string }) {
  const { user, setUser } = useAuth()
  const { refresh } = useCart()
  const toast = useToast()
  const [saved, setSaved] = useState<SavedAddress[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = () => api<{ addresses: SavedAddress[] }>('/api/addresses').then(r => setSaved(r.addresses)).catch(() => setSaved([]))
  useEffect(() => { load() }, [])
  const isCurrent = (a: SavedAddress) => a.address === user!.address && a.city === user!.city

  async function use(a: SavedAddress) {
    setBusy(true)
    try { setUser(await api<Profile>(`/api/addresses/${a.id}/use`, { method: 'POST' })); await refresh(); toast(`Delivering to ${a.label}`) }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Could not switch address', 'error') }
    setBusy(false)
  }
  async function remove(a: SavedAddress) {
    try {
      setSaved((await api<{ addresses: SavedAddress[] }>(`/api/addresses/${a.id}`, { method: 'DELETE' })).addresses)
      if (isCurrent(a)) setUser(await api<Profile>('/api/auth/me'))
    } catch { /* ignore */ }
  }

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-extrabold"><MapPin size={18} className="text-brand-500" />{title}</h2>
        <button type="button" className="flex items-center gap-1 text-sm font-semibold text-brand-600" onClick={() => setAdding(true)}><Plus size={14} />Add new address</button>
      </div>
      <ul className="mt-3 max-h-[26rem] space-y-2 overflow-y-auto overscroll-contain pr-1">
        {saved === null ? <li className="skeleton h-14" /> : saved.map(a => {
          const Icon = ADDRESS_ICON[a.label] ?? MapPin, current = isCurrent(a)
          return (
            <li key={a.id} className={`flex items-start gap-3 rounded-xl border p-3 ${current ? 'border-brand-500 bg-brand-50' : 'border-black/10'}`}>
              <Icon size={18} className="mt-0.5 shrink-0 text-brand-500" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{a.label}{current && <span className="ml-1.5 text-xs font-semibold text-brand-600">· delivering here</span>}</p>
                <AddressLine a={a} />
              </div>
              {!current && <button type="button" className="btn-outline shrink-0 py-1.5 text-xs" disabled={busy} onClick={() => use(a)}>Deliver here</button>}
              <button type="button" aria-label={`Delete ${a.label} address`} className="p-1 text-ink/30 hover:text-red-600" onClick={() => remove(a)}><Trash2 size={14} /></button>
            </li>
          )
        })}
        {saved?.length === 0 && (
          <li>
            <button type="button" onClick={() => setAdding(true)} className="w-full rounded-xl border border-dashed border-brand-300 p-4 text-sm font-semibold text-brand-600 hover:bg-brand-50">
              Add a delivery address to place orders
            </button>
          </li>
        )}
      </ul>
      {adding && <AddressForm onClose={() => setAdding(false)} onSaved={list => setSaved(list)} />}
    </div>
  )
}
