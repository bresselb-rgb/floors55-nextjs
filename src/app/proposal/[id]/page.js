// src/app/proposal/[id]/page.js
"use client";

import React, { useState, useEffect, use } from 'react';
import Link from 'next/link';
import { doc, getDoc } from 'firebase/firestore';
import { onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import { auth, db, appId } from "../../../lib/firebase";
import SafeImage from "../../../components/SafeImage";

function getValidUntilDate(quote) {
    if (quote?.validUntil) {
        const parsed = new Date(quote.validUntil);
        if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    const created = quote?.createdAt ? new Date(quote.createdAt) : null;
    if (!created || Number.isNaN(created.getTime())) return null;
    const d = new Date(created);
    d.setDate(d.getDate() + 30);
    return d;
}

function getEffectiveStatus(quote, validUntil) {
    const raw = (quote?.status || '').toLowerCase();
    if (raw === 'approved') return 'approved';
    if (raw === 'changes_requested') return 'changes_requested';
    if (validUntil && Date.now() > validUntil.getTime()) return 'expired';
    if (raw === 'draft') return 'draft';
    return 'sent';
}

function formatSmsHref(rawPhone, bodyText) {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (!digits) return '';
    const e164 = digits.length === 10
        ? `+1${digits}`
        : (digits.length === 11 && digits.startsWith('1') ? `+${digits}` : `+${digits}`);
    return `sms:${e164}?body=${encodeURIComponent(bodyText)}`;
}

function formatTelHref(rawPhone) {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.length === 10
        ? `tel:+1${digits}`
        : (digits.length === 11 && digits.startsWith('1') ? `tel:+${digits}` : `tel:+${digits}`);
}

export default function ProposalPage({ params }) {
    const unwrappedParams = use(params);
    const proposalId = unwrappedParams.id;

    const [quote, setQuote] = useState(null);
    const [proProfile, setProProfile] = useState(null);
    const [productDetails, setProductDetails] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState(false);

    // Client response modal state
    const [modalAction, setModalAction] = useState(null); // 'approved' | 'changes_requested' | null
    const [clientSigName, setClientSigName] = useState('');
    const [clientEmail, setClientEmail] = useState('');
    const [clientPhone, setClientPhone] = useState('');
    const [clientNote, setClientNote] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState('');
    const [responseResult, setResponseResult] = useState(null);

    useEffect(() => {
        let isMounted = true;

        const fetchProposalData = async () => {
            try {
                const quoteRef = doc(db, 'artifacts', appId, 'public', 'data', 'pro_quotes', proposalId);
                const quoteSnap = await getDoc(quoteRef);

                if (!quoteSnap.exists()) {
                    if (isMounted) { setError(true); setIsLoading(false); }
                    return;
                }

                const quoteData = quoteSnap.data();
                if (isMounted) {
                    setQuote(quoteData);
                    if (quoteData.clientName) setClientSigName(quoteData.clientName);
                }

                // Fetch Pro profile and product details in parallel
                const [proSnap, pDoc] = await Promise.all([
                    quoteData.proId
                        ? getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', quoteData.proId))
                        : Promise.resolve(null),
                    quoteData.productId
                        ? getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'pricing', quoteData.productId))
                        : Promise.resolve(null),
                ]);
                if (proSnap && proSnap.exists() && isMounted) setProProfile(proSnap.data());
                if (pDoc && pDoc.exists() && isMounted) setProductDetails(pDoc.data());

            } catch (err) {
                console.error("Error loading proposal:", err);
                if (isMounted) setError(true);
            } finally {
                if (isMounted) setIsLoading(false);
            }
        };

        const unsub = onAuthStateChanged(auth, async (user) => {
            if (!user) {
                signInAnonymously(auth).catch(() => {});
            } else if (isMounted && proposalId) {
                fetchProposalData();
            }
        });

        return () => {
            isMounted = false;
            unsub();
        };
    }, [proposalId]);

    useEffect(() => {
        if (proProfile && quote) {
            const isAbbey = quote?.brand === 'Abbey Carpet & Floor' || quote?.brandOverride === 'abbey';
            const isF55 = quote?.brand === 'Floors 55' || quote?.brandOverride === 'f55' || quote?.useCustomBranding === false;
            const isPrivateLabel = quote?.brandOverride === 'private';

            const ABBEY_LOGO_URL = "https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/images%2Fabbey-logo.png?alt=media";
            const F55_LOGO_URL = "https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/images%2Ff55-pros-logo.jpg?alt=media";

            const bName = isAbbey ? "Abbey Carpet & Floor" : (isF55 ? "Floors 55 Pro" : (proProfile.business || "Your Flooring Professional"));
            const mgn = quote?.totals?.margin || proProfile.clientMargin || 20;
            
            // Explicitly force the F55 Logo if the F55 brand is selected
            const lUrl = isAbbey ? ABBEY_LOGO_URL : (isF55 ? F55_LOGO_URL : (proProfile.logoUrl || ""));
            
            const bBg = isAbbey || isF55 ? "#ffffff" : (proProfile.brandBgColor || "#ffffff");
            const bText = isAbbey || isF55 ? "#000000" : (proProfile.brandTextColor || "#000000");

            sessionStorage.setItem('client_brand', bName);
            if (lUrl) sessionStorage.setItem('client_logo', lUrl);
            else sessionStorage.removeItem('client_logo');
            
            sessionStorage.setItem('client_bg', bBg);
            sessionStorage.setItem('client_text', bText);
            sessionStorage.setItem('client_margin', mgn);
            sessionStorage.setItem('magic_link_client', 'true');
            sessionStorage.setItem('verified_pro_referral', JSON.stringify({
                type: 'proposal',
                refId: proposalId,
                proId: quote.proId || null,
                brand: bName,
                verifiedAt: Date.now()
            }));
            
            if (isPrivateLabel) sessionStorage.setItem('private_label', 'true');
            else sessionStorage.removeItem('private_label');
        }
    }, [proProfile, quote, proposalId]);

    const openResponseModal = (action) => {
        setSubmitError('');
        setModalAction(action);
        if (action === 'approved' && !clientSigName.trim() && quote?.clientName) {
            setClientSigName(quote.clientName);
        }
    };

    const handleSubmitResponse = async (e) => {
        e.preventDefault();
        if (!modalAction) return;

        if (modalAction === 'approved' && !clientSigName.trim()) {
            setSubmitError('Please type your full name to sign and approve this proposal.');
            return;
        }
        if (modalAction === 'changes_requested' && !clientNote.trim()) {
            setSubmitError('Please enter a short note describing what you would like adjusted.');
            return;
        }

        setIsSubmitting(true);
        setSubmitError('');

        try {
            let idToken = '';
            try {
                if (auth.currentUser) {
                    idToken = await auth.currentUser.getIdToken();
                }
            } catch (_) {}

            const headers = { 'Content-Type': 'application/json' };
            if (idToken) headers.Authorization = `Bearer ${idToken}`;

            const res = await fetch('/api/proposal/respond', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    quoteId: proposalId,
                    action: modalAction,
                    clientName: clientSigName.trim(),
                    clientEmail: clientEmail.trim(),
                    clientPhone: clientPhone.trim(),
                    clientNote: clientNote.trim(),
                }),
            });

            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                setSubmitError(data.error || 'Could not submit your response. Please try again.');
                return;
            }

            setQuote((prev) => ({
                ...prev,
                status: data.status || modalAction,
                respondedAt: data.respondedAt || new Date().toISOString(),
                clientSignatureName: modalAction === 'approved' ? clientSigName.trim() : prev?.clientSignatureName,
                clientNote: clientNote.trim() || prev?.clientNote,
                clientContact: (clientEmail.trim() || clientPhone.trim())
                    ? { email: clientEmail.trim(), phone: clientPhone.trim() }
                    : prev?.clientContact,
            }));
            setResponseResult(data);
            setModalAction(null);
        } catch (err) {
            console.error('Error submitting proposal response:', err);
            setSubmitError('Network error while submitting your response. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    if (isLoading) {
        return (
            <div className="flex-1 flex flex-col items-center justify-center min-h-screen bg-gray-50 print:hidden">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-black border-t-transparent mb-4"></div>
                <p className="text-sm font-bold uppercase tracking-widest text-gray-400">Loading Proposal...</p>
            </div>
        );
    }

    if (error || !quote) {
        return (
            <div className="flex-1 flex flex-col items-center justify-center min-h-screen bg-gray-50 px-4 text-center print:hidden">
                <h1 className="text-3xl font-black mb-2">Proposal Not Found</h1>
                <p className="text-gray-500 max-w-md">We couldn&apos;t locate this proposal. The link may be invalid or the project was removed by your contractor.</p>
            </div>
        );
    }

    const isAbbey = quote?.brand === 'Abbey Carpet & Floor' || quote?.brandOverride === 'abbey';
    const isF55 = quote?.brand === 'Floors 55' || quote?.brandOverride === 'f55' || quote?.useCustomBranding === false;
    const isPrivateLabel = quote?.brandOverride === 'private';

    const ABBEY_LOGO_URL = "https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/images%2Fabbey-logo.png?alt=media";
    const F55_LOGO_URL = "https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/images%2Ff55-pros-logo.jpg?alt=media";

    const businessName = isAbbey
        ? "Abbey Carpet & Floor"
        : (isF55 ? "Floors 55 Pro" : (proProfile?.business || proProfile?.displayName || "Your Flooring Professional"));

    // Respect custom branding / unbranded fallback for contact info
    const proPhone = responseResult?.proPhone
        || proProfile?.phone
        || proProfile?.businessPhone
        || proProfile?.cellPhone
        || proProfile?.contactPhone
        || ((isF55 || isAbbey) ? "(503) 662-9230" : "");

    const proEmail = responseResult?.proEmail
        || proProfile?.email
        || proProfile?.businessEmail
        || proProfile?.contactEmail
        || ((isF55 || isAbbey) ? "admin@floors55pro.com" : "");

    const proDisplayName = responseResult?.proName || businessName;

    // Explicitly force the F55 Logo if the F55 brand is selected
    const logoUrl = isAbbey ? ABBEY_LOGO_URL : (isF55 ? F55_LOGO_URL : (proProfile?.logoUrl || ""));
    
    const brandBgColor = isAbbey || isF55 ? "#ffffff" : (proProfile?.brandBgColor || "#ffffff");
    const brandTextColor = isAbbey || isF55 ? "#000000" : (proProfile?.brandTextColor || "#000000");
    
    // Add a gold accent if the background is white, otherwise use the brand background
    const accentColor = brandBgColor.toLowerCase() === '#ffffff' ? '#c5a059' : brandBgColor;

    // Validity & status
    const validUntil = getValidUntilDate(quote);
    const statusKey = getEffectiveStatus(quote, validUntil);

    const statusBadgeMap = {
        approved: { label: 'Approved', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
        changes_requested: { label: 'Changes Requested', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
        expired: { label: 'Expired', cls: 'bg-red-100 text-red-700 border-red-200' },
        draft: { label: 'Draft', cls: 'bg-gray-100 text-gray-700 border-gray-200' },
        sent: { label: 'Open', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
    };
    const statusBadge = statusBadgeMap[statusKey] || statusBadgeMap.sent;

    const handoffActionText = statusKey === 'approved' ? 'approved' : 'requested changes on';
    const handoffMessage = `Hi ${proDisplayName}, I just ${handoffActionText} the proposal for ${quote.projectName || 'my flooring project'} (${quote.clientName || 'Client'}).`;
    const smsHref = proPhone ? formatSmsHref(proPhone, handoffMessage) : '';
    const mailtoHref = proEmail
        ? `mailto:${proEmail}?subject=${encodeURIComponent(`Proposal Update: ${quote.projectName || 'Flooring Project'} - ${quote.clientName || 'Client'}`)}&body=${encodeURIComponent(handoffMessage + (quote.clientNote ? `\n\nNote: ${quote.clientNote}` : ''))}`
        : '';

    // Product Image Logic
    const safePrefix = quote.imgPrefix || productDetails?.imgPrefix || '';
    const displaySku = quote.colorSku || '01';
    const safeName = (quote.productName || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const safeSku = (productDetails?.sku || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    let folderName = productDetails?.imageFolder ? productDetails.imageFolder : 'images'; 
    if (!productDetails?.imageFolder) {
        if (safeName && safeSku) folderName = `${safeName}-${safeSku}`;
        else if (safeName) folderName = safeName;
        folderName = folderName.replace(/-+$/, '');
    }

    const rawPath = `images/${folderName}/${safePrefix}${displaySku}_main.jpg`.toLowerCase();
    const fbPath = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(rawPath)}?alt=media`;
    const TBD_IMG = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent('images/tbd.jpg')}?alt=media`;

    // Dynamic Trim Text
    let trimParts = [];
    if (quote.addons?.trims?.details) {
        if (quote.addons.trims.details.standard > 0) trimParts.push('Transitions');
        if (quote.addons.trims.details.stairnose > 0) trimParts.push('Stair Noses');
        if (quote.addons.trims.details.quarterRound > 0) trimParts.push('Quarter Round');
    }
    const trimText = trimParts.length > 0 ? `Matching ${trimParts.join(', ').replace(/, ([^,]*)$/, ' and $1')}` : 'Matching transition moldings';

    // Magic Link Generation for Product Image
    let cmToken = '';
    try { cmToken = btoa((quote.totals.margin).toString()); } catch(e) {}
    
    // Generate clean link (drops the proID if they disabled custom branding so product page loads cleanly)
    let productLink = `/product/${quote.productId}?color=${displaySku}&cm=${cmToken}`;
    if (!isF55 && !isAbbey && quote.proId) {
        productLink += `&pro=${quote.proId}`;
    } else if (isAbbey) {
        productLink += `&cb=${btoa('Abbey Carpet & Floor')}`;
    }
    if (isPrivateLabel) {
        productLink += `&pl=1`;
    }

    const displayProductName = (isPrivateLabel && productDetails?.privateName) ? productDetails.privateName : quote.productName;

    return (
        <div className="min-h-screen bg-gray-50 font-sans flex flex-col print:bg-white">
            {/* Force tight page margins for printing so everything fits on one page */}
            <style dangerouslySetInnerHTML={{__html: `
                @media print {
                    @page { margin: 0.4in; }
                    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                }
            `}} />

            {/* BRANDED HEADER - Squashed for print */}
            <header className="border-b border-gray-200 py-6 px-6 print:py-3 print:px-2 text-center shadow-sm print:shadow-none" style={{ backgroundColor: brandBgColor, color: brandTextColor }}>
                {logoUrl ? (
                    <SafeImage src={logoUrl} alt={businessName} fill={false} width={220} height={80} priority sizes="220px" className="h-16 md:h-20 print:h-10 w-auto mx-auto object-contain" />
                ) : (
                    <h1 className="text-2xl md:text-3xl print:text-xl font-black uppercase tracking-tighter leading-none m-0">{businessName}</h1>
                )}
                <p className="text-[10px] md:text-xs print:text-[8px] font-black italic tracking-widest uppercase mt-2 print:mt-1 opacity-80 m-0">Official Turnkey Proposal</p>
            </header>

            <main className="flex-1 max-w-4xl mx-auto w-full px-4 sm:px-6 py-8 md:py-12 print:py-4 print:px-0">
                
                {/* ACTION BAR (Hidden on PDF) */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6 print:hidden">
                    <div className="flex flex-wrap items-center gap-2">
                        {statusKey !== 'approved' && (
                            <>
                                <button
                                    onClick={() => openResponseModal('approved')}
                                    className="flex-1 sm:flex-none bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-full font-bold text-xs uppercase tracking-widest transition-colors flex items-center justify-center gap-2 outline-none cursor-pointer shadow-md"
                                >
                                    <span>✓</span> Approve Quote
                                </button>
                                <button
                                    onClick={() => openResponseModal('changes_requested')}
                                    className="flex-1 sm:flex-none bg-white border border-gray-300 hover:border-amber-500 hover:bg-amber-50 text-gray-800 px-5 py-2.5 rounded-full font-bold text-xs uppercase tracking-widest transition-colors flex items-center justify-center gap-2 outline-none cursor-pointer shadow-sm"
                                >
                                    Request Changes
                                </button>
                            </>
                        )}
                    </div>
                    <button onClick={() => window.print()} className="bg-gray-900 text-white px-6 py-2.5 rounded-full font-bold text-xs uppercase tracking-widest hover:bg-gold hover:text-black transition-colors flex items-center justify-center gap-2 outline-none cursor-pointer shadow-md">
                        <span>📄</span> Download PDF / Print
                    </button>
                </div>

                {/* RESPONSE CONFIRMATION BANNER (Hidden on PDF) */}
                {(statusKey === 'approved' || statusKey === 'changes_requested') && (
                    <div className={`mb-6 p-5 rounded-2xl border print:hidden ${statusKey === 'approved' ? 'bg-emerald-50 border-emerald-200 text-emerald-950' : 'bg-amber-50 border-amber-200 text-amber-950'}`}>
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                            <div>
                                <p className="text-sm font-black uppercase tracking-wide m-0">
                                    {statusKey === 'approved' ? 'Proposal Approved' : 'Change Request Sent'}
                                </p>
                                <p className="text-xs mt-1 opacity-90 m-0">
                                    {statusKey === 'approved'
                                        ? `Signed by ${quote.clientSignatureName || quote.clientName}${quote.respondedAt ? ` on ${new Date(quote.respondedAt).toLocaleDateString()}` : ''}.`
                                        : `Submitted${quote.respondedAt ? ` on ${new Date(quote.respondedAt).toLocaleDateString()}` : ''}.`}
                                </p>
                                {quote.clientNote && (
                                    <p className="text-xs mt-2 bg-white/70 border border-current/10 rounded-lg px-3 py-2 m-0">
                                        &ldquo;{quote.clientNote}&rdquo;
                                    </p>
                                )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {smsHref && (
                                    <a
                                        href={smsHref}
                                        className="bg-gray-900 hover:bg-black text-white px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-widest transition-colors text-center"
                                        style={{ textDecoration: 'none' }}
                                    >
                                        Text {proDisplayName}
                                    </a>
                                )}
                                {mailtoHref && (
                                    <a
                                        href={mailtoHref}
                                        className="bg-white border border-gray-300 hover:border-gray-400 text-gray-800 px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-widest transition-colors text-center"
                                        style={{ textDecoration: 'none' }}
                                    >
                                        Email Pro
                                    </a>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* PROPOSAL TITLE BLOCK - Squashed for print */}
                <div className="bg-white p-8 md:p-10 print:p-4 rounded-3xl print:rounded-xl shadow-sm border border-gray-100 mb-8 print:mb-3 relative overflow-hidden print:border-gray-300 print:shadow-none">
                    <div className="absolute top-0 left-0 w-2 h-full print:w-1" style={{ backgroundColor: accentColor }}></div>
                    <div className="flex flex-col md:flex-row md:justify-between md:items-start gap-6 print:gap-2">
                        <div>
                            <div className="flex flex-wrap items-center gap-2 mb-2 print:mb-0.5">
                                <h2 className="text-[10px] print:text-[8px] font-black uppercase tracking-widest text-gray-400 m-0">Prepared For:</h2>
                                <span className={`text-[10px] print:text-[7px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full border ${statusBadge.cls}`}>
                                    {statusBadge.label}
                                </span>
                            </div>
                            <h1 className="text-3xl md:text-4xl print:text-xl font-black text-gray-900 leading-none">{quote.clientName}</h1>
                            <p className="text-lg print:text-xs text-gray-500 mt-2 print:mt-0.5 font-medium">{quote.projectName}</p>
                        </div>
                        <div className="text-left md:text-right flex flex-row md:flex-col gap-6 md:gap-2">
                            <div>
                                <p className="text-xs print:text-[8px] font-bold text-gray-400 uppercase tracking-widest mb-1 print:mb-0 m-0">Date Issued</p>
                                <p className="text-sm print:text-[10px] font-bold text-gray-900 m-0">{new Date(quote.createdAt).toLocaleDateString()}</p>
                            </div>
                            {validUntil && (
                                <div>
                                    <p className="text-xs print:text-[8px] font-bold text-gray-400 uppercase tracking-widest mb-1 print:mb-0 m-0">Valid Until</p>
                                    <p className={`text-sm print:text-[10px] font-bold m-0 ${statusKey === 'expired' ? 'text-red-600' : 'text-gray-900'}`}>
                                        {validUntil.toLocaleDateString()}
                                    </p>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* PRO CONTACT BLOCK (Visible on screen AND print/PDF) */}
                    {(businessName || proPhone || proEmail) && (
                        <div className="mt-6 print:mt-2 pt-4 print:pt-2 border-t border-gray-100 print:border-gray-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs print:text-[8px] text-gray-600">
                            <div>
                                <span className="font-bold uppercase tracking-widest text-gray-400 mr-2">Prepared By:</span>
                                <span className="font-bold text-gray-900">{businessName}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-4 print:gap-3">
                                {proPhone && (
                                    <a href={formatTelHref(proPhone)} className="font-bold text-gray-900 hover:underline" style={{ textDecoration: 'none' }}>
                                        {proPhone}
                                    </a>
                                )}
                                {proEmail && (
                                    <a href={`mailto:${proEmail}`} className="font-bold text-gray-900 hover:underline" style={{ textDecoration: 'none' }}>
                                        {proEmail}
                                    </a>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* THE SELECTED PRODUCT - Squashed for print */}
                <div className="bg-white rounded-3xl print:rounded-xl shadow-sm border border-gray-100 overflow-hidden mb-8 print:mb-3 flex flex-col md:flex-row group print:border-gray-300 print:shadow-none print:break-inside-avoid">
                    <Link href={productLink} className="md:w-2/5 print:w-1/4 h-64 md:h-auto print:h-24 relative overflow-hidden bg-gray-100 block print:pointer-events-none" style={{ textDecoration: 'none' }}>
                        <SafeImage src={fbPath} fallbacks={[TBD_IMG]} alt={displayProductName} sizes="(max-width: 768px) 100vw, 40vw" priority className="object-cover transition duration-500 group-hover:scale-105" />
                        <div className="absolute bottom-4 left-4 print:bottom-1 print:left-1 bg-black/50 backdrop-blur-md px-3 py-1 print:px-1.5 print:py-0.5 rounded-full border border-white/20 shadow-sm print:bg-black/70">
                            <span className="text-white font-bold text-xs print:text-[7px]">Color: {quote.colorName}</span>
                        </div>
                    </Link>
                    <div className="p-8 print:p-4 flex-1 flex flex-col justify-center">
                        <div className="text-[10px] print:text-[8px] font-bold text-gray-400 uppercase tracking-wider mb-2 print:mb-0.5">{quote.category}</div>
                        <h3 className="text-2xl print:text-sm font-black text-gray-900 mb-4 print:mb-1">{displayProductName}</h3>
                        <p className="text-gray-500 text-sm print:text-[9px] print:leading-tight mb-6 print:mb-0 line-clamp-3 print:line-clamp-2">{productDetails?.desc || 'Premium flooring collection.'}</p>
                        <Link href={productLink} className="inline-block text-center font-black uppercase py-3 px-6 rounded-xl transition text-xs tracking-widest w-full md:w-auto print:hidden" style={{ textDecoration: 'none', backgroundColor: brandBgColor, color: brandTextColor, border: `1px solid ${brandTextColor}` }}>
                            View Photos & Specs
                        </Link>
                    </div>
                </div>

                {/* THE INCLUSIONS CHECKLIST - Squashed for print */}
                <div className="bg-white p-8 md:p-10 print:p-4 rounded-3xl print:rounded-xl shadow-sm border border-gray-100 mb-8 print:mb-3 print:border-gray-300 print:shadow-none print:break-inside-avoid">
                    <h3 className="text-xl print:text-sm font-black text-gray-900 mb-6 print:mb-2 border-b border-gray-100 pb-4 print:pb-1">Project Inclusions</h3>
                    
                    <ul className="space-y-4 print:space-y-1.5 text-base print:text-[10px] text-gray-700">
                        {/* Material */}
                        <li className="flex gap-4 print:gap-2 items-start">
                            <span className="w-6 h-6 print:w-4 print:h-4 rounded-full flex items-center justify-center font-bold shrink-0 mt-0.5 print:mt-0 print:border print:text-[8px] bg-gray-100 text-gray-600 border-gray-300">✓</span> 
                            <div>
                                <span className="font-bold text-gray-900 block print:leading-tight">Premium Flooring Material</span>
                                <span className="text-sm print:text-[9px] text-gray-500 print:leading-tight">{Math.ceil(quote.measurements.netSqft)} net sqft of {displayProductName} in {quote.colorName}.</span>
                            </div>
                        </li>
                        
                        {/* Pad */}
                        {quote.addons?.pad && (
                            <li className="flex gap-4 print:gap-2 items-start">
                                <span className="w-6 h-6 print:w-4 print:h-4 rounded-full flex items-center justify-center font-bold shrink-0 mt-0.5 print:mt-0 print:border print:text-[8px] bg-gray-100 text-gray-600 border-gray-300">✓</span> 
                                <div>
                                    <span className="font-bold text-gray-900 block print:leading-tight">Carpet Cushion</span>
                                    <span className="text-sm print:text-[9px] text-gray-500 print:leading-tight">{quote.addons.pad.name}.</span>
                                </div>
                            </li>
                        )}

                        {/* Custom Addons / Trims */}
                        {quote.addons?.customList?.items?.map((item, idx) => (
                            <li key={idx} className="flex gap-4 print:gap-2 items-start">
                                <span className="w-6 h-6 print:w-4 print:h-4 rounded-full flex items-center justify-center font-bold shrink-0 mt-0.5 print:mt-0 print:border print:text-[8px] bg-gray-100 text-gray-600 border-gray-300">✓</span> 
                                <div>
                                    <span className="font-bold text-gray-900 block print:leading-tight">{item.name}</span>
                                    <span className="text-sm print:text-[9px] text-gray-500 print:leading-tight">Qty: {item.qty} Included.</span>
                                </div>
                            </li>
                        ))}

                        {/* Legacy Trims */}
                        {!quote.addons?.customList && quote.addons?.trims && (
                            <li className="flex gap-4 print:gap-2 items-start">
                                <span className="w-6 h-6 print:w-4 print:h-4 rounded-full flex items-center justify-center font-bold shrink-0 mt-0.5 print:mt-0 print:border print:text-[8px] bg-gray-100 text-gray-600 border-gray-300">✓</span> 
                                <div>
                                    <span className="font-bold text-gray-900 block print:leading-tight">Transitions & Moldings</span>
                                    <span className="text-sm print:text-[9px] text-gray-500 print:leading-tight">{trimText} included.</span>
                                </div>
                            </li>
                        )}

                        {/* Prep */}
                        {quote.services?.prep > 0 && (
                            <li className="flex gap-4 print:gap-2 items-start">
                                <span className="w-6 h-6 print:w-4 print:h-4 rounded-full flex items-center justify-center font-bold shrink-0 mt-0.5 print:mt-0 print:border print:text-[8px] bg-gray-100 text-gray-600 border-gray-300">✓</span> 
                                <div>
                                    <span className="font-bold text-gray-900 block print:leading-tight">Tear Out & Prep</span>
                                    <span className="text-sm print:text-[9px] text-gray-500 print:leading-tight">Removal of old flooring and subfloor preparation.</span>
                                </div>
                            </li>
                        )}

                        {/* Install */}
                        {quote.services?.installTotal > 0 && (
                            <li className="flex gap-4 print:gap-2 items-start">
                                <span className="w-6 h-6 print:w-4 print:h-4 rounded-full flex items-center justify-center font-bold shrink-0 mt-0.5 print:mt-0 print:border print:text-[8px] bg-gray-100 text-gray-600 border-gray-300">✓</span> 
                                <div>
                                    <span className="font-bold text-gray-900 block print:leading-tight">Professional Installation</span>
                                    <span className="text-sm print:text-[9px] text-gray-500 print:leading-tight">Expert installation of {quote.measurements.netSqft} net sqft.</span>
                                </div>
                            </li>
                        )}

                        {/* Delivery */}
                        {quote.services?.delivery > 0 && (
                            <li className="flex gap-4 print:gap-2 items-start">
                                <span className="w-6 h-6 print:w-4 print:h-4 rounded-full flex items-center justify-center font-bold shrink-0 mt-0.5 print:mt-0 print:border print:text-[8px] bg-gray-100 text-gray-600 border-gray-300">✓</span> 
                                <div>
                                    <span className="font-bold text-gray-900 block print:leading-tight">Materials Delivery</span>
                                    <span className="text-sm print:text-[9px] text-gray-500 print:leading-tight">Logistics and handling to job site.</span>
                                </div>
                            </li>
                        )}

                        {/* Custom Lines */}
                        {quote.services?.custom1 && (
                            <li className="flex gap-4 print:gap-2 items-start">
                                <span className="w-6 h-6 print:w-4 print:h-4 rounded-full flex items-center justify-center font-bold shrink-0 mt-0.5 print:mt-0 print:border print:text-[8px] bg-gray-100 text-gray-600 border-gray-300">✓</span> 
                                <div>
                                    <span className="font-bold text-gray-900 block print:leading-tight">{quote.services.custom1.name}</span>
                                </div>
                            </li>
                        )}
                        {quote.services?.custom2 && (
                            <li className="flex gap-4 print:gap-2 items-start">
                                <span className="w-6 h-6 print:w-4 print:h-4 rounded-full flex items-center justify-center font-bold shrink-0 mt-0.5 print:mt-0 print:border print:text-[8px] bg-gray-100 text-gray-600 border-gray-300">✓</span> 
                                <div>
                                    <span className="font-bold text-gray-900 block print:leading-tight">{quote.services.custom2.name}</span>
                                </div>
                            </li>
                        )}
                    </ul>
                </div>

                {/* THE GRAND TOTAL - Squashed for print */}
                <div className="bg-gray-900 p-8 md:p-12 print:p-4 rounded-3xl print:rounded-xl shadow-2xl text-center md:text-right text-white mb-12 print:mb-3 print:shadow-none print:bg-gray-100 print:text-black print:border print:border-gray-300 print:break-inside-avoid">
                    <p className="text-xs md:text-sm print:text-[9px] font-bold text-gray-400 print:text-gray-500 uppercase tracking-widest mb-2 print:mb-0.5">Turnkey Project Total</p>
                    <p className="text-4xl md:text-6xl print:text-2xl font-black font-mono text-white print:text-black tracking-tight mb-2 print:mb-0.5">
                        ${quote.totals.turnkeyRetail.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <p className="text-[10px] print:text-[7px] text-gray-500 uppercase tracking-widest font-bold m-0">Includes materials, accessories, and labor as detailed above.</p>
                </div>

                {/* TERMS AND CONDITIONS - Squashed for print */}
                <div className="bg-white p-8 md:p-10 print:p-4 rounded-3xl print:rounded-xl shadow-sm border border-gray-100 print:border-gray-300 print:shadow-none print:break-inside-avoid">
                    <h3 className="text-lg print:text-xs font-black text-gray-900 mb-4 print:mb-1.5 border-b border-gray-100 print:border-gray-200 pb-2 print:pb-1">Terms & Conditions</h3>
                    <ul className="text-xs print:text-[8px] text-gray-600 space-y-3 print:space-y-1 list-disc pl-4 leading-relaxed print:leading-tight m-0 mb-8 print:mb-4">
                        <li><strong>Proposal Validity:</strong> This proposal and its pricing are valid for 30 days from the date issued. Following this period, material costs are subject to manufacturer price increases.</li>
                        <li><strong>Site Conditions & Acclimation:</strong> The job site must be climate-controlled (65-75°F with 35-55% humidity) with an operational HVAC system before, during, and after installation to ensure material integrity and maintain manufacturer warranties.</li>
                        <li><strong>Unforeseen Subfloor Issues:</strong> This proposal assumes a standard, structurally sound subfloor. Any hidden damage, dry rot, severe leveling requirements, or moisture issues discovered after the removal of existing flooring will require a separate change order and additional costs.</li>
                        <li><strong>Material Waste & Excess:</strong> Measurements include a standard industry waste factor. It is customary and recommended to keep 1-2 unopened boxes of leftover material stored in a climate-controlled area for future repairs (dye lots will vary over time).</li>
                        <li><strong>Payment Terms:</strong> A standard project deposit is required to order materials and reserve your installation date. The remaining balance is due upon project completion.</li>
                    </ul>

                    {/* SIGNATURE BLOCK */}
                    <div className="pt-8 print:pt-4 border-t-2 border-dashed border-gray-200 print:border-gray-300 mt-8 print:mt-4">
                        <h3 className="text-sm print:text-[10px] font-black uppercase tracking-widest text-gray-900 mb-6 print:mb-4">Proposal Acceptance</h3>
                        <p className="text-xs print:text-[8px] text-gray-600 mb-8 print:mb-6">The prices, specifications, and conditions are satisfactory and are hereby accepted. You are authorized to do the work as specified.</p>
                        
                        <div className="grid grid-cols-2 gap-8 print:gap-6">
                            <div>
                                {statusKey === 'approved' && quote.clientSignatureName && (
                                    <p className="text-base print:text-xs font-serif italic text-gray-900 mb-1 m-0">{quote.clientSignatureName}</p>
                                )}
                                <div className="border-t border-gray-400 print:border-gray-500 pt-2 print:pt-1">
                                    <span className="text-xs print:text-[8px] font-bold text-gray-500 uppercase tracking-widest block">Signature</span>
                                </div>
                            </div>
                            <div>
                                {statusKey === 'approved' && quote.respondedAt && (
                                    <p className="text-sm print:text-[10px] font-bold text-gray-900 mb-1 m-0">{new Date(quote.respondedAt).toLocaleDateString()}</p>
                                )}
                                <div className="border-t border-gray-400 print:border-gray-500 pt-2 print:pt-1">
                                    <span className="text-xs print:text-[8px] font-bold text-gray-500 uppercase tracking-widest block">Date</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

            </main>

            {/* RESPONSE MODAL (Hidden on PDF) */}
            {modalAction && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 print:hidden">
                    <div
                        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                        onClick={() => !isSubmitting && setModalAction(null)}
                    ></div>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md relative z-10 overflow-hidden">
                        <div className="p-5 border-b border-gray-100 bg-gray-50 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-black uppercase tracking-tight text-gray-900 m-0">
                                    {modalAction === 'approved' ? 'Approve Proposal' : 'Request Changes'}
                                </h3>
                                <p className="text-xs text-gray-500 mt-0.5 m-0">{quote.projectName || 'Flooring Project'}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => !isSubmitting && setModalAction(null)}
                                className="text-gray-400 hover:text-black text-xl font-bold bg-transparent border-none cursor-pointer outline-none"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSubmitResponse} className="p-5 space-y-4">
                            <div>
                                <label className="block text-[10px] font-bold uppercase tracking-widest text-gray-500 mb-1">
                                    {modalAction === 'approved' ? 'Full Name (Electronic Signature) *' : 'Your Name (Optional)'}
                                </label>
                                <input
                                    type="text"
                                    value={clientSigName}
                                    onChange={(e) => setClientSigName(e.target.value)}
                                    required={modalAction === 'approved'}
                                    placeholder="Type your full name"
                                    className="w-full p-2.5 border border-gray-200 rounded-lg text-sm focus:border-gray-900 outline-none bg-gray-50"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[10px] font-bold uppercase tracking-widest text-gray-500 mb-1">Email (Optional)</label>
                                    <input
                                        type="email"
                                        value={clientEmail}
                                        onChange={(e) => setClientEmail(e.target.value)}
                                        placeholder="you@example.com"
                                        className="w-full p-2.5 border border-gray-200 rounded-lg text-sm focus:border-gray-900 outline-none bg-gray-50"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-bold uppercase tracking-widest text-gray-500 mb-1">Phone (Optional)</label>
                                    <input
                                        type="tel"
                                        value={clientPhone}
                                        onChange={(e) => setClientPhone(e.target.value)}
                                        placeholder="(503) 555-0100"
                                        className="w-full p-2.5 border border-gray-200 rounded-lg text-sm focus:border-gray-900 outline-none bg-gray-50"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-[10px] font-bold uppercase tracking-widest text-gray-500 mb-1">
                                    {modalAction === 'changes_requested' ? 'What should be adjusted? *' : 'Note (Optional)'}
                                </label>
                                <textarea
                                    rows={3}
                                    value={clientNote}
                                    onChange={(e) => setClientNote(e.target.value)}
                                    required={modalAction === 'changes_requested'}
                                    placeholder={modalAction === 'changes_requested'
                                        ? 'Example: Can we compare a lighter color or add the hallway?'
                                        : 'Optional scheduling or project note'}
                                    className="w-full p-2.5 border border-gray-200 rounded-lg text-sm focus:border-gray-900 outline-none bg-gray-50 resize-none"
                                />
                            </div>

                            {submitError && (
                                <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 m-0">
                                    {submitError}
                                </p>
                            )}

                            <div className="flex gap-2 pt-2">
                                <button
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => setModalAction(null)}
                                    className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-3 rounded-xl font-bold text-xs uppercase tracking-widest cursor-pointer outline-none disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className={`flex-1 text-white py-3 rounded-xl font-bold text-xs uppercase tracking-widest cursor-pointer outline-none disabled:opacity-50 ${modalAction === 'approved' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-gray-900 hover:bg-black'}`}
                                >
                                    {isSubmitting
                                        ? 'Submitting...'
                                        : (modalAction === 'approved' ? 'Confirm Approval' : 'Send Request')}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* BRANDED FOOTER */}
            <footer className="py-12 print:py-2 text-center mt-auto border-t border-gray-200 print:hidden" style={{ backgroundColor: brandBgColor, color: brandTextColor }}>
                {logoUrl && (
                    <SafeImage src={logoUrl} alt={businessName} fill={false} width={160} height={48} loading="lazy" sizes="160px" className="h-12 w-auto mx-auto object-contain mb-4 opacity-80" />
                )}
                <p className="text-xs uppercase tracking-widest font-bold opacity-80 m-0 mt-4">
                    © {new Date().getFullYear()} {businessName}. All Rights Reserved.
                </p>
            </footer>
        </div>
    );
}