import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bike, Check, Crown, Loader2, Percent, Sparkles } from 'lucide-react'
import { api, ApiError } from '../services/api'
import type { Membership, Profile } from '../types'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'

const ICONS = [Bike, Percent, Sparkles]

/** Twiggy One: a demo membership (no payment) that waives delivery above a threshold and unlocks ONE20. */
export default function OnePage() {
  const { setUser } = useAuth()
  const { refresh } = useCart()
  const toast = useToast()
  const [m, setM] = useState<Membership | null>(null)
  const [plan, setPlan] = useState('quarterly')
  const [busy, setBusy] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)

  useEffect(() => { api<Membership>('/api/membership').then(setM).catch(() => {}) }, [])

  async function act(path: string, body?: unknown, ok?: string) {
    setBusy(true)
    try {
      setM(await api<Membership>(path, { method: 'POST', json: body ?? {} }))
      setUser(await api<Profile>('/api/auth/me')); refresh()
      if (ok) toast(ok)
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Something went wrong', 'error') }
    setBusy(false); setConfirmCancel(false)
  }

  if (!m) return <div className="mx-auto max-w-3xl space-y-4 px-4 py-8"><div className="skeleton h-56" /><div className="skeleton h-40" /></div>

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-6">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-zinc-900 via-zinc-800 to-amber-900 p-8 text-white">
        <span className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-amber-400/20 blur-2xl" />
        <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-3 py-1 text-xs font-black uppercase tracking-wider"><Crown size={13} strokeWidth={3} />Twiggy One</span>
        {m.active ? (
          <>
            <h1 className="relative mt-4 text-3xl font-extrabold tracking-tight">You're a One member</h1>
            <p className="relative mt-1 text-white/70">Your {m.plan} plan is active until <b className="text-white">{new Date(m.expires_at!).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</b>.</p>
            <div className="relative mt-6 inline-flex flex-col rounded-2xl bg-white/10 px-5 py-3">
              <span className="text-xs uppercase tracking-wide text-white/60">Saved with Twiggy so far</span>
              <span className="text-3xl font-extrabold text-amber-300">₹{m.total_savings ?? 0}</span>
            </div>
          </>
        ) : (
          <>
            <h1 className="relative mt-4 text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">Free delivery.<br />Extra savings. Every order.</h1>
            <p className="relative mt-2 max-w-md text-white/70">Join Twiggy One and stop paying for delivery on orders above ₹{m.free_delivery_threshold}.</p>
          </>
        )}
      </section>

      <section className="mt-6 grid gap-3 sm:grid-cols-3">
        {m.benefits.map((b, i) => {
          const Icon = ICONS[i] ?? Sparkles
          return (
            <div key={b} className="card p-5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><Icon size={20} /></span>
              <p className="mt-3 text-sm font-semibold">{b}</p>
            </div>
          )
        })}
      </section>

      {!m.active ? (
        <section className="card mt-6 p-6">
          <h2 className="text-lg font-extrabold">Choose your plan</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {m.plans.map(p => (
              <button key={p.plan} onClick={() => setPlan(p.plan)}
                className={`relative rounded-2xl border-2 p-5 text-left transition ${plan === p.plan ? 'border-amber-500 bg-amber-50/60' : 'border-black/10 hover:border-black/20'}`}>
                {p.best_value && <span className="absolute -top-2.5 right-4 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black uppercase text-white">Best value</span>}
                <span className="flex items-center justify-between">
                  <span className="font-bold">{p.label}</span>
                  {plan === p.plan && <Check size={18} className="text-amber-600" />}
                </span>
                <span className="mt-1 block text-2xl font-extrabold">₹{p.price}</span>
                <span className="text-xs text-ink/50">₹{Math.round(p.price / (p.days / 30))}/month</span>
              </button>
            ))}
          </div>
          <button className="btn mt-5 w-full bg-gradient-to-r from-amber-500 to-orange-500 py-3.5 text-base text-white shadow-lg shadow-amber-500/30 hover:from-amber-600 hover:to-orange-600" disabled={busy}
            onClick={() => act('/api/membership/join', { plan }, 'Welcome to Twiggy One!')}>
            {busy ? <Loader2 size={18} className="animate-spin" /> : <><Crown size={18} />Join Twiggy One</>}
          </button>
          <p className="mt-2 text-center text-xs text-ink/40">Demo membership: activates instantly, no payment taken. Cancel anytime.</p>
        </section>
      ) : (
        <section className="card mt-6 flex flex-wrap items-center gap-3 p-5">
          <p className="flex-1 text-sm text-ink/60">Benefits apply automatically at checkout. Use code <b className="font-mono text-ink">ONE20</b> for extra savings.</p>
          <Link to="/restaurants" className="btn-primary">Order now</Link>
          <button className="btn-ghost text-red-600" onClick={() => setConfirmCancel(true)}>Cancel membership</button>
        </section>
      )}

      {confirmCancel && (
        <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true">
          <div className="card w-full max-w-sm animate-slide-up p-5">
            <h2 className="text-lg font-bold">Cancel Twiggy One?</h2>
            <p className="mt-1 text-sm text-ink/60">You'll pay delivery fees again and lose member-only coupons right away.</p>
            <div className="mt-5 flex gap-2">
              <button className="btn-outline flex-1" onClick={() => setConfirmCancel(false)}>Keep One</button>
              <button className="btn flex-1 bg-red-600 text-white hover:bg-red-700" disabled={busy} onClick={() => act('/api/membership/cancel', undefined, 'Membership cancelled')}>Cancel it</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
