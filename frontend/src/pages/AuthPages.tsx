import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck, Sparkles, Star, User } from 'lucide-react'
import { useAuth, type CodeChallenge } from '../context/AuthContext'
import { api, ApiError } from '../services/api'
import { Logo } from '../components/Logo'
import { dishPhoto } from '../lib/food'

const COLUMNS = [
  ['Paneer Butter Masala', 'Masala Dosa', 'Hyderabadi Chicken Biryani', 'Gulab Jamun', 'Pav Bhaji'],
  ['Pani Puri', 'Butter Chicken', 'Veg Hakka Noodles', 'Rasmalai', 'Idli Sambar'],
  ['Chole Bhature', 'Prawn Curry', 'Quinoa Salad', 'Vada Pav', 'Chocolate Brownie'],
]

/** Moving mosaic of real dish photos with a few floating "app moments". */
function FoodShowcase() {
  return (
    <div className="relative hidden overflow-hidden bg-ink lg:block">
      <div className="absolute inset-0 grid grid-cols-3 gap-3 p-3 opacity-90">
        {COLUMNS.map((col, i) => (
          <div key={i} className="overflow-hidden">
            <div className={`flex flex-col gap-3 ${i === 1 ? '-mt-24' : ''}`}>
              {col.map((d, j) => (
                <img key={j} src={dishPhoto(d)} alt="" className="aspect-[4/5] w-full rounded-2xl object-cover" loading="lazy" />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/75 to-ink/20" />

      {/* app moments (static, kept in the top area so they never cover the headline) */}
      <div className="absolute left-10 top-10 flex items-center gap-2 rounded-2xl bg-white/95 px-4 py-3 shadow-2xl">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-green-600 text-white"><Star size={16} className="fill-white" /></span>
        <span><span className="block text-sm font-extrabold text-ink">4.8 Rogan Josh</span><span className="block text-xs text-ink/50">Tadka Cafe 73</span></span>
      </div>
      <div className="absolute right-10 top-28 flex items-center gap-2 rounded-2xl bg-white/95 px-4 py-3 shadow-2xl">
        <CheckCircle2 size={22} className="text-green-600" />
        <span><span className="block text-sm font-extrabold text-ink">Order placed!</span><span className="block text-xs text-ink/50">Arriving in ~24 min</span></span>
      </div>

      <div className="absolute inset-x-0 bottom-0 p-12 text-white">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur"><Sparkles size={13} />Meet Genie, your food assistant</span>
        <h2 className="mt-4 text-5xl font-extrabold leading-[1.05] tracking-tight">Hungry?<br /><span className="text-brand-300">Just ask.</span></h2>
        <p className="mt-3 max-w-md text-white/75">Tell Genie what you crave, your budget and what you can't eat. It handles the rest, and nothing is ordered until you say yes.</p>
        <div className="mt-6 flex gap-8">
          {[['120', 'restaurants'], ['3,000', 'dishes'], ['6', 'cities']].map(([n, l]) => (
            <div key={l}><p className="text-2xl font-extrabold">{n}</p><p className="text-xs uppercase tracking-wide text-white/60">{l}</p></div>
          ))}
        </div>
      </div>
    </div>
  )
}

function Shell({ mode, title, subtitle, children }: { mode: 'login' | 'signup'; title: string; subtitle: string; children: ReactNode }) {
  const from = (useLocation().state as { from?: string } | null)?.from
  return (
    <div className="grid min-h-[calc(100vh-4rem)] lg:grid-cols-[1.1fr_1fr]">
      <FoodShowcase />
      <div className="relative flex items-center justify-center overflow-hidden px-4 py-10">
        <div className="pointer-events-none absolute -right-32 -top-32 h-80 w-80 rounded-full bg-brand-100/70 blur-3xl" />
        <div className="relative w-full max-w-md animate-slide-up">
          {/* phone: a small photo strip instead of the big showcase */}
          <div className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 lg:hidden">
            {COLUMNS[0].map(d => <img key={d} src={dishPhoto(d)} alt="" className="h-20 w-20 shrink-0 rounded-2xl object-cover" />)}
          </div>
          <div className="card p-7 sm:p-8">
            <div className="flex items-center justify-between">
              <Logo className="h-10 w-10" />
              <div className="flex rounded-xl bg-black/5 p-1 text-sm font-semibold">
                <Link to="/login" state={{ from }} className={`rounded-lg px-4 py-1.5 transition ${mode === 'login' ? 'bg-white shadow-sm' : 'text-ink/50 hover:text-ink'}`}>Log in</Link>
                <Link to="/signup" state={{ from }} className={`rounded-lg px-4 py-1.5 transition ${mode === 'signup' ? 'bg-white shadow-sm' : 'text-ink/50 hover:text-ink'}`}>Sign up</Link>
              </div>
            </div>
            <h1 className="mt-6 text-3xl font-extrabold tracking-tight">{title}</h1>
            <p className="mt-1 text-sm text-ink/55">{subtitle}</p>
            <div className="mt-6">{children}</div>
          </div>
          <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-ink/45"><ShieldCheck size={13} />Your diet and allergies are checked on every order.</p>
        </div>
      </div>
    </div>
  )
}

function Field({ id, label, icon: Icon, children }: { id: string; label: string; icon: typeof Mail; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="relative">
        <Icon size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink/35" />
        {children}
      </div>
    </div>
  )
}

function PasswordInput({ value, onChange, autoComplete, minLength }: { value: string; onChange: (v: string) => void; autoComplete: string; minLength?: number }) {
  const [show, setShow] = useState(false)
  return (
    <>
      <input id="password" type={show ? 'text' : 'password'} className="input py-3 pl-10 pr-10" value={value} onChange={e => onChange(e.target.value)}
        required minLength={minLength} maxLength={72} autoComplete={autoComplete} placeholder="••••••••" />
      <button type="button" onClick={() => setShow(s => !s)} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-ink/40 hover:text-ink/70" aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </>
  )
}

function strength(pw: string) {
  let s = 0
  if (pw.length >= 8) s++
  if (pw.length >= 12) s++
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++
  return [{ label: 'Too short', color: 'bg-red-400' }, { label: 'Okay', color: 'bg-amber-400' }, { label: 'Good', color: 'bg-lime-500' },
    { label: 'Strong', color: 'bg-green-600' }, { label: 'Very strong', color: 'bg-green-700' }][pw.length < 8 ? 0 : s]
}

/** Second step shared by login (2FA) and signup (email verification): enter the 6-digit emailed code. */
function CodeStep({ challenge, verb, busy, error, onVerify, onResend, onBack }: {
  challenge: CodeChallenge; verb: string; busy: boolean; error: string | null
  onVerify: (code: string) => void; onResend: () => Promise<void>; onBack: () => void
}) {
  const [code, setCode] = useState('')
  const [cooldown, setCooldown] = useState(30)
  useEffect(() => { if (!cooldown) return; const t = setTimeout(() => setCooldown(c => c - 1), 1000); return () => clearTimeout(t) }, [cooldown])
  return (
    <form onSubmit={e => { e.preventDefault(); onVerify(code) }} className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
        <ShieldCheck size={18} className="mt-0.5 shrink-0" />
        <p>{challenge.message} <button type="button" className="font-semibold underline-offset-2 hover:underline" onClick={onBack}>Change</button></p>
      </div>
      {challenge.demo_code && (
        <p className="rounded-xl border border-dashed border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <b>Demo mode:</b> no email server is set up, so here's your code: <span data-testid="demo-code" className="font-mono text-base font-bold tracking-widest">{challenge.demo_code}</span>
        </p>
      )}
      <div>
        <label className="label" htmlFor="otp-code">6-digit code</label>
        <input id="otp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
          className="input py-3 text-center font-mono text-2xl font-bold tracking-[0.6em]" placeholder="••••••"
          value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
      <button className="btn-primary w-full py-3.5 text-base" disabled={busy || code.length !== 6}>{busy ? <Loader2 size={17} className="animate-spin" /> : <>{verb}<ArrowRight size={17} /></>}</button>
      <p className="text-center text-sm text-ink/55">
        {cooldown ? <>Didn't get it? Resend in {cooldown}s</> : <button type="button" className="font-semibold text-brand-600" onClick={async () => { await onResend(); setCode(''); setCooldown(30) }}>Resend code</button>}
      </p>
    </form>
  )
}

export function LoginPage() {
  const { login, verifyLogin, user } = useAuth()
  const navigate = useNavigate()
  const [alreadyIn] = useState(Boolean(user))
  const from = (useLocation().state as { from?: string } | null)?.from
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('')
  const [challenge, setChallenge] = useState<CodeChallenge | null>(null)
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false)
  const done = () => navigate(from && from !== '/login' ? from : '/home', { replace: true })
  const message = (err: unknown, fallback: string) => err instanceof ApiError ? err.message : fallback

  async function sendPassword() {
    const c = await login(email, password)
    if (c) setChallenge(c); else done()
  }
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null)
    try { await sendPassword() } catch (err) { setError(message(err, 'Login failed')) }
    setBusy(false)
  }
  async function verify(code: string) {
    setBusy(true); setError(null)
    try { await verifyLogin(challenge!.challenge_id, code); done() } catch (err) { setError(message(err, 'Could not verify the code')) }
    setBusy(false)
  }
  if (alreadyIn) return <Navigate to="/home" replace />
  return (
    <Shell mode="login" title={challenge ? 'Check your email' : 'Welcome back'}
      subtitle={challenge ? 'One more step to keep your account safe.' : 'Log in to pick up where you left off.'}>
      {challenge ? (
        <CodeStep challenge={challenge} verb="Verify & log in" busy={busy} error={error} onVerify={verify}
          onResend={async () => { setError(null); try { await sendPassword() } catch (err) { setError(message(err, 'Could not resend the code')) } }}
          onBack={() => { setChallenge(null); setError(null) }} />
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field id="email" label="Email" icon={Mail}>
            <input id="email" type="email" className="input py-3 pl-10" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" autoFocus />
          </Field>
          <Field id="password" label="Password" icon={Lock}>
            <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" />
          </Field>
          <p className="-mt-2 text-right"><Link to="/forgot" state={{ email }} className="text-sm font-semibold text-brand-600 hover:underline">Forgot password?</Link></p>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
          <button className="btn-primary w-full py-3.5 text-base" disabled={busy}>{busy ? <><Loader2 size={17} className="animate-spin" />Logging in…</> : <>Log in<ArrowRight size={17} /></>}</button>
          <p className="flex items-center justify-center gap-1.5 text-xs text-ink/45"><ShieldCheck size={13} />We'll email you a code to confirm it's you.</p>
        </form>
      )}
      <p className="mt-4 text-center text-sm text-ink/55">New to Twiggy? <Link to="/signup" state={{ from }} className="font-semibold text-brand-600">Create an account</Link></p>
    </Shell>
  )
}

export function ForgotPasswordPage() {
  const { resetPassword, user } = useAuth()
  const navigate = useNavigate()
  const [alreadyIn] = useState(Boolean(user))
  const [email, setEmail] = useState((useLocation().state as { email?: string } | null)?.email ?? '')
  const [sent, setSent] = useState<{ message: string; demo_code?: string } | null>(null)
  const [code, setCode] = useState(''); const [password, setPassword] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false)
  useEffect(() => { if (!cooldown) return; const t = setTimeout(() => setCooldown(c => c - 1), 1000); return () => clearTimeout(t) }, [cooldown])
  const message = (err: unknown, fallback: string) => err instanceof ApiError ? err.message : fallback

  async function send(e?: FormEvent) {
    e?.preventDefault(); setBusy(true); setError(null)
    try { setSent(await api<{ message: string; demo_code?: string }>('/api/auth/password/forgot', { method: 'POST', json: { email } })); setCode(''); setCooldown(30) }
    catch (err) { setError(message(err, 'Could not send the code')) }
    setBusy(false)
  }
  async function reset(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null)
    try { await resetPassword(email, code, password); navigate('/home', { replace: true }) }
    catch (err) { setError(message(err, 'Could not reset the password')) }
    setBusy(false)
  }
  if (alreadyIn) return <Navigate to="/home" replace />
  return (
    <Shell mode="login" title={sent ? 'Set a new password' : 'Forgot your password?'}
      subtitle={sent ? 'Enter the code we emailed you and choose a new password.' : "Enter your account email and we'll send you a code to reset it."}>
      {!sent ? (
        <form onSubmit={send} className="space-y-4">
          <Field id="email" label="Email" icon={Mail}>
            <input id="email" type="email" className="input py-3 pl-10" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" autoFocus />
          </Field>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
          <button className="btn-primary w-full py-3.5 text-base" disabled={busy}>{busy ? <Loader2 size={17} className="animate-spin" /> : <>Send code<ArrowRight size={17} /></>}</button>
        </form>
      ) : (
        <form onSubmit={reset} className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
            <ShieldCheck size={18} className="mt-0.5 shrink-0" />
            <p>{sent.message} <button type="button" className="font-semibold underline-offset-2 hover:underline" onClick={() => { setSent(null); setError(null) }}>Change</button></p>
          </div>
          {sent.demo_code && (
            <p className="rounded-xl border border-dashed border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              <b>Demo:</b> here's your code: <span data-testid="demo-code" className="font-mono text-base font-bold tracking-widest">{sent.demo_code}</span>
            </p>
          )}
          <div>
            <label className="label" htmlFor="otp-code">6-digit code</label>
            <input id="otp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
              className="input py-3 text-center font-mono text-2xl font-bold tracking-[0.6em]" placeholder="••••••"
              value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
          </div>
          <Field id="password" label="New password" icon={Lock}>
            <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" minLength={8} />
          </Field>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
          <button className="btn-primary w-full py-3.5 text-base" disabled={busy || code.length !== 6 || password.length < 8}>{busy ? <Loader2 size={17} className="animate-spin" /> : <>Reset password & log in<ArrowRight size={17} /></>}</button>
          <p className="text-center text-sm text-ink/55">
            {cooldown ? <>Didn't get it? Resend in {cooldown}s</> : <button type="button" className="font-semibold text-brand-600" onClick={() => send()}>Resend code</button>}
          </p>
        </form>
      )}
      <p className="mt-4 text-center text-sm text-ink/55">Remembered it? <Link to="/login" className="font-semibold text-brand-600">Back to log in</Link></p>
    </Shell>
  )
}

export function SignupPage() {
  const { signup, user } = useAuth()
  const navigate = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from
  const [alreadyIn] = useState(Boolean(user))
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false)
  const [challenge, setChallenge] = useState<CodeChallenge | null>(null)
  const pw = strength(password)
  const message = (err: unknown, fallback: string) => err instanceof ApiError ? err.message : fallback
  const sendCode = async () => setChallenge(await api<CodeChallenge>('/api/auth/signup/code', { method: 'POST', json: { email } }))
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null)
    try { await sendCode() } catch (err) { setError(message(err, 'Could not send the code')) }
    setBusy(false)
  }
  async function verify(code: string) {
    setBusy(true); setError(null)
    try { await signup({ name, email, password, email_code: code }); navigate('/welcome', { replace: true, state: { from } }) }
    catch (err) { setError(message(err, 'Signup failed')) }
    setBusy(false)
  }
  if (alreadyIn) return <Navigate to="/home" replace />
  if (challenge) return (
    <Shell mode="signup" title="Verify your email" subtitle="Enter the code we sent you to finish creating your account.">
      <CodeStep challenge={challenge} verb="Verify & create account" busy={busy} error={error} onVerify={verify}
        onResend={async () => { setError(null); try { await sendCode() } catch (err) { setError(message(err, 'Could not resend the code')) } }}
        onBack={() => { setChallenge(null); setError(null) }} />
    </Shell>
  )
  return (
    <Shell mode="signup" title="Create your account" subtitle="Takes 30 seconds. Address and food preferences come next, or later.">
      <form onSubmit={submit} className="space-y-4">
        <Field id="name" label="Your name" icon={User}>
          <input id="name" className="input py-3 pl-10" placeholder="e.g. Riya Sharma" value={name} onChange={e => setName(e.target.value)} required autoComplete="name" autoFocus />
        </Field>
        <Field id="email" label="Email" icon={Mail}>
          <input id="email" type="email" className="input py-3 pl-10" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" />
        </Field>
        <div>
          <Field id="password" label="Password" icon={Lock}>
            <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" minLength={8} />
          </Field>
          {password && (
            <div className="mt-2 flex items-center gap-2">
              <div className="flex flex-1 gap-1">{[0, 1, 2, 3].map(i => <span key={i} className={`h-1.5 flex-1 rounded-full ${['Too short', 'Okay', 'Good', 'Strong', 'Very strong'].indexOf(pw.label) > i || (pw.label !== 'Too short' && i === 0) ? pw.color : 'bg-black/10'}`} />)}</div>
              <span className="w-20 text-right text-xs font-medium text-ink/50">{pw.label}</span>
            </div>
          )}
          {!password && <p className="mt-1 text-xs text-ink/45">At least 8 characters.</p>}
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
        <button className="btn-primary w-full py-3.5 text-base" disabled={busy}>{busy ? <><Loader2 size={17} className="animate-spin" />Sending code…</> : <>Continue<ArrowRight size={17} /></>}</button>
        <ul className="grid gap-1.5 rounded-xl bg-cream p-3 text-xs text-ink/65">
          {['Order by chatting with Genie, by voice or by tapping', 'Allergy- and diet-safe picks, checked on every order', 'Coupons, free delivery with Twiggy One, group orders'].map(t => (
            <li key={t} className="flex items-center gap-2"><CheckCircle2 size={14} className="shrink-0 text-green-600" />{t}</li>
          ))}
        </ul>
        <p className="text-center text-sm text-ink/55">Already have an account? <Link to="/login" state={{ from }} className="font-semibold text-brand-600">Log in</Link></p>
      </form>
    </Shell>
  )
}
