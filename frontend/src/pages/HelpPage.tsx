import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Bike, ChevronDown, ChevronRight, CircleHelp, CreditCard, Crown, Headset, Loader2, MapPin, Package, Send, ShieldCheck, Tag, Users } from 'lucide-react'
import { api, ApiError } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type { Order } from '../types'
import { Photo } from '../components/Photo'
import { coverPhoto, pretty } from '../lib/food'

interface Ticket { id: string; category: string; category_label: string; message: string; status: string; reply: string; created_at: string; restaurant_name: string | null; order_id: string | null }
type Msg = { from: 'bot' | 'me' | 'divider'; text: string }
type Option = { label: string; category: string; needsItems?: boolean; freeText?: boolean }

const ACTIVE = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY']

function optionsFor(o: Order): Option[] {
  if (ACTIVE.includes(o.status)) return [
    { label: 'Where is my order?', category: 'late_delivery' },
    { label: 'I want to cancel my order', category: 'cancel' },
    { label: 'Change delivery address or phone', category: 'account' },
    { label: 'Something else', category: 'other', freeText: true },
  ]
  if (o.status === 'CANCELLED') return [
    { label: 'Payment or refund', category: 'payment' },
    { label: 'Something else', category: 'other', freeText: true },
  ]
  return [
    { label: 'Item(s) missing', category: 'missing_item', needsItems: true },
    { label: 'Wrong item(s) delivered', category: 'wrong_item', needsItems: true },
    { label: 'Food quality or quantity issue', category: 'quality', needsItems: true },
    { label: 'Allergy or diet concern', category: 'allergy' },
    { label: 'Payment or refund', category: 'payment' },
    { label: 'Something else', category: 'other', freeText: true },
  ]
}

const TOPICS: { icon: typeof Crown; title: string; faqs: [string, string][] }[] = [
  { icon: Bike, title: 'Orders & delivery', faqs: [
    ['How is the delivery time calculated?', 'Prep time of the dish plus travel time from the restaurant to your address. Share your current location in the address form for the most accurate time.'],
    ['Can I cancel my order?', 'Yes, free of charge until the rider picks it up. Open the order and tap "Cancel order", or choose the order above and pick "I want to cancel".'],
    ['Can I order from a restaurant in another city?', 'No. Restaurants deliver only within their own city. Switch your delivery address to order from another city.'],
  ] },
  { icon: CreditCard, title: 'Payments & refunds', faqs: [
    ['How do I pay?', 'Twiggy is a demo: every order is pay-on-delivery and no payment is ever taken.'],
    ['How do refunds work?', 'In a live app, refunds for missing or wrong items go back to your payment method. In this demo nothing is charged, so nothing needs refunding.'],
  ] },
  { icon: Tag, title: 'Offers & Twiggy One', faqs: [
    ['How do I apply a coupon?', 'In your cart, open "Offers & benefits" → "View offers" and tap Apply. The bill shows your savings.'],
    ['What do I get with Twiggy One?', 'Free delivery on orders above ₹149 and an extra member coupon (ONE20). It is a demo membership, so no payment is taken.'],
  ] },
  { icon: MapPin, title: 'Account & addresses', faqs: [
    ['How do I add or change an address?', 'Tap "Deliver to" at the top, or go to Profile → Saved addresses → Add new address. Every address needs a pincode and a phone number.'],
    ['How do I change my diet or allergies?', 'Profile → Food preferences. Genie and search follow them everywhere.'],
  ] },
  { icon: Users, title: 'Group orders', faqs: [
    ['How do I order with friends?', 'Add a dish, open your cart and tap "Start group order". Share the link; friends add their own dishes and you place one order.'],
  ] },
  { icon: ShieldCheck, title: 'Safety & allergies', faqs: [
    ['Will I get food I am allergic to?', 'Twiggy blocks every dish that lists one of your allergens or breaks your diet. Restaurants cannot rule out kitchen cross-contamination, so tell them if your allergy is severe.'],
  ] },
]

/** Swiggy/Zomato-style guided support chat for one order. */
function SupportChat({ order, history, onBack, onTicket }: { order: Order; history: Ticket[]; onBack: () => void; onTicket: () => void }) {
  const { user } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  // Earlier help for this order comes first, oldest to newest, so the conversation continues where it left off.
  const earlier: Msg[] = [...history].reverse().flatMap(t => [
    { from: 'divider' as const, text: new Date(t.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) },
    { from: 'me' as const, text: t.message }, { from: 'bot' as const, text: t.reply }])
  const openTicket = history.find(t => t.status === 'open')
  const first = user?.name.split(' ')[0] ?? 'there'
  const [msgs, setMsgs] = useState<Msg[]>([...earlier,
    ...(earlier.length ? [{ from: 'divider' as const, text: openTicket ? 'Continuing' : 'Previous chats are closed · New chat' }] : []),
    { from: 'bot', text: openTicket ? `Hi ${first}, continuing your request about "${openTicket.category_label}". Tell us more, or pick another issue.`
      : earlier.length ? `Welcome back, ${first}. What can we help with this time?` : `Hi ${first}! What's the issue with your order from ${order.restaurant.name}?` }])
  const [lastTicketId, setLastTicketId] = useState<string | null>(openTicket?.id ?? null)
  const [stage, setStage] = useState<'menu' | 'items' | 'text' | 'feedback' | 'done'>('menu')
  const closed = stage === 'done'
  const [picked, setPicked] = useState<Option | null>(null)
  const [items, setItems] = useState<string[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [lastCategory, setLastCategory] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [msgs, stage])

  const say = (m: Msg) => setMsgs(prev => [...prev, m])

  async function send(category: string, message: string, dishIds: string[] = []) {
    setBusy(true)
    try {
      const t = await api<Ticket & { small_talk?: boolean }>('/api/support/tickets', { method: 'POST', json: { category, message, order_id: order.order_id, items: dishIds } })
      say({ from: 'bot', text: t.reply })
      if (t.small_talk) { setStage('done'); setLastTicketId(null) }
      else { setLastCategory(t.category); setLastTicketId(t.id); setStage('feedback') }
      onTicket()
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Could not reach support', 'error') }
    setBusy(false)
  }

  function choose(o: Option) {
    say({ from: 'me', text: o.label }); setPicked(o)
    if (o.needsItems) { say({ from: 'bot', text: 'Sorry about that. Which item(s) had the problem?' }); setStage('items'); return }
    if (o.freeText) { say({ from: 'bot', text: 'Sure, tell us what happened.' }); setStage('text'); return }
    send(o.category, o.label)
  }

  async function cancelNow() {
    setBusy(true)
    try {
      await api(`/api/orders/${order.order_id}/cancel`, { method: 'POST', json: { reason: 'Cancelled from Help' } })
      say({ from: 'bot', text: 'Done. Your order is cancelled and you won\'t be charged.' }); setStage('done')
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Could not cancel', 'error') }
    setBusy(false)
  }

  return (
    <div className="card flex flex-col overflow-hidden">
      <div className="flex items-center gap-3 border-b border-black/5 p-4">
        <button className="btn-ghost px-2" onClick={onBack} aria-label="Back"><ArrowLeft size={18} /></button>
        <Photo src={coverPhoto(order.items)} alt="" className="h-10 w-10 rounded-lg" fallback={<span className="h-10 w-10 rounded-lg bg-brand-50" />} />
        <div className="min-w-0">
          <p className="truncate font-bold">{order.restaurant.name}</p>
          <p className="truncate text-xs text-ink/50">{order.items.map(i => `${i.quantity} × ${i.name}`).join(', ')} · ₹{order.total_amount} · {pretty(order.status).toLowerCase()}</p>
        </div>
      </div>

      <div className="max-h-[55vh] min-h-[320px] space-y-3 overflow-y-auto bg-cream/60 p-4">
        {msgs.map((m, i) => m.from === 'divider' ? (
          <p key={i} className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wide text-ink/35"><span className="h-px flex-1 bg-black/10" />{m.text}<span className="h-px flex-1 bg-black/10" /></p>
        ) : (
          <div key={i} className={`flex animate-fade-in ${m.from === 'me' ? 'justify-end' : 'gap-2'}`}>
            {m.from === 'bot' && <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-500 text-white"><Headset size={14} /></span>}
            <p className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm ${m.from === 'me' ? 'rounded-br-md bg-brand-500 text-white' : 'rounded-tl-md bg-white shadow-sm'}`}>{m.text}</p>
          </div>
        ))}

        {stage === 'menu' && (
          <div className="ml-9 space-y-1.5">
            {optionsFor(order).map(o => (
              <button key={o.label} disabled={busy} onClick={() => choose(o)} className="flex w-full items-center justify-between rounded-xl border border-black/10 bg-white px-3.5 py-2.5 text-left text-sm font-medium hover:border-brand-300">
                {o.label}<ChevronRight size={16} className="text-ink/30" />
              </button>
            ))}
          </div>
        )}

        {stage === 'items' && picked && (
          <div className="ml-9 space-y-1.5 rounded-xl bg-white p-3 shadow-sm">
            {order.items.map(it => (
              <label key={it.dish_id} className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="accent-brand-500" checked={items.includes(it.dish_id)} onChange={e => setItems(e.target.checked ? [...items, it.dish_id] : items.filter(x => x !== it.dish_id))} />
                <span className="flex-1">{it.quantity} × {it.name}</span><span className="text-ink/50">₹{it.unit_price * it.quantity}</span>
              </label>
            ))}
            <button className="btn-primary mt-2 w-full" disabled={!items.length || busy}
              onClick={() => { say({ from: 'me', text: order.items.filter(i => items.includes(i.dish_id)).map(i => i.name).join(', ') }); send(picked.category, picked.label, items) }}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : 'Continue'}
            </button>
          </div>
        )}

        {stage === 'feedback' && (
          <div className="ml-9 space-y-2">
            <div className="flex flex-wrap gap-2">
              {lastCategory === 'late_delivery' && <Link to={`/orders/${order.order_id}`} className="btn-outline py-1.5 text-sm"><Bike size={14} />Track order live</Link>}
              {lastCategory === 'cancel' && order.cancellable && <button className="btn py-1.5 text-sm bg-red-600 text-white hover:bg-red-700" disabled={busy} onClick={cancelNow}>Cancel order now</button>}
              {lastCategory === 'account' && <button className="btn-outline py-1.5 text-sm" onClick={() => navigate('/profile')}>Open saved addresses</button>}
            </div>
            <p className="text-xs text-ink/50">Did this help?</p>
            <div className="flex gap-2">
              <button className="filter-chip" onClick={async () => {
                say({ from: 'me', text: 'Yes, thanks' })
                if (lastTicketId) await api(`/api/support/tickets/${lastTicketId}`, { method: 'PATCH', json: { status: 'resolved' } }).catch(() => {})
                say({ from: 'bot', text: 'Glad we could help! This chat is now closed.' }); setStage('done'); setLastTicketId(null)
              }}>Yes</button>
              <button className="filter-chip" onClick={() => { say({ from: 'me', text: 'No' }); say({ from: 'bot', text: 'Sorry about that. Tell us more and we\'ll log it for you.' }); setStage('text') }}>No</button>
            </div>
          </div>
        )}
        {closed && (
          <div className="ml-9 rounded-xl bg-green-50 p-3 text-sm text-green-800">
            <p className="font-semibold">This chat is closed.</p>
            <button className="mt-1 font-semibold text-brand-600" onClick={() => { setStage('menu'); say({ from: 'divider', text: 'New chat' }); say({ from: 'bot', text: 'Hi again! What can we help with?' }) }}>Start a new chat</button>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form className="flex gap-2 border-t border-black/5 p-3" onSubmit={e => { e.preventDefault(); if (closed || text.trim().length < 2) return; say({ from: 'me', text }); send(stage === 'text' && picked?.category !== 'other' && picked ? picked.category : 'auto', text); setText('') }}>
        <input className="input disabled:bg-black/[0.03]" disabled={closed} placeholder={closed ? 'Chat closed. Start a new chat to write again.' : 'Type your message…'} value={text} onChange={e => setText(e.target.value)} aria-label="Message support" />
        <button className="btn-primary px-3" disabled={busy || text.trim().length < 2} aria-label="Send"><Send size={16} /></button>
      </form>
      <p className="px-4 pb-3 text-[11px] text-ink/40">Demo support: answers are automatic and no money is charged or refunded.</p>
    </div>
  )
}

export default function HelpPage() {
  const [params, setParams] = useSearchParams()
  const [orders, setOrders] = useState<Order[] | null>(null)
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [topic, setTopic] = useState<number | null>(null)
  const [faq, setFaq] = useState<string | null>(null)
  const [showTickets, setShowTickets] = useState(true)
  const selected = orders?.find(o => o.order_id === params.get('order'))
  // One card per order conversation (newest first), like food apps' help history.
  const conversations = Object.values(tickets.reduce<Record<string, { key: string; items: Ticket[] }>>((acc, t) => {
    const key = t.order_id ?? `general-${t.id}`
    ;(acc[key] ??= { key, items: [] }).items.push(t)
    return acc
  }, {}))
  async function markResolved(items: Ticket[]) {
    await Promise.all(items.filter(t => t.status === 'open').map(t => api(`/api/support/tickets/${t.id}`, { method: 'PATCH', json: { status: 'resolved' } }).catch(() => {})))
    loadTickets()
  }

  const loadTickets = () => api<{ tickets: Ticket[] }>('/api/support/tickets').then(r => setTickets(r.tickets)).catch(() => {})
  const [ticketsLoaded, setTicketsLoaded] = useState(false)
  useEffect(() => { loadTickets().finally(() => setTicketsLoaded(true)); api<{ orders: Order[] }>('/api/orders').then(r => setOrders(r.orders.slice(0, 5))).catch(() => setOrders([])) }, [])

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-6">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight"><CircleHelp className="text-brand-500" />Help & Support</h1>
      <p className="mt-1 text-sm text-ink/50">Choose an order to get help with it, or pick a topic.</p>

      {selected && ticketsLoaded ? (
        <div className="mt-5"><SupportChat key={selected.order_id} order={selected} history={tickets.filter(t => t.order_id === selected.order_id)} onBack={() => { setParams({}); loadTickets() }} onTicket={() => {}} /></div>
      ) : (
        <>
          <section className="mt-6">
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink/40">Help with your recent orders</h2>
            <div className="card divide-y divide-black/5">
              {orders === null ? <div className="skeleton m-4 h-14" /> : orders.length === 0 ? (
                <p className="flex items-center gap-2 p-4 text-sm text-ink/50"><Package size={16} />No orders yet.</p>
              ) : orders.map(o => (
                <button key={o.order_id} onClick={() => setParams({ order: o.order_id })} className="flex w-full items-center gap-3 p-4 text-left hover:bg-black/[0.02]">
                  <Photo src={coverPhoto(o.items)} alt="" className="h-12 w-12 shrink-0 rounded-xl" fallback={<span className="h-12 w-12 rounded-xl bg-brand-50" />} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{o.restaurant.name}</span>
                    <span className="block truncate text-xs text-ink/50">{o.items.map(i => `${i.quantity} × ${i.name}`).join(', ')}</span>
                    <span className="block text-xs text-ink/40">{new Date(o.placed_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · ₹{o.total_amount} · {pretty(o.status).toLowerCase()}</span>
                  </span>
                  {tickets.some(t => t.order_id === o.order_id) && <span className="chip bg-brand-50 text-brand-700">{tickets.filter(t => t.order_id === o.order_id).length} earlier</span>}
                  <ChevronRight size={18} className="text-ink/30" />
                </button>
              ))}
            </div>
          </section>

          <section className="mt-6">
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink/40">Help with other topics</h2>
            <div className="card divide-y divide-black/5">
              {TOPICS.map((t, i) => (
                <div key={t.title}>
                  <button className="flex w-full items-center gap-3 p-4 text-left font-semibold hover:bg-black/[0.02]" aria-expanded={topic === i} onClick={() => setTopic(topic === i ? null : i)}>
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-brand-600"><t.icon size={17} /></span>
                    <span className="flex-1">{t.title}</span>
                    <ChevronDown size={18} className={`text-ink/40 transition ${topic === i ? 'rotate-180' : ''}`} />
                  </button>
                  {topic === i && (
                    <div className="animate-fade-in px-4 pb-3">
                      {t.faqs.map(([q, a]) => (
                        <div key={q} className="border-t border-black/5">
                          <button className="flex w-full items-center justify-between py-3 text-left text-sm font-medium" onClick={() => setFaq(faq === q ? null : q)}>
                            {q}<ChevronDown size={15} className={`shrink-0 text-ink/40 transition ${faq === q ? 'rotate-180' : ''}`} />
                          </button>
                          {faq === q && <p className="pb-3 text-sm text-ink/60">{a}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {conversations.length > 0 && (
            <section className="mt-6">
              <button className="flex w-full items-center justify-between text-left" onClick={() => setShowTickets(s => !s)}>
                <h2 className="text-xs font-bold uppercase tracking-wide text-ink/40">Your help chats ({conversations.length})</h2>
                <ChevronDown size={16} className={`text-ink/40 transition ${showTickets ? 'rotate-180' : ''}`} />
              </button>
              {showTickets && (
                <ul className="mt-2 space-y-2">
                  {conversations.map(c => {
                    const latest = c.items[0], isOpen = c.items.some(t => t.status === 'open')
                    return (
                      <li key={c.key} className="card p-4 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold">{latest.restaurant_name ?? 'General help'}</span>
                          <span className={`chip ${isOpen ? 'bg-amber-50 text-amber-700' : 'bg-green-50 text-green-700'}`}>{isOpen ? 'Open' : 'Resolved · closed'}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-ink/45">{c.items.length} message{c.items.length > 1 ? 's' : ''} · last: {latest.category_label} · {new Date(latest.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</p>
                        <p className="mt-2 line-clamp-2 rounded-lg bg-cream p-3 text-ink/75">{latest.reply}</p>
                        <div className="mt-2 flex items-center justify-end gap-4 text-xs font-semibold">
                          {isOpen && <button className="text-ink/50 hover:text-ink" onClick={() => markResolved(c.items)}>Mark as resolved</button>}
                          {latest.order_id && orders?.some(o => o.order_id === latest.order_id) &&
                            <button className="text-brand-600" onClick={() => setParams({ order: latest.order_id! })}>{isOpen ? 'Continue chat' : 'View chat'}</button>}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
