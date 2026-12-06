import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, animate as animateMotion, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import { io } from 'socket.io-client'
import Swal from 'sweetalert2'
import 'sweetalert2/dist/sweetalert2.min.css'
import { apiRequest } from './api.js'
import Reveal from './animations/Reveal.jsx'
import { fadeIn, hoverLift, slideUp, staggerContainer } from './animations/variants.js'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
const money = (amount) => `Rs ${(amount || 0).toLocaleString('en-PK')}`
const dateLabel = (date) => new Date(date).toLocaleString('en-PK', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
})
const statusNames = {
  requested: 'Requested',
  accepted: 'Accepted',
  on_the_way: 'On the way',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
}
const nextProviderStatus = {
  requested: 'accepted',
  accepted: 'on_the_way',
  on_the_way: 'in_progress',
  in_progress: 'completed',
}
const serviceIcon = {
  'home-cleaning': '✦',
  plumbing: '⌁',
  electrician: 'ϟ',
  'ac-repair': '❋',
  doctor: '＋',
  nursing: '♡',
  physiotherapy: '↗',
  'lab-test': '◉',
}
const localDateTimeNow = () => {
  const date = new Date()
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

function alertError(error) {
  Swal.fire({
    icon: 'error',
    title: 'That didn’t work',
    text: error.message || 'Please try again in a moment.',
    confirmButtonColor: '#18784e',
  })
}

function App() {
  const shouldReduceMotion = useReducedMotion()
  const [user, setUser] = useState(null)
  const [authMode, setAuthMode] = useState('login')
  const [accountRole, setAccountRole] = useState('customer')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [booting, setBooting] = useState(true)
  const [startupError, setStartupError] = useState('')
  const [tab, setTab] = useState('discover')
  const [services, setServices] = useState([])
  const [bookings, setBookings] = useState([])
  const [wallet, setWallet] = useState({ balance: 0, transactions: [] })
  const [profile, setProfile] = useState(null)
  const [providerProfiles, setProviderProfiles] = useState([])
  const [providerDocuments, setProviderDocuments] = useState([])
  const [adminMetrics, setAdminMetrics] = useState(null)
  const [bookingQuery, setBookingQuery] = useState('')
  const [bookingFilter, setBookingFilter] = useState('all')
  const [bookingCategory, setBookingCategory] = useState('all')
  const [unreadCount, setUnreadCount] = useState(0)
  const [notifications, setNotifications] = useState([])
  const [selectedService, setSelectedService] = useState(null)
  const [bookingDate, setBookingDate] = useState('')
  const [minimumBookingDate, setMinimumBookingDate] = useState('')
  const [bookingAddress, setBookingAddress] = useState('')
  const [bookingNotes, setBookingNotes] = useState('')
  const [providerPhone, setProviderPhone] = useState('')
  const [providerCity, setProviderCity] = useState('')
  const [providerBio, setProviderBio] = useState('')
  const [providerCategories, setProviderCategories] = useState(['Home'])
  const [document, setDocument] = useState(null)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All')
  const [showNotifications, setShowNotifications] = useState(false)
  const [loading, setLoading] = useState(false)
  const providerProfileInitialized = useRef(false)
  const userId = user?._id
  const currentUserRole = user?.role

  useEffect(() => {
    let active = true
    apiRequest('/api/auth/me')
      .then(({ user: currentUser }) => {
        if (active) setUser(currentUser)
      })
      .catch((error) => {
        if (active && error.status !== 401) setStartupError(error.message)
      })
      .finally(() => {
        if (active) setBooting(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!userId) return undefined
    let active = true

    const refresh = async () => {
      try {
        const [dashboard, serviceData, walletData, notificationData, documentData, adminData] = await Promise.all([
          apiRequest('/api/dashboard'),
          apiRequest('/api/services'),
          apiRequest('/api/wallet'),
          apiRequest('/api/notifications'),
          currentUserRole === 'provider' ? apiRequest('/api/provider/documents') : Promise.resolve({ documents: [] }),
          currentUserRole === 'admin'
            ? Promise.all([apiRequest('/api/admin/bookings'), apiRequest('/api/admin/overview')])
            : Promise.resolve(null),
        ])
        if (!active) return
        setUser(dashboard.user)
        setProfile(dashboard.profile)
        if (adminData) {
          setBookings(adminData[0].bookings)
          setAdminMetrics(adminData[1].metrics)
        } else {
          setBookings(dashboard.bookings)
        }
        if (dashboard.profile && !providerProfileInitialized.current) {
          setProviderPhone(dashboard.profile.phone || '')
          setProviderCity(dashboard.profile.city || '')
          setProviderBio(dashboard.profile.bio || '')
          setProviderCategories(dashboard.profile.serviceCategories || [])
          providerProfileInitialized.current = true
        }
        setUnreadCount(notificationData.unreadCount)
        setNotifications(notificationData.notifications)
        setServices(serviceData.services)
        setWallet(walletData)
        setProviderDocuments(documentData.documents)
      } catch (error) {
        if (active) alertError(error)
      }
    }

    refresh()
    const socket = io(API_BASE_URL || window.location.origin, { withCredentials: true })
    socket.on('notification:new', (notification) => {
      if (!active) return
      setUnreadCount((count) => count + 1)
      setNotifications((items) => [notification, ...items].slice(0, 30))
      Swal.mixin({
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 3300,
        timerProgressBar: true,
      }).fire({ icon: 'info', title: notification.title, text: notification.message })
      refresh()
    })
    socket.on('booking:updated', refresh)
    socket.on('providers:updated', async () => {
      if (!active || currentUserRole !== 'admin') return
      try {
        const [overview, providerData] = await Promise.all([
          apiRequest('/api/admin/overview'),
          apiRequest('/api/admin/providers'),
        ])
        if (!active) return
        setAdminMetrics(overview.metrics)
        setProviderProfiles(providerData.providers)
      } catch (error) {
        if (active) alertError(error)
      }
    })
    return () => {
      active = false
      socket.disconnect()
    }
  }, [userId, currentUserRole])

  useEffect(() => {
    if (currentUserRole !== 'admin') return undefined
    let active = true
    Promise.all([apiRequest('/api/admin/overview'), apiRequest('/api/admin/providers')])
      .then(([overview, providerData]) => {
        if (!active) return
        setAdminMetrics(overview.metrics)
        setProviderProfiles(providerData.providers)
      })
      .catch((error) => {
        if (active) alertError(error)
      })
    return () => { active = false }
  }, [userId, currentUserRole])

  const filteredServices = useMemo(() => services.filter((service) => {
    const matchesCategory = category === 'All' || service.category === category
    const query = search.trim().toLowerCase()
    return matchesCategory && (!query || `${service.name} ${service.category} ${service.description}`.toLowerCase().includes(query))
  }), [services, category, search])
  const filteredAdminBookings = useMemo(() => {
    const query = bookingQuery.trim().toLowerCase()
    return bookings.filter((booking) => {
      const matchesStatus = bookingFilter === 'all' || booking.status === bookingFilter
      const matchesCategory = bookingCategory === 'all' || booking.category === bookingCategory
      const searchable = `${booking.bookingNumber} ${booking.serviceName} ${booking.category} ${booking.address || ''} ${booking.customerId?.username || ''} ${booking.providerId?.username || ''}`.toLowerCase()
      return matchesStatus && matchesCategory && (!query || searchable.includes(query))
    })
  }, [bookings, bookingCategory, bookingFilter, bookingQuery])

  const runAuth = async (event) => {
    event.preventDefault()
    setSubmitting(true)
    try {
      const registering = authMode === 'register'
      const payload = {
        ...(registering ? { username, role: accountRole } : {}),
        email,
        password,
        ...(registering && accountRole === 'admin' ? { inviteCode } : {}),
      }
      const endpoint = registering
        ? accountRole === 'admin' ? '/api/auth/register-admin' : '/api/auth/register'
        : '/api/auth/login'
      const result = await apiRequest(endpoint, { method: 'POST', body: JSON.stringify(payload) })
      setUser(result.user)
      setPassword('')
      setInviteCode('')
      await Swal.fire({
        icon: 'success',
        title: registering ? 'Welcome to Sahulat' : 'Welcome back',
        text: 'Your everyday services, a little simpler.',
        timer: 1500,
        showConfirmButton: false,
      })
    } catch (error) {
      alertError(error)
    } finally {
      setSubmitting(false)
    }
  }

  const loginWithGoogle = () => {
    window.location.href = `${API_BASE_URL || window.location.origin}/api/auth/google`
  }

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' })
      setUser(null)
      setBookings([])
      providerProfileInitialized.current = false
      setTab('discover')
    } catch (error) {
      alertError(error)
    }
  }

  const createBooking = async (event) => {
    event.preventDefault()
    setLoading(true)
    try {
      const { booking } = await apiRequest('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          serviceId: selectedService.id,
          scheduledAt: new Date(bookingDate).toISOString(),
          address: bookingAddress,
          notes: bookingNotes,
        }),
      })
      setBookings((items) => [booking, ...items])
      setSelectedService(null)
      setBookingAddress('')
      setBookingNotes('')
      await Swal.fire({
        icon: 'success',
        title: 'You’re all booked',
        text: `${booking.bookingNumber} · ${selectedService.name}`,
        confirmButtonText: 'Lovely',
        confirmButtonColor: '#18784e',
      })
      setTab('bookings')
    } catch (error) {
      alertError(error)
    } finally {
      setLoading(false)
    }
  }

  const changeBookingStatus = async (booking, status) => {
    try {
      const { booking: updated } = await apiRequest(`/api/bookings/${booking._id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setBookings((items) => items.map((item) => item._id === updated._id ? { ...item, ...updated } : item))
      Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: `Booking ${statusNames[status].toLowerCase()}`, showConfirmButton: false, timer: 1800 })
    } catch (error) {
      alertError(error)
    }
  }

  const payForBooking = async (booking) => {
    const result = await Swal.fire({
      title: 'Pay from your Sahulat wallet?',
      text: `${booking.serviceName} · ${money(booking.amount)}`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Pay securely',
      confirmButtonColor: '#18784e',
    })
    if (!result.isConfirmed) return
    try {
      const key = window.crypto?.randomUUID?.() || `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      const { booking: updated, transaction } = await apiRequest(`/api/bookings/${booking._id}/pay`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({}),
      })
      setBookings((items) => items.map((item) => item._id === updated._id ? { ...item, ...updated } : item))
      const walletData = await apiRequest('/api/wallet')
      setWallet(walletData)
      await Swal.fire({
        icon: 'success',
        title: 'Payment complete',
        html: `<p>${booking.bookingNumber}</p><p><strong>${money(booking.amount)}</strong></p><p class="receipt-code">Receipt ${transaction?._id || 'ready'}</p>`,
        confirmButtonText: 'Done',
        confirmButtonColor: '#18784e',
      })
    } catch (error) {
      alertError(error)
    }
  }

  const topUpWallet = async () => {
    const { value: amount } = await Swal.fire({
      title: 'Add wallet funds',
      input: 'number',
      inputLabel: 'Simulated top-up · Rs 500–50,000',
      inputAttributes: { min: '500', max: '50000', step: '500', placeholder: '5000' },
      showCancelButton: true,
      confirmButtonText: 'Add funds',
      confirmButtonColor: '#18784e',
      inputValidator: (value) => !value || Number(value) < 500 || Number(value) > 50000 ? 'Enter an amount between Rs 500 and Rs 50,000.' : undefined,
    })
    if (!amount) return
    try {
      const key = window.crypto?.randomUUID?.() || `topup-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      await apiRequest('/api/wallet/top-up', {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ amount: Number(amount) }),
      })
      setWallet(await apiRequest('/api/wallet'))
      Swal.fire({ icon: 'success', title: 'Wallet topped up', text: `${money(Number(amount))} has been added to your demo wallet.`, confirmButtonColor: '#18784e' })
    } catch (error) {
      alertError(error)
    }
  }

  const saveProviderProfile = async (event) => {
    event.preventDefault()
    setLoading(true)
    try {
      const { profile: updated } = await apiRequest('/api/provider/profile', {
        method: 'PUT',
        body: JSON.stringify({ serviceCategories: providerCategories, phone: providerPhone, city: providerCity, bio: providerBio }),
      })
      setProfile(updated)
      providerProfileInitialized.current = true
      Swal.fire({ icon: 'success', title: 'Profile sent for review', text: 'Upload your verification documents so our team can review your application.', confirmButtonColor: '#18784e' })
    } catch (error) {
      alertError(error)
    } finally {
      setLoading(false)
    }
  }

  const uploadProviderDocument = async (event) => {
    event.preventDefault()
    if (!document) return
    const formData = new FormData()
    formData.append('document', document)
    try {
      await apiRequest('/api/provider/documents', { method: 'POST', body: formData })
      setProviderDocuments((await apiRequest('/api/provider/documents')).documents)
      setDocument(null)
      event.target.reset()
      Swal.fire({ icon: 'success', title: 'Document uploaded', text: 'Your document is stored privately for admin review.', confirmButtonColor: '#18784e' })
    } catch (error) {
      alertError(error)
    }
  }

  const reviewProvider = async (providerId, status) => {
    try {
      const { profile: updated } = await apiRequest(`/api/admin/providers/${providerId}/verification`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setProviderProfiles((items) => items.map((item) => item._id === updated._id ? { ...item, ...updated } : item))
      setAdminMetrics((metrics) => metrics ? { ...metrics, pendingProviders: Math.max(0, metrics.pendingProviders - 1) } : metrics)
      Swal.fire({ icon: 'success', title: status === 'verified' ? 'Provider verified' : 'Application declined', confirmButtonColor: '#18784e' })
    } catch (error) {
      alertError(error)
    }
  }

  const createAdminInvite = async () => {
    try {
      const { code, expiresAt } = await apiRequest('/api/admin/invites', { method: 'POST', body: JSON.stringify({}) })
      await Swal.fire({
        icon: 'success',
        title: 'One-time admin invite',
        html: `<p class="invite-code">${code}</p><p>Expires ${dateLabel(expiresAt)}. Share it only with the intended administrator.</p>`,
        confirmButtonText: 'Close',
        confirmButtonColor: '#18784e',
      })
    } catch (error) {
      alertError(error)
    }
  }

  const markNotificationRead = async (notification) => {
    if (notification.readAt) return
    try {
      await apiRequest(`/api/notifications/${notification._id}/read`, { method: 'PATCH', body: JSON.stringify({}) })
      setNotifications((items) => items.map((item) => item._id === notification._id ? { ...item, readAt: new Date().toISOString() } : item))
      setUnreadCount((count) => Math.max(0, count - 1))
    } catch (error) {
      alertError(error)
    }
  }

  if (booting) {
    return <main className="loading-screen"><span className="brand-mark">s</span><p>Making everyday easier…</p></main>
  }

  if (startupError) {
    return <main className="loading-screen"><span className="brand-mark">s</span><h1>We’ll be right back.</h1><p>{startupError}</p><button className="primary-button" onClick={() => window.location.reload()}>Try again ↻</button></main>
  }

  if (!user) {
    const isRegister = authMode === 'register'
    return (
      <motion.main
        className="auth-page"
        initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
      >
        <motion.section
          className="auth-story"
          initial={shouldReduceMotion ? false : { opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
        >
          <a className="brand" href="#home"><span className="brand-mark">s</span> sahulat<span className="brand-period">.</span></a>
          <div className="hero-art" aria-hidden="true">
            <div className="art-sun" />
            <div className="art-house"><span className="art-roof" /><span className="art-window" /><span className="art-door" /></div>
            <div className="art-plant art-plant-one">✳</div>
            <div className="art-plant art-plant-two">✳</div>
            <span className="art-spark art-spark-one">✦</span>
            <span className="art-spark art-spark-two">✧</span>
          </div>
          <motion.div
            className="auth-story-copy"
            variants={staggerContainer}
            initial={shouldReduceMotion ? false : 'hidden'}
            animate="visible"
          >
            <motion.p className="eyebrow" variants={fadeIn}><span /> YOUR EVERYDAY, TAKEN CARE OF</motion.p>
            <h1><motion.span className="auth-headline-line" variants={slideUp}>Good help.</motion.span><motion.span className="auth-headline-line" variants={slideUp}><em>Right at home.</em></motion.span></h1>
            <motion.p variants={slideUp}>From a quick fix to a little extra care, find trusted local people who make the day feel lighter.</motion.p>
          </motion.div>
          <motion.p
            className="story-footer"
            initial={shouldReduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4, delay: shouldReduceMotion ? 0 : 0.35 }}
          >
            Home · Health · A little more ease
          </motion.p>
        </motion.section>
        <motion.section
          className="auth-form-side"
          initial={shouldReduceMotion ? false : { opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut', delay: shouldReduceMotion ? 0 : 0.06 }}
        >
          <div className="auth-topline">
            <span>Pakistan’s everyday services platform</span>
            <motion.button
              type="button"
              className="text-button"
              onClick={() => { setAuthMode(isRegister ? 'login' : 'register'); setPassword('') }}
              whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }}
              whileTap={shouldReduceMotion ? undefined : { scale: 0.97 }}
            >
              {isRegister ? 'Sign in' : 'Create an account'} <span>↗</span>
            </motion.button>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              className="auth-card"
              key={authMode}
              initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={shouldReduceMotion ? undefined : { opacity: 0, y: -6 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
            >
              <p className="eyebrow green-eyebrow">{isRegister ? 'A FRESH START' : 'WELCOME HOME'}</p>
              <h2>{isRegister ? 'Let’s get you started.' : 'The little things, handled.'}</h2>
              <p className="auth-intro">{isRegister ? 'Create your free Sahulat account in just a moment.' : 'Sign in to book a service, follow your booking and make yourself at home.'}</p>
              <motion.form
                onSubmit={runAuth}
                className="form-grid"
                variants={staggerContainer}
                initial={shouldReduceMotion ? false : 'hidden'}
                animate="visible"
              >
                {isRegister && (
                  <motion.label className="form-field full-field" variants={slideUp}>
                    <span>Your name</span>
                    <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" minLength={3} maxLength={30} placeholder="e.g. Ayesha Khan" required />
                  </motion.label>
                )}
                {isRegister && (
                  <motion.label className="form-field full-field" variants={slideUp}>
                    <span>I’m joining as</span>
                    <select value={accountRole} onChange={(event) => setAccountRole(event.target.value)}>
                      <option value="customer">A customer</option>
                      <option value="provider">A service provider</option>
                      <option value="admin">An administrator (invite required)</option>
                    </select>
                  </motion.label>
                )}
                <motion.label className="form-field full-field" variants={slideUp}>
                  <span>Email address</span>
                  <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" required />
                </motion.label>
                <motion.label className="form-field full-field" variants={slideUp}>
                  <span>Password</span>
                  <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={isRegister ? 'new-password' : 'current-password'} minLength={isRegister ? 8 : undefined} placeholder="At least 8 characters" required />
                </motion.label>
                {isRegister && accountRole === 'admin' && (
                  <motion.label className="form-field full-field" variants={slideUp}>
                    <span>One-time admin invite code</span>
                    <input value={inviteCode} onChange={(event) => setInviteCode(event.target.value)} autoComplete="off" required />
                  </motion.label>
                )}
                <motion.button
                  className="primary-button full-field"
                  type="submit"
                  disabled={submitting}
                  whileHover={shouldReduceMotion || submitting ? undefined : { scale: 1.03 }}
                  whileTap={shouldReduceMotion || submitting ? undefined : { scale: 0.97 }}
                  transition={{ duration: 0.18, ease: 'easeOut' }}
                >
                  {submitting ? 'One moment…' : isRegister ? 'Create my account' : 'Sign in securely'} <span>↗</span>
                </motion.button>
              </motion.form>
              <div className="auth-divider"><span>OR</span></div>
              <motion.button
                className="google-button"
                type="button"
                onClick={loginWithGoogle}
                whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }}
                whileTap={shouldReduceMotion ? undefined : { scale: 0.97 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
              >
                <span>G</span> Continue with Google
              </motion.button>
              <p className="auth-switch">
                {isRegister ? 'Already with us?' : 'New to Sahulat?'}
                <button type="button" onClick={() => { setAuthMode(isRegister ? 'login' : 'register'); setPassword('') }}>
                  {isRegister ? 'Sign in' : 'Create a free account'}
                </button>
              </p>
              <div className="trust-note"><span>♡</span> Your information stays private and secure.</div>
            </motion.div>
          </AnimatePresence>
          <p className="auth-bottom">MADE FOR THE WAY WE LIVE, RIGHT HERE.</p>
        </motion.section>
      </motion.main>
    )
  }

  const isProvider = user.role === 'provider'
  const isAdmin = user.role === 'admin'
  const isCustomer = user.role === 'customer' || user.role === 'user'
  const tabs = [
    ...(isCustomer ? [{ id: 'discover', label: 'Discover' }, { id: 'bookings', label: 'My bookings' }, { id: 'wallet', label: 'My wallet' }] : []),
    ...(isProvider ? [{ id: 'jobs', label: 'My jobs' }, { id: 'provider', label: 'Provider profile' }] : []),
    ...(isAdmin ? [{ id: 'overview', label: 'Overview' }, { id: 'providers', label: 'Providers' }, { id: 'all-bookings', label: 'Bookings' }] : []),
  ]
  const heading = {
    discover: 'A little help goes a long way.',
    bookings: 'Your bookings, all in one place.',
    wallet: 'A wallet that keeps things simple.',
    jobs: 'Good work starts with good care.',
    provider: 'Your provider profile.',
    overview: 'A better-run marketplace.',
    providers: 'Good people, carefully verified.',
    'all-bookings': 'The whole marketplace, at a glance.',
  }[tab] || 'Welcome to Sahulat.'

  return (
    <div className="app-shell">
      <motion.header
        className="site-header"
        initial={shouldReduceMotion ? false : { opacity: 0, y: -14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
      >
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); setTab(tabs[0]?.id || 'overview') }}>
          <span className="brand-mark">s</span> sahulat<span className="brand-period">.</span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          {tabs.map((item) => (
            <motion.button
              key={item.id}
              className={tab === item.id ? 'nav-item active' : 'nav-item'}
              onClick={() => setTab(item.id)}
              whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }}
              whileTap={shouldReduceMotion ? undefined : { scale: 0.97 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {item.label}
            </motion.button>
          ))}
        </nav>
        <div className="header-actions">
          <button className="icon-button notification-button" aria-label="Notifications" onClick={() => setShowNotifications((show) => !show)}>
            <span className="bell-icon" aria-hidden="true" />{unreadCount > 0 && <span className="notification-count">{unreadCount > 9 ? '9+' : unreadCount}</span>}
          </button>
          <div className="profile-chip"><span className="avatar">{user.username?.slice(0, 1).toUpperCase()}</span><span>{user.username}</span><button aria-label="Sign out" onClick={logout}>↗</button></div>
        </div>
      </motion.header>

      <AnimatePresence>
        {showNotifications && (
        <motion.aside
          className="notification-panel"
          initial={shouldReduceMotion ? false : { opacity: 0, y: -8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={shouldReduceMotion ? undefined : { opacity: 0, y: -6, scale: 0.99 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >
          <div className="panel-heading"><div><p className="eyebrow green-eyebrow">YOUR UPDATES</p><h3>Notifications</h3></div><button className="icon-button" onClick={() => setShowNotifications(false)} aria-label="Close notifications">×</button></div>
          {notifications.length ? notifications.slice(0, 10).map((notification) => (
            <button className={`notification-item ${notification.readAt ? '' : 'unread'}`} key={notification._id} onClick={() => markNotificationRead(notification)}>
              <span className="notification-dot" /><span><strong>{notification.title}</strong><small>{notification.message}</small><small>{dateLabel(notification.createdAt)}</small></span>
            </button>
          )) : <p className="empty-copy">You’re all caught up.</p>}
        </motion.aside>
        )}
      </AnimatePresence>

      <main className="page-content">
        {(tab === 'discover' && isCustomer) && (
          <motion.section
            className="welcome-banner"
            variants={staggerContainer}
            initial={shouldReduceMotion ? false : 'hidden'}
            animate="visible"
          >
            <div className="welcome-copy">
              <motion.p className="eyebrow" variants={fadeIn}><span /> YOUR NEIGHBOURHOOD, MADE EASIER</motion.p>
              <motion.h1 variants={staggerContainer} initial="hidden" animate="visible">
                <motion.span className="hero-line" variants={slideUp}>A little help goes</motion.span>
                <motion.span className="hero-line" variants={slideUp}>a long way.</motion.span>
              </motion.h1>
              <motion.p variants={slideUp}>Thoughtful people for the things that matter, right when you need them.</motion.p>
              <motion.div className="welcome-points" variants={fadeIn}><span>✓ Vetted professionals</span><span>✓ Clear, upfront prices</span></motion.div>
            </div>
            <motion.div className="welcome-illustration" aria-hidden="true" variants={fadeIn}><div className="illustration-circle motion-float"><span>⌂</span><i>✦</i><b>♡</b></div></motion.div>
            <div className="welcome-bottom"><span>FIND A SERVICE</span><span>01 — 08</span></div>
          </motion.section>
        )}

        <Reveal className="section-heading">
          <div><p className="eyebrow green-eyebrow">{isAdmin ? 'MARKETPLACE MANAGEMENT' : isProvider ? 'YOUR SAHULAT WORKSPACE' : tab === 'discover' ? 'A GOOD PLACE TO START' : 'YOUR SAHULAT SPACE'}</p><h2>{tab === 'discover' ? 'What can we help with?' : heading}</h2></div>
          {tab === 'discover' && <div className="service-search"><span>⌕</span><input aria-label="Search services" placeholder="Find a service…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>}
          {tab === 'wallet' && <button className="primary-button compact-button" onClick={topUpWallet}>＋ Add funds</button>}
          {tab === 'overview' && <button className="primary-button compact-button" onClick={createAdminInvite}>＋ Invite admin</button>}
        </Reveal>

        {tab === 'discover' && (
          <>
            <div className="category-pills">
              {['All', 'Home', 'Health'].map((item) => <button key={item} className={category === item ? 'category-pill selected' : 'category-pill'} onClick={() => setCategory(item)}>{item === 'All' ? 'All services' : item === 'Home' ? '⌂ Home' : '♡ Health'}</button>)}
            </div>
            <Reveal className="service-grid" variants={staggerContainer}>
              {filteredServices.map((service) => (
                <motion.article
                  className={`service-card ${service.color}`}
                  key={service.id}
                  variants={slideUp}
                  whileHover={shouldReduceMotion ? undefined : hoverLift.whileHover}
                  whileTap={shouldReduceMotion ? undefined : hoverLift.whileTap}
                >
                  <div className="service-card-top"><span className="service-icon">{serviceIcon[service.id]}</span><span className="service-category">{service.category}</span></div>
                  <h3>{service.name}</h3><p>{service.description}</p>
                  <div className="service-card-bottom"><span><strong>{money(service.price)}</strong><small> · {service.duration}</small></span><button className="round-arrow" aria-label={`Book ${service.name}`} onClick={() => { setSelectedService(service); const start = localDateTimeNow(); setBookingDate(start); setMinimumBookingDate(start); setBookingAddress('') }}>↗</button></div>
                </motion.article>
              ))}
              {!filteredServices.length && <div className="empty-state"><span>⌕</span><h3>No matching services</h3><p>Try a different search or category.</p></div>}
            </Reveal>
            <div className="help-strip"><span className="help-heart">♡</span><span><strong>Good service should feel good.</strong><small>Every provider is reviewed by our team before they can accept a job.</small></span><span className="strip-decoration">SAHULAT · 2026</span></div>
          </>
        )}

        {tab === 'bookings' && (
          <section className="content-card">
            <div className="card-title-row"><div><h3>Your service timeline</h3><p>Every update, from the first request to the finished job.</p></div><span className="result-count">{bookings.length} {bookings.length === 1 ? 'booking' : 'bookings'}</span></div>
            <BookingList bookings={bookings} user={user} onStatus={changeBookingStatus} onPay={payForBooking} animatedRows />
          </section>
        )}

        {tab === 'wallet' && (
          <>
            <motion.section
              className="wallet-hero"
              initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
            >
              <div><p className="eyebrow">YOUR SAHULAT WALLET</p><WalletBalance amount={wallet.balance} /><p className="wallet-caption">Available for your next booking</p></div>
              <span className="wallet-symbol">₨</span>
              <motion.button
                className="wallet-add"
                onClick={topUpWallet}
                whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }}
                whileTap={shouldReduceMotion ? undefined : { scale: 0.97 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
              >
                ＋ Add funds
              </motion.button>
            </motion.section>
            <section className="content-card"><div className="card-title-row"><div><h3>Recent activity</h3><p>Every payment and top-up, in one tidy place.</p></div></div>
              {wallet.transactions.length ? (
                <Reveal className="transaction-list" variants={staggerContainer}>
                  {wallet.transactions.map((transaction) => (
                    <motion.div className="transaction-row" key={transaction._id} variants={slideUp}>
                      <span className={`transaction-icon ${transaction.type}`}>{transaction.type === 'top_up' ? '↗' : '−'}</span>
                      <span className="transaction-name"><strong>{transaction.type === 'top_up' ? 'Wallet top-up' : 'Service payment'}</strong><small>{transaction.description}</small><small>{dateLabel(transaction.createdAt)}</small></span>
                      <strong className={transaction.type === 'top_up' ? 'amount-positive' : 'amount-negative'}>{transaction.type === 'top_up' ? '+' : '−'}{money(transaction.amount)}</strong>
                    </motion.div>
                  ))}
                </Reveal>
              ) : <EmptyState title="A clean slate." message="Your wallet activity will show up here." />}
            </section>
            <p className="demo-disclaimer">Demo wallet · Top-ups and service payments are simulated. No real money is charged.</p>
          </>
        )}

        {tab === 'jobs' && isProvider && (
          <>
            <motion.section
              className="provider-status-card"
              initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: 'easeOut' }}
            >
              <span className="status-icon">✳</span>
              <span><strong>{profile?.verificationStatus === 'verified' ? 'You’re verified and ready to work.' : 'Your profile is being reviewed.'}</strong><small>{profile?.verificationStatus === 'verified' ? 'New matching service requests will appear below.' : 'Finish your profile and upload documents to get verified.'}</small></span>
              <motion.button
                className="text-button"
                onClick={() => setTab('provider')}
                whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }}
                whileTap={shouldReduceMotion ? undefined : { scale: 0.97 }}
              >
                View profile ↗
              </motion.button>
            </motion.section>
            <section className="content-card"><div className="card-title-row"><div><h3>Available jobs & your work</h3><p>Accept a request that matches your service category.</p></div></div><BookingList bookings={bookings} user={user} onStatus={changeBookingStatus} onPay={payForBooking} animatedRows /></section>
          </>
        )}

        {tab === 'provider' && isProvider && (
          <Reveal className="two-column-layout" variants={staggerContainer}>
            <motion.section className="content-card" variants={slideUp}>
              <div className="card-title-row"><div><h3>Tell us about your work</h3><p>Help nearby customers find a trusted professional.</p></div></div>
              <form className="provider-form" onSubmit={saveProviderProfile}>
                <fieldset><legend>What do you help with?</legend><div className="checkbox-options">{['Home', 'Health'].map((item) => <label key={item}><input type="checkbox" checked={providerCategories.includes(item)} onChange={(event) => setProviderCategories((categories) => event.target.checked ? [...categories, item] : categories.filter((entry) => entry !== item))} /><span>{item === 'Home' ? '⌂ Home services' : '♡ Health services'}</span></label>)}</div></fieldset>
                <label className="form-field"><span>Phone number</span><input value={providerPhone} onChange={(event) => setProviderPhone(event.target.value)} placeholder="+92 300 1234567" required /></label>
                <label className="form-field"><span>City</span><input value={providerCity} onChange={(event) => setProviderCity(event.target.value)} placeholder="Lahore" required /></label>
                <label className="form-field"><span>A little about your experience</span><textarea rows="4" maxLength="700" value={providerBio} onChange={(event) => setProviderBio(event.target.value)} placeholder="What makes your service special?" /></label>
                <motion.button
                  className="primary-button"
                  type="submit"
                  disabled={loading}
                  whileHover={shouldReduceMotion || loading ? undefined : { scale: 1.03 }}
                  whileTap={shouldReduceMotion || loading ? undefined : { scale: 0.97 }}
                >
                  {loading ? 'Saving…' : 'Save my profile'} <span>↗</span>
                </motion.button>
              </form>
            </motion.section>
            <motion.section className="content-card document-card" variants={slideUp}>
              <span className="service-icon mint">⌑</span><h3>Verification documents</h3><p>Upload a clear photo or PDF of your ID, licence, or relevant qualification. Documents are private and visible only to Sahulat administrators.</p>
              <form onSubmit={uploadProviderDocument} className="upload-form"><label className="file-drop"><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => setDocument(event.target.files?.[0] || null)} /><span>＋</span><strong>{document?.name || 'Choose a document'}</strong><small>PDF, JPG or PNG · up to 5 MB</small></label><motion.button className="secondary-button" type="submit" disabled={!document} whileHover={shouldReduceMotion || !document ? undefined : { scale: 1.03 }} whileTap={shouldReduceMotion || !document ? undefined : { scale: 0.97 }}>Upload securely</motion.button></form>
              <div className="verification-status"><span className={`status-dot ${profile?.verificationStatus || 'pending'}`} /><span><strong>{profile?.verificationStatus === 'verified' ? 'Verified' : profile?.verificationStatus === 'rejected' ? 'Needs an update' : 'Awaiting review'}</strong><small>Documents stay private in Sahulat.</small></span></div>
              {providerDocuments.length > 0 && <div className="uploaded-documents"><strong>Your uploaded documents</strong>{providerDocuments.map((item) => <span key={item._id}>✓ {item.originalName}</span>)}</div>}
            </motion.section>
          </Reveal>
        )}

        {tab === 'overview' && isAdmin && (
          <>
            <div className="metric-grid">
              <Metric label="Total bookings" value={adminMetrics?.bookings ?? '—'} icon="⌂" />
              <Metric label="Active jobs" value={adminMetrics?.activeBookings ?? '—'} icon="↗" />
              <Metric label="Providers to review" value={adminMetrics?.pendingProviders ?? '—'} icon="✳" />
              <Metric label="Simulated revenue" value={money(adminMetrics?.simulatedRevenue)} icon="₨" />
            </div>
            <motion.section className="content-card" initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }}>
              <div className="card-title-row"><div><h3>Latest bookings</h3><p>A live pulse on services across Sahulat.</p></div><motion.button className="text-button" onClick={() => setTab('all-bookings')} whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }} whileTap={shouldReduceMotion ? undefined : { scale: 0.97 }}>All bookings ↗</motion.button></div>
              <BookingList bookings={bookings} user={user} onStatus={changeBookingStatus} onPay={payForBooking} animatedRows />
            </motion.section>
          </>
        )}

        {tab === 'providers' && isAdmin && (
          <motion.section className="content-card" initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }}>
            <div className="card-title-row"><div><h3>Provider applications</h3><p>Review profiles and verify documents securely.</p></div><span className="result-count">{providerProfiles.filter((provider) => provider.verificationStatus === 'pending').length} to review</span></div>
            {providerProfiles.length ? <Reveal className="provider-list" variants={staggerContainer}>{providerProfiles.map((provider) => (
              <motion.article className="provider-review-card" key={provider._id} variants={slideUp}>
                <div className="provider-review-main"><span className="avatar large-avatar">{provider.userId?.username?.slice(0, 1).toUpperCase() || 'P'}</span><div><h3>{provider.userId?.username || 'Provider'}</h3><p>{provider.userId?.email} · {provider.city}</p><small>{provider.serviceCategories?.join(' & ')} services</small></div><span className={`status-badge ${provider.verificationStatus}`}>{provider.verificationStatus}</span></div>
                {provider.bio && <p className="provider-bio">{provider.bio}</p>}
                <div className="document-actions">{provider.documents?.length ? provider.documents.map((item) => <a className="document-link" key={item.id} href={`${API_BASE_URL}/api/admin/providers/${provider.userId._id}/documents/${item.id}`} target="_blank" rel="noreferrer">↗ {item.name}</a>) : <span className="muted-copy">No documents uploaded yet.</span>}</div>
                {provider.verificationStatus === 'pending' && <div className="review-actions"><motion.button className="secondary-button" onClick={() => reviewProvider(provider.userId._id, 'rejected')} whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }} whileTap={shouldReduceMotion ? undefined : { scale: 0.97 }}>Request changes</motion.button><motion.button className="primary-button" onClick={() => reviewProvider(provider.userId._id, 'verified')} whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }} whileTap={shouldReduceMotion ? undefined : { scale: 0.97 }}>✓ Verify provider</motion.button></div>}
              </motion.article>
            ))}</Reveal> : <EmptyState title="No applications yet." message="New provider applications will appear here." />}
          </motion.section>
        )}

        {(tab === 'all-bookings' && isAdmin) && (
          <motion.section className="content-card" initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }}>
            <div className="card-title-row"><div><h3>Marketplace bookings</h3><p>Recent requests, ownership and current service status.</p></div><span className="result-count">{filteredAdminBookings.length} shown</span></div>
            <div className="admin-booking-filters"><label className="service-search"><span>⌕</span><input aria-label="Search bookings by service, customer, or area" placeholder="Booking, service, customer, area…" value={bookingQuery} onChange={(event) => setBookingQuery(event.target.value)} /></label><select aria-label="Filter bookings by status" value={bookingFilter} onChange={(event) => setBookingFilter(event.target.value)}><option value="all">All statuses</option>{Object.entries(statusNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><select aria-label="Filter bookings by category" value={bookingCategory} onChange={(event) => setBookingCategory(event.target.value)}><option value="all">All categories</option><option value="Home">Home</option><option value="Health">Health</option></select></div>
            <BookingList bookings={filteredAdminBookings} user={user} onStatus={changeBookingStatus} onPay={payForBooking} animatedRows />
          </motion.section>
        )}

        <footer className="site-footer"><span>SAHULAT · GOOD HELP, RIGHT AT HOME.</span><span>Built with care, for everyday life <b>♡</b></span></footer>
      </main>

      <AnimatePresence>
        {selectedService && (
        <motion.div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedService(null) }}
          initial={shouldReduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={shouldReduceMotion ? undefined : { opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >
          <motion.section
            className="booking-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="booking-title"
            initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.98, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={shouldReduceMotion ? undefined : { opacity: 0, scale: 0.99, y: 4 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
          >
            <button className="modal-close" aria-label="Close" onClick={() => setSelectedService(null)}>×</button>
            <p className="eyebrow green-eyebrow">A THOUGHTFUL CHOICE</p><h2 id="booking-title">Book {selectedService.name.toLowerCase()}.</h2><p>{selectedService.description}</p>
            <div className="modal-price"><span>Upfront service price</span><strong>{money(selectedService.price)}</strong></div>
            <form onSubmit={createBooking} className="form-grid">
              <label className="form-field full-field"><span>When would you like us?</span><input type="datetime-local" value={bookingDate} min={minimumBookingDate} onChange={(event) => setBookingDate(event.target.value)} required /></label>
              <label className="form-field full-field"><span>Service address</span><input value={bookingAddress} onChange={(event) => setBookingAddress(event.target.value)} maxLength={300} placeholder="House, street, area and city" required /></label>
              <label className="form-field full-field"><span>Anything we should know? <small>Optional</small></span><textarea rows="3" maxLength="1000" value={bookingNotes} onChange={(event) => setBookingNotes(event.target.value)} placeholder="A gate code, a helpful detail…" /></label>
              <button className="primary-button full-field" disabled={loading}>{loading ? 'Sending your request…' : 'Request this service'} <span>↗</span></button>
            </form>
            <small className="modal-assurance">You’ll pay securely from your Sahulat wallet after booking.</small>
          </motion.section>
        </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function BookingList({ bookings, user, onStatus, onPay, animatedRows = false }) {
  const shouldReduceMotion = useReducedMotion()
  if (!bookings.length) return <EmptyState title="Nothing on the calendar just yet." message={user.role === 'customer' ? 'Explore services and book the help you need.' : 'New matching work will appear here.'} />
  const isProvider = user.role === 'provider'
  const isAdmin = user.role === 'admin'
  const animateItems = animatedRows && !shouldReduceMotion
  const BookingRow = motion.article
  return (
    <div className="booking-list">
      {bookings.map((booking, index) => {
        const isAvailable = isProvider && !booking.providerId && booking.status === 'requested'
        const assignedProviderId = booking.providerId?._id || booking.providerId
        const isAssignedProvider = assignedProviderId === user._id
        const nextStatus = nextProviderStatus[booking.status]
        const canCancel = user.role === 'customer' && ['requested', 'accepted'].includes(booking.status)
        return (
          <BookingRow
            className="booking-row"
            key={booking._id}
            initial={animateItems ? { opacity: 0, y: 8 } : undefined}
            animate={animateItems ? { opacity: 1, y: 0 } : undefined}
            transition={animateItems ? { duration: 0.35, delay: Math.min(index * 0.05, 0.3), ease: 'easeOut' } : undefined}
          >
            <span className={`booking-symbol ${booking.category === 'Health' ? 'rose' : 'mint'}`}>{serviceIcon[booking.serviceId] || '✦'}</span>
            <div className="booking-main"><div className="booking-title-line"><h3>{booking.serviceName}</h3><span className={`status-badge ${booking.status}`}>{statusNames[booking.status]}</span></div>
              <p>{booking.bookingNumber} · {dateLabel(booking.scheduledAt)}</p>
              <small>{isProvider ? `${booking.customerId?.username || (isAvailable ? 'Customer details shared after accepting' : 'Customer')} · ${booking.address || 'Address shared after accepting'}` : isAdmin ? `${booking.customerId?.username || 'Customer'}${booking.providerId ? ` · ${booking.providerId.username}` : ''}` : booking.address}</small>
              {booking.history?.length > 1 && <div className="booking-timeline">{booking.history.slice(-3).map((entry, index) => <span key={`${entry.status}-${entry.createdAt || index}`}><i />{statusNames[entry.status]}</span>)}</div>}
            </div>
            <div className="booking-side"><strong>{money(booking.amount)}</strong>{booking.paymentStatus === 'paid' && <small className="paid-note">✓ Paid</small>}
              {isProvider && isAvailable && <button className="small-action" onClick={() => onStatus(booking, 'accepted')}>Accept job ↗</button>}
              {isProvider && !isAvailable && isAssignedProvider && nextStatus && <button className="small-action" onClick={() => onStatus(booking, nextStatus)}>{nextStatus === 'completed' ? 'Complete job' : `Mark ${statusNames[nextStatus].toLowerCase()}`} ↗</button>}
              {user.role === 'customer' && booking.paymentStatus !== 'paid' && booking.status !== 'cancelled' && <button className="small-action" onClick={() => onPay(booking)}>Pay from wallet ↗</button>}
              {canCancel && <button className="cancel-action" onClick={() => onStatus(booking, 'cancelled')}>Cancel</button>}
              {isAdmin && <small className="admin-booking-note">{booking.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}</small>}
            </div>
          </BookingRow>
        )
      })}
    </div>
  )
}

function Metric({ label, value, icon }) {
  const shouldReduceMotion = useReducedMotion()
  return <motion.article className="metric-card" initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.2 }} transition={{ duration: 0.45, ease: 'easeOut' }}><span className="metric-icon">{icon}</span><small>{label}</small><strong>{value}</strong><span className="metric-foot">LIVE MARKETPLACE</span></motion.article>
}

function EmptyState({ title, message }) {
  return <div className="empty-state"><span>✦</span><h3>{title}</h3><p>{message}</p></div>
}

function WalletBalance({ amount }) {
  const shouldReduceMotion = useReducedMotion()
  const balance = useMotionValue(shouldReduceMotion ? amount : 0)
  const formattedBalance = useTransform(balance, (value) => money(Math.round(value)))

  useEffect(() => {
    if (shouldReduceMotion) {
      balance.set(amount)
      return undefined
    }

    const controls = animateMotion(balance, amount, { duration: 0.75, ease: 'easeOut' })
    return () => controls.stop()
  }, [amount, balance, shouldReduceMotion])

  return <motion.p className="wallet-balance">{formattedBalance}</motion.p>
}

export default App
