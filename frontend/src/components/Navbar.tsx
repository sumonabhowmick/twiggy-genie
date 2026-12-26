import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { ChevronDown, Compass, Crown, Heart, Home, LifeBuoy, MapPin, LogOut, Receipt, ShoppingBag, Sparkles, User } from 'lucide-react'
import { Logo, Wordmark } from './Logo'
import { SearchBox } from './SearchBox'
import { LocationPicker } from './LocationPicker'
import { OneBadge } from './OneBadge'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-semibold transition sm:px-3 ${isActive ? 'bg-brand-50 text-brand-600' : 'text-ink/65 hover:bg-black/[0.04] hover:text-ink'}`

export function Navbar() {
  const { user, logout } = useAuth()
  const { cart, carts } = useCart()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => { const on = () => setScrolled(window.scrollY > 4); on(); window.addEventListener('scroll', on, { passive: true }); return () => window.removeEventListener('scroll', on) }, [])
  // Badge = number of restaurant carts with items (2 restaurants with 5 dishes shows 2), like food apps.
  const count = carts.length ? carts.filter(c => c.items.length).length : cart?.item_count ? 1 : 0

  return (
    <header className={`sticky top-0 z-30 border-b bg-white/90 backdrop-blur transition-shadow ${scrolled ? 'border-black/5 shadow-[0_4px_20px_-12px_rgba(0,0,0,0.25)]' : 'border-transparent'}`}>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 sm:gap-3 sm:px-4">
        <Link to={user ? '/home' : '/'} className="shrink-0" aria-label="Twiggy Genie home">{user ? <><span className="sm:hidden"><Logo /></span><span className="hidden sm:inline"><Wordmark /></span></> : <Wordmark />}</Link>
        {user && <div className="hidden sm:block"><LocationPicker /></div>}
        {user ? (
          <SearchBox />
        ) : null}
        <div className="flex-1" />
        {user ? (
          <nav className="flex items-center gap-0.5">
            <NavLink to="/home" className={linkClass}><Home size={17} /><span className="hidden md:inline">Home</span></NavLink>
            <NavLink to="/chat" className={linkClass}><Sparkles size={17} /><span className="hidden md:inline">Ask Genie</span></NavLink>
            <NavLink to="/restaurants" className={linkClass}><Compass size={17} /><span className="hidden md:inline">Explore</span></NavLink>
            <NavLink to="/cart" className={linkClass}>
              <span className="relative">
                <ShoppingBag size={17} />
                {count > 0 && <span key={count} className="absolute -right-2 -top-2 flex h-4 min-w-4 animate-pop items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-bold text-white">{count}</span>}
              </span>
              <span className="hidden md:inline">Cart</span>
            </NavLink>
            <div className="relative ml-1" ref={menuRef}>
              <button onClick={() => setMenuOpen(o => !o)} className="flex items-center gap-1 rounded-full py-1 pl-1 pr-2 hover:bg-black/5" aria-expanded={menuOpen} aria-label="Account menu">
                <span className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${user.is_member ? 'bg-gradient-to-br from-amber-400 to-orange-500 text-white ring-2 ring-amber-200' : 'bg-brand-100 text-brand-700'}`}>{user.name.trim()[0]?.toUpperCase()}</span>
                <ChevronDown size={14} className="text-ink/50" />
              </button>
              {menuOpen && (
                <div className="card absolute right-0 top-full z-50 mt-2 w-56 animate-slide-up overflow-hidden py-1 text-sm" onClick={() => setMenuOpen(false)}>
                  <div className="border-b border-black/5 px-4 py-2.5">
                    <p className="flex items-center gap-1.5 font-semibold">{user.name}{user.is_member && <OneBadge />}</p>
                    <p className="truncate text-xs text-ink/50">{user.email}</p>
                  </div>
                  <Link to="/profile" className="flex items-center gap-2 px-4 py-2 hover:bg-black/5"><User size={15} />Profile & preferences</Link>
                  <Link to="/profile#addresses" className="flex items-center gap-2 px-4 py-2 hover:bg-black/5"><MapPin size={15} />Saved addresses</Link>
                  <Link to="/orders" className="flex items-center gap-2 px-4 py-2 hover:bg-black/5"><Receipt size={15} />Your orders</Link>
                  <Link to="/favourites" className="flex items-center gap-2 px-4 py-2 hover:bg-black/5"><Heart size={15} />Favourites</Link>
                  <Link to="/help" className="flex items-center gap-2 px-4 py-2 hover:bg-black/5"><LifeBuoy size={15} />Help & support</Link>
                  <Link to="/one" className="flex items-center gap-2 px-4 py-2 hover:bg-black/5"><Crown size={15} className="text-amber-600" />{user.is_member ? 'Twiggy One' : 'Join Twiggy One'}</Link>
                  <button className="flex w-full items-center gap-2 px-4 py-2 text-left text-red-600 hover:bg-red-50" onClick={() => { logout(); navigate('/') }}><LogOut size={15} />Log out</button>
                </div>
              )}
            </div>
          </nav>
        ) : (
          <nav className="flex items-center gap-2">
            <Link to="/login" className="btn-ghost">Log in</Link>
            <Link to="/signup" className="btn-primary">Sign up</Link>
          </nav>
        )}
      </div>
      {user && <div className="border-t border-black/5 px-3 py-1 sm:hidden"><LocationPicker /></div>}
    </header>
  )
}
