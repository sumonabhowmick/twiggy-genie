import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Briefcase, Check, Heart, Home, Loader2, LocateFixed, MapPin, X } from 'lucide-react'
import { api, ApiError } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { useGeolocation } from '../hooks/useGeolocation'
import type { Profile, SavedAddress } from '../types'

type Label = 'Home' | 'Work' | 'Friends & Family' | 'Other'
const LABELS: { value: Label; icon: typeof Home }[] = [
  { value: 'Home', icon: Home }, { value: 'Work', icon: Briefcase }, { value: 'Friends & Family', icon: Heart }, { value: 'Other', icon: MapPin },
]
interface PinInfo { pincode: string; city: string; area: string | null; latitude: number; longitude: number; precise: boolean }

/** "Add delivery address" sheet. Every address needs a pincode (which identifies its location), a house/flat number,
 * an area and a contact phone. "Detect my location" pins the exact spot when you're at the address. */
export function AddressForm({ onClose, onSaved, autoDetect = false }: { onClose: () => void; onSaved?: (list: SavedAddress[]) => void; autoDetect?: boolean }) {
  const { user, setUser } = useAuth()
  const { refresh } = useCart()
  const toast = useToast()
  const geo = useGeolocation()
  const [gps, setGps] = useState<{ latitude: number; longitude: number } | null>(null)
  const [pincode, setPincode] = useState('')
  const [pin, setPin] = useState<PinInfo | null>(null)
  const [pinError, setPinError] = useState<string | null>(null)
  const [pinLoading, setPinLoading] = useState(false)
  const [house, setHouse] = useState('')
  const [area, setArea] = useState('')
  const [landmark, setLandmark] = useState('')
  const [receiver, setReceiver] = useState(user?.name ?? '')
  const [phone, setPhone] = useState(user?.phone?.replace(/^\+91/, '') ?? '')
  const [label, setLabel] = useState<Label>('Home')
  const [customName, setCustomName] = useState('')  // "Save as" name for an Other address, e.g. Gym
  const finalLabel = label === 'Other' && customName.trim() ? customName.trim().replace(/\s+/g, ' ') : label
  const [busy, setBusy] = useState(false)

  // After detecting: is this spot in a city we serve? If yes, pre-fill its pincode and area; if not, say so.
  const [outside, setOutside] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [detectedCity, setDetectedCity] = useState<string | null>(null)
  async function detect() {
    setOutside(null)
    const c = await geo.locate()
    if (!c) return
    setChecking(true)
    try {
      const r = await api<{ served: boolean; city: string | null; place: string | null; pincode: string | null; area: string | null }>(
        `/api/geo/reverse?lat=${c.latitude}&lng=${c.longitude}`)
      if (!r.served) {
        setGps(null); setDetectedCity(null)
        setOutside(`Twiggy doesn't deliver to ${r.place ?? 'your current location'} yet. We deliver in Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune: you can still add an address in one of these cities below.`)
        return
      }
      setGps(c); setDetectedCity(r.city)
      if (r.area && !area.trim()) setArea(r.area)
      if (r.pincode) setPincode(r.pincode)
    } catch { setGps(c) }  // lookup unavailable: keep the exact spot; the pincode is still checked on save
    finally { setChecking(false) }
  }
  useEffect(() => { if (autoDetect) detect() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Identify the location as soon as a full pincode is typed.
  useEffect(() => {
    setPin(null); setPinError(null)
    if (!/^[1-9]\d{5}$/.test(pincode)) return
    let cancelled = false
    setPinLoading(true)
    api<PinInfo>(`/api/geo/pincode/${pincode}`)
      .then(r => { if (!cancelled) { setPin(r); if (!area && r.area) setArea(r.area) } })
      .catch(e => { if (!cancelled) setPinError(e instanceof ApiError ? e.message : 'Could not check this pincode') })
      .finally(() => { if (!cancelled) setPinLoading(false) })
    return () => { cancelled = true }
  }, [pincode]) // eslint-disable-line react-hooks/exhaustive-deps

  const valid = pin && house.trim() && area.trim().length >= 3 && /^[6-9]\d{9}$/.test(phone.replace(/\D/g, '').slice(-10))

  async function save() {
    if (!valid) return
    setBusy(true)
    try {
      const list = (await api<{ addresses: SavedAddress[] }>('/api/addresses', { method: 'POST', json: {
        label: finalLabel, house, area, landmark: landmark || null, receiver_name: receiver || null, phone, pincode, ...(gps ?? {}),
      } })).addresses
      const created = [...list].reverse().find(a => a.label === finalLabel && a.pincode === pincode && a.house === house.trim())
      if (created) setUser(await api<Profile>(`/api/addresses/${created.id}/use`, { method: 'POST' }))
      await refresh()
      toast(`${finalLabel} address saved. Delivering here.`)
      onSaved?.(list); onClose()
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Could not save this address', 'error') }
    setBusy(false)
  }

  // Rendered into <body> so no parent (animations, sticky bars) can sit on top of it.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex animate-fade-in items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="Add delivery address">
      <div className="card flex max-h-[92vh] w-full max-w-md animate-slide-up flex-col rounded-b-none sm:rounded-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-black/5 px-5 py-4">
          <h2 className="text-lg font-extrabold">Add delivery address</h2>
          <button type="button" className="btn-ghost px-2" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Location */}
          <div className="rounded-2xl bg-cream p-4">
            <button type="button" onClick={detect} disabled={geo.locating || checking}
              className="flex w-full items-center gap-2 rounded-xl border border-brand-200 bg-white px-3 py-2.5 text-sm font-bold text-brand-600 hover:bg-brand-50">
              {geo.locating || checking ? <Loader2 size={16} className="animate-spin" /> : <LocateFixed size={16} />}
              {checking ? 'Checking your location…' : gps ? `Location detected${detectedCity ? ` · ${detectedCity}` : ''}` : 'Detect my current location'}
              {gps && <Check size={16} className="ml-auto text-green-600" />}
            </button>
            {geo.error && <p className="mt-1 text-xs text-red-600">{geo.error}</p>}
            {outside && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{outside}</p>}
            <p className="mt-2 text-xs text-ink/50">{gps ? 'Pincode filled in from your location. Distances and delivery time will use this exact spot.' : "Not at this address right now? Skip this. We'll locate it from the area and pincode you enter."}</p>

            <label className="label mt-3" htmlFor="af-pin">Pincode *</label>
            <input id="af-pin" inputMode="numeric" maxLength={6} className="input" placeholder="6-digit pincode" value={pincode}
              onChange={e => setPincode(e.target.value.replace(/\D/g, ''))} />
            {pinLoading && <p className="mt-1 flex items-center gap-1 text-xs text-ink/50"><Loader2 size={12} className="animate-spin" />Finding this pincode…</p>}
            {pin && (
              <p className="mt-1.5 flex items-start gap-1.5 text-sm font-semibold text-green-700">
                <MapPin size={15} className="mt-0.5 shrink-0" />{[pin.area, pin.city].filter(Boolean).join(', ')} {pin.pincode}
                {!pin.precise && <span className="font-normal text-ink/50"> (approximate)</span>}
              </p>
            )}
            {pinError && <p className="mt-1 text-xs text-red-600">{pinError}</p>}
          </div>

          {/* Address */}
          <div>
            <label className="label" htmlFor="af-house">House / Flat / Floor no. *</label>
            <input id="af-house" className="input" placeholder="e.g. Flat 302, 3rd floor" value={house} onChange={e => setHouse(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="af-area">Apartment / Road / Area *</label>
            <input id="af-area" className="input" placeholder="e.g. Prestige Lakeside, 100ft Road, Indiranagar" value={area} onChange={e => setArea(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="af-landmark">Landmark <span className="font-normal text-ink/40">(optional)</span></label>
            <input id="af-landmark" className="input" placeholder="e.g. Near City Hospital" value={landmark} onChange={e => setLandmark(e.target.value)} />
          </div>

          {/* Receiver */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="af-name">Receiver's name</label>
              <input id="af-name" className="input" value={receiver} onChange={e => setReceiver(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="af-phone">Phone number *</label>
              <div className="flex items-center rounded-xl border border-black/10 bg-white focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100">
                <span className="pl-3 text-sm text-ink/50">+91</span>
                <input id="af-phone" type="tel" inputMode="numeric" maxLength={10} className="w-full bg-transparent px-2 py-2.5 text-sm outline-none" placeholder="10 digits"
                  value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, ''))} />
              </div>
            </div>
          </div>

          {/* Save as */}
          <div>
            <p className="label">Save as</p>
            <div className="flex flex-wrap gap-2">
              {LABELS.map(({ value, icon: Icon }) => (
                <button key={value} type="button" onClick={() => setLabel(value)} className={label === value ? 'filter-chip-on' : 'filter-chip'}><Icon size={14} />{value}</button>
              ))}
            </div>
            {label === 'Other' && (
              <div className="mt-3">
                <label className="label" htmlFor="af-label">Save as</label>
                <input id="af-label" className="input" maxLength={20} placeholder="e.g. Gym, Mom's place, Hostel" value={customName}
                  onChange={e => setCustomName(e.target.value)} autoFocus />
                <p className="mt-1 text-xs text-ink/45">Optional. Leave empty to save it as "Other".</p>
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-black/5 p-4">
          <button type="button" className="btn-primary w-full py-3 text-base" disabled={!valid || busy} onClick={save}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : 'Save address & proceed'}
          </button>
          <p className="mt-2 text-center text-[10px] text-ink/35">Pincode locations © OpenStreetMap contributors</p>
        </div>
      </div>
    </div>,
    document.body,
  )
}
