import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { lazy, Suspense, type ReactNode } from 'react'
import { Navbar } from './components/Navbar'
import { OrderNotifier } from './components/OrderNotifier'
import { FloatingCartBar } from './components/FloatingCartBar'
import { Footer } from './components/Footer'
import { useAuth } from './context/AuthContext'
import LandingPage from './pages/LandingPage'
import { ForgotPasswordPage, LoginPage, SignupPage } from './pages/AuthPages'
// Pages behind login load on demand (code splitting), so the first visit downloads only the landing/login code.
const OnboardingPage = lazy(() => import('./pages/OnboardingPage'))
const HomePage = lazy(() => import('./pages/HomePage'))
const ChatPage = lazy(() => import('./pages/ChatPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const RestaurantsPage = lazy(() => import('./pages/RestaurantsPage'))
const RestaurantPage = lazy(() => import('./pages/RestaurantPage'))
const CartPage = lazy(() => import('./pages/CartPage'))
const OnePage = lazy(() => import('./pages/OnePage'))
const GroupPage = lazy(() => import('./pages/GroupPage'))
const FavouritesPage = lazy(() => import('./pages/FavouritesPage'))
const HelpPage = lazy(() => import('./pages/HelpPage'))
const OrdersPage = lazy(() => import('./pages/OrdersPage').then(m => ({ default: m.OrdersPage })))
const OrderDetailPage = lazy(() => import('./pages/OrdersPage').then(m => ({ default: m.OrderDetailPage })))

const PageLoading = () => <div className="mx-auto max-w-5xl space-y-4 p-8"><div className="skeleton h-10 w-1/3" /><div className="skeleton h-40" /><div className="skeleton h-40" /></div>

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <div className="mx-auto max-w-5xl space-y-4 p-8"><div className="skeleton h-10 w-1/3" /><div className="skeleton h-40" /></div>
  return user ? <>{children}</> : <Navigate to="/login" replace state={{ from: location.pathname }} />
}

const BARE = ['/welcome']

export default function App() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const bare = BARE.includes(pathname)
  return (
    <div className="flex min-h-full flex-col">
      {!bare && <Navbar />}
      <main className="flex-1">
        <Suspense fallback={<PageLoading />}><Routes>
          <Route path="/" element={user ? <Navigate to="/home" replace /> : <LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/forgot" element={<ForgotPasswordPage />} />
          <Route path="/welcome" element={<Protected><OnboardingPage /></Protected>} />
          <Route path="/home" element={<Protected><HomePage /></Protected>} />
          <Route path="/chat" element={<Protected><ChatPage /></Protected>} />
          <Route path="/restaurants" element={<Protected><RestaurantsPage /></Protected>} />
          <Route path="/restaurants/:restaurantId" element={<Protected><RestaurantPage /></Protected>} />
          <Route path="/cart" element={<Protected><CartPage /></Protected>} />
          <Route path="/cart/:restaurantId" element={<Protected><CartPage /></Protected>} />
          <Route path="/one" element={<Protected><OnePage /></Protected>} />
          <Route path="/group/:token" element={<Protected><GroupPage /></Protected>} />
          <Route path="/favourites" element={<Protected><FavouritesPage /></Protected>} />
          <Route path="/help" element={<Protected><HelpPage /></Protected>} />
          <Route path="/orders" element={<Protected><OrdersPage /></Protected>} />
          <Route path="/orders/:orderId" element={<Protected><OrderDetailPage /></Protected>} />
          <Route path="/profile" element={<Protected><ProfilePage /></Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes></Suspense>
      </main>
      {user && !bare && pathname !== '/chat' && !pathname.startsWith('/group/') && <Footer />}
      {user && !bare && <FloatingCartBar />}
      {user && <OrderNotifier />}
    </div>
  )
}
