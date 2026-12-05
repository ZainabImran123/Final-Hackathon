import { useEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Swal from 'sweetalert2'
import 'sweetalert2/dist/sweetalert2.min.css'
import { apiRequest } from './api.js'

gsap.registerPlugin(ScrollTrigger)

const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '')

const App = () => {
  const authPageRef = useRef(null)
  const [authMode, setAuthMode] = useState('login')
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('atelier-theme') || 'light'
    } catch (error) {
      console.warn('Could not read the saved theme preference:', error)
      return 'light'
    }
  })
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const googleStatus = params.get('google')
    const errorParam = params.get('error')

    if (googleStatus === 'success') {
      Swal.fire({
        icon: 'success',
        title: 'Welcome',
        text: 'You have signed in with Google successfully.',
        timer: 1700,
        showConfirmButton: false,
        confirmButtonColor: '#80533d',
      })
      window.history.replaceState({}, '', window.location.pathname)
    } else if (errorParam) {
      const message = 'Could not sign in with Google. Please try again.'
      setFormError(message)
      Swal.fire({
        icon: 'error',
        title: 'Could not sign in with Google',
        text: message,
        confirmButtonColor: '#80533d',
      })
      window.history.replaceState({}, '', window.location.pathname)
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      'content',
      theme === 'dark' ? '#211915' : '#f6f0e7',
    )

    try {
      localStorage.setItem('atelier-theme', theme)
    } catch (error) {
      console.warn('Could not save the theme preference:', error)
    }
  }, [theme])

  useEffect(() => {
    if (!authPageRef.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return undefined
    }

    const context = gsap.context(() => {
      gsap.fromTo('.auth-story-copy > *', {
        opacity: 0,
        y: 22,
      }, {
        opacity: 1,
        y: 0,
        duration: 0.7,
        stagger: 0.1,
        ease: 'power3.out',
        scrollTrigger: {
          trigger: '.auth-story-copy',
          start: 'top 88%',
          toggleActions: 'play none none reverse',
        },
      })

      gsap.fromTo('.auth-card', {
        opacity: 0,
        y: 24,
        scale: 0.985,
      }, {
        opacity: 1,
        y: 0,
        scale: 1,
        duration: 0.7,
        delay: 0.12,
        ease: 'power3.out',
        scrollTrigger: {
          trigger: '.auth-card',
          start: 'top 88%',
          toggleActions: 'play none none reverse',
        },
      })

      gsap.to('.auth-orbit', {
        yPercent: 12,
        rotate: 14,
        ease: 'none',
        scrollTrigger: {
          trigger: '.auth-story',
          start: 'top top',
          end: 'bottom top',
          scrub: true,
        },
      })
    }, authPageRef)

    return () => context.revert()
  }, [authMode])

  const handleGoogleLogin = () => {
    setFormError('')
    setSubmitting(true)
    window.location.href = `${API_BASE_URL}/api/auth/google`
  }

  const handleAuthSubmit = async (event) => {
    event.preventDefault()
    setFormError('')
    setSubmitting(true)

    const isRegistering = authMode === 'register'
    const payload = isRegistering
      ? { username, email, password }
      : { email, password }

    try {
      await apiRequest(`/api/auth/${isRegistering ? 'register' : 'login'}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      })

      setPassword('')
      await Swal.fire({
        icon: 'success',
        title: isRegistering ? 'Account created' : 'Welcome back',
        text: isRegistering ? 'Your account is ready.' : 'You have signed in successfully.',
        timer: 1700,
        showConfirmButton: false,
        confirmButtonColor: '#80533d',
      })
    } catch (error) {
      const message = error.message || 'Please check your details and try again.'
      setFormError(message)
      await Swal.fire({
        icon: 'error',
        title: isRegistering ? 'Could not create account' : 'Could not sign in',
        text: message,
        confirmButtonColor: '#80533d',
      })
    } finally {
      setSubmitting(false)
    }
  }

  const switchAuthMode = () => {
    setAuthMode((mode) => mode === 'login' ? 'register' : 'login')
    setFormError('')
    setPassword('')
  }

  return (
    <main className="auth-page" ref={authPageRef}>
      <section className="auth-story" aria-label="Account access">
        <a className="auth-brand" href="#account" aria-label="Form and Field home">
          FORM<span>+</span>FIELD
        </a>
        <div className="auth-orbit" aria-hidden="true">
          <span>F</span>
        </div>
        <div className="auth-story-copy">
          <p className="auth-eyebrow"><span /> MEMBER ACCESS</p>
          <h1>Your space,<br /><em>your pace.</em></h1>
          <p className="auth-story-description">
            Sign in to your account or create one to get started.
          </p>
        </div>
        <p className="auth-story-footer">A place to begin again.</p>
      </section>

      <section className="auth-form-side" id="account">
        <div className="auth-side-actions">
          <button
            type="button"
            className="auth-theme-toggle"
            onClick={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
          >
            <span aria-hidden="true">{theme === 'light' ? '☾' : '☀'}</span>
            {theme === 'light' ? 'Dark mode' : 'Light mode'}
          </button>
        </div>

        <div className="auth-card">
          <p className="auth-card-eyebrow">
            {authMode === 'login' ? 'YOUR ACCOUNT' : 'CREATE AN ACCOUNT'}
          </p>
          <h2>{authMode === 'login' ? 'Welcome back.' : 'Come on in.'}</h2>
          <p className="auth-card-intro">
            {authMode === 'login'
              ? 'Enter your details to sign in.'
              : 'A few details are all you need to get started.'}
          </p>

          {formError && <p className="auth-error" role="alert">{formError}</p>}

          <form onSubmit={handleAuthSubmit} className="auth-form">
            {authMode === 'register' && (
              <label>
                <span>Username</span>
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  minLength={3}
                  maxLength={30}
                  required
                />
              </label>
            )}
            <label>
              <span>Email address</span>
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <label>
              <span>Password</span>
              <input
                type="password"
                autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={authMode === 'register' ? 8 : undefined}
                required
              />
            </label>
            <button type="submit" className="auth-submit" disabled={submitting}>
              <span>
                {submitting
                  ? 'Please wait…'
                  : authMode === 'login'
                    ? 'Sign in'
                    : 'Create account'}
              </span>
              <span aria-hidden="true">↗</span>
            </button>
          </form>

          <div className="auth-divider"><span>OR</span></div>
          <button
            type="button"
            className="google-sign-in-placeholder"
            onClick={handleGoogleLogin}
            disabled={submitting}
          >
            <span aria-hidden="true">G</span>
            Continue with Google
          </button>

          <p className="auth-switch">
            {authMode === 'login' ? 'New here?' : 'Already have an account?'}
            <button type="button" onClick={switchAuthMode}>
              {authMode === 'login' ? 'Create an account' : 'Sign in'}
            </button>
          </p>
          <p className="auth-privacy">Your details stay yours.</p>
        </div>
      </section>
    </main>
  )
}

export default App