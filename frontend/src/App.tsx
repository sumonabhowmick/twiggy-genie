import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import { Navbar } from './components/Navbar'
import { OrderNotifier } from './components/OrderNotifier'
import { FloatingCartBar } from './components/FloatingCartBar'
import { Footer } from './components/Footer'
import { useAuth } from './context/AuthContext'
import LandingPage from './pages/LandingPage'
import { ForgotPasswordPage, LoginPage, SignupPage } from './pages/AuthPages'
import OnboardingPage from './pages/OnboardingPage'
import HomePage from './pages/HomePage'
import ChatPage from './pages/ChatPage'
import ProfilePage from './pages/ProfilePage'
import RestaurantsPage from './pages/RestaurantsPage'
import RestaurantPage from './pages/RestaurantPage'
import CartPage from './pages/CartPage'
import OnePage from './pages/OnePage'
import GroupPage from './pages/GroupPage'
import FavouritesPage from './pages/FavouritesPage'
import HelpPage from './pages/HelpPage'
import { OrderDetailPage, OrdersPage } from './pages/OrdersPage'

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
        <Routes>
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
        </Routes>
      </main>
      {user && !bare && pathname !== '/chat' && !pathname.startsWith('/group/') && <Footer />}
      {user && !bare && <FloatingCartBar />}
      {user && <OrderNotifier />}
    </div>
  )
}
