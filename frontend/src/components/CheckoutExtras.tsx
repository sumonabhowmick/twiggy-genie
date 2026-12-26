import { useEffect, useMemo, useState } from 'react'
import { CalendarClock, Check, Copy, HandHeart, Lock, Users, Zap } from 'lucide-react'
import { api, ApiError } from '../services/api'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import type { Cart, GroupView } from '../types'

const TIPS = [20, 30, 50, 100]

export function TipPicker({ cart }: { cart: Cart }) {
  const { setCart, busy } = useCart()
  const toast = useToast()
  async function set(amount: number) {
    try { setCart(await api<Cart>('/api/cart/tip', { method: 'POST', json: { amount } })) }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Could not update tip', 'error') }
  }
  return (
    <div className="card p-5">
      <h2 className="flex items-center gap-2 font-extrabold"><HandHeart size={18} className="text-brand-500" />Tip your delivery partner</h2>
      <p className="mt-1 text-xs text-ink/50">100% of the tip goes to them. Optional.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {TIPS.map(t => (
          <button key={t} disabled={busy} onClick={() => set(cart.tip_amount === t ? 0 : t)} className={cart.tip_amount === t ? 'filter-chip-on' : 'filter-chip'}>
            {cart.tip_amount === t && <Check size={13} />}₹{t}{t === 30 && <span className="text-[10px] font-bold text-brand-600">MOST TIPPED</span>}
          </button>
        ))}
        {cart.tip_amount > 0 && <button className="filter-chip text-ink/50" onClick={() => set(0)}>No tip</button>}
      </div>
    </div>
  )
}

/** Next 30-minute slots inside the restaurant's hours, at least 45 min away, today and tomorrow. */
function slots(openHours: string): Date[] {
  const [start, end] = openHours.split('-').map(t => t.trim().split(':').map(Number))
  const out: Date[] = []
  const earliest = Date.now() + 45 * 60 * 1000
  for (let day = 0; day < 2; day++) {
    for (let mins = 0; mins < 24 * 60; mins += 30) {
      const d = new Date(); d.setDate(d.getDate() + day); d.setHours(0, mins, 0, 0)
      const m = d.getHours() * 60 + d.getMinutes()
      const s = start[0] * 60 + start[1], e = end[0] * 60 + end[1]
      const open = s <= e ? m >= s && m <= e : m >= s || m <= e
      if (open && d.getTime() >= earliest) out.push(d)
    }
  }
  return out
}

export function SchedulePicker({ cart }: { cart: Cart }) {
  const { setCart, busy } = useCart()
  const toast = useToast()
  const options = useMemo(() => slots(cart.restaurant?.open_hours ?? '00:00-23:59'), [cart.restaurant?.open_hours])
  const [day, setDay] = useState(0)
  const [picking, setPicking] = useState(false)
  const scheduled = cart.scheduled_for ? new Date(cart.scheduled_for) : null
  const dayOpts = options.filter(o => o.toDateString() === new Date(Date.now() + day * 864e5).toDateString())

  async function set(when: Date | null) {
    try { setCart(await api<Cart>('/api/cart/schedule', { method: 'POST', json: { scheduled_for: when?.toISOString() ?? null } })); setPicking(false) }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Could not schedule', 'error') }
  }
  const fmt = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

  return (
    <div className="card p-5">
      <h2 className="flex items-center gap-2 font-extrabold"><CalendarClock size={18} className="text-brand-500" />Delivery time</h2>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button disabled={busy} onClick={() => set(null)} className={`rounded-xl border p-3 text-left text-sm ${!scheduled && !picking ? 'border-brand-500 bg-brand-50' : 'border-black/10'}`}>
          <span className="flex items-center gap-1.5 font-bold"><Zap size={14} />Now</span><span className="text-xs text-ink/50">{cart.eta_minutes ? `~${cart.eta_minutes} min` : 'As soon as possible'}</span>
        </button>
        <button onClick={() => setPicking(true)} className={`rounded-xl border p-3 text-left text-sm ${scheduled || picking ? 'border-brand-500 bg-brand-50' : 'border-black/10'}`}>
          <span className="flex items-center gap-1.5 font-bold"><CalendarClock size={14} />Schedule</span>
          <span className="text-xs text-ink/50">{scheduled ? `${scheduled.toDateString() === new Date().toDateString() ? 'Today' : 'Tomorrow'}, ${fmt(scheduled)}` : 'Pick a time'}</span>
        </button>
      </div>
      {picking && (
        <div className="mt-3 animate-fade-in">
          <div className="flex gap-2">{['Today', 'Tomorrow'].map((l, i) => <button key={l} onClick={() => setDay(i)} className={day === i ? 'filter-chip-on' : 'filter-chip'}>{l}</button>)}</div>
          <div className="mt-2 grid max-h-40 grid-cols-3 gap-1.5 overflow-y-auto sm:grid-cols-4">
            {dayOpts.length ? dayOpts.map(o => (
              <button key={o.toISOString()} disabled={busy} onClick={() => set(o)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-semibold ${scheduled?.getTime() === o.getTime() ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-black/10 hover:border-black/20'}`}>{fmt(o)}</button>
            )) : <p className="col-span-full text-xs text-ink/50">No slots left {day ? 'tomorrow' : 'today'}. Restaurant hours: {cart.restaurant?.open_hours}.</p>}
          </div>
        </div>
      )}
    </div>
  )
}

export function GroupOrderCard() {
  const toast = useToast()
  const { refresh } = useCart()
  const [group, setGroup] = useState<GroupView | null | undefined>(undefined)
  const load = () => api<{ group: GroupView | null }>('/api/groups/active').then(r => setGroup(r.group)).catch(() => setGroup(null))
  useEffect(() => { load() }, [])
  useEffect(() => {  // live updates while friends are adding
    if (!group) return
    const t = setInterval(() => { load(); refresh() }, 5000)
    return () => clearInterval(t)
  }, [group?.token]) // eslint-disable-line react-hooks/exhaustive-deps

  const link = group ? `${window.location.origin}/group/${group.token}` : ''
  async function start() {
    try { setGroup(await api<GroupView>('/api/groups', { method: 'POST' })) } catch (e) { toast(e instanceof ApiError ? e.message : 'Could not start a group order', 'error') }
  }
  async function status(s: string) {
    try { const r = await api<GroupView>(`/api/groups/${group!.token}/status`, { method: 'POST', json: { status: s } }); setGroup(s === 'closed' ? null : r) }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Failed', 'error') }
  }
  function copy() { navigator.clipboard?.writeText(link).catch(() => {}); toast('Link copied. Share it with your friends!') }

  if (group === undefined) return null
  return (
    <div className="card p-5">
      <h2 className="flex items-center gap-2 font-extrabold"><Users size={18} className="text-brand-500" />Group order</h2>
      {!group ? (
        <>
          <p className="mt-1 text-sm text-ink/60">Ordering with friends? Share a link and everyone adds what they want to this cart.</p>
          <button className="btn-outline mt-3" onClick={start}><Users size={15} />Start group order</button>
        </>
      ) : (
        <>
          <div className="mt-3 flex gap-2">
            <input readOnly value={link} className="input bg-cream font-mono text-xs" aria-label="Group order link" onFocus={e => e.currentTarget.select()} />
            <button className="btn-primary shrink-0" onClick={copy}><Copy size={15} />Copy</button>
          </div>
          <ul className="mt-3 space-y-2 text-sm">
            {group.people.map(p => (
              <li key={p.user_id} className="flex items-start justify-between gap-2">
                <span><b>{p.name}</b>{p.is_host && <span className="text-ink/40"> (you)</span>}
                  <span className="block text-xs text-ink/50">{p.items.length ? p.items.map(i => `${i.quantity} × ${i.name}`).join(', ') : 'Nothing yet'}</span></span>
                <span className="font-semibold">₹{p.subtotal}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            {group.status === 'open'
              ? <button className="btn-outline py-1.5" onClick={() => status('locked')}><Lock size={14} />Lock cart</button>
              : <button className="btn-outline py-1.5" onClick={() => status('open')}>Reopen for friends</button>}
            <button className="btn-ghost py-1.5 text-red-600" onClick={() => status('closed')}>End group</button>
          </div>
          {group.status === 'locked' && <p className="mt-2 text-xs text-ink/50">Locked: friends can't change items now. Review and place the order below.</p>}
        </>
      )}
    </div>
  )
}
