"use client";

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { doc, getDoc } from "firebase/firestore";
import {
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
} from "firebase/auth";
import { auth, db, appId } from "../../lib/firebase";

function readStoredReferral() {
  try {
    const raw = sessionStorage.getItem('verified_pro_referral');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function resolveReturnTarget() {
  if (typeof window === 'undefined') return { type: 'path', target: '/' };
  const params = new URLSearchParams(window.location.search);
  const rawReturnTo = (params.get('returnTo') || '').trim();
  if (
    rawReturnTo.startsWith('/') &&
    !rawReturnTo.startsWith('//') &&
    !rawReturnTo.startsWith('/order-sample')
  ) {
    return { type: 'path', target: rawReturnTo };
  }
  if (document.referrer) {
    try {
      const refUrl = new URL(document.referrer);
      if (
        refUrl.origin === window.location.origin &&
        !refUrl.pathname.startsWith('/order-sample')
      ) {
        return {
          type: 'path',
          target: `${refUrl.pathname}${refUrl.search}${refUrl.hash}`,
        };
      }
    } catch {
      // Ignore malformed referrer
    }
  }
  if (window.history.length > 1) {
    return { type: 'back', target: '' };
  }
  return { type: 'path', target: '/' };
}

export default function OrderSamplePage() {
  const router = useRouter();
  const [product, setProduct] = useState('');
  const [color, setColor] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  // Split address states
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [addrState, setAddrState] = useState('');
  const [zip, setZip] = useState('');

  // Access verification state
  const [authStatus, setAuthStatus] = useState('checking'); // 'checking' | 'authorized' | 'blocked'
  const [accessMeta, setAccessMeta] = useState(null); // { authType, label, brand, referral }
  const [clientBrand, setClientBrand] = useState(null);

  // Inline Sign In form state (for blocked gate)
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [resetMessage, setResetMessage] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Form submission state + synchronous double-submit lock
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const isSubmittingRef = useRef(false);
  const [returnTarget, setReturnTarget] = useState({ type: 'path', target: '/' });

  // Capture query params on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.has('product')) setProduct(params.get('product') || '');
      if (params.has('color')) setColor(params.get('color') || '');
      setClientBrand(sessionStorage.getItem('client_brand'));
      setReturnTarget(resolveReturnTarget());
    }
  }, []);

  // Verify access: non-anonymous Pro/Staff OR verified Pro referral in Firestore
  useEffect(() => {
    let isMounted = true;

    const verifyReferralInFirestore = async (candidate) => {
      if (!candidate || typeof candidate !== 'object') return null;
      const type = String(candidate.type || '').trim();
      const refId = String(candidate.refId || '').trim();
      const proId = String(candidate.proId || '').trim();

      if (type === 'client_board' && refId) {
        const snap = await getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'client_boards', refId));
        if (snap.exists()) {
          const data = snap.data();
          const brand = data.businessName || candidate.brand || 'Pro Client Board';
          return {
            authType: 'referral',
            label: `Invited via ${brand}`,
            brand,
            referral: { type: 'client_board', refId, proId: data.proId || proId || null, brand },
          };
        }
      }

      if (type === 'proposal' && refId) {
        const snap = await getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'pro_quotes', refId));
        if (snap.exists()) {
          const data = snap.data();
          const brand = data.brand || candidate.brand || 'Pro Proposal';
          return {
            authType: 'referral',
            label: `Invited via ${brand}`,
            brand,
            referral: { type: 'proposal', refId, proId: data.proId || proId || null, brand },
          };
        }
      }

      if (type === 'short_link' && refId) {
        const snap = await getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'short_links', refId));
        if (snap.exists()) {
          const brand = candidate.brand || sessionStorage.getItem('client_brand') || 'Shared Pro Link';
          return {
            authType: 'referral',
            label: `Verified Link from ${brand}`,
            brand,
            referral: { type: 'short_link', refId, proId: proId || null, brand },
          };
        }
      }

      if ((type === 'pro_link' || !type) && proId) {
        const snap = await getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', proId));
        if (snap.exists()) {
          const data = snap.data();
          const brand = data.business || candidate.brand || 'Floors 55 Pro Partner';
          return {
            authType: 'referral',
            label: `Referred by ${brand}`,
            brand,
            referral: { type: 'pro_link', refId: proId, proId, brand },
          };
        }
      }

      return null;
    };

    const runVerification = async (currentUser) => {
      try {
        // 1. Authenticated, non-anonymous Pro or Staff user
        if (currentUser && !currentUser.isAnonymous) {
          const [staffSnap, userSnap] = await Promise.all([
            getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'staff', currentUser.uid)),
            getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', currentUser.uid)),
          ]);

          if (staffSnap.exists() || userSnap.exists()) {
            const profile = userSnap.exists() ? userSnap.data() : {};
            const isStaff = staffSnap.exists();
            const brand = profile.business || (isStaff ? 'Floors 55 Staff' : currentUser.email);

            if (isMounted) {
              setAccessMeta({
                authType: isStaff ? 'staff' : 'pro',
                label: isStaff ? 'Signed in as Staff' : `Signed in as ${brand}`,
                brand,
                referral: null,
              });
              setClientBrand(brand);
              setName((prev) => prev || profile.name || '');
              setPhone((prev) => prev || profile.phone || '');
              setEmail((prev) => prev || currentUser.email || '');
              setAuthStatus('authorized');
            }
            return;
          }
        }

        // 2. Check URL referral params (?pro=, ?ref_s=, ?code=) then stored verified referral
        const params = new URLSearchParams(window.location.search);
        const proParam = params.get('pro')?.trim() || '';
        const refShortParam = params.get('ref_s')?.trim() || params.get('code')?.trim() || '';

        const candidates = [];
        if (refShortParam) {
          candidates.push({ type: 'short_link', refId: refShortParam, proId: proParam || null });
        }
        if (proParam) {
          candidates.push({ type: 'pro_link', refId: proParam, proId: proParam });
        }
        const stored = readStoredReferral();
        if (stored) {
          candidates.push(stored);
        }

        // Ensure we have at least an anonymous Firebase session before Firestore reads
        if (candidates.length > 0 && !currentUser) {
          try {
            await signInAnonymously(auth);
          } catch {
            // Proceed anyway in case Firestore allows public read
          }
          return; // onAuthStateChanged will fire again with the anonymous user
        }

        for (const candidate of candidates) {
          try {
            const verified = await verifyReferralInFirestore(candidate);
            if (verified) {
              sessionStorage.setItem(
                'verified_pro_referral',
                JSON.stringify({ ...verified.referral, verifiedAt: Date.now() })
              );
              if (isMounted) {
                setAccessMeta(verified);
                setClientBrand(verified.brand);
                setAuthStatus('authorized');
              }
              return;
            }
          } catch {
            // Continue checking remaining candidates
          }
        }

        if (isMounted) {
          setAccessMeta(null);
          setAuthStatus('blocked');
        }
      } catch (err) {
        console.error('Error verifying /order-sample access:', err);
        if (isMounted) {
          setAccessMeta(null);
          setAuthStatus('blocked');
        }
      }
    };

    const unsub = onAuthStateChanged(auth, (user) => {
      if (isMounted) {
        runVerification(user);
      }
    });

    return () => {
      isMounted = false;
      unsub();
    };
  }, []);

  const handleSignIn = async (e) => {
    e.preventDefault();
    setLoginError('');
    setResetMessage('');
    setIsLoggingIn(true);
    try {
      await signInWithEmailAndPassword(auth, loginEmail.trim(), loginPassword);
      setLoginPassword('');
      // onAuthStateChanged will re-verify and unlock the form automatically
    } catch {
      setLoginError('Sign in failed. Please check your email and password.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleForgotPassword = async () => {
    setLoginError('');
    setResetMessage('');
    const targetEmail = loginEmail.trim();
    if (!targetEmail) {
      setLoginError('Enter your account email above, then click Forgot Password.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      setResetMessage('Password reset email sent. Check your inbox.');
    } catch {
      setLoginError('Could not send reset email. Please verify your email address.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Synchronous ref lock prevents rapid double-clicks / duplicate submissions
    if (isSubmittingRef.current || isSubmitting || isSuccess) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError('');

    try {
      let currentUser = auth.currentUser;
      if (!currentUser) {
        const cred = await signInAnonymously(auth);
        currentUser = cred.user;
      }
      const idToken = await currentUser.getIdToken();

      const res = await fetch('/api/order-sample', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          product,
          color,
          name,
          phone,
          email,
          street,
          city,
          state: addrState,
          zip,
          proPartner: accessMeta?.brand || clientBrand || null,
          referral: accessMeta?.referral || null,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 403) {
          setAuthStatus('blocked');
        }
        setSubmitError(data.error || 'Error submitting sample request. Please try again.');
        return;
      }

      setIsSuccess(true);
      setName((prev) => (accessMeta?.authType === 'pro' || accessMeta?.authType === 'staff' ? prev : ''));
      setPhone((prev) => (accessMeta?.authType === 'pro' || accessMeta?.authType === 'staff' ? prev : ''));
      setEmail((prev) => (accessMeta?.authType === 'pro' || accessMeta?.authType === 'staff' ? prev : ''));
      setStreet('');
      setCity('');
      setAddrState('');
      setZip('');
    } catch (err) {
      setSubmitError(err.message || 'Network error submitting sample request. Please try again.');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const navigateBack = useCallback(() => {
    if (returnTarget?.type === 'path' && returnTarget.target) {
      router.push(returnTarget.target);
    } else if (returnTarget?.type === 'back') {
      router.back();
    } else {
      router.push('/');
    }
  }, [returnTarget, router]);

  useEffect(() => {
    if (!isSuccess) return;
    const timer = setTimeout(() => {
      navigateBack();
    }, 2000);
    return () => clearTimeout(timer);
  }, [isSuccess, navigateBack]);

  const handleOrderAnother = () => {
    setIsSuccess(false);
    setSubmitError('');
    setProduct('');
    setColor('');
  };

  return (
    <main className="bg-gray-50 text-gray-900 font-sans flex flex-col flex-1">
      <div className="flex-1 max-w-3xl mx-auto px-4 py-12 w-full">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 md:p-12 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-2 bg-gold"></div>

          <h1 className="text-3xl font-black tracking-tight mb-2">Order a Physical Sample</h1>

          {/* LOADING STATE */}
          {authStatus === 'checking' && (
            <div className="py-12 flex flex-col items-center justify-center text-center">
              <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-black border-t-transparent mb-4"></div>
              <p className="text-xs font-bold uppercase tracking-widest text-gray-400">
                Verifying Trade Access...
              </p>
            </div>
          )}

          {/* BLOCKED / GATE STATE */}
          {authStatus === 'blocked' && (
            <div className="mt-4 space-y-6">
              <div className="bg-amber-50 border border-gold/40 rounded-xl p-5">
                <p className="text-xs font-black uppercase tracking-widest text-gold mb-1">
                  Trade Partners &amp; Invited Clients Only
                </p>
                <p className="text-sm text-gray-700 leading-relaxed">
                  Physical sample shipments are reserved for verified Floors 55 Pro trade partners, staff, and clients visiting from a Pro-shared Client Board, Proposal, or referral link.
                </p>
              </div>

              {/* Inline Pro / Staff Sign In */}
              <form
                onSubmit={handleSignIn}
                className="bg-gray-50 border border-gray-200 rounded-xl p-6 space-y-4"
              >
                <h2 className="text-base font-black text-gray-900">Sign In to Your Pro Account</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1">
                      Account Email
                    </label>
                    <input
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="you@company.com"
                      className="w-full px-4 py-2.5 bg-white border border-gray-300 rounded focus:outline-none focus:border-gold text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-4 py-2.5 bg-white border border-gray-300 rounded focus:outline-none focus:border-gold text-sm"
                    />
                  </div>
                </div>

                {loginError && (
                  <p className="text-xs font-semibold text-red-600">{loginError}</p>
                )}
                {resetMessage && (
                  <p className="text-xs font-semibold text-emerald-700">{resetMessage}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="submit"
                    disabled={isLoggingIn}
                    className="bg-black hover:bg-gold text-white hover:text-black font-black uppercase tracking-widest text-xs px-6 py-3 rounded-xl transition disabled:bg-gray-400 disabled:cursor-not-allowed"
                  >
                    {isLoggingIn ? 'Signing In...' : 'Sign In & Continue'}
                  </button>
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-xs font-bold text-gray-500 hover:text-gold transition bg-transparent border-none cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>
              </form>

              {/* Secondary CTAs */}
              <div className="pt-4 border-t border-gray-100 flex flex-col sm:flex-row gap-3">
                <Link
                  href="/wholesale-request"
                  className="flex-1 text-center bg-gold hover:bg-black text-black hover:text-white font-black uppercase tracking-widest text-xs px-5 py-3.5 rounded-xl transition"
                  style={{ textDecoration: 'none' }}
                >
                  Apply for a Pro Account
                </Link>
                <a
                  href="tel:5036629230"
                  className="flex-1 text-center bg-white border-2 border-gray-200 hover:border-gold text-gray-900 font-bold uppercase tracking-widest text-xs px-5 py-3.5 rounded-xl transition"
                  style={{ textDecoration: 'none' }}
                >
                  Call (503) 662-9230
                </a>
              </div>
              <p className="text-xs text-gray-500 text-center">
                Already working with a contractor, builder, or realtor? Open the project link they shared with you to unlock sample ordering automatically, or learn more about{' '}
                <Link href="/become-a-pro" className="text-gold font-semibold hover:underline">
                  Floors 55 Pro trade accounts
                </Link>.
              </p>
            </div>
          )}

          {/* AUTHORIZED FORM */}
          {authStatus === 'authorized' && (
            <>
              <p className="text-gray-500 mb-4">
                Experience the quality in person. We&apos;ll ship it right to your door.
              </p>

              {accessMeta?.label && (
                <div className="inline-flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold px-3 py-1.5 rounded-full mb-6">
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  <span>{accessMeta.label}</span>
                </div>
              )}

              {isSuccess ? (
                <div className="text-center mt-4 bg-emerald-50 p-8 rounded-xl border border-emerald-200 space-y-4">
                  <p className="text-emerald-800 font-black text-lg">
                    Sample Request Received!
                  </p>
                  <p className="text-emerald-700 text-sm">
                    Sample request received! Returning you to the previous page...
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={navigateBack}
                      className="inline-block bg-black hover:bg-gold text-white hover:text-black font-black uppercase tracking-widest text-xs px-6 py-3 rounded-xl transition cursor-pointer"
                    >
                      Return Now
                    </button>
                    <button
                      type="button"
                      onClick={handleOrderAnother}
                      className="inline-block bg-white border border-gray-300 hover:border-gray-500 text-gray-800 font-bold uppercase tracking-widest text-xs px-6 py-3 rounded-xl transition cursor-pointer"
                    >
                      Order Another Sample
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-6">
                  <div className="bg-gray-50 p-4 rounded-xl border border-gray-200">
                    <label className="block text-xs font-bold uppercase tracking-widest text-gray-400 mb-3">
                      Material Required
                    </label>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm text-gray-700 mb-1">Product Style *</label>
                        <input
                          type="text"
                          required
                          value={product}
                          onChange={(e) => setProduct(e.target.value)}
                          className="w-full px-4 py-2 bg-white border border-gray-300 rounded focus:outline-none focus:border-gold text-sm"
                          placeholder="e.g. Castlewood Oak"
                        />
                      </div>
                      <div>
                        <label className="block text-sm text-gray-700 mb-1">Color Variant *</label>
                        <input
                          type="text"
                          required
                          value={color}
                          onChange={(e) => setColor(e.target.value)}
                          className="w-full px-4 py-2 bg-white border border-gray-300 rounded focus:outline-none focus:border-gold text-sm"
                          placeholder="e.g. Renaissance"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">Full Name *</label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full px-4 py-3 bg-white border border-gray-300 rounded focus:outline-none focus:border-gold transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">Phone Number *</label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="w-full px-4 py-3 bg-white border border-gray-300 rounded focus:outline-none focus:border-gold transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Email Address *</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-4 py-3 bg-white border border-gray-300 rounded focus:outline-none focus:border-gold transition-colors"
                    />
                  </div>

                  <div className="pt-4 border-t border-gray-100">
                    <h3 className="text-sm font-bold text-gray-900 mb-4">Shipping Destination</h3>

                    <div className="space-y-4">
                      <div>
                        <label className="block text-sm font-bold text-gray-700 mb-1">Street Address *</label>
                        <input
                          type="text"
                          required
                          value={street}
                          onChange={(e) => setStreet(e.target.value)}
                          placeholder="1234 Main St"
                          className="w-full px-4 py-3 bg-white border border-gray-300 rounded focus:outline-none focus:border-gold transition-colors"
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                        <div className="md:col-span-2">
                          <label className="block text-sm font-bold text-gray-700 mb-1">City *</label>
                          <input
                            type="text"
                            required
                            value={city}
                            onChange={(e) => setCity(e.target.value)}
                            className="w-full px-4 py-3 bg-white border border-gray-300 rounded focus:outline-none focus:border-gold transition-colors"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-bold text-gray-700 mb-1">State *</label>
                          <input
                            type="text"
                            required
                            value={addrState}
                            onChange={(e) => setAddrState(e.target.value)}
                            placeholder="OR"
                            className="w-full px-4 py-3 bg-white border border-gray-300 rounded focus:outline-none focus:border-gold transition-colors"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-bold text-gray-700 mb-1">Zip Code *</label>
                          <input
                            type="text"
                            required
                            value={zip}
                            onChange={(e) => setZip(e.target.value)}
                            className="w-full px-4 py-3 bg-white border border-gray-300 rounded focus:outline-none focus:border-gold transition-colors"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {submitError && (
                    <div className="text-red-700 text-sm font-semibold text-center bg-red-50 py-3 px-4 rounded-xl border border-red-200">
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full bg-black hover:bg-gold text-white hover:text-black font-black uppercase tracking-widest py-4 rounded-xl transition duration-300 shadow-md disabled:bg-gray-400 disabled:text-gray-100 disabled:cursor-not-allowed mt-4"
                  >
                    {isSubmitting ? 'Processing...' : 'Request Sample Shipment'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}