import { Link } from 'react-router-dom'
import { Logo } from './Logo'

const COLS: { title: string; links: [string, string][] }[] = [
  { title: 'Order', links: [['Home', '/home'], ['Ask Genie', '/chat'], ['Explore restaurants', '/restaurants'], ['Your cart', '/cart']] },
  { title: 'Your account', links: [['Orders', '/orders'], ['Favourites', '/favourites'], ['Profile & addresses', '/profile'], ['Twiggy One', '/one']] },
  { title: 'Support', links: [['Help & support', '/help'], ['Track an order', '/orders']] },
]

/** Footer for logged-in pages. */
export function Footer() {
  return (
    <footer className="mt-16 border-t border-black/5 bg-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr_1fr]">
        <div>
          <span className="flex items-center gap-2 text-lg font-extrabold"><Logo className="h-8 w-8" />Twiggy <span className="text-brand-500">Genie</span></span>
          <p className="mt-2 max-w-xs text-sm text-ink/55">Order food by chatting, by voice or by tapping, from 120 restaurants in 6 cities.</p>
        </div>
        {COLS.map(c => (
          <div key={c.title}>
            <p className="text-xs font-bold uppercase tracking-wide text-ink/40">{c.title}</p>
            <ul className="mt-3 space-y-2 text-sm">
              {c.links.map(([label, to]) => <li key={label}><Link to={to} className="text-ink/70 hover:text-brand-600">{label}</Link></li>)}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-black/5 py-4 text-center text-xs text-ink/40">Demo app · deliveries are simulated · no payment is taken</div>
    </footer>
  )
}
