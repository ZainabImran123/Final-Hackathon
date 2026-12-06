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

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character])
}

function App() {
  const shouldReduceMotion = useReducedMotion()
  const [theme, setTheme] = useState(() => {
    const savedTheme = window.localStorage.getItem('sahulat-theme')
    if (savedTheme === 'light' || savedTheme === 'dark') return savedTheme
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })
  const [user, setUser] = useState(null)
  const [authMode, setAuthMode] = useState('login')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [booting, setBooting] = useState(true)
  const [startupError, setStartupError] = useState('')
  const [tab, setTab] = useState('discover')
  const [services, setServices] = useState([])
  const [providerServices, setProviderServices] = useState([])
  const [adminServices, setAdminServices] = useState([])
  const [bookings, setBookings] = useState([])
  const [wallet, setWallet] = useState({ balance: 0, transactions: [] })
  const [profile, setProfile] = useState(null)
  const [providerProfiles, setProviderProfiles] = useState([])
  const [accountRequests, setAccountRequests] = useState([])
  const [providerDocuments, setProviderDocuments] = useState([])
  const [providerReviews, setProviderReviews] = useState([])
  const [providerRating, setProviderRating] = useState({ count: 0, average: 0 })
  const [adminMetrics, setAdminMetrics] = useState(null)
  const [adminCharts, setAdminCharts] = useState({ monthlyBookings: [], categoryBookings: [] })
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
  const [newProvider, setNewProvider] = useState({ username: '', email: '', password: '', phone: '', city: '', category: 'Home' })
  const [serviceName, setServiceName] = useState('')
  const [serviceCategory, setServiceCategory] = useState('Home')
  const [serviceDescription, setServiceDescription] = useState('')
  const [servicePrice, setServicePrice] = useState('')
  const [serviceDuration, setServiceDuration] = useState('')
  const [document, setDocument] = useState(null)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All')
  const [showNotifications, setShowNotifications] = useState(false)
  const [loading, setLoading] = useState(false)
  const providerProfileInitialized = useRef(false)
  const bookingIdempotencyKey = useRef(null)
  const userId = user?._id
  const currentUserRole = user?.role

  useEffect(() => {
    window.localStorage.setItem('sahulat-theme', theme)
  }, [theme])

  useEffect(() => {
    let active = true
    apiRequest('/api/auth/me')
      .then(({ user: currentUser }) => {
        if (active) {
          setUser(currentUser)
          setTab(currentUser.role === 'provider' ? 'jobs' : currentUser.role === 'admin' ? 'overview' : 'discover')
        }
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
    let notificationsLoaded = false
    let knownNotificationIds = new Set()

    const refresh = async (initial = false) => {
      try {
        const [dashboard, walletData, notificationData, serviceData, documentData, providerServiceData, reviewData, adminData] = await Promise.all([
          apiRequest('/api/dashboard'),
          currentUserRole === 'customer' || currentUserRole === 'user' ? apiRequest('/api/wallet') : Promise.resolve(null),
          apiRequest('/api/notifications'),
          currentUserRole === 'customer' || currentUserRole === 'user' ? apiRequest('/api/services') : Promise.resolve(null),
          initial && currentUserRole === 'provider' ? apiRequest('/api/provider/documents') : Promise.resolve(null),
          currentUserRole === 'provider' ? apiRequest('/api/provider/services') : Promise.resolve(null),
          currentUserRole === 'provider' ? apiRequest('/api/provider/reviews') : Promise.resolve({ reviews: [], stats: { count: 0, average: 0 } }),
          currentUserRole === 'admin'
            ? Promise.all([apiRequest('/api/admin/bookings'), apiRequest('/api/admin/overview'), apiRequest('/api/admin/providers'), apiRequest('/api/admin/accounts'), apiRequest('/api/admin/services')])
            : Promise.resolve(null),
        ])
        if (!active) return
        setUser(dashboard.user)
        setProfile(dashboard.profile)
        if (adminData) {
          setBookings(adminData[0].bookings)
          setAdminMetrics(adminData[1].metrics)
          setAdminCharts(adminData[1].charts)
          setProviderProfiles(adminData[2].providers)
          setAccountRequests(adminData[3].accounts)
          setAdminServices(adminData[4].services)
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
        const freshNotifications = notificationData.notifications.filter((item) => !knownNotificationIds.has(item._id))
        if (notificationsLoaded && freshNotifications.length) {
          const latest = freshNotifications[0]
          Swal.mixin({
            toast: true,
            position: 'top-end',
            showConfirmButton: false,
            timer: 3300,
            timerProgressBar: true,
          }).fire({ icon: 'info', title: latest.title, text: latest.message })
        }
        knownNotificationIds = new Set(notificationData.notifications.map((item) => item._id))
        notificationsLoaded = true
        if (serviceData) setServices(serviceData.services)
        if (walletData) setWallet(walletData)
        if (documentData) setProviderDocuments(documentData.documents)
        if (providerServiceData) setProviderServices(providerServiceData.services)
        setProviderReviews(reviewData.reviews)
        setProviderRating(reviewData.stats)
      } catch (error) {
        if (!active) return
        if (initial) alertError(error)
        else console.warn('Sahulat live update polling failed:', error.message)
      }
    }

    const socket = io(API_BASE_URL || window.location.origin, { autoConnect: false, withCredentials: true })
    let fallbackTimer
    const startFallback = () => {
      if (fallbackTimer || !active) return
      refresh()
      fallbackTimer = window.setInterval(() => refresh(), 12000)
    }
    const stopFallback = () => {
      window.clearInterval(fallbackTimer)
      fallbackTimer = undefined
    }
    const refreshOnRealtimeChange = () => { refresh() }
    socket.on('connect', () => {
      stopFallback()
      refreshOnRealtimeChange()
    })
    socket.on('marketplace:changed', refreshOnRealtimeChange)
    socket.on('disconnect', startFallback)
    socket.on('connect_error', startFallback)
    refresh(true).finally(() => {
      if (active) socket.connect()
    })
    return () => {
      active = false
      stopFallback()
      socket.disconnect()
    }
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
        ...(registering ? { username } : {}),
        email,
        password,
      }
      const endpoint = registering
        ? '/api/auth/register'
        : '/api/auth/login'
      const result = await apiRequest(endpoint, { method: 'POST', body: JSON.stringify(payload) })
      setPassword('')
      if (registering) {
        if (result.user) {
          setUser(result.user)
          setTab(result.user.role === 'admin' ? 'overview' : 'discover')
          await Swal.fire({
            icon: 'success',
            title: 'Administrator account ready',
            text: 'Welcome to your Sahulat dashboard.',
            confirmButtonColor: '#18784e',
          })
          return
        }
        await Swal.fire({
          icon: 'success',
          title: 'Request sent for approval',
          text: 'The Sahulat administrator will review your account. You can sign in once it is approved.',
          confirmButtonColor: '#18784e',
        })
        setAuthMode('login')
        return
      }
      setUser(result.user)
      setTab(result.user.role === 'provider' ? 'jobs' : result.user.role === 'admin' ? 'overview' : 'discover')
      await Swal.fire({
        icon: 'success',
        title: 'Welcome back',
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
    const confirmation = await Swal.fire({
      title: 'Sign out of Sahulat?',
      text: 'You can sign back in whenever you are ready.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Sign out',
      cancelButtonText: 'Stay signed in',
      confirmButtonColor: '#18784e',
    })
    if (!confirmation.isConfirmed) return
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' })
      setUser(null)
      setBookings([])
      setServices([])
      setProviderServices([])
      setAdminServices([])
      setWallet({ balance: 0, transactions: [] })
      setProfile(null)
      setNotifications([])
      setUnreadCount(0)
      setProviderReviews([])
      setProviderRating({ count: 0, average: 0 })
      setProviderProfiles([])
      setAccountRequests([])
      setProviderDocuments([])
      setAdminMetrics(null)
      setAdminCharts({ monthlyBookings: [], categoryBookings: [] })
      providerProfileInitialized.current = false
      setTab('discover')
      setAuthMode('login')
      setEmail('')
      setPassword('')
    } catch (error) {
      alertError(error)
    }
  }

  const editProfile = async () => {
    const form = window.document.createElement('div')
    form.className = 'swal-profile-form'
    form.innerHTML = `<label class="swal-form-label" for="profile-username">Name</label><input id="profile-username" class="swal2-input" maxlength="30" value="${escapeHtml(user.username)}"><label class="swal-form-label" for="profile-email">Email address</label><input id="profile-email" class="swal2-input" type="email" value="${escapeHtml(user.email)}">`
    const { value: updatedProfile } = await Swal.fire({
      title: 'Edit your profile',
      html: form,
      showCancelButton: true,
      confirmButtonText: 'Save changes',
      confirmButtonColor: '#18784e',
      preConfirm: () => {
        const nextUsername = window.document.getElementById('profile-username')?.value?.trim() || ''
        const nextEmail = window.document.getElementById('profile-email')?.value?.trim() || ''
        if (!/^[a-zA-Z0-9._-]{3,30}$/.test(nextUsername)) {
          Swal.showValidationMessage('Use 3–30 letters, numbers, dots, underscores, or hyphens for your name.')
          return undefined
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
          Swal.showValidationMessage('Enter a valid email address.')
          return undefined
        }
        return { username: nextUsername, email: nextEmail }
      },
    })
    if (!updatedProfile) return
    try {
      const { user: updatedUser } = await apiRequest('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(updatedProfile),
      })
      setUser(updatedUser)
      await Swal.fire({ icon: 'success', title: 'Profile updated', confirmButtonColor: '#18784e' })
    } catch (error) {
      alertError(error)
    }
  }

  const createProvider = async (event) => {
    event.preventDefault()
    setLoading(true)
    try {
      const { provider } = await apiRequest('/api/admin/providers', {
        method: 'POST',
        body: JSON.stringify({
          ...newProvider,
          serviceCategories: [newProvider.category],
        }),
      })
      setProviderProfiles((items) => [provider, ...items])
      setNewProvider({ username: '', email: '', password: '', phone: '', city: '', category: 'Home' })
      await Swal.fire({
        icon: 'success',
        title: 'Provider account created',
        text: 'They can now submit services for administrator approval.',
        confirmButtonColor: '#18784e',
      })
    } catch (error) {
      alertError(error)
    } finally {
      setLoading(false)
    }
  }

  const createBooking = async (event) => {
    event.preventDefault()
    setLoading(true)
    try {
      if (!bookingIdempotencyKey.current) {
        bookingIdempotencyKey.current = window.crypto?.randomUUID?.() || `booking-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      }
      const { booking } = await apiRequest('/api/bookings', {
        method: 'POST',
        headers: { 'Idempotency-Key': bookingIdempotencyKey.current },
        body: JSON.stringify({
          serviceId: selectedService.id,
          scheduledAt: new Date(bookingDate).toISOString(),
          address: bookingAddress,
          notes: bookingNotes,
        }),
      })
      bookingIdempotencyKey.current = null
      setBookings((items) => [booking, ...items])
      setWallet(await apiRequest('/api/wallet'))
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
      if (error.status === 402 || error.status === 400) bookingIdempotencyKey.current = null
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

  const submitBookingReview = async (booking) => {
    const { value: review } = await Swal.fire({
      title: 'How was the service?',
      html: '<label class="swal-form-label" for="review-rating">Your rating</label><select id="review-rating" class="swal2-select"><option value="5">★★★★★ · Excellent</option><option value="4">★★★★☆ · Very good</option><option value="3">★★★☆☆ · Good</option><option value="2">★★☆☆☆ · Could be better</option><option value="1">★☆☆☆☆ · Poor</option></select><label class="swal-form-label" for="review-comment">A short note (optional)</label><textarea id="review-comment" class="swal2-textarea" maxlength="500" placeholder="Share a helpful detail…"></textarea>',
      showCancelButton: true,
      confirmButtonText: 'Submit review',
      confirmButtonColor: '#18784e',
      preConfirm: () => {
        const rating = Number(window.document.getElementById('review-rating')?.value)
        const comment = window.document.getElementById('review-comment')?.value?.trim() || ''
        if (!Number.isInteger(rating) || rating < 1 || rating > 5 || comment.length > 500) {
          Swal.showValidationMessage('Choose a rating and keep your note under 500 characters.')
          return undefined
        }
        return { rating, comment }
      },
    })
    if (!review) return
    try {
      const { review: savedReview } = await apiRequest(`/api/bookings/${booking._id}/review`, {
        method: 'POST',
        body: JSON.stringify(review),
      })
      setBookings((items) => items.map((item) => item._id === booking._id ? { ...item, review: savedReview } : item))
      await Swal.fire({ icon: 'success', title: 'Thank you for your review', confirmButtonColor: '#18784e' })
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

  const submitProviderService = async (event) => {
    event.preventDefault()
    setLoading(true)
    try {
      const { service } = await apiRequest('/api/provider/services', {
        method: 'POST',
        body: JSON.stringify({
          name: serviceName,
          category: serviceCategory,
          description: serviceDescription,
          price: Number(servicePrice),
          duration: serviceDuration,
        }),
      })
      setProviderServices((items) => [service, ...items])
      setServiceName('')
      setServiceDescription('')
      setServicePrice('')
      setServiceDuration('')
      Swal.fire({ icon: 'success', title: 'Service sent for approval', text: 'Customers can book it after an administrator approves it.', confirmButtonColor: '#18784e' })
    } catch (error) {
      alertError(error)
    } finally {
      setLoading(false)
    }
  }

  const reviewService = async (serviceId, status) => {
    try {
      const { service } = await apiRequest(`/api/admin/services/${serviceId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setAdminServices((items) => items.map((item) => item._id === service._id ? { ...item, ...service } : item))
      Swal.fire({ icon: 'success', title: status === 'approved' ? 'Service approved' : 'Service declined', confirmButtonColor: '#18784e' })
    } catch (error) {
      alertError(error)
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

  const reviewAccountRequest = async (account, status) => {
    try {
      const { account: updated } = await apiRequest(`/api/admin/accounts/${account._id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setAccountRequests((items) => status === 'approved'
        ? items.filter((item) => item._id !== updated._id)
        : items.map((item) => item._id === updated._id ? updated : item))
      setNotifications((items) => items.filter((item) => item.accountId !== updated._id))
      setUnreadCount((count) => Math.max(0, count - notifications.filter((item) => item.accountId === updated._id && !item.readAt).length))
      Swal.fire({
        icon: 'success',
        title: status === 'approved' ? 'Account approved' : 'Account request declined',
        text: status === 'approved' ? `${updated.username} can now sign in.` : `${updated.username} cannot sign in.`,
        confirmButtonColor: '#18784e',
      })
    } catch (error) {
      alertError(error)
    }
  }

  const markNotificationRead = async (notification) => {
    if (!notification.readAt) {
      try {
        const { notification: updated } = await apiRequest(`/api/notifications/${notification._id}/read`, { method: 'PATCH', body: JSON.stringify({}) })
        setNotifications((items) => items.map((item) => item._id === notification._id ? { ...item, readAt: updated.readAt } : item))
        setUnreadCount((count) => Math.max(0, count - 1))
      } catch (error) {
        alertError(error)
        return
      }
    }
    if (notification.serviceId) setTab(isAdmin ? 'services' : 'provider')
    else if (notification.accountId && isAdmin) setTab('accounts')
    else if (notification.bookingId) setTab(isProvider ? 'jobs' : isAdmin ? 'all-bookings' : 'bookings')
    setShowNotifications(false)
  }

  if (booting) {
    return <main className="loading-screen"><span className="brand-mark">s</span><p>Making everyday easier…</p></main>
  }

  if (startupError) {
    return <main className="loading-screen"><span className="brand-mark">s</span><h1>We’ll be right back.</h1><p>{startupError}</p><button className="primary-button" onClick={() => window.location.reload()}>Try again ↻</button></main>
  }

  if (!user) {
    const isRegister = authMode === 'register'
    const oauthError = new URLSearchParams(window.location.search).get('error')
    const oauthNotice = oauthError === 'account_pending'
      ? 'Your account is awaiting administrator approval. You can sign in once it is approved.'
      : oauthError === 'account_rejected'
        ? 'This account request was declined. Contact the Sahulat administrator for help.'
        : ''
    return (
      <motion.main
        className={`auth-page ${theme === 'dark' ? 'theme-dark' : ''}`}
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
            <div className="auth-topline-actions">
              <ThemeToggle theme={theme} onToggle={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')} shouldReduceMotion={shouldReduceMotion} />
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
              {isRegister && <p className="auth-approval-note">Customer accounts are reviewed before access. Provider accounts are created by the Sahulat administrator.</p>}
              {oauthNotice && <p className="auth-signin-notice" role="status">{oauthNotice}</p>}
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
                <motion.label className="form-field full-field" variants={slideUp}>
                  <span>Email address</span>
                  <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" required />
                </motion.label>
                <motion.label className="form-field full-field" variants={slideUp}>
                  <span>Password</span>
                  <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={isRegister ? 'new-password' : 'current-password'} minLength={isRegister ? 8 : undefined} placeholder="At least 8 characters" required />
                </motion.label>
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
    ...(isAdmin ? [{ id: 'overview', label: 'Overview' }, { id: 'accounts', label: 'Account requests' }, { id: 'providers', label: 'Providers' }, { id: 'services', label: 'Services' }, { id: 'all-bookings', label: 'Bookings' }] : []),
  ]
  const heading = {
    discover: 'A little help goes a long way.',
    bookings: 'Your bookings, all in one place.',
    wallet: 'A wallet that keeps things simple.',
    jobs: 'Good work starts with good care.',
    provider: 'Your provider profile.',
    overview: 'A better-run marketplace.',
    accounts: 'Review who can join Sahulat.',
    providers: 'Good people, carefully verified.',
    services: 'Review services before customers can book.',
    'all-bookings': 'The whole marketplace, at a glance.',
  }[tab] || 'Welcome to Sahulat.'

  return (
    <div className={`app-shell ${theme === 'dark' ? 'theme-dark' : ''}`}>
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
          <ThemeToggle theme={theme} onToggle={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')} shouldReduceMotion={shouldReduceMotion} />
          <button className="icon-button notification-button" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`} aria-expanded={showNotifications} aria-controls="notifications-panel" onClick={() => setShowNotifications((show) => !show)}>
            <span className="bell-icon" aria-hidden="true" />{unreadCount > 0 && <span className="notification-count" aria-live="polite">{unreadCount > 9 ? '9+' : unreadCount}</span>}
          </button>
          <div className="profile-chip"><span className="avatar">{user.username?.slice(0, 1).toUpperCase()}</span><span>{user.username}</span><button className="profile-action" type="button" onClick={editProfile}>Edit profile</button><button className="signout-button" type="button" onClick={logout}>Sign out</button></div>
        </div>
      </motion.header>

      <AnimatePresence>
        {showNotifications && (
        <motion.aside
          className="notification-panel"
          id="notifications-panel"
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
          {tab === 'discover' && isCustomer && <div className="service-search"><span>⌕</span><input aria-label="Search services" placeholder="Find a service…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>}
          {tab === 'wallet' && <button className="primary-button compact-button" onClick={topUpWallet}>＋ Add funds</button>}
          {tab === 'accounts' && <span className="result-count">{accountRequests.filter((account) => account.accountStatus === 'pending').length} awaiting review</span>}
        </Reveal>

        {tab === 'discover' && isCustomer && (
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
                  <div className="service-card-top"><span className="service-icon">{serviceIcon[service.id] || (service.category === 'Health' ? '♡' : '✦')}</span><span className="service-category">{service.category}</span></div>
                  <h3>{service.name}</h3><p>{service.description}</p>
                  <div className="service-card-bottom"><span><strong>{money(service.price)}</strong><small> · {service.duration}</small></span><button className="round-arrow" aria-label={`Book ${service.name}`} onClick={() => { setSelectedService(service); const start = localDateTimeNow(); setBookingDate(start); setMinimumBookingDate(start); setBookingAddress('') }}>↗</button></div>
                </motion.article>
              ))}
              {!filteredServices.length && <div className="empty-state"><span>⌕</span><h3>No services available yet</h3><p>Providers must be approved and each service must be approved by an administrator before it appears here.</p></div>}
            </Reveal>
            <div className="help-strip"><span className="help-heart">♡</span><span><strong>Good service should feel good.</strong><small>Every provider is reviewed by our team before they can accept a job.</small></span><span className="strip-decoration">SAHULAT · 2026</span></div>
          </>
        )}

        {tab === 'bookings' && (
          <section className="content-card">
            <div className="card-title-row"><div><h3>Your service timeline</h3><p>Every update, from the first request to the finished job.</p></div><span className="result-count">{bookings.length} {bookings.length === 1 ? 'booking' : 'bookings'}</span></div>
            <BookingList bookings={bookings} user={user} onStatus={changeBookingStatus} onPay={payForBooking} onReview={submitBookingReview} animatedRows />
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
                      <span className={`transaction-icon ${transaction.type}`}>{transaction.type === 'booking_payment' ? '−' : '↗'}</span>
                      <span className="transaction-name"><strong>{transaction.type === 'top_up' ? 'Wallet top-up' : transaction.type === 'booking_refund' ? 'Booking refund' : 'Service payment'}</strong><small>{transaction.description}</small><small>{dateLabel(transaction.createdAt)}</small></span>
                      <strong className={transaction.type === 'booking_payment' ? 'amount-negative' : 'amount-positive'}>{transaction.type === 'booking_payment' ? '−' : '+'}{money(transaction.amount)}</strong>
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
            <section className="content-card"><div className="card-title-row"><div><h3>Available jobs & your work</h3><p>Accept a request that matches your service category.</p></div></div><BookingList bookings={bookings} user={user} onStatus={changeBookingStatus} onPay={payForBooking} onReview={submitBookingReview} animatedRows /></section>
          </>
        )}

        {tab === 'provider' && isProvider && (
          <>
            <section className="content-card provider-rating-card">
              <div className="card-title-row"><div><h3>Customer reviews</h3><p>Feedback from customers after completed bookings.</p></div><span className="provider-rating-summary"><strong>{providerRating.average.toFixed(1)}</strong><span aria-label={`${providerRating.average.toFixed(1)} out of 5 stars`}>★★★★★</span><small>{providerRating.count} {providerRating.count === 1 ? 'review' : 'reviews'}</small></span></div>
              {providerReviews.length ? <div className="provider-review-list">{providerReviews.map((item) => <article className="provider-feedback" key={item._id}><div><strong>{item.customerId?.username || 'Customer'}</strong><span className="review-stars" aria-label={`${item.review.rating} out of 5 stars`}>{'★'.repeat(item.review.rating)}{'☆'.repeat(5 - item.review.rating)}</span></div><p>{item.review.comment || 'No written comment.'}</p><small>{item.serviceName} · {item.bookingNumber}</small></article>)}</div> : <p className="muted-copy">No reviews yet. Completed jobs can receive a customer rating here.</p>}
            </section>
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
            <section className="content-card">
              <div className="card-title-row"><div><h3>Offer a service</h3><p>Submit your service and price for administrator approval before customers can book it.</p></div></div>
              {profile?.verificationStatus === 'verified' ? (
                <form className="provider-form" onSubmit={submitProviderService}>
                  <label className="form-field"><span>Service name</span><input value={serviceName} onChange={(event) => setServiceName(event.target.value)} maxLength={80} required /></label>
                  <label className="form-field"><span>Category</span><select value={serviceCategory} onChange={(event) => setServiceCategory(event.target.value)}><option value="Home">Home</option><option value="Health">Health</option></select></label>
                  <label className="form-field"><span>Description</span><textarea rows="3" maxLength={500} value={serviceDescription} onChange={(event) => setServiceDescription(event.target.value)} required /></label>
                  <label className="form-field"><span>Price (PKR)</span><input type="number" min="1" max="1000000" step="1" value={servicePrice} onChange={(event) => setServicePrice(event.target.value)} required /></label>
                  <label className="form-field"><span>Estimated duration</span><input value={serviceDuration} onChange={(event) => setServiceDuration(event.target.value)} maxLength={60} placeholder="1–2 hours" required /></label>
                  <button className="primary-button" type="submit" disabled={loading}>{loading ? 'Submitting…' : 'Submit for approval'} ↗</button>
                </form>
              ) : <p className="muted-copy">Your provider profile must be verified before you can submit services.</p>}
              <div className="provider-list">
                {providerServices.map((service) => <article className="provider-review-card" key={service.id}>
                  <div className="provider-review-main"><div><h3>{service.name}</h3><p>{service.category} · {money(service.price)} · {service.duration}</p><small>{service.description}</small></div><span className={`status-badge ${service.status}`}>{service.status}</span></div>
                </article>)}
                {!providerServices.length && <p className="muted-copy">Your submitted services and approval status will appear here.</p>}
              </div>
            </section>
          </>
        )}

        {tab === 'overview' && isAdmin && (
          <>
            <div className="metric-grid">
              <Metric label="Total bookings" value={adminMetrics?.bookings ?? '—'} icon="⌂" />
              <Metric label="Active jobs" value={adminMetrics?.activeBookings ?? '—'} icon="↗" />
              <Metric label="Providers to review" value={adminMetrics?.pendingProviders ?? '—'} icon="✳" />
              <Metric label="Simulated revenue" value={money(adminMetrics?.simulatedRevenue)} icon="₨" />
            </div>
            <AdminCharts charts={adminCharts} />
            <motion.section className="content-card" initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }}>
              <div className="card-title-row"><div><h3>Latest bookings</h3><p>A live pulse on services across Sahulat.</p></div><motion.button className="text-button" onClick={() => setTab('all-bookings')} whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }} whileTap={shouldReduceMotion ? undefined : { scale: 0.97 }}>All bookings ↗</motion.button></div>
              <BookingList bookings={bookings} user={user} onStatus={changeBookingStatus} onPay={payForBooking} animatedRows />
            </motion.section>
          </>
        )}

        {tab === 'accounts' && isAdmin && (
          <section className="content-card">
            <div className="card-title-row"><div><h3>Account requests</h3><p>Approve customers and providers before they can use the marketplace.</p></div><span className="result-count">{accountRequests.filter((account) => account.accountStatus === 'pending').length} awaiting review</span></div>
            {accountRequests.length ? <div className="provider-list">{accountRequests.map((account) => (
              <article className="provider-review-card account-review-card" key={account._id}>
                <div className="provider-review-main">
                  <span className="avatar large-avatar">{account.username.slice(0, 1).toUpperCase()}</span>
                  <div><h3>{account.username}</h3><p>{account.email}</p><small>{account.role === 'user' ? 'customer' : account.role} · Requested {dateLabel(account.createdAt)}</small></div>
                  <span className={`status-badge ${account.accountStatus}`}>{account.accountStatus}</span>
                </div>
                <div className="review-actions">
                  {account.accountStatus === 'pending' && <motion.button className="secondary-button" onClick={() => reviewAccountRequest(account, 'rejected')} whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }} whileTap={shouldReduceMotion ? undefined : { scale: 0.97 }}>Reject</motion.button>}
                  <motion.button className="primary-button" onClick={() => reviewAccountRequest(account, 'approved')} whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }} whileTap={shouldReduceMotion ? undefined : { scale: 0.97 }}>{account.accountStatus === 'rejected' ? 'Approve account' : '✓ Approve'}</motion.button>
                </div>
              </article>
            ))}</div> : <EmptyState title="No account requests." message="New customer and provider sign-ups will appear here for review." />}
          </section>
        )}

        {tab === 'providers' && isAdmin && (
          <motion.section className="content-card" initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }}>
            <div className="card-title-row"><div><h3>Add a provider</h3><p>Create an approved provider account. They can submit services for separate admin approval.</p></div></div>
            <form className="provider-form admin-provider-form" onSubmit={createProvider}>
              <label className="form-field"><span>Provider name</span><input value={newProvider.username} onChange={(event) => setNewProvider((provider) => ({ ...provider, username: event.target.value }))} minLength={3} maxLength={30} required /></label>
              <label className="form-field"><span>Email address</span><input type="email" value={newProvider.email} onChange={(event) => setNewProvider((provider) => ({ ...provider, email: event.target.value }))} required /></label>
              <label className="form-field"><span>Initial password</span><input type="password" value={newProvider.password} onChange={(event) => setNewProvider((provider) => ({ ...provider, password: event.target.value }))} minLength={8} required /></label>
              <label className="form-field"><span>Phone number</span><input value={newProvider.phone} onChange={(event) => setNewProvider((provider) => ({ ...provider, phone: event.target.value }))} placeholder="+92 300 1234567" required /></label>
              <label className="form-field"><span>City</span><input value={newProvider.city} onChange={(event) => setNewProvider((provider) => ({ ...provider, city: event.target.value }))} required /></label>
              <label className="form-field"><span>Service category</span><select value={newProvider.category} onChange={(event) => setNewProvider((provider) => ({ ...provider, category: event.target.value }))}><option value="Home">Home</option><option value="Health">Health</option></select></label>
              <button className="primary-button" type="submit" disabled={loading}>{loading ? 'Creating account…' : '＋ Create provider'}</button>
            </form>
          </motion.section>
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

        {tab === 'services' && isAdmin && (
          <section className="content-card">
            <div className="card-title-row"><div><h3>Service submissions</h3><p>Only approved services from verified providers appear in customer discovery.</p></div><span className="result-count">{adminServices.filter((service) => service.status === 'pending').length} awaiting review</span></div>
            {adminServices.length ? <div className="provider-list">{adminServices.map((service) => (
              <article className="provider-review-card" key={service._id}>
                <div className="provider-review-main"><div><h3>{service.name}</h3><p>{service.category} · {money(service.price)} · {service.duration}</p><small>{service.providerId?.username || 'Provider'} · {service.providerId?.email}</small><p className="provider-bio">{service.description}</p></div><span className={`status-badge ${service.status}`}>{service.status}</span></div>
                {service.status === 'pending' && <div className="review-actions"><button className="secondary-button" onClick={() => reviewService(service._id, 'rejected')}>Reject</button><button className="primary-button" onClick={() => reviewService(service._id, 'approved')}>✓ Approve service</button></div>}
              </article>
            ))}</div> : <EmptyState title="No service submissions yet." message="Provider-submitted services will appear here for review." />}
          </section>
        )}

        {(tab === 'all-bookings' && isAdmin) && (
          <motion.section className="content-card" initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }}>
            <div className="card-title-row"><div><h3>Marketplace bookings</h3><p>Recent requests, ownership and current service status.</p></div><div className="booking-export-actions"><span className="result-count">{filteredAdminBookings.length} shown</span><a className="secondary-button export-button" href={`${API_BASE_URL}/api/admin/bookings/export.csv?${new URLSearchParams({ status: bookingFilter, category: bookingCategory, q: bookingQuery })}`}>Download CSV ↓</a></div></div>
            <div className="admin-booking-filters"><label className="service-search"><span>⌕</span><input aria-label="Search bookings by service, customer, or area" placeholder="Booking, service, customer, area…" value={bookingQuery} onChange={(event) => setBookingQuery(event.target.value)} /></label><select aria-label="Filter bookings by status" value={bookingFilter} onChange={(event) => setBookingFilter(event.target.value)}><option value="all">All statuses</option>{Object.entries(statusNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><select aria-label="Filter bookings by category" value={bookingCategory} onChange={(event) => setBookingCategory(event.target.value)}><option value="all">All categories</option><option value="Home">Home</option><option value="Health">Health</option></select></div>
            <BookingList bookings={filteredAdminBookings} user={user} onStatus={changeBookingStatus} onPay={payForBooking} onReview={submitBookingReview} animatedRows />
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
            <small className="modal-assurance">The service price is deducted from your Sahulat wallet when you submit this request.</small>
          </motion.section>
        </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function BookingList({ bookings, user, onStatus, onPay, onReview, animatedRows = false }) {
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
              {booking.history?.length > 0 && (
                <div className="booking-timeline" aria-label={`Timeline for booking ${booking.bookingNumber}`}>
                  {booking.history.map((entry, index) => (
                    <span className="booking-timeline-item" key={`${entry.status}-${entry.createdAt || index}`}>
                      <i aria-hidden="true" />
                      <span className="booking-timeline-copy">
                        <strong>{statusNames[entry.status] || entry.status}</strong>
                        {entry.note && <small>{entry.note}</small>}
                        {entry.createdAt && <time dateTime={entry.createdAt}>{dateLabel(entry.createdAt)}</time>}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="booking-side"><strong>{money(booking.amount)}</strong>{booking.paymentStatus === 'paid' && <small className="paid-note">✓ Paid</small>}{booking.paymentStatus === 'refunded' && <small className="review-submitted">↗ Refunded</small>}
              {isProvider && isAvailable && <button className="small-action" onClick={() => onStatus(booking, 'accepted')}>Accept job ↗</button>}
              {isProvider && !isAvailable && isAssignedProvider && nextStatus && <button className="small-action" onClick={() => onStatus(booking, nextStatus)}>{nextStatus === 'completed' ? 'Complete job' : `Mark ${statusNames[nextStatus].toLowerCase()}`} ↗</button>}
              {user.role === 'customer' && booking.paymentStatus !== 'paid' && booking.status !== 'cancelled' && <button className="small-action" onClick={() => onPay(booking)}>Pay from wallet ↗</button>}
              {user.role === 'customer' && booking.status === 'completed' && booking.providerId && (booking.review
                ? <small className="review-submitted" aria-label={`Rated ${booking.review.rating} out of 5 stars`}>{'★'.repeat(booking.review.rating)}{'☆'.repeat(5 - booking.review.rating)} Rated</small>
                : <button className="small-action" onClick={() => onReview(booking)}>Rate service ★</button>)}
              {canCancel && <button className="cancel-action" onClick={() => onStatus(booking, 'cancelled')}>Cancel</button>}
              {isAdmin && <small className="admin-booking-note">{booking.paymentStatus === 'paid' ? 'Paid' : booking.paymentStatus === 'refunded' ? 'Refunded' : 'Unpaid'}</small>}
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

function AdminCharts({ charts }) {
  const monthlyData = charts.monthlyBookings || []
  const monthMap = new Map(monthlyData.map((item) => [item.month, item.count]))
  const monthCursor = new Date()
  monthCursor.setUTCDate(1)
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(monthCursor.getUTCFullYear(), monthCursor.getUTCMonth() - 5 + index, 1))
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
    return { label: date.toLocaleDateString('en', { month: 'short', timeZone: 'UTC' }), count: monthMap.get(key) || 0 }
  })
  const categories = ['Home', 'Health'].map((category) => ({
    label: category,
    count: charts.categoryBookings.find((item) => item.category === category)?.count || 0,
  }))
  const maxMonthly = Math.max(...months.map((item) => item.count), 1)
  const maxCategory = Math.max(...categories.map((item) => item.count), 1)

  return (
    <Reveal className="admin-chart-grid" variants={staggerContainer}>
      <motion.section className="content-card admin-chart-card" variants={slideUp}>
        <div className="card-title-row"><div><h3>Booking activity</h3><p>Bookings created in the last six months.</p></div></div>
        <svg className="admin-chart" viewBox="0 0 600 190" role="img" aria-label={`Monthly booking counts: ${months.map((item) => `${item.label} ${item.count}`).join(', ')}`}>
          <line x1="25" y1="150" x2="585" y2="150" className="chart-axis" />
          {months.map((item, index) => {
            const height = item.count / maxMonthly * 112
            const x = 43 + index * 92
            return <g key={item.label}><rect className="chart-bar" x={x} y={150 - height} width="48" height={Math.max(height, 2)} rx="5" /><text className="chart-value" x={x + 24} y={Math.max(150 - height - 8, 17)} textAnchor="middle">{item.count}</text><text className="chart-label" x={x + 24} y="170" textAnchor="middle">{item.label}</text></g>
          })}
        </svg>
      </motion.section>
      <motion.section className="content-card admin-chart-card" variants={slideUp}>
        <div className="card-title-row"><div><h3>Service categories</h3><p>Marketplace demand by category.</p></div></div>
        <svg className="admin-chart" viewBox="0 0 600 190" role="img" aria-label={`Bookings by category: ${categories.map((item) => `${item.label} ${item.count}`).join(', ')}`}>
          <line x1="25" y1="150" x2="585" y2="150" className="chart-axis" />
          {categories.map((item, index) => {
            const height = item.count / maxCategory * 112
            const x = 150 + index * 190
            return <g key={item.label}><rect className={index === 0 ? 'chart-bar' : 'chart-bar chart-bar-secondary'} x={x} y={150 - height} width="90" height={Math.max(height, 2)} rx="5" /><text className="chart-value" x={x + 45} y={Math.max(150 - height - 8, 17)} textAnchor="middle">{item.count}</text><text className="chart-label" x={x + 45} y="170" textAnchor="middle">{item.label}</text></g>
          })}
        </svg>
      </motion.section>
    </Reveal>
  )
}

function ThemeToggle({ theme, onToggle, shouldReduceMotion }) {
  const nextTheme = theme === 'dark' ? 'light' : 'dark'
  return (
    <motion.button
      type="button"
      className="icon-button theme-toggle"
      aria-label={`Switch to ${nextTheme} mode`}
      aria-pressed={theme === 'dark'}
      title={`Switch to ${nextTheme} mode`}
      onClick={onToggle}
      whileHover={shouldReduceMotion ? undefined : { scale: 1.08, rotate: 8 }}
      whileTap={shouldReduceMotion ? undefined : { scale: 0.94 }}
    >
      <span aria-hidden="true">{theme === 'dark' ? '☼' : '☾'}</span>
    </motion.button>
  )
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
