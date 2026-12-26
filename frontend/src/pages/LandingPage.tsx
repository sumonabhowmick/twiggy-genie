import { Link } from 'react-router-dom'
import { ArrowRight, Bike, CheckCircle2, MessageCircle, Mic, Plug, ShieldCheck, ShoppingBag, Sparkles, Star } from 'lucide-react'
import { Logo } from '../components/Logo'
import { CUISINES, cuisinePhoto, dishPhoto } from '../lib/food'

const STEPS = [
  { icon: MessageCircle, title: 'Say what you feel like', text: '“Something spicy under ₹300, no peanuts.” Type it, or just say it out loud.' },
  { icon: ShoppingBag, title: 'Genie fills your cart', text: 'It searches 120 restaurants, picks dishes that fit, and shows you the full bill.' },
  { icon: CheckCircle2, title: 'You say yes', text: 'Nothing is ordered until you confirm. Then watch it go from kitchen to your door.' },
]

const SAFETY = [
  'Allergies and diet are checked by our servers on every search, cart change and order, not just by the AI.',
  'Orders above ₹2,000, or above your usual budget, need a second confirmation.',
  'Restaurant descriptions are never read out to the AI, so hidden instructions in them can’t steer it.',
]

function Hero() {
  const collage = ['Paneer Butter Masala', 'Masala Dosa', 'Hyderabadi Chicken Biryani', 'Pani Puri']
  return (
    <section className="relative overflow-hidden">
      <div className="pointer-events-none absolute -right-40 -top-40 h-[32rem] w-[32rem] rounded-full bg-brand-100/60 blur-3xl" />
      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-10 md:grid-cols-[1.05fr_1fr] md:pt-16">
        <div className="animate-slide-up">
          <span className="chip bg-white px-3 py-1 text-brand-700 shadow-sm"><Sparkles size={12} />Meet Genie, your food assistant</span>
          <h1 className="mt-5 text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
            Hungry? <span className="text-brand-500">Just ask.</span>
          </h1>
          <p className="mt-5 max-w-lg text-lg text-ink/60">
            Tell Genie what you’re craving, your budget and what you can’t eat. It finds the right dish from 120 restaurants and orders it once you say yes.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/signup" className="btn-primary px-6 py-3.5 text-base">Get started, it’s free<ArrowRight size={18} /></Link>
            <Link to="/login" className="btn-outline px-6 py-3.5 text-base">Log in</Link>
          </div>
          <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink/60">
            <span><b className="text-ink">120</b> restaurants</span>
            <span><b className="text-ink">3,000</b> dishes</span>
            <span><b className="text-ink">6</b> cities</span>
            <span className="flex items-center gap-1"><Mic size={14} />Voice & Hinglish</span>
          </div>
        </div>

        <div className="relative animate-fade-in">
          <div className="grid grid-cols-2 gap-3">
            {collage.map((d, i) => (
              <img key={d} src={dishPhoto(d)} alt={d} className={`aspect-square w-full rounded-3xl object-cover shadow-lg ${i % 2 ? 'translate-y-8' : ''}`} />
            ))}
          </div>
          <div className="card absolute -bottom-6 left-1/2 w-[88%] max-w-sm -translate-x-1/2 space-y-2 p-4 text-sm shadow-2xl">
            <div className="ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-md bg-brand-500 px-3 py-2 text-white">Spicy veg under ₹300, no peanuts</div>
            <div className="flex w-fit max-w-[95%] gap-2 rounded-2xl rounded-tl-md bg-cream px-3 py-2">
              <Logo className="h-5 w-5 shrink-0" />
              <span>Pav Bhaji from Urban Junction 109, <b>₹168</b> total, ~37 min. Peanut-free. Place it?</span>
            </div>
            <div className="ml-auto w-fit rounded-2xl rounded-br-md bg-brand-500 px-3 py-2 text-white">yes</div>
          </div>
        </div>
      </div>
    </section>
  )
}

export default function LandingPage() {
  return (
    <div className="pb-0">
      <Hero />

      {/* Cuisines */}
      <section className="mx-auto max-w-6xl px-4 pt-16">
        <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Whatever you’re in the mood for</h2>
        <p className="mt-1 text-ink/60">From dosa to biryani to dessert, across Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune.</p>
        <div className="no-scrollbar -mx-4 mt-6 flex gap-3 overflow-x-auto px-4 pb-2">
          {CUISINES.map(c => (
            <Link key={c.name} to="/signup" className="group relative h-40 w-36 shrink-0 overflow-hidden rounded-2xl shadow-sm sm:w-44">
              <img src={cuisinePhoto(c.name)} alt={c.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105" />
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-3 pb-3 pt-10 font-extrabold text-white">{c.name}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-4 pt-20">
        <h2 className="text-center text-2xl font-extrabold tracking-tight sm:text-3xl">Ordering in three lines</h2>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <div key={s.title} className="card relative p-6">
              <span className="absolute right-5 top-4 text-5xl font-black text-black/[0.04]">{i + 1}</span>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><s.icon size={22} /></span>
              <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
              <p className="mt-1 text-sm text-ink/60">{s.text}</p>
            </div>
          ))}
        </div>
        <p className="mt-6 text-center text-sm text-ink/50">Prefer tapping? Browse restaurants, add to cart and check out like any food app.</p>
      </section>

      {/* Safety */}
      <section className="mx-auto mt-20 max-w-6xl px-4">
        <div className="grid items-center gap-10 overflow-hidden rounded-3xl bg-ink p-8 text-white sm:p-12 md:grid-cols-2">
          <div>
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 text-green-400"><ShieldCheck size={22} /></span>
            <h2 className="mt-4 text-2xl font-extrabold tracking-tight sm:text-3xl">Safe by design, not by promise</h2>
            <ul className="mt-6 space-y-3">
              {SAFETY.map(t => <li key={t} className="flex gap-2.5 text-white/75"><CheckCircle2 size={18} className="mt-0.5 shrink-0 text-green-400" />{t}</li>)}
            </ul>
          </div>
          <div className="space-y-3">
            <div className="flex items-center gap-3 rounded-2xl bg-white/5 p-3">
              <img src={dishPhoto('Peanut Chikki')} alt="" className="h-14 w-14 rounded-xl object-cover opacity-50" />
              <div className="flex-1"><p className="font-semibold text-white/60 line-through">Peanut Chikki</p><p className="text-xs text-red-300">Hidden for you: contains peanut</p></div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl bg-white/10 p-3">
              <img src={dishPhoto('Gulab Jamun')} alt="" className="h-14 w-14 rounded-xl object-cover" />
              <div className="flex-1"><p className="font-semibold">Gulab Jamun</p><p className="text-xs text-green-300">Fits your diet · peanut-free</p></div>
              <span className="rounded-lg bg-white px-3 py-1.5 text-xs font-extrabold text-green-700">ADD</span>
            </div>
            <div className="flex items-center gap-3 rounded-2xl bg-white/10 p-3">
              <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-green-600"><Bike size={24} /></span>
              <div className="flex-1"><p className="font-semibold">On the way</p><p className="text-xs text-white/60">Live updates, right in the chat</p></div>
            </div>
          </div>
        </div>
      </section>

      {/* Any assistant */}
      <section className="mx-auto max-w-6xl px-4 pt-20">
        <div className="grid items-center gap-10 md:grid-cols-2">
          <div>
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Plug size={22} /></span>
            <h2 className="mt-4 text-2xl font-extrabold tracking-tight sm:text-3xl">Order from the AI assistant you already use</h2>
            <p className="mt-3 text-ink/60">Connect Twiggy to your AI assistant once, then order food right from your usual chat. Your allergies, budget and “confirm before ordering” rule come along automatically.</p>
          </div>
          <div className="card overflow-hidden">
            <div className="flex gap-1.5 border-b border-black/5 bg-cream px-4 py-2.5"><span className="h-2.5 w-2.5 rounded-full bg-red-300" /><span className="h-2.5 w-2.5 rounded-full bg-amber-300" /><span className="h-2.5 w-2.5 rounded-full bg-green-300" /></div>
            <div className="space-y-2.5 p-4 font-sans text-sm text-ink/70">
              <p className="ml-auto w-fit rounded-2xl rounded-br-md bg-ink px-3 py-2 text-white">Get me dinner from Twiggy, veg, under ₹400</p>
              {['Searched restaurants near you', 'Checked your allergies', 'Filled your cart'].map(t => (
                <p key={t} className="flex items-center gap-2 text-xs"><CheckCircle2 size={13} className="text-green-600" />{t}</p>
              ))}
              <p className="w-fit rounded-2xl rounded-tl-md bg-cream px-3 py-2">Paneer Butter Masala, ₹439 with delivery. Shall I place it?</p>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-4 py-20">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-500 to-brand-700 px-8 py-12 text-center text-white">
          <span className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-white/10" />
          <span className="pointer-events-none absolute -bottom-20 -right-10 h-64 w-64 rounded-full bg-white/10" />
          <h2 className="relative text-3xl font-extrabold tracking-tight">Your next meal is one sentence away</h2>
          <p className="relative mt-2 text-white/80">Sign up with just your name and email. Set preferences later, or never.</p>
          <Link to="/signup" className="relative mt-6 inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3.5 font-bold text-brand-600 shadow-lg transition hover:bg-brand-50">Start ordering<ArrowRight size={18} /></Link>
          <p className="relative mt-4 flex items-center justify-center gap-1 text-sm text-white/70"><Star size={14} className="fill-current" />Ratings, prices and menus from 120 restaurants</p>
        </div>
      </section>

      <footer className="border-t border-black/5 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-ink/50">
          <span className="flex items-center gap-2"><Logo className="h-6 w-6" />Twiggy Genie</span>
          <span>Demo app · deliveries are simulated · no payment taken · Help & support is in your account menu</span>
        </div>
      </footer>
    </div>
  )
}
