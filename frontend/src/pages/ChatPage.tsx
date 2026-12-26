import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bot, Headphones, Mic, MicOff, Plus, Send, ShoppingBag, History, Sparkles, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import { api, ApiError, friendlyMessage, streamRequest } from '../services/api'
import type { Cart, ChatMsg, Order, Preview, ToolEvent } from '../types'
import { CartPanel } from '../components/CartPanel'
import { askNotificationPermission } from '../lib/notify'
import { ToolTrace } from '../components/ToolTrace'
import { ConfirmationCard } from '../components/ConfirmationCard'
import { OrderTimeline } from '../components/OrderTimeline'
import { LiveMap } from '../components/LiveMap'
import { useOrderStream } from '../hooks/useOrderStream'
import { speak, stopSpeaking, useSpeech, type VoiceLang } from '../hooks/useSpeech'
import { useCart } from '../context/CartContext'
import { useAuth } from '../context/AuthContext'
import { DIET_LABEL, mealOfDay, orderRestrictions, pretty, type ChatRestrictions } from '../lib/food'

const SUGGESTIONS = [
  'Spicy vegetarian food under ₹300',
  'Something quick under 30 minutes',
  'High-rated South Indian food',
  'Dinner without dairy under ₹350',
  'Order my usual',
  'Track my order',
  'Get me a light Jain lunch',
  'Mujhe 300 ke andar spicy veg khana chahiye',
]

interface ConversationSummary { id: string; title: string; updated_at: string }

/** Minimal, safe markdown: **bold**, `code`, line breaks (React nodes, no innerHTML). */
function RichText({ text }: { text: string }) {
  return (
    <div className="prose-chat whitespace-pre-wrap text-sm leading-relaxed">
      {text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
        part.startsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> :
          part.startsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : <Fragment key={i}>{part}</Fragment>)}
    </div>
  )
}

function LiveOrder({ order }: { order: Order }) {
  const live = useOrderStream(order.order_id, order) ?? order
  return (
    <div className="card mt-2 p-4">
      <div className="mb-3 flex items-center justify-between text-sm">
        <span className="font-semibold">Live tracking · {live.restaurant.name}</span>
        <Link to={`/orders/${live.order_id}`} className="text-xs font-semibold text-brand-600">Details →</Link>
      </div>
      {live.tracking && live.status !== 'DELIVERED' && <div className="mb-3"><LiveMap order={live} height={190} /></div>}
      <OrderTimeline order={live} />
      <p className="mt-2 text-xs text-ink/50">
        {live.status === 'DELIVERED' ? 'Delivered. Enjoy your meal!' : live.status === 'CANCELLED' ? 'Order cancelled.' : `~${live.remaining_minutes} min remaining`}
      </p>
    </div>
  )
}

export default function ChatPage() {
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const { cart, setCart, refresh: loadCart, setQuantity, remove, busy: cartBusy } = useCart()
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const autoSent = useRef(false)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [cartOpen, setCartOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)  // mobile drawer; the sidebar is always visible on desktop
  const [voiceOut, setVoiceOut] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [chatRestrictions, setChatRestrictions] = useState<ChatRestrictions>({})
  const [ideas, setIdeas] = useState<string[]>([])  // time-of-day and weather prompts
  const [weatherLine, setWeatherLine] = useState<string | null>(null)
  useEffect(() => { api<{ prompts: string[]; headline: string }>('/api/suggestions').then(r => { setIdeas(r.prompts); setWeatherLine(r.headline) }).catch(() => {}) }, [])
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  // Voice: hands-free mode sends what you say automatically, reads the reply aloud and listens again.
  const [handsFree, setHandsFree] = useState(false)
  const handsFreeRef = useRef(false)
  const [voiceLang, setVoiceLang] = useState<VoiceLang>('en-IN')
  const speech = useSpeech(text => setInput(text), text => { if (handsFreeRef.current) send(text) }, voiceLang)
  function toggleHandsFree() {
    const on = !handsFree
    setHandsFree(on); handsFreeRef.current = on
    if (on) { setVoiceOut(true); speech.start() } else { speech.stop(); stopSpeaking() }
  }

  const loadConversations = useCallback(async () => {
    const res = await api<{ conversations: ConversationSummary[] }>('/api/conversations')
    setConversations(res.conversations)
  }, [])

  useEffect(() => { loadCart().catch(() => {}); loadConversations().catch(() => {}) }, [loadCart, loadConversations])
  // Prompts typed on the home page, a restaurant page or the cart arrive as ?q= and are sent once.
  useEffect(() => {
    const q = params.get('q')
    if (q && !autoSent.current) { autoSent.current = true; setParams({}, { replace: true }); send(q) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }) }, [messages])

  const patchLast = (fn: (m: ChatMsg) => ChatMsg) =>
    setMessages(prev => prev.map((m, i) => (i === prev.length - 1 ? fn(m) : m)))

  async function send(text: string, action?: 'confirm' | 'reject') {
    if (busy || (!text.trim() && !action)) return
    setError(null); setBusy(true); setInput('')
    const userText = text.trim() || (action === 'confirm' ? 'Confirm order' : 'Not now')
    setMessages(prev => [...prev,
      { id: crypto.randomUUID(), role: 'user', content: userText, tools: [] },
      { id: crypto.randomUUID(), role: 'assistant', content: '', tools: [], streaming: true }])
    setPendingId(null)
    let finalText = ''
    try {
      const events = await streamRequest('/api/chat/stream', { message: text.trim(), conversation_id: conversationId, action })
      for await (const { event, data } of events) {
        switch (event) {
          case 'message_start': setConversationId(data.conversation_id); break
          case 'token': finalText += data.text; patchLast(m => ({ ...m, content: m.content + data.text })); break
          case 'tool_start':
            patchLast(m => ({ ...m, tools: [...m.tools, { id: data.id, name: data.name, label: data.label, args: data.args, done: false } as ToolEvent] }))
            break
          case 'tool_result':
            patchLast(m => ({ ...m, tools: m.tools.map(t => t.id === data.id ? { ...t, done: true, ok: data.ok, summary: data.summary, duration_ms: data.duration_ms } : t) }))
            break
          case 'cart_updated': if (data.cart) setCart(data.cart as Cart); break
          case 'confirmation_required':
            patchLast(m => ({ ...m, preview: data.preview as Preview, secondStep: Boolean(data.second_step) }))
            setPendingId((data.preview as Preview).confirmation_id)
            break
          case 'order_placed': patchLast(m => ({ ...m, order: data.order as Order })); setPendingId(null); askNotificationPermission(); break
          case 'error': patchLast(m => ({ ...m, error: friendlyMessage(data.code, data.message ?? '') })); break
          case 'done':
            if (!data.pending_confirmation) setPendingId(null)
            setChatRestrictions(data.order_constraints ?? {})
            break
        }
      }
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'Connection problem. Please try again.'
      patchLast(m => ({ ...m, error: msg }))
    } finally {
      patchLast(m => ({ ...m, streaming: false }))
      setBusy(false)
      loadConversations().catch(() => {})
      loadCart().catch(() => {})
      if ((voiceOut || handsFreeRef.current) && finalText) speak(finalText, () => { if (handsFreeRef.current) speech.start() })
      else if (handsFreeRef.current) speech.start()
      inputRef.current?.focus()
    }
  }

  async function cartAction(fn: () => Promise<void>) {
    setError(null); await fn(); setPendingId(null)
  }

  async function openConversation(id: string) {
    const res = await api<{ messages: { role: 'user' | 'assistant'; content: string; meta: any }[] }>(`/api/conversations/${id}`)
    setConversationId(id); setPendingId(null)
    setMessages(res.messages.map((m, i) => {
      const trace: any[] = m.meta?.trace ?? []
      const tools: ToolEvent[] = []
      trace.forEach(ev => {
        if (ev.type === 'tool_start') tools.push({ id: ev.id, name: ev.name, label: ev.label, args: ev.args, done: false })
        if (ev.type === 'tool_result') { const t = tools.find(x => x.id === ev.id); if (t) Object.assign(t, { done: true, ok: ev.ok, summary: ev.summary, duration_ms: ev.duration_ms }) }
      })
      const preview = [...trace].reverse().find(ev => ev.type === 'confirmation_required')?.preview
      const order = trace.find(ev => ev.type === 'order_placed')?.order
      return { id: `${id}-${i}`, role: m.role, content: m.content, tools, preview, order }
    }))
  }

  async function deleteConversation(id: string, title: string) {
    if (!confirm(`Delete the chat "${title}"? This can't be undone.`)) return
    try {
      await api(`/api/conversations/${id}`, { method: 'DELETE' })
      setConversations(cs => cs.filter(c => c.id !== id))
      if (id === conversationId) newChat()
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Could not delete this chat') }
  }

  function newChat() { setConversationId(null); setMessages([]); setPendingId(null); setChatRestrictions({}); inputRef.current?.focus() }

  // Restrictions stated in this chat or saved on the cart ("veg", "no peanuts", "under ₹300"), beyond the profile.
  const restrictions = orderRestrictions(chatRestrictions, cart, user)
  async function clearRestrictions() {
    try { setCart(await api<Cart>('/api/cart/constraints', { method: 'DELETE' })); newChat(); setError(null) }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Could not clear') }
  }

  const cartPanel = (
    <CartPanel cart={cart} busy={cartBusy || busy}
      onQuantity={(id, q) => cartAction(() => setQuantity(id, q))}
      onRemove={id => cartAction(() => remove(id))}
      onCheckout={() => { setCartOpen(false); send('Please show me the order preview for my cart.') }} />
  )

  return (
    <div className="mx-auto flex h-[calc(100vh-3.5rem)] max-w-7xl">
      {/* Sidebar */}
      {historyOpen && <div className="fixed inset-0 z-40 bg-black/30 md:hidden" onClick={() => setHistoryOpen(false)} />}
      <aside className={`${historyOpen ? 'fixed inset-y-0 left-0 z-50 flex bg-cream shadow-2xl' : 'hidden'} w-64 shrink-0 flex-col border-r border-black/5 p-3 md:static md:z-auto md:flex md:w-60 md:bg-transparent md:shadow-none`}>
        <button className="btn-primary mb-3" onClick={() => { newChat(); setHistoryOpen(false) }}><Plus size={16} />New chat</button>
        <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-ink/40">History</p>
        <div className="flex-1 space-y-0.5 overflow-y-auto">
          {conversations.map(c => (
            <div key={c.id} className={`group flex items-center rounded-lg ${c.id === conversationId ? 'bg-brand-50 text-brand-700' : 'hover:bg-black/5'}`}>
              <button onClick={() => { openConversation(c.id); setHistoryOpen(false) }} className="min-w-0 flex-1 truncate px-2 py-1.5 text-left text-sm">{c.title}</button>
              <button aria-label={`Delete chat ${c.title}`} title="Delete chat" onClick={() => deleteConversation(c.id, c.title)}
                className="shrink-0 rounded-md p-1.5 text-ink/30 transition hover:bg-red-50 hover:text-red-600 focus:opacity-100 group-hover:opacity-100 md:opacity-0"><Trash2 size={14} /></button>
            </div>
          ))}
          {!conversations.length && <p className="px-2 text-xs text-ink/40">No chats yet.</p>}
        </div>
      </aside>

      {/* Chat */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6">
          {!messages.length ? (
            <div className="mx-auto mt-6 max-w-2xl animate-slide-up text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-500/30"><Sparkles size={28} /></div>
              <h1 className="text-3xl font-extrabold tracking-tight">{mealOfDay().greeting}, {user?.name.split(' ')[0]}!</h1>
              {weatherLine && <p className="mt-1 font-medium text-brand-600">{weatherLine}</p>}
              <p className="mt-1 text-ink/60">Tell me what you feel like for {mealOfDay().meal}. I'll find it, fill your cart and show you a summary. Nothing is ordered until you say yes.</p>
              {user && (
                <div className="mt-4 flex flex-wrap justify-center gap-2 text-xs">
                  <span className="chip bg-white px-3 py-1 text-ink/70 shadow-sm">{user.city}</span>
                  <span className="chip bg-white px-3 py-1 text-ink/70 shadow-sm">{DIET_LABEL[user.diet]}</span>
                  <span className="chip bg-white px-3 py-1 text-ink/70 shadow-sm">{user.allergens.length ? `No ${user.allergens.map(pretty).join(', ')}` : 'No allergies set'}</span>
                  <span className="chip bg-white px-3 py-1 text-ink/70 shadow-sm">{user.budget_set === false ? 'No budget set' : `Usual ₹${user.default_budget}`}</span>
                  <Link to="/profile" className="chip px-3 py-1 font-semibold text-brand-600 hover:bg-brand-50">Edit</Link>
                </div>
              )}
              <div className="mt-8 grid gap-2 text-left sm:grid-cols-2">
                {[...new Set([...ideas, ...SUGGESTIONS])].slice(0, 8).map(s => (
                  <button key={s} className="card flex items-center gap-3 px-4 py-3 text-sm font-medium transition hover:-translate-y-0.5 hover:border-brand-200" onClick={() => send(s)}>
                    <Sparkles size={15} className="shrink-0 text-brand-500" />{s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-2xl space-y-4">
              {messages.map((m, idx) => m.role === 'user' ? (
                <div key={m.id} className="flex justify-end"><div className="max-w-[80%] rounded-2xl rounded-br-md bg-brand-500 px-4 py-2 text-sm text-white">{m.content}</div></div>
              ) : (
                <div key={m.id} className="flex gap-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700"><Bot size={16} /></div>
                  <div className="min-w-0 flex-1">
                    <ToolTrace tools={m.tools} />
                    {(m.content || m.streaming) && (
                      <div className="card rounded-tl-md px-4 py-3">
                        {m.content ? <RichText text={m.content} /> : <span className="inline-flex gap-1"><span className="h-2 w-2 animate-bounce rounded-full bg-brand-200" /><span className="h-2 w-2 animate-bounce rounded-full bg-brand-200 [animation-delay:150ms]" /><span className="h-2 w-2 animate-bounce rounded-full bg-brand-200 [animation-delay:300ms]" /></span>}
                      </div>
                    )}
                    {m.preview && !m.order && (
                      <ConfirmationCard preview={m.preview} secondStep={m.secondStep}
                        active={idx === messages.length - 1 && pendingId === m.preview.confirmation_id && !busy}
                        onConfirm={() => send('', 'confirm')} onReject={() => send('', 'reject')}
                        onEdit={() => { setCartOpen(true); inputRef.current?.focus() }} />
                    )}
                    {m.order && <LiveOrder order={m.order} />}
                    {m.error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{m.error}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Composer */}
        <div className="border-t border-black/5 bg-white/60 p-3">
          {(error || speech.error) && <p className="mx-auto mb-2 max-w-2xl text-xs text-red-600">{error || speech.error}</p>}
          {restrictions.length > 0 && (
            <p className="mx-auto mb-2 flex max-w-2xl flex-wrap items-center gap-1.5 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-700">
              <span className="font-semibold">For this order:</span>{restrictions.join(' · ')}
              <button className="ml-auto font-bold underline-offset-2 hover:underline" onClick={clearRestrictions}>Clear</button>
            </p>
          )}
          {user && !user.address && (
            <p className="mx-auto mb-2 flex max-w-2xl items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Genie can fill your cart, but needs a delivery address to place an order.
              <Link to="/profile" className="ml-auto shrink-0 font-semibold text-brand-600">Add address</Link>
            </p>
          )}
          {handsFree && (
            <p className="mx-auto mb-2 flex max-w-2xl items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-700">
              <span className={`h-2 w-2 rounded-full ${speech.listening ? 'animate-pulse bg-red-500' : 'bg-brand-300'}`} />
              {speech.listening ? 'Listening… just say what you want to eat.' : busy ? 'Genie is working on it…' : 'Genie is speaking. It will listen again when done.'}
              <span className="ml-auto text-brand-600/70">Say “yes” to confirm an order</span>
            </p>
          )}
          <form className="mx-auto flex max-w-2xl items-end gap-2" onSubmit={e => { e.preventDefault(); send(input) }}>
            <textarea ref={inputRef} rows={1} value={input} onChange={e => setInput(e.target.value)} disabled={busy}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) } }}
              placeholder={speech.listening ? 'Listening… (you can edit before sending)' : 'Ask Genie… e.g. “spicy veg under ₹300, no peanuts”'}
              aria-label="Message Genie" className="input max-h-32 min-h-[42px] resize-none" />
            {speech.supported && (
              <button type="button" title={speech.listening ? 'Stop listening' : 'Speak'} className={`btn-outline px-3 ${speech.listening ? 'border-brand-500 text-brand-600' : ''}`}
                onClick={() => speech.listening ? speech.stop() : speech.start()}>{speech.listening ? <MicOff size={16} /> : <Mic size={16} />}</button>
            )}
            <button type="button" title={voiceOut ? 'Mute spoken replies' : 'Speak replies aloud'} className="btn-outline px-3" onClick={() => setVoiceOut(v => !v)}>
              {voiceOut ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
            {speech.supported && (
              <>
                <button type="button" title="Hands-free voice ordering" aria-pressed={handsFree} onClick={toggleHandsFree}
                  className={`btn-outline px-3 ${handsFree ? 'border-brand-500 bg-brand-50 text-brand-600' : ''}`}><Headphones size={16} /></button>
                <button type="button" title="Voice language" onClick={() => setVoiceLang(l => l === 'en-IN' ? 'hi-IN' : 'en-IN')}
                  className="btn-outline px-2.5 text-xs font-bold">{voiceLang === 'en-IN' ? 'EN' : 'हिं'}</button>
              </>
            )}
            <button type="submit" className="btn-primary px-3" disabled={busy || !input.trim()} aria-label="Send"><Send size={16} /></button>
            <button type="button" className="btn-outline px-3 md:hidden" onClick={() => { loadConversations(); setHistoryOpen(true) }} aria-label="Chat history"><History size={16} /></button>
            <button type="button" className="btn-outline relative px-3 lg:hidden" onClick={() => setCartOpen(true)} aria-label="Open cart">
              <ShoppingBag size={16} />{cart?.item_count ? <span className="absolute -right-1 -top-1 rounded-full bg-brand-500 px-1.5 text-[10px] text-white">{cart.item_count}</span> : null}
            </button>
          </form>
        </div>
      </section>

      {/* Live cart: column on desktop, drawer on mobile */}
      <aside className="hidden w-80 shrink-0 border-l border-black/5 bg-white lg:block">{cartPanel}</aside>
      {cartOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30 lg:hidden" onClick={() => setCartOpen(false)}>
          <div className="relative h-full w-full max-w-sm bg-white" onClick={e => e.stopPropagation()}>
            <button className="absolute right-3 top-3 btn-ghost px-2" onClick={() => setCartOpen(false)} aria-label="Close cart"><X size={16} /></button>
            {cartPanel}
          </div>
        </div>
      )}
    </div>
  )
}
