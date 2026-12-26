import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Lock, Minus, PartyPopper, Plus, Search, ShieldCheck, Users } from 'lucide-react'
import { api, ApiError, cachedApi } from '../services/api'
import type { Dish, GroupView } from '../types'
import { useToast } from '../context/ToastContext'
import { VegMark } from '../components/Badges'
import { Photo } from '../components/Photo'
import { coverPhoto, dishPhoto } from '../lib/food'
import { dishInfo } from '../lib/dishInfo'

/** What a friend sees after opening a group-order link: the host's restaurant menu and everyone's picks. */
export default function GroupPage() {
  const { token } = useParams()
  const toast = useToast()
  const [group, setGroup] = useState<GroupView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dishes, setDishes] = useState<Dish[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () => api<GroupView>(`/api/groups/${token}`).then(setGroup).catch(e => setError(e instanceof ApiError ? e.message : 'Could not open this group'))
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t) }, [token]) // eslint-disable-line react-hooks/exhaustive-deps
  const rid = group?.restaurant?.restaurant_id
  useEffect(() => { if (rid) cachedApi<{ dishes: Dish[] }>(`/api/restaurants/${rid}/menu?include_ineligible=true`).then(m => setDishes(m.dishes)).catch(() => {}) }, [rid])

  const me = group?.people.find(p => p.user_id === group.viewer_id)
  const myQty = (id: string) => me?.items.find(i => i.dish_id === id)?.quantity ?? 0
  const shown = useMemo(() => dishes.filter(d => !q || d.name.toLowerCase().includes(q.toLowerCase())), [dishes, q])

  async function setQty(dish: Dish, quantity: number) {
    setBusy(true)
    try { setGroup(await api<GroupView>(`/api/groups/${token}/items`, { method: 'POST', json: { dish_id: dish.dish_id, quantity } })) }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Could not update', 'error') }
    setBusy(false)
  }

  if (error) return <div className="mx-auto max-w-md p-10 text-center"><Users size={40} className="mx-auto text-ink/20" /><p className="mt-3 font-semibold">{error}</p><Link to="/home" className="mt-2 inline-block font-semibold text-brand-600">Go home</Link></div>
  if (!group) return <div className="mx-auto max-w-3xl space-y-4 px-4 py-8"><div className="skeleton h-32" /><div className="skeleton h-64" /></div>
  const editable = group.status === 'open'

  return (
    <div className="mx-auto grid max-w-5xl gap-5 px-4 pb-16 pt-6 lg:grid-cols-[1fr_320px]">
      <div>
        <div className="card overflow-hidden">
          <div className="relative h-32 bg-gradient-to-br from-brand-100 to-amber-100">
            <Photo src={coverPhoto(dishes)} alt="" className="absolute inset-0 h-full w-full" fallback={null} />
            <span className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
            <div className="absolute bottom-3 left-5 text-white">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide"><Users size={13} />Group order by {group.host_name}</p>
              <h1 className="text-2xl font-extrabold">{group.restaurant?.name}</h1>
            </div>
          </div>
          <p className="flex items-start gap-2 p-4 text-xs text-ink/60"><ShieldCheck size={15} className="shrink-0 text-green-700" />{group.note}</p>
        </div>

        {group.status === 'ordered' ? (
          <div className="card mt-4 flex flex-col items-center p-8 text-center"><PartyPopper size={36} className="text-brand-500" /><p className="mt-2 text-lg font-extrabold">{group.host_name} placed the order!</p><p className="text-sm text-ink/50">Your food is on its way.</p></div>
        ) : !editable ? (
          <p className="mt-4 flex items-center gap-2 rounded-xl bg-amber-50 p-4 text-sm text-amber-900"><Lock size={16} />{group.host_name} has locked the cart and is checking out.</p>
        ) : (
          <>
            <div className="relative mt-4">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/40" />
              <input className="input pl-9" placeholder="Search the menu" value={q} onChange={e => setQ(e.target.value)} aria-label="Search the menu" />
            </div>
            <div className="mt-2 divide-y divide-black/5">
              {shown.map(d => {
                const blocked = d.eligible === false, qty = myQty(d.dish_id)
                return (
                  <div key={d.dish_id} className={`flex items-center gap-3 py-3 ${blocked ? 'opacity-50' : ''}`}>
                    <Photo src={dishPhoto(d.name)} alt={d.name} className="h-16 w-16 shrink-0 rounded-xl" fallback={<span className="h-16 w-16 shrink-0 rounded-xl bg-black/5" />} />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 font-semibold"><VegMark type={d.veg_type} />{d.name}</p>
                      <p className="text-sm">₹{d.price}</p>
                      {dishInfo(d.name, group.restaurant?.cuisine).comboIncludes ? <p className="line-clamp-1 text-xs text-brand-700">Combo: {dishInfo(d.name, group.restaurant?.cuisine).comboIncludes!.join(' + ')}</p>
                        : dishInfo(d.name).description && <p className="line-clamp-1 text-xs text-ink/50">{dishInfo(d.name).description}</p>}
                      {blocked && <p className="text-xs text-red-600">{d.ineligible_reasons?.join(' ')}</p>}
                    </div>
                    {!blocked && (qty === 0
                      ? <button disabled={busy} onClick={() => setQty(d, 1)} className="w-20 rounded-lg border border-black/10 py-1.5 text-sm font-extrabold text-green-700 shadow-sm hover:bg-green-50">ADD</button>
                      : <span className="flex w-20 items-center justify-between rounded-lg border border-black/10 text-green-700 shadow-sm">
                          <button aria-label="Remove one" disabled={busy} className="px-2 py-1.5" onClick={() => setQty(d, qty - 1)}><Minus size={13} strokeWidth={3} /></button>
                          <span className="text-sm font-extrabold">{qty}</span>
                          <button aria-label="Add one" disabled={busy} className="px-2 py-1.5" onClick={() => setQty(d, qty + 1)}><Plus size={13} strokeWidth={3} /></button>
                        </span>)}
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>

      <aside className="card h-fit p-5 lg:sticky lg:top-20">
        <h2 className="font-extrabold">Everyone's picks</h2>
        <ul className="mt-3 space-y-3 text-sm">
          {group.people.map(p => (
            <li key={p.user_id}>
              <p className="flex justify-between font-semibold"><span>{p.name}{p.is_host && <span className="font-normal text-ink/40"> (host)</span>}{p.user_id === group.viewer_id && <span className="font-normal text-brand-600"> (you)</span>}</span><span>₹{p.subtotal}</span></p>
              <p className="text-xs text-ink/50">{p.items.length ? p.items.map(i => `${i.quantity} × ${i.name}`).join(', ') : 'Nothing yet'}</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 flex justify-between border-t border-black/5 pt-3 font-extrabold"><span>Item total</span><span>₹{group.subtotal}</span></p>
        <p className="mt-1 text-xs text-ink/40">Delivery, offers and payment are handled by {group.host_name} at checkout.</p>
      </aside>
    </div>
  )
}
