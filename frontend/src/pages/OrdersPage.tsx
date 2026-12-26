import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Bike, ChefHat, ChevronRight, CircleX, Home, MapPin, Phone, ReceiptText, LifeBuoy, Repeat, Sparkles, Star, ThumbsUp, UtensilsCrossed, type LucideIcon } from 'lucide-react'
import { api, ApiError } from '../services/api'
import type { Order } from '../types'
import { OrderTimeline } from '../components/OrderTimeline'
import { useOrderStream } from '../hooks/useOrderStream'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { coverPhoto, cuisineStyle, formatAddress, formatPhone, initials, pretty } from '../lib/food'
import { Photo } from '../components/Photo'
import { BillLines } from '../components/BillLines'
import { OrderRating } from '../components/OrderRating'
import { LiveMap, useLiveMinutes } from '../components/LiveMap'

const STATUS_STYLE: Record<string, string> = {
  DELIVERED: 'bg-green-50 text-green-700', CANCELLED: 'bg-red-50 text-red-600', OUT_FOR_DELIVERY: 'bg-sky-50 text-sky-700',
}
const HERO: Record<string, { icon: LucideIcon; title: string }> = {
  PLACED: { icon: ReceiptText, title: 'Order placed' },
  ACCEPTED: { icon: ThumbsUp, title: 'Restaurant accepted your order' },
  PREPARING: { icon: ChefHat, title: 'Your food is being prepared' },
  OUT_FOR_DELIVERY: { icon: Bike, title: 'On the way to you' },
  DELIVERED: { icon: Home, title: 'Delivered. Enjoy your meal!' },
  CANCELLED: { icon: CircleX, title: 'Order cancelled' },
}

// eslint-disable-next-line react-refresh/only-export-components
export function useReorder() {
  const { add } = useCart()
  const navigate = useNavigate()
  return async (o: Order) => {
    for (const i of o.items) { if (!(await add({ dish_id: i.dish_id, name: i.name }, i.quantity))) return }
    navigate('/cart')
  }
}

export function OrdersPage() {
  const [orders, setOrders] = useState<Order[] | null>(null)
  const reorder = useReorder()
  useEffect(() => { api<{ orders: Order[] }>('/api/orders').then(r => setOrders(r.orders)).catch(() => setOrders([])) }, [])
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="mb-5 text-2xl font-extrabold tracking-tight">Your orders</h1>
      {orders === null ? <div className="space-y-3">{[0, 1, 2].map(i => <div key={i} className="skeleton h-28" />)}</div> : !orders.length ? (
        <div className="flex flex-col items-center py-16 text-center">
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-brand-50 text-brand-500"><UtensilsCrossed size={34} /></span>
          <p className="mt-3 font-semibold">No orders yet</p>
          <p className="text-sm text-ink/50">Your first meal is a sentence away.</p>
          <Link className="btn-primary mt-5" to="/chat"><Sparkles size={16} />Ask Genie</Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {orders.map(o => {
            const s = cuisineStyle(o.restaurant.cuisine)
            return (
              <li key={o.order_id} className="card animate-fade-in p-4">
                <Link to={`/orders/${o.order_id}`} className="flex items-start gap-3">
                  <Photo src={coverPhoto(o.items)} alt={o.restaurant.name} className="h-14 w-14 shrink-0 rounded-xl"
                    fallback={<span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-lg font-black text-white ${s.tint}`}>{initials(o.restaurant.name)}</span>} />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{o.restaurant.name}</p>
                    <p className="text-xs text-ink/50">{new Date(o.placed_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</p>
                    <p className="mt-1 truncate text-sm text-ink/70">{o.items.map(i => `${i.quantity} × ${i.name}`).join(', ')}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold">₹{o.total_amount}</p>
                    <span className={`chip mt-1 ${STATUS_STYLE[o.status] ?? 'bg-brand-50 text-brand-700'}`}>{pretty(o.status).toLowerCase()}</span>
                  </div>
                </Link>
                <div className="mt-3 flex gap-2 border-t border-black/5 pt-3">
                  {(o.status === 'DELIVERED' || o.status === 'CANCELLED')
                    ? <>
                        <button className="btn-outline py-1.5 text-brand-600" onClick={() => reorder(o)}><Repeat size={14} />Reorder</button>
                        {o.status === 'DELIVERED' && (o.rating
                          ? <span className="flex items-center gap-1 px-2 text-sm text-ink/50">You rated <b className="text-ink">{o.rating.food_rating}</b><Star size={13} className="fill-amber-400 text-amber-400" /></span>
                          : <Link to={`/orders/${o.order_id}#rate`} className="btn-ghost py-1.5 text-amber-700"><Star size={14} />Rate order</Link>)}
                      </>
                    : <Link to={`/orders/${o.order_id}`} className="btn-primary py-1.5">Track order<ChevronRight size={14} /></Link>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export function OrderDetailPage() {
  const { orderId } = useParams()
  const toast = useToast()
  const reorder = useReorder()
  const [initial, setInitial] = useState<Order | undefined>()
  const [error, setError] = useState<string | null>(null)
  const [override, setOverride] = useState<Order | undefined>()
  const [confirmCancel, setConfirmCancel] = useState(false)
  useEffect(() => { api<Order>(`/api/orders/${orderId}`).then(setInitial).catch(e => setError(e instanceof ApiError ? e.message : 'Not found')) }, [orderId])
  const live = useOrderStream(initial ? orderId : undefined, initial)
  const order = override ?? live ?? initial
  const minutesLeft = useLiveMinutes(order)

  async function cancel() {
    setConfirmCancel(false)
    try { setOverride(await api<Order>(`/api/orders/${orderId}/cancel`, { method: 'POST', json: { reason: 'Cancelled from order page' } })); toast('Order cancelled') }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Cancel failed', 'error') }
  }

  if (error && !order) return <p className="p-8 text-center text-sm text-red-600">{error}</p>
  if (!order) return <div className="mx-auto max-w-2xl space-y-4 px-4 py-8"><div className="skeleton h-48" /><div className="skeleton h-40" /></div>
  const hero = HERO[order.status] ?? { icon: ReceiptText, title: pretty(order.status) }
  const activeOrder = order.status !== 'DELIVERED' && order.status !== 'CANCELLED'

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <Link to="/orders" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-ink/60 hover:text-ink"><ArrowLeft size={16} />All orders</Link>
      <div className="card overflow-hidden">
        <div className={`px-6 py-8 text-center ${order.status === 'CANCELLED' ? 'bg-red-50' : order.status === 'DELIVERED' ? 'bg-green-50' : 'bg-brand-50'}`}>
          <span key={order.status} className={`inline-flex h-16 w-16 animate-pop items-center justify-center rounded-full text-white ${order.status === 'CANCELLED' ? 'bg-red-500' : order.status === 'DELIVERED' ? 'bg-green-600' : 'bg-brand-500'}`}><hero.icon size={30} /></span>
          <h1 className="mt-3 text-xl font-extrabold">{hero.title}</h1>
          {activeOrder && (order.scheduled_for && order.status === 'PLACED'
            ? <p className="mt-1 text-sm text-ink/60">Scheduled for <b className="text-ink">{new Date(order.scheduled_for).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</b>. The kitchen starts in time for it to arrive then.</p>
            : <p className="mt-1 text-sm text-ink/60">Arriving in <b className="text-ink">~{minutesLeft} min</b></p>)}
        </div>
        {order.tracking && <div className="px-6 pt-6"><LiveMap order={order} /></div>}
        <div className="px-6 py-6"><OrderTimeline order={order} /></div>
        {order.delivery_partner && order.status !== 'CANCELLED' && (
          <div className="mx-6 mb-5 flex items-center gap-3 rounded-2xl bg-cream p-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-500 text-lg font-extrabold text-white">{order.delivery_partner.name[0]}</span>
            <div className="min-w-0 flex-1">
              <p className="font-bold">{order.delivery_partner.name}</p>
              <p className="flex items-center gap-1 text-xs text-ink/60"><Star size={11} className="fill-amber-400 text-amber-400" />{order.delivery_partner.rating} · {order.delivery_partner.deliveries.toLocaleString()} deliveries · {order.delivery_partner.vehicle}</p>
            </div>
            <span className="text-right text-xs text-ink/50">{order.status === 'DELIVERED' ? 'Delivered your order' : order.status === 'OUT_FOR_DELIVERY' ? 'On the way to you' : 'Will pick up your order'}</span>
          </div>
        )}
        {order.status === 'DELIVERED' && (
          <div id="rate" className="border-t border-black/5 px-6 py-5">
            <OrderRating order={order} onRated={r => setOverride({ ...order, rating: r })} />
          </div>
        )}
        <div className="border-t border-black/5 px-6 py-5">
          <div className="flex items-center justify-between">
            <div><p className="font-bold">{order.restaurant.name}</p><p className="text-xs text-ink/40">Order #{order.order_id.slice(0, 8)}</p></div>
            <span className={`chip ${STATUS_STYLE[order.status] ?? 'bg-brand-50 text-brand-700'}`}>{pretty(order.status).toLowerCase()}</span>
          </div>
          <ul className="mt-4 space-y-1.5 text-sm">
            {order.items.map(i => <li key={i.dish_id} className="flex justify-between"><span>{i.quantity} × {i.name}</span><span>₹{i.unit_price * i.quantity}</span></li>)}
          </ul>
          <div className="mt-3 border-t border-dashed border-black/10 pt-3 text-sm">
            <BillLines bill={{ subtotal: order.subtotal, delivery_fee: order.delivery_fee, total_amount: order.total_amount, discount: order.discount_amount, coupon_code: order.coupon_code, tip_amount: order.tip_amount,
              delivery_fee_original: order.delivery_fee_original ?? order.delivery_fee }} totalLabel="Paid on delivery" compact past />
          </div>
          <p className="mt-4 flex items-start gap-1.5 text-sm text-ink/60"><MapPin size={14} className="mt-0.5 shrink-0" />{formatAddress(order.delivery_address, order.restaurant?.city, order.delivery_pincode)}</p>
          {order.cooking_note && <p className="mt-1 flex items-start gap-1.5 text-sm text-ink/60"><ChefHat size={14} className="mt-0.5 shrink-0" />Note: {order.cooking_note}</p>}
          {order.contact_phone && <p className="mt-1 flex items-center gap-1.5 text-sm text-ink/60"><Phone size={14} />{formatPhone(order.contact_phone)}</p>}
        </div>
        <div className="flex gap-2 border-t border-black/5 p-4">
          {order.cancellable && <button className="btn-outline flex-1 text-red-600" onClick={() => setConfirmCancel(true)}>Cancel order</button>}
          {!activeOrder && <button className="btn-primary flex-1" onClick={() => reorder(order)}><Repeat size={15} />Reorder</button>}
          <Link to={`/help?order=${order.order_id}`} className="btn-ghost"><LifeBuoy size={15} />Help</Link>
        </div>
      </div>

      {confirmCancel && (
        <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true">
          <div className="card w-full max-w-sm animate-slide-up p-5">
            <h2 className="text-lg font-bold">Cancel this order?</h2>
            <p className="mt-1 text-sm text-ink/60">The restaurant may already be preparing it. Orders can't be cancelled once they're out for delivery.</p>
            <div className="mt-5 flex gap-2">
              <button className="btn-outline flex-1" onClick={() => setConfirmCancel(false)}>Keep order</button>
              <button className="btn flex-1 bg-red-600 text-white hover:bg-red-700" onClick={cancel}>Yes, cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
