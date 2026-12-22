// src/components/ProductViewer.js
"use client";

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import Link from 'next/link';
import SafeImage from './SafeImage';
import { useRouter, useSearchParams } from 'next/navigation';
import { onAuthStateChanged, signInAnonymously, signInWithCustomToken } from "firebase/auth";
import { doc, onSnapshot, updateDoc, arrayUnion, collection, query, where, getDocs, getDoc, addDoc, setDoc } from "firebase/firestore";
import { logEvent } from "firebase/analytics";
import { auth, db, appId, analytics } from "../lib/firebase";

function ProductViewerContent({ initialProduct, hideBadges }) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const urlColorSku = searchParams.get('color');

    const [user, setUser] = useState(null);
    const [isStaff, setIsStaff] = useState(false);

    // State for active curation session
    const [activeBoardId, setActiveBoardId] = useState(null);
    const [activeBoardName, setActiveBoardName] = useState('');

    const [productData, setProductData] = useState(initialProduct);
    const [isPrivateLabel, setIsPrivateLabel] = useState(false);

    const [activeColor, setActiveColor] = useState(() => {
        if (initialProduct?.colors && initialProduct.colors.length > 0) {
            if (urlColorSku) {
                const found = initialProduct.colors.find(c => c.sku === urlColorSku);
                if (found) return found;
            }
            return initialProduct.colors[0];
        }
        return null;
    });
    
    const [activeView, setActiveView] = useState(() => {
        return (initialProduct?.views && initialProduct.views[0]) || 'MAIN';
    });

    const [failedViews, setFailedViews] = useState({});
    const [loadedViews, setLoadedViews] = useState({});

    const [isLightboxOpen, setIsLightboxOpen] = useState(false);
    const [isBuilderOpen, setIsBuilderOpen] = useState(false);
    const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });

    const [quoteClientName, setQuoteClientName] = useState('');
    const [quoteProjectName, setQuoteProjectName] = useState('');

    const [calcNetSqft, setCalcNetSqft] = useState('');
    const [calcWaste, setCalcWaste] = useState('1.10');
    
    const [padSelection, setPadSelection] = useState('none');
    const [padCost, setPadCost] = useState('0.00');
    
    const [globalAddons, setGlobalAddons] = useState(null);
    const [selectedAddons, setSelectedAddons] = useState([]);

    const [laborPrep, setLaborPrep] = useState(''); 
    const [laborInstallPerSqft, setLaborInstallPerSqft] = useState(''); 
    const [laborDelivery, setLaborDelivery] = useState(''); 
    const [customLabor1Name, setCustomLabor1Name] = useState('');
    const [customLabor1Cost, setCustomLabor1Cost] = useState('');
    const [customLabor2Name, setCustomLabor2Name] = useState('');
    const [customLabor2Cost, setCustomLabor2Cost] = useState('');
    
    const [clientMargin, setClientMargin] = useState(null);
    const [builderMargin, setBuilderMargin] = useState(20);
    const [proposalBrand, setProposalBrand] = useState('custom'); 
    const [copied, setCopied] = useState(false);
    const [isMagicLink, setIsMagicLink] = useState(false);

    const [proBoards, setProBoards] = useState([]);
    const [selectedBoardId, setSelectedBoardId] = useState('');
    const [isSavingToBoard, setIsSavingToBoard] = useState(false);
    const [boardSaveMessage, setBoardSaveMessage] = useState('');
    
    const [availablePads, setAvailablePads] = useState([]);

    // DYNAMIC FALLBACK IMAGE: Uses specific fallbacks based on category and type
    const FALLBACK_IMG = productData?.isAccessory 
        ? (productData?.category === 'Tile' 
            ? `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent('images/bullnose.jpg')}?alt=media`
            : `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent('images/moldings.png')}?alt=media`)
        : `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent('images/tbd.jpg')}?alt=media`;

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const cmParam = searchParams.get('cm');
            const proParam = searchParams.get('pro');
            const cbParam = searchParams.get('cb'); 
            const plParam = searchParams.get('pl');
            const refShortParam = searchParams.get('ref_s');
            if (refShortParam) {
                getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'short_links', refShortParam))
                    .then((shortSnap) => {
                        if (shortSnap.exists()) {
                            sessionStorage.setItem('verified_pro_referral', JSON.stringify({
                                type: 'short_link',
                                refId: refShortParam,
                                proId: proParam || null,
                                brand: sessionStorage.getItem('client_brand') || 'Shared Pro Link',
                                verifiedAt: Date.now()
                            }));
                        }
                    })
                    .catch(() => {});
            }

            if (plParam === '1') {
                sessionStorage.setItem('private_label', 'true');
            }

            if (sessionStorage.getItem('private_label') === 'true') {
                setIsPrivateLabel(true);
            } else {
                setIsPrivateLabel(false);
            }

            const ABBEY_LOGO_URL = "https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/images%2Fabbey-logo.png?alt=media";

            if (proParam) {
                const fetchProBranding = async () => {
                    try {
                        const proDoc = await getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', proParam));
                        if (proDoc.exists()) {
                            const pData = proDoc.data();
                            
                            let isAbbey = false;
                            if (cbParam) {
                                try {
                                    if (atob(cbParam).includes('Abbey')) isAbbey = true;
                                } catch(e) {}
                            }

                            if (isAbbey) {
                                sessionStorage.setItem('client_brand', 'Abbey Carpet & Floor');
                                sessionStorage.setItem('client_logo', ABBEY_LOGO_URL);
                                sessionStorage.setItem('client_bg', '#ffffff');
                                sessionStorage.setItem('client_text', '#000000');
                            } else {
                                sessionStorage.setItem('client_brand', pData.business || 'Premium Floors');
                                if (pData.logoUrl) sessionStorage.setItem('client_logo', pData.logoUrl);
                                else sessionStorage.removeItem('client_logo');
                                
                                sessionStorage.setItem('client_bg', pData.brandBgColor || '#ffffff');
                                sessionStorage.setItem('client_text', pData.brandTextColor || '#000000');
                            }
                            
                            let decodedMargin = 20;
                            if (cmParam) {
                                decodedMargin = parseInt(atob(cmParam), 10);
                                if (!isNaN(decodedMargin)) sessionStorage.setItem('client_margin', decodedMargin);
                            } else if (pData.clientMargin !== undefined) {
                                sessionStorage.setItem('client_margin', pData.clientMargin);
                                decodedMargin = pData.clientMargin;
                            }
                            
                            sessionStorage.setItem('magic_link_client', 'true');
                            sessionStorage.setItem('verified_pro_referral', JSON.stringify({
                                type: 'pro_link',
                                refId: proParam,
                                proId: proParam,
                                brand: isAbbey ? 'Abbey Carpet & Floor' : (pData.business || 'Premium Floors'),
                                verifiedAt: Date.now()
                            }));
                            
                            const colorParam = urlColorSku ? `?color=${urlColorSku}` : '';
                            window.location.replace(`${window.location.pathname}${colorParam}`);
                        }
                    } catch(err) {
                        console.error(err);
                    }
                };
                fetchProBranding();
            } else {
                let updated = false;
                if (plParam === '1') updated = true;
                
                if (cmParam) {
                    try {
                        const decoded = parseInt(atob(cmParam), 10);
                        if (!isNaN(decoded)) {
                            sessionStorage.setItem('client_margin', decoded);
                            sessionStorage.setItem('magic_link_client', 'true');
                            updated = true;
                        }
                    } catch(e) {}
                }
                if (cbParam) {
                    try {
                        const decodedBrand = atob(cbParam);
                        sessionStorage.setItem('client_brand', decodedBrand);
                        if (decodedBrand.includes('Abbey')) {
                            sessionStorage.setItem('client_logo', ABBEY_LOGO_URL);
                            sessionStorage.setItem('client_bg', '#ffffff');
                            sessionStorage.setItem('client_text', '#000000');
                        }
                        updated = true;
                    } catch(e) {}
                }

                if (updated) {
                    const colorParam = urlColorSku ? `?color=${urlColorSku}` : '';
                    window.location.replace(`${window.location.pathname}${colorParam}`);
                }
            }

            const storedMargin = sessionStorage.getItem('client_margin');
            if (storedMargin !== null) {
                setClientMargin(parseInt(storedMargin, 10));
                setBuilderMargin(parseInt(storedMargin, 10));
            }
            if (sessionStorage.getItem('magic_link_client') === 'true') setIsMagicLink(true);
        }
    }, [searchParams, urlColorSku]);

    // Check for an active curation session
    useEffect(() => {
        if (typeof window !== 'undefined') {
            const bId = sessionStorage.getItem('active_curation_board_id');
            const bName = sessionStorage.getItem('active_curation_board_name');
            if (bId) {
                setActiveBoardId(bId);
                setActiveBoardName(bName || 'Client Board');
            }
        }
    }, []);

    useEffect(() => {
        let isMounted = true;
        const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
            if (isMounted) {
                setUser(currentUser);
                if (currentUser && !currentUser.isAnonymous) {
                    try {
                        const staffRef = doc(db, 'artifacts', appId, 'public', 'data', 'staff', currentUser.uid);
                        const staffSnap = await getDoc(staffRef);
                        if (staffSnap.exists() && isMounted) {
                            setIsStaff(true);
                            setProposalBrand('f55'); 
                        }
                    } catch(err) {
                        console.error("Staff check failed", err);
                    }
                }
            }
        });

        if (!auth.currentUser) {
            if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
                signInWithCustomToken(auth, __initial_auth_token).catch(() => signInAnonymously(auth).catch(() => {}));
            } else {
                signInAnonymously(auth).catch(() => {});
            }
        }
        return () => { isMounted = false; unsubscribe(); };
    }, []);

    useEffect(() => {
        if (!initialProduct?.id || !db) return;
        const unsub = onSnapshot(doc(db, 'artifacts', appId, 'public', 'data', 'pricing', initialProduct.id), (docSnap) => {
            if (docSnap.exists()) {
                const dbData = docSnap.data();
                dbData.displayTitle = (dbData.usePrivateName && dbData.privateName) ? dbData.privateName : (dbData.name || 'Unnamed Product');
                setProductData({ id: docSnap.id, ...dbData });
            }
        });
        return () => unsub();
    }, [initialProduct?.id]);

    useEffect(() => {
         if (productData && productData.colors) {
             if (urlColorSku) {
                 const found = productData.colors.find(c => c.sku === urlColorSku);
                 if (found) {
                     setActiveColor(found);
                     if (activeColor?.sku !== urlColorSku) {
                         setActiveView(productData.views?.[0] || 'MAIN');
                     }
                 }
             } else if (!activeColor) {
                 setActiveColor(productData.colors[0] || { sku: '01', name: 'Default Colorway' });
                 setActiveView((productData.views && productData.views[0]) || 'MAIN');
             }
         }
    }, [urlColorSku, productData, activeColor]);

    const handleViewError = (view) => {
        if (activeColor) {
            setFailedViews(prev => ({ ...prev, [`${activeColor.sku}-${view}`]: true }));
        }
        if (activeView === view && view !== 'MAIN') {
            setActiveView('MAIN');
        }
    };

    useEffect(() => {
        if (user && !user.isAnonymous && db) {
            const fetchBoards = async () => {
                try {
                    const q = query(collection(db, 'artifacts', appId, 'public', 'data', 'client_boards'), where("proId", "==", user.uid));
                    const snapshot = await getDocs(q);
                    const boardsData = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
                    setProBoards(boardsData.sort((a, b) => (b.createdAt?.toDate() || 0) - (a.createdAt?.toDate() || 0)));
                    if (boardsData.length > 0) {
                        const savedBoardId = sessionStorage.getItem('active_curation_board_id');
                        setSelectedBoardId(savedBoardId || boardsData[0].id);
                    }
                } catch (e) {
                    console.error("Error fetching boards", e);
                }
            };
            fetchBoards();
        }
    }, [user]);

    useEffect(() => {
        if (!productData || !db) return;
        const isCarpetProd = productData?.category === 'Carpet' || (productData?.category || '').toLowerCase().includes('carpet');
        const isClientModeActual = clientMargin !== null;
        
        if (!isClientModeActual) {
            const fetchConfig = async () => {
                try {
                    if (isCarpetProd) {
                        const padQ = query(collection(db, 'artifacts', appId, 'public', 'data', 'pricing'), where("category", "==", "Carpet Cushion"));
                        const padSnap = await getDocs(padQ);
                        const pads = padSnap.docs.map(d => ({ id: d.id, ...d.data() })).filter(p => p.isVisible !== false);
                        setAvailablePads(pads);
                    }

                    const addonSnap = await getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'settings', 'proposal-addons'));
                    if (addonSnap.exists()) {
                        setGlobalAddons(addonSnap.data());
                    }
                } catch(e) { console.error("Error fetching config", e); }
            };
            fetchConfig();
        }
    }, [productData?.category, clientMargin]);

    useEffect(() => {
        if (padSelection === 'none') {
            setPadCost('0.00');
        } else if (padSelection !== 'custom_legacy') {
            const pad = availablePads.find(p => p.id === padSelection);
            if (pad) {
                let basePadPrice = pad.price || 0;
                if (pad.unit === 'sqyd') {
                    basePadPrice = basePadPrice / 9; 
                }
                setPadCost(basePadPrice.toFixed(2));
            }
        }
    }, [padSelection, availablePads]);

    const activeTitle = isPrivateLabel && productData?.privateName ? productData.privateName : productData?.displayTitle;

    const getFolderName = () => {
        const safeName = (productData?.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const safeSku = (productData?.sku || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        let folderName = productData?.imageFolder ? productData.imageFolder : 'images';
        if (!productData?.imageFolder) {
            if (safeName && safeSku) folderName = `${safeName}-${safeSku}`;
            else if (safeName) folderName = safeName;
            folderName = folderName.replace(/-+$/, '');
        }
        return folderName;
    };

    const getMediaPath = (view, customColorSku) => {
        const targetSku = customColorSku || activeColor?.sku;
        if (!productData || !targetSku) return null;
        if (productData.isAccessory && !productData.imageFolder && !productData.imgPrefix) return FALLBACK_IMG;

        const folderName = getFolderName();
        const prefix = productData.imgPrefix || '';
        const vLower = view.toLowerCase();
        const ext = (vLower.includes('video') || vLower.includes('vid') || vLower.includes('mp4')) ? 'mp4' : 'jpg';

        let path = '';
        if (view === 'ROOM' && productData.roomPrefix) {
            const suffix = productData.roomSuffix || '_room.jpg';
            path = `images/${folderName}/${productData.roomPrefix}${targetSku}${suffix}`;
        } else {
            path = `images/${folderName}/${prefix}${targetSku}_${vLower}.${ext}`;
        }
        
        return `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(path.toLowerCase())}?alt=media`;
    };

    const handleZoomPan = (e) => {
        if (!e.currentTarget) return;
        try {
            const rect = e.currentTarget.getBoundingClientRect();
            let clientX = e.clientX;
            let clientY = e.clientY;
            
            if (e.touches && e.touches.length > 0) {
                clientX = e.touches[0].clientX;
                clientY = e.touches[0].clientY;
            }

            if (clientX !== undefined && clientY !== undefined) {
                const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
                const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
                setZoomPos({ x, y });
            }
        } catch(err) {
            console.warn("Zoom pan error swallowed", err);
        }
    };

    const toggleLightbox = () => {
        if (!activeView.includes('VIDEO')) {
            try {
                setIsLightboxOpen(true);
            } catch(err) {
                console.error("Failed to open lightbox", err);
            }
        }
    };

    const shareProduct = async () => {
        let targetPath = `/product/${productData?.id}?color=${activeColor?.sku || ''}`;
        
        if (isPrivateLabel) {
            targetPath += '&pl=1';
        }

        if (clientMargin !== null) {
            const encodedMargin = btoa(clientMargin.toString());
            targetPath += `&cm=${encodedMargin}`;
            
            if (user && !user.isAnonymous) {
                targetPath += `&pro=${user.uid}`;
            } else {
                const storedBrand = sessionStorage.getItem('client_brand');
                if (storedBrand) targetPath += `&cb=${btoa(storedBrand)}`;
            }
        }

        const shortCode = Math.random().toString(36).substring(2, 8);
        let finalUrl = `${window.location.origin}/s/${shortCode}`;
        
        if (db) {
            try {
                await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'short_links', shortCode), {
                    target: targetPath,
                    createdAt: new Date().toISOString()
                });
            } catch(err) {
                console.warn("Short link generation failed", err);
                finalUrl = `${window.location.origin}${targetPath}`;
            }
        }

        const title = activeTitle || 'Floors 55 Product';
        const plainText = `${title}\n${finalUrl}`;
        
        const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

        if (navigator.share && isMobile) {
            navigator.share({ title: title, text: title, url: finalUrl }).catch(console.error);
        } else {
            if (navigator.clipboard && window.isSecureContext) {
                try {
                    await navigator.clipboard.writeText(plainText);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                } catch (e) {
                    console.error("Clipboard write failed", e);
                }
            } else {
                try {
                    const textArea = document.createElement("textarea");
                    textArea.value = plainText;
                    document.body.appendChild(textArea);
                    textArea.select();
                    document.execCommand('copy');
                    document.body.removeChild(textArea);
                    
                    if (analytics) {
                        logEvent(analytics, 'share', {
                            method: 'link_copy',
                            content_type: 'product',
                            item_id: productData.id
                        });
                    }
                    
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                } catch(e) {}
            }
        }
    };

    const isClientMode = clientMargin !== null;
    const basePrice = productData?.price || 0;
    const isCarpet = productData?.category === 'Carpet' || (productData?.category || '').toLowerCase().includes('carpet');
    const isCarpetCushionOnly = productData?.category === 'Carpet Cushion';
    const netSqftNum = parseFloat(calcNetSqft) || 0;
    
    // MEMOIZE: Material Quantities
    const { finalMaterialQty, finalMaterialUnit, finalMaterialCoverageSqft, totalMaterialCost } = useMemo(() => {
        let cartonSqft = parseFloat(productData?.cartonSize);
        if (isNaN(cartonSqft) || cartonSqft <= 0) cartonSqft = parseFloat(productData?.boxSqft);
        if (!cartonSqft && productData?.specs && Array.isArray(productData.specs)) {
            const specText = productData.specs.join(' ').toLowerCase();
            const sqftMatch = specText.match(/([\d.]+)\s*(sq\.?ft\.?|sq\s*ft|sf)/);
            if (sqftMatch && parseFloat(sqftMatch[1]) > 0) cartonSqft = parseFloat(sqftMatch[1]);
        }
        cartonSqft = cartonSqft || (isCarpetCushionOnly ? 360 : 20); 

        const nSqft = parseFloat(calcNetSqft) || 0;
        const totalSqftWithWaste = nSqft * parseFloat(calcWaste);
        
        const requiredSqYd = Math.ceil(totalSqftWithWaste / 9);
        const requiredCartons = Math.ceil(totalSqftWithWaste / cartonSqft);
        
        let qty = requiredCartons;
        let unit = 'cartons';
        let cov = requiredCartons * cartonSqft;

        if (isCarpet) {
            qty = requiredSqYd;
            unit = 'sqyd';
            cov = requiredSqYd * 9;
        } else if (isCarpetCushionOnly) {
            qty = requiredCartons; 
            unit = 'rolls';
            cov = requiredCartons * cartonSqft;
        }
        
        let normalizedPerSqftPrice = basePrice;
        if (productData?.unit === 'sqyd') {
            normalizedPerSqftPrice = basePrice / 9;
        }
        const cost = cov * normalizedPerSqftPrice;

        return { finalMaterialQty: qty, finalMaterialUnit: unit, finalMaterialCoverageSqft: cov, totalMaterialCost: cost };
    }, [productData, calcNetSqft, calcWaste, isCarpet, isCarpetCushionOnly, basePrice]);

    // MEMOIZE: Pad and Addon Costs
    const { totalPadCost, requiredPadSqyd, requiredPadRolls, padName } = useMemo(() => {
        let cost = 0;
        let sqyd = 0;
        let rolls = 0;
        let name = '';
        
        if (isCarpet && padSelection !== 'none') {
            let padRollSqft = 360; 
            if (padSelection !== 'custom_legacy') {
                const padDoc = availablePads.find(p => p.id === padSelection);
                if (padDoc && padDoc.cartonSize) {
                    padRollSqft = parseFloat(padDoc.cartonSize);
                    if (padDoc.unit === 'sqyd') {
                        padRollSqft = parseFloat(padDoc.cartonSize) * 9;
                    }
                }
                if (padDoc) name = padDoc.name || padDoc.displayTitle;
            } else {
                name = "Legacy Pad / Custom";
            }
            
            rolls = Math.ceil(finalMaterialCoverageSqft / padRollSqft);
            const actualPadSqftToPurchase = rolls * padRollSqft;
            sqyd = actualPadSqftToPurchase / 9;
            cost = actualPadSqftToPurchase * (parseFloat(padCost) || 0);
        }
        return { totalPadCost: cost, requiredPadSqyd: sqyd, requiredPadRolls: rolls, padName: name };
    }, [isCarpet, padSelection, availablePads, finalMaterialCoverageSqft, padCost]);

    const totalAddonsCost = useMemo(() => {
        return selectedAddons.reduce((sum, item) => sum + ((parseFloat(item.cost) || 0) * (parseInt(item.qty) || 0)), 0);
    }, [selectedAddons]);

    const totalLaborCost = useMemo(() => {
        const nSqft = parseFloat(calcNetSqft) || 0;
        return (parseFloat(laborPrep) || 0) + (nSqft * (parseFloat(laborInstallPerSqft) || 0)) + (parseFloat(laborDelivery) || 0) + (parseFloat(customLabor1Cost) || 0) + (parseFloat(customLabor2Cost) || 0);
    }, [laborPrep, calcNetSqft, laborInstallPerSqft, laborDelivery, customLabor1Cost, customLabor2Cost]);

    const totalWholesaleProjectCost = totalMaterialCost + totalPadCost + totalAddonsCost + totalLaborCost;
    const turnkeyRetailPrice = totalWholesaleProjectCost * (1 + (builderMargin / 100));

    let normalizedPerSqftPrice = basePrice;
    if (productData?.unit === 'sqyd') normalizedPerSqftPrice = basePrice / 9;

    const finalPrice = isClientMode ? normalizedPerSqftPrice * (1 + clientMargin / 100) : normalizedPerSqftPrice;
    const wsPrice = finalPrice.toFixed(2);
    const displayRetailPrice = (productData?.retailPrice ? parseFloat(productData.retailPrice) : (basePrice * 2.2)).toFixed(2);

    // UPGRADED ARCHITECTURAL TEAR SHEET / SALES SHEET GENERATOR (WITH COLOR SWATCH PALETTE)
    const handleDownloadSalesSheet = () => {
        if (productData?.salesSheetUrl || productData?.specSheetUrl || productData?.pdfUrl) {
            window.open(productData.salesSheetUrl || productData.specSheetUrl || productData.pdfUrl, '_blank');
            return;
        }

        const storedBrand = typeof window !== 'undefined' ? sessionStorage.getItem('client_brand') : null;
        const storedLogo = typeof window !== 'undefined' ? sessionStorage.getItem('client_logo') : null;
        const f55Logo = "https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/images%2Flogo-pro.png?alt=media";

        const brandHeading = isClientMode
            ? (storedBrand || 'Your Flooring Professional')
            : (isPrivateLabel ? 'Architectural Flooring Specification' : 'Floors 55 Pro — Architectural Specification Sheet');

        const activeUnit = productData?.unit || 'sqft';
        const sheetPriceLabel = isClientMode
            ? (isCarpet || isCarpetCushionOnly
                ? `$${wsPrice} /sqft  ($${(finalPrice * 9).toFixed(2)} /sqyd)`
                : `$${wsPrice} / ${activeUnit}`)
            : (isCarpet || isCarpetCushionOnly
                ? `$${displayRetailPrice} /sqft  ($${(parseFloat(displayRetailPrice) * 9).toFixed(2)} /sqyd)`
                : `$${displayRetailPrice} / ${activeUnit}`);

        // Resolve both Room Scene and Close-Up Swatch URLs
        const swatchUrl = getMediaPath('MAIN') || FALLBACK_IMG;
        const hasRoomView = Array.isArray(productData?.views) && productData.views.includes('ROOM') && !failedViews[`${activeColor?.sku}-ROOM`];
        const roomUrl = hasRoomView ? getMediaPath('ROOM') : null;

        const primaryPhotoUrl = roomUrl || (activeView !== 'VIDEO' ? getMediaPath(activeView) : swatchUrl) || FALLBACK_IMG;
        const secondarySwatchUrl = roomUrl ? swatchUrl : null;

        // Build 2-column architectural specification grid items
        const rawSpecs = Array.isArray(productData?.specs) && productData.specs.length > 0
            ? productData.specs
            : ['Grade: Commercial & Residential Architectural Flooring', 'Installation: Professional or Approved Trade Spec'];

        const specsGridHtml = rawSpecs.map((s) => {
            const parts = String(s).split(':');
            if (parts.length === 1) {
                return `<div class="spec-item"><span class="spec-label">Specification</span><span class="spec-val">${parts[0].trim()}</span></div>`;
            }
            const label = parts[0].trim();
            const val = parts.slice(1).join(':').trim();
            return `<div class="spec-item"><span class="spec-label">${label}</span><span class="spec-val">${val}</span></div>`;
        }).join('');

        // Build Full Collection Color Swatches HTML
        const folderName = getFolderName();
        const swatchType = productData?.category === 'Carpet' ? 'swatch' : 'main';
        const hasColors = !productData?.isAccessory && Array.isArray(productData?.colors) && productData.colors.length > 0;
        const colorCount = hasColors ? productData.colors.length : 0;

        // Automatically adjust swatch card size if a carpet or tile line has 15+ colors so it still fits on 1 page
        const isDensePalette = colorCount > 12;

        const swatchesGridHtml = hasColors
            ? productData.colors.map((c) => {
                const rawPath = `images/${folderName}/${productData.imgPrefix || ''}${c.sku}_${swatchType}.jpg`.toLowerCase();
                const fbPath = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(rawPath)}?alt=media`;
                const fallbackMainPath = rawPath.replace('_swatch.jpg', '_main.jpg');
                const fbMainPath = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(fallbackMainPath)}?alt=media`;
                const isSelected = activeColor?.sku === c.sku;

                return `
                    <div class="swatch-card ${isSelected ? 'selected' : ''}">
                        <div class="swatch-thumb">
                            <img src="${fbPath}" alt="${c.name}" onerror="if(this.src.includes('_swatch.jpg')){this.src='${fbMainPath}';}else{this.src='${FALLBACK_IMG}';}" />
                            ${isSelected ? `<div class="selected-pill">★ Selected</div>` : ''}
                        </div>
                        <div class="swatch-name">${c.name}</div>
                        ${c.sku ? `<div class="swatch-sku">#${c.sku}</div>` : ''}
                    </div>
                `;
            }).join('')
            : '';

        const cleanDesc = (productData?.desc || 'Architectural grade flooring engineered for Pacific Northwest residential and commercial installations.')
            .replace(/<[^>]*>?/gm, '');

        const printWindow = window.open('', '_blank', 'width=980,height=1180');
        if (!printWindow) {
            alert('Please allow pop-ups to download or print the Product Sales Sheet.');
            return;
        }

        const htmlContent = `
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="utf-8" />
                <title>${activeTitle || 'Product'} - ${activeColor?.name || ''} Sales Sheet</title>
                <style>
                    @page { size: letter portrait; margin: 0.35in; }
                    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                    body {
                        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                        color: #111827;
                        margin: 0;
                        padding: 16px;
                        background: #ffffff;
                        line-height: 1.4;
                    }
                    .sheet-container {
                        max-width: 810px;
                        margin: 0 auto;
                    }
                    /* Interactive Preview Control Bar (Hidden on Print/PDF) */
                    .no-print-bar {
                        background: #111827;
                        color: #ffffff;
                        padding: 11px 16px;
                        border-radius: 10px;
                        margin-bottom: 18px;
                        display: flex;
                        flex-wrap: wrap;
                        justify-content: space-between;
                        align-items: center;
                        gap: 10px;
                        border-bottom: 3px solid #c5a059;
                    }
                    .bar-title { font-size: 11.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: #c5a059; }
                    .bar-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
                    .toggle-btn {
                        background: #1f2937;
                        color: #e5e7eb;
                        border: 1px solid #374151;
                        padding: 6px 11px;
                        border-radius: 6px;
                        font-weight: 700;
                        font-size: 10.5px;
                        text-transform: uppercase;
                        letter-spacing: 0.05em;
                        cursor: pointer;
                    }
                    .toggle-btn:hover { border-color: #c5a059; color: #ffffff; }
                    .print-btn {
                        background: #c5a059;
                        color: #000000;
                        border: none;
                        padding: 7px 16px;
                        border-radius: 6px;
                        font-weight: 900;
                        font-size: 11px;
                        text-transform: uppercase;
                        letter-spacing: 0.08em;
                        cursor: pointer;
                    }
                    .print-btn:hover { background: #d4b26f; }

                    /* Header */
                    .header {
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                        border-bottom: 2.5px solid #c5a059;
                        padding-bottom: 10px;
                        margin-bottom: 14px;
                    }
                    .brand-title {
                        font-size: 16px;
                        font-weight: 900;
                        text-transform: uppercase;
                        letter-spacing: 0.07em;
                        color: #111827;
                    }
                    .brand-sub {
                        font-size: 10px;
                        color: #6b7280;
                        text-transform: uppercase;
                        letter-spacing: 0.07em;
                        margin-top: 2px;
                        font-weight: 600;
                    }
                    .logo { max-height: 40px; max-width: 170px; object-fit: contain; }

                    /* Hero Section */
                    .hero-grid {
                        display: grid;
                        grid-template-columns: 1.1fr 1fr;
                        gap: 20px;
                        align-items: start;
                        margin-bottom: 14px;
                    }
                    .visual-wrap {
                        position: relative;
                        width: 100%;
                    }
                    .main-img-box {
                        width: 100%;
                        aspect-ratio: 16/10;
                        border-radius: 8px;
                        overflow: hidden;
                        border: 1px solid #d1d5db;
                        background: #f9fafb;
                    }
                    .main-img-box img {
                        width: 100%;
                        height: 100%;
                        object-fit: cover;
                        display: block;
                    }
                    .swatch-inlay {
                        position: absolute;
                        bottom: -8px;
                        right: 10px;
                        width: 82px;
                        height: 82px;
                        border-radius: 7px;
                        border: 2.5px solid #ffffff;
                        box-shadow: 0 4px 12px rgba(0,0,0,0.18);
                        overflow: hidden;
                        background: #ffffff;
                    }
                    .swatch-inlay img {
                        width: 100%;
                        height: 100%;
                        object-fit: cover;
                        display: block;
                    }
                    .swatch-tag {
                        position: absolute;
                        bottom: 0;
                        left: 0;
                        right: 0;
                        background: rgba(17,24,39,0.85);
                        color: #ffffff;
                        font-size: 7.5px;
                        font-weight: 800;
                        text-align: center;
                        text-transform: uppercase;
                        letter-spacing: 0.08em;
                        padding: 2px 0;
                    }

                    /* Right Column Info */
                    .cat-badge {
                        display: inline-block;
                        background: #111827;
                        color: #c5a059;
                        font-size: 9px;
                        font-weight: 800;
                        text-transform: uppercase;
                        letter-spacing: 0.12em;
                        padding: 3px 9px;
                        border-radius: 4px;
                        margin-bottom: 6px;
                    }
                    h1 {
                        font-size: 23px;
                        font-weight: 900;
                        margin: 0 0 3px 0;
                        color: #111827;
                        line-height: 1.15;
                    }
                    .color-bar {
                        font-size: 13px;
                        font-weight: 800;
                        color: #c5a059;
                        margin-bottom: 8px;
                        text-transform: uppercase;
                        letter-spacing: 0.03em;
                    }
                    .sku-pill {
                        color: #6b7280;
                        font-weight: 700;
                        font-size: 11.5px;
                        margin-left: 4px;
                    }
                    .price-box {
                        background: #f9fafb;
                        border-left: 4px solid #c5a059;
                        border-top: 1px solid #e5e7eb;
                        border-right: 1px solid #e5e7eb;
                        border-bottom: 1px solid #e5e7eb;
                        padding: 7px 12px;
                        border-radius: 0 6px 6px 0;
                        margin: 8px 0;
                    }
                    .price-label {
                        font-size: 9px;
                        text-transform: uppercase;
                        letter-spacing: 0.1em;
                        color: #6b7280;
                        font-weight: 800;
                    }
                    .price-val {
                        font-size: 18px;
                        font-weight: 900;
                        color: #111827;
                        margin-top: 1px;
                    }
                    .desc {
                        font-size: 11.5px;
                        color: #374151;
                        line-height: 1.48;
                        margin-top: 6px;
                    }

                    /* 2-Column Technical Spec Table */
                    .specs-section {
                        margin-top: 14px;
                        background: #f9fafb;
                        border: 1px solid #e5e7eb;
                        border-radius: 8px;
                        padding: 12px 16px;
                    }
                    .specs-header {
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                        border-bottom: 1.5px solid #e5e7eb;
                        padding-bottom: 6px;
                        margin-bottom: 8px;
                    }
                    .specs-title {
                        font-size: 10.5px;
                        font-weight: 900;
                        text-transform: uppercase;
                        letter-spacing: 0.11em;
                        color: #111827;
                        margin: 0;
                    }
                    .specs-sub {
                        font-size: 9.5px;
                        font-weight: 800;
                        color: #c5a059;
                        text-transform: uppercase;
                        letter-spacing: 0.08em;
                    }
                    .specs-grid {
                        display: grid;
                        grid-template-columns: 1fr 1fr;
                        gap: 4px 22px;
                    }
                    .spec-item {
                        display: flex;
                        justify-content: space-between;
                        align-items: baseline;
                        gap: 8px;
                        padding: 3.5px 0;
                        border-bottom: 1px dashed #e5e7eb;
                        font-size: 11px;
                    }
                    .spec-label {
                        color: #6b7280;
                        font-weight: 600;
                        flex-shrink: 0;
                    }
                    .spec-val {
                        color: #111827;
                        font-weight: 800;
                        text-align: right;
                    }

                    /* Color Swatches Palette Section */
                    .swatches-section {
                        margin-top: 14px;
                        padding-top: 12px;
                        border-top: 1.5px solid #e5e7eb;
                        page-break-inside: avoid;
                    }
                    .swatches-header {
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                        margin-bottom: 8px;
                    }
                    .swatches-title {
                        font-size: 10.5px;
                        font-weight: 900;
                        text-transform: uppercase;
                        letter-spacing: 0.11em;
                        color: #111827;
                        margin: 0;
                    }
                    .swatches-sub {
                        font-size: 9.5px;
                        font-weight: 700;
                        color: #6b7280;
                    }
                    .swatches-grid {
                        display: grid;
                        grid-template-columns: repeat(${isDensePalette ? 8 : 6}, 1fr);
                        gap: ${isDensePalette ? '6px' : '8px'};
                    }
                    .swatch-card {
                        text-align: center;
                        background: #ffffff;
                        border: 1px solid #e5e7eb;
                        border-radius: 6px;
                        padding: 4px;
                        page-break-inside: avoid;
                    }
                    .swatch-card.selected {
                        border: 2px solid #c5a059;
                        background: #fffdf9;
                    }
                    .swatch-thumb {
                        position: relative;
                        width: 100%;
                        aspect-ratio: 1/1;
                        border-radius: 4px;
                        overflow: hidden;
                        background: #f3f4f6;
                        margin-bottom: 4px;
                    }
                    .swatch-thumb img {
                        width: 100%;
                        height: 100%;
                        object-fit: cover;
                        display: block;
                    }
                    .selected-pill {
                        position: absolute;
                        bottom: 0;
                        left: 0;
                        right: 0;
                        background: #c5a059;
                        color: #000000;
                        font-size: 7px;
                        font-weight: 900;
                        text-transform: uppercase;
                        letter-spacing: 0.05em;
                        padding: 1.5px 0;
                    }
                    .swatch-name {
                        font-size: ${isDensePalette ? '8.5px' : '9.5px'};
                        font-weight: 800;
                        color: #111827;
                        line-height: 1.15;
                        white-space: nowrap;
                        overflow: hidden;
                        text-overflow: ellipsis;
                    }
                    .swatch-sku {
                        font-size: 8px;
                        color: #6b7280;
                        font-weight: 600;
                        margin-top: 1px;
                    }

                    /* Footer */
                    .footer {
                        margin-top: 14px;
                        padding-top: 8px;
                        border-top: 1px solid #e5e7eb;
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                        font-size: 9.5px;
                        color: #6b7280;
                        font-weight: 600;
                    }

                    @media print {
                        .no-print-bar { display: none !important; }
                        body { padding: 0; }
                    }
                </style>
                <script>
                    function togglePriceBox() {
                        var box = document.getElementById('price-block');
                        var btn = document.getElementById('toggle-price-btn');
                        if (!box) return;
                        if (box.style.display === 'none') {
                            box.style.display = 'block';
                            btn.innerText = 'Hide Price';
                        } else {
                            box.style.display = 'none';
                            btn.innerText = 'Show Price';
                        }
                    }
                    function toggleSwatchesBox() {
                        var box = document.getElementById('swatches-block');
                        var btn = document.getElementById('toggle-swatches-btn');
                        if (!box) return;
                        if (box.style.display === 'none') {
                            box.style.display = 'block';
                            btn.innerText = 'Hide Color Palette';
                        } else {
                            box.style.display = 'none';
                            btn.innerText = 'Show Color Palette';
                        }
                    }
                    function swapPhotos() {
                        var mainImg = document.getElementById('primary-photo');
                        var inlayImg = document.getElementById('secondary-photo');
                        if (!mainImg || !inlayImg) return;
                        var temp = mainImg.src;
                        mainImg.src = inlayImg.src;
                        inlayImg.src = temp;
                    }
                </script>
            </head>
            <body>
                <div class="sheet-container">
                    <div class="no-print-bar">
                        <span class="bar-title">Architectural Tear Sheet Preview</span>
                        <div class="bar-controls">
                            ${secondarySwatchUrl ? `<button class="toggle-btn" onclick="swapPhotos()">Swap Room ↔ Swatch</button>` : ''}
                            ${hasColors ? `<button id="toggle-swatches-btn" class="toggle-btn" onclick="toggleSwatchesBox()">Hide Color Palette</button>` : ''}
                            <button id="toggle-price-btn" class="toggle-btn" onclick="togglePriceBox()">Hide Price</button>
                            <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
                        </div>
                    </div>

                    <div class="header">
                        <div>
                            <div class="brand-title">${brandHeading}</div>
                            <div class="brand-sub">${!isClientMode && !isPrivateLabel ? 'Portland Showroom (1320 SE Water Ave) · Lake Oswego Showroom (25 S State St Ste 2110) · www.floors55pro.com' : 'Curated Architectural Flooring Specification'}</div>
                        </div>
                        ${storedLogo
                            ? `<img src="${storedLogo}" class="logo" alt="Brand Logo" onerror="this.style.display='none'" />`
                            : (!isClientMode && !isPrivateLabel ? `<img src="${f55Logo}" class="logo" alt="Floors 55 Pro" onerror="this.style.display='none'" />` : '')
                        }
                    </div>

                    <div class="hero-grid">
                        <div class="visual-wrap">
                            <div class="main-img-box">
                                <img id="primary-photo" src="${primaryPhotoUrl}" alt="${activeTitle || 'Product'}" />
                            </div>
                            ${secondarySwatchUrl ? `
                                <div class="swatch-inlay" id="inlay-box">
                                    <img id="secondary-photo" src="${secondarySwatchUrl}" alt="Color Swatch" onerror="document.getElementById('inlay-box').style.display='none'" />
                                    <div class="swatch-tag">Swatch</div>
                                </div>
                            ` : ''}
                        </div>

                        <div>
                            <span class="cat-badge">${productData?.category || 'Flooring Collection'}</span>
                            <h1>${activeTitle || 'Flooring Collection'}</h1>
                            <div class="color-bar">
                                ${activeColor?.name || 'Standard Colorway'}
                                ${activeColor?.sku ? `<span class="sku-pill">(SKU #${activeColor.sku})</span>` : ''}
                            </div>

                            <div id="price-block" class="price-box">
                                <div class="price-label">${isClientMode ? 'Client Material Price' : 'Published Retail Price'}</div>
                                <div class="price-val">${sheetPriceLabel}</div>
                            </div>

                            <div class="desc">${cleanDesc}</div>
                        </div>
                    </div>

                    <div class="specs-section">
                        <div class="specs-header">
                            <h3 class="specs-title">Technical Specifications &amp; Construction</h3>
                            <span class="specs-sub">${!isClientMode && !isPrivateLabel && productData?.manufacturer ? `Mfg: ${productData.manufacturer}` : 'Verified Trade Spec'}</span>
                        </div>
                        <div class="specs-grid">
                            ${specsGridHtml}
                        </div>
                    </div>

                    ${hasColors ? `
                        <div id="swatches-block" class="swatches-section">
                            <div class="swatches-header">
                                <h3 class="swatches-title">Available Collection Colorways (${colorCount} Colors)</h3>
                                <span class="swatches-sub">Featured Selection: ${activeColor?.name || ''}</span>
                            </div>
                            <div class="swatches-grid">
                                ${swatchesGridHtml}
                            </div>
                        </div>
                    ` : ''}

                    <div class="footer">
                        <span>Specification Date: ${new Date().toLocaleDateString()}</span>
                        <span>${isClientMode ? `© ${new Date().getFullYear()} ${storedBrand || 'Your Flooring Professional'}` : '© Floors 55 Pro — Portland & Lake Oswego Trade Portal'}</span>
                    </div>
                </div>
            </body>
            </html>
        `;

        printWindow.document.open();
        printWindow.document.write(htmlContent);
        printWindow.document.close();
    };

    const handleSaveToBoard = async () => {
        if (!selectedBoardId || !db) return alert("Please select a board to save this product to.");
        setIsSavingToBoard(true);

        try {
            const folderName = getFolderName();
            const swatchType = productData.category === 'Carpet' ? 'main' : 'main';
            const rawPath = `images/${folderName}/${productData.imgPrefix || ''}${activeColor?.sku || '01'}_${swatchType}.jpg`.toLowerCase();
            const thumbFbUrl = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(rawPath)}?alt=media`;

            let wsPriceNum = productData.price || 0;
            if (productData.unit === 'sqyd') wsPriceNum = wsPriceNum / 9;

            const productToSave = {
                productId: productData.id,
                name: activeTitle || 'Product',
                colorSku: activeColor?.sku || '',
                colorName: activeColor?.name || '',
                category: productData.category || '',
                imgPrefix: productData.imgPrefix || '',
                price: wsPriceNum,
                unit: productData.unit || 'sqft',
                thumbUrl: thumbFbUrl,
                quote: null,
                addedAt: new Date().toISOString()
            };

            const boardRef = doc(db, 'artifacts', appId, 'public', 'data', 'client_boards', selectedBoardId);
            await updateDoc(boardRef, { products: arrayUnion(productToSave) });
            
            if (analytics) {
                logEvent(analytics, 'add_to_board', {
                    item_id: productData.id,
                    item_category: productData.category
                });
            }
            
            const boardName = proBoards.find(b => b.id === selectedBoardId)?.name || 'Board';
            setBoardSaveMessage(`Saved to ${boardName}`);
            setTimeout(() => setBoardSaveMessage(''), 2000);
        } catch (err) {
            console.error("Error saving product to board", err);
            alert("Failed to save product.");
        } finally {
            setIsSavingToBoard(false);
        }
    };

    const handleSaveStandaloneQuote = async () => {
        if (!quoteClientName.trim() || !db) return alert("Please enter a Client Name for this proposal.");
        setIsSavingToBoard(true);

        try {
            const quoteDoc = {
                proId: user.uid,
                clientName: quoteClientName,
                projectName: quoteProjectName || 'Flooring Project',
                brandOverride: proposalBrand,
                useCustomBranding: proposalBrand === 'custom',
                productId: productData.id,
                productName: activeTitle || 'Product',
                colorSku: activeColor?.sku || '',
                colorName: activeColor?.name || '',
                imgPrefix: productData.imgPrefix || '',
                category: productData.category || '',
                measurements: { waste: parseFloat(calcWaste), netSqft: netSqftNum, coverageSqft: finalMaterialCoverageSqft },
                material: { qty: finalMaterialQty, unit: finalMaterialUnit, wholesaleTotal: totalMaterialCost },
                addons: {
                    pad: padName ? { name: padName, cost: totalPadCost, sqyd: requiredPadSqyd, rolls: requiredPadRolls } : null,
                    customList: selectedAddons.length > 0 ? { cost: totalAddonsCost, items: selectedAddons } : null
                },
                services: {
                    prep: parseFloat(laborPrep) || 0,
                    installTotal: netSqftNum * (parseFloat(laborInstallPerSqft) || 0),
                    delivery: parseFloat(laborDelivery) || 0,
                    custom1: (customLabor1Name && parseFloat(customLabor1Cost) > 0) ? { name: customLabor1Name, cost: parseFloat(customLabor1Cost) } : null,
                    custom2: (customLabor2Name && parseFloat(customLabor2Cost) > 0) ? { name: customLabor2Name, cost: parseFloat(customLabor2Cost) } : null
                },
                totals: { wholesale: totalWholesaleProjectCost, margin: builderMargin, turnkeyRetail: turnkeyRetailPrice },
                createdAt: new Date().toISOString()
            };

            await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'pro_quotes'), quoteDoc);
            
            if (analytics) {
                logEvent(analytics, 'generate_proposal', {
                    item_id: productData.id,
                    item_category: productData.category,
                    value: totalWholesaleProjectCost,
                    currency: 'USD'
                });
            }
            
            setBoardSaveMessage(`Proposal Saved!`);
            setTimeout(() => { 
                setBoardSaveMessage(''); 
                setIsBuilderOpen(false); 
                setQuoteClientName('');
                setQuoteProjectName('');
            }, 2000);
        } catch (err) {
            console.error("Error saving proposal", err);
            alert("Failed to save proposal.");
        } finally {
            setIsSavingToBoard(false);
        }
    };
    
    const renderPriceBlock = () => {
        if (isCarpet || isCarpetCushionOnly) {
            const priceSy = (finalPrice * 9).toFixed(2);
            return (
                <span className="text-[2.2rem] text-gray-900 font-black leading-none">${wsPrice} <span className="text-sm font-normal text-gray-500">/sqft</span> <span className="text-lg font-bold text-gray-400 ml-1">(${priceSy} /sqyd)</span></span>
            );
        }
        return (
            <span className="text-[2.2rem] text-gray-900 font-black leading-none">${wsPrice} <span className="text-sm font-normal text-gray-500">/{productData?.unit || 'sqft'}</span></span>
        );
    };

    const renderWholesalePriceBlock = () => {
        if (isCarpet || isCarpetCushionOnly) {
            const priceSy = (normalizedPerSqftPrice * 9).toFixed(2);
            return (
                <span className="text-[2rem] text-red-700 font-bold leading-none">${wsPrice} <span className="text-sm font-normal text-gray-500">/sqft</span> <span className="text-lg font-bold text-red-700/60 ml-1">(${priceSy} /sqyd)</span></span>
            );
        }
        return (
            <span className="text-[2rem] text-red-700 font-bold leading-none">${wsPrice} <span className="text-sm font-normal text-gray-500">/{productData?.unit || 'sqft'}</span></span>
        );
    };

    const renderTitleBlock = (isDesktop) => (
        <div className={`flex flex-col sm:flex-row sm:justify-between sm:items-start mb-6 lg:mb-2 gap-4 ${isDesktop ? 'hidden lg:flex' : 'flex lg:hidden'}`}>
            <div className="flex-1 min-w-0">
                {isDesktop ? (
                    <h1 className="text-3xl font-bold m-0 leading-tight text-gray-900">{activeTitle || 'Loading...'}</h1>
                ) : (
                    <div role="heading" aria-level="1" className="text-3xl font-bold m-0 leading-tight text-gray-900">{activeTitle || 'Loading...'}</div>
                )}
                <div className="flex flex-wrap items-center gap-2 mt-2 mb-2 sm:mb-4">
                    <span className="inline-block px-3 py-1 bg-gray-100 text-gray-600 rounded-full text-[10px] font-black uppercase tracking-widest shrink-0">{productData?.category || 'Collection'}</span>
                    
                    {!isClientMode && !hideBadges && !isPrivateLabel && user && !user.isAnonymous && productData?.manufacturer && (
                        <span className="inline-block px-3 py-1 bg-[#fdfdfd] border border-gray-200 text-gray-700 rounded-full text-[10px] font-black uppercase tracking-widest shadow-sm shrink-0">
                            <span className="text-gray-400 font-normal mr-1">Mfg:</span> {productData.manufacturer} {productData.sku ? `(${productData.sku})` : ''}
                        </span>
                    )}
                    {!isClientMode && productData?.isSale && <span className="inline-block px-3 py-1 bg-red-600 text-white rounded-full text-[10px] font-black uppercase tracking-widest animate-pulse shrink-0">🔥 HOT BUY</span>}
                    {!isClientMode && productData?.isPropMgt && <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-black text-gold border border-gold/30 rounded-full text-[10px] font-black uppercase tracking-widest shadow-sm shrink-0"><span className="text-[12px] bg-white rounded px-0.5 shadow-sm text-black">🏢</span> Prop Mgt</span>}
                    {!isClientMode && productData?.isContractor && <span className="inline-flex items-center gap-1 px-3 py-1 bg-purple-100 text-purple-800 rounded-full text-[10px] font-black uppercase tracking-widest shadow-sm shrink-0"><span>🛠️</span> Pro Select</span>}
                    {!isClientMode && productData?.isVisible === false && <span className="inline-block px-3 py-1 bg-yellow-100 text-yellow-800 rounded-full text-[10px] font-black uppercase tracking-widest shrink-0">⚠️ Unlisted Draft</span>}
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 relative z-20">
                <button
                    onClick={handleDownloadSalesSheet}
                    className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-full transition-all shadow-sm text-sm font-bold shrink-0 cursor-pointer outline-none"
                    title="Download or Print 1-Page Product Sales Sheet"
                >
                    <svg className="w-4 h-4 text-[#c5a059]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path>
                    </svg>
                    Sales Sheet
                </button>
                <button onClick={shareProduct} className="flex items-center gap-2 px-4 py-2 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-700 rounded-full transition-all shadow-sm text-sm font-bold shrink-0 cursor-pointer outline-none">
                    <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316M15 12a3 3 0 100 6 3 3 0 000-6zm0-6a3 3 0 100 6 3 3 0 000-6z"></path></svg>
                    {copied ? "Copied!" : "Share"}
                </button>
            </div>
        </div>
    );

    const renderColorSwatches = (isDesktop) => {
        if (productData?.isAccessory) return null;

        const folderName = getFolderName();

        return (
            <div className={`${isDesktop ? 'hidden lg:block my-6' : 'block lg:hidden mt-8'}`}>
                <div className="flex justify-between items-end mb-4 pr-2">
                    <h2 className="text-xl font-bold">Select a Color: {activeColor?.name}</h2>
                    {!isDesktop && (productData?.colors?.length > 3) && (
                        <span className="text-[10px] text-gray-400 font-bold uppercase tracking-widest flex items-center gap-1 animate-pulse">
                            Swipe <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M17 8l4 4m0 0l-4 4m4-4H3"></path></svg>
                        </span>
                    )}
                </div>
                <div className={isDesktop 
                    ? "grid grid-cols-[repeat(auto-fill,minmax(85px,1fr))] gap-3 mb-6" 
                    : "flex overflow-x-auto gap-3 pb-4 snap-x snap-mandatory scroll-smooth [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pr-6"
                }>
                    {productData?.colors?.map(c => {
                        const swatchType = productData.category === 'Carpet' ? 'swatch' : 'main';
                        const rawPath = `images/${folderName}/${productData.imgPrefix || ''}${c.sku}_${swatchType}.jpg`.toLowerCase();
                        const fbPath = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(rawPath)}?alt=media`;
                        const fallbackMainPath = swatchType === 'swatch'
                            ? `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(rawPath.replace('_swatch.jpg', '_main.jpg'))}?alt=media`
                            : null;

                        return (
                            <div key={c.sku} className={`cursor-pointer text-center group ${!isDesktop ? 'snap-start shrink-0 w-[85px]' : ''}`} onClick={() => {
                                window.history.replaceState(null, '', `/product/${productData.id}?color=${c.sku}`);
                                setActiveColor(c);
                            }}>
                                <div className={`relative w-full aspect-square border-2 rounded-md transition duration-200 bg-gray-100 overflow-hidden ${activeColor?.sku === c.sku ? 'border-gold shadow-[0_0_8px_rgba(197,160,89,0.4)]' : 'border-transparent group-hover:border-gray-300'}`}>
                                    <SafeImage src={fbPath} fallbacks={fallbackMainPath ? [fallbackMainPath, FALLBACK_IMG] : [FALLBACK_IMG]} alt={c.name} sizes="96px" loading="lazy" className="object-cover" />
                                </div>
                                <span className="text-[11px] mt-1.5 block text-gray-600 h-[2.5em] overflow-hidden leading-tight">{c.name}</span>
                            </div>
                        );
                    })}
                </div>
            </div>
        );
    };

    if (!productData) return null;

    const categoryAddons = globalAddons && productData?.category ? (globalAddons[productData.category] || globalAddons['Default'] || []) : [];

    return (
        <div className="flex flex-col flex-1 w-full">
        
           {/* ACTIVE CURATION SESSION BANNER */}
            {activeBoardId && (
                <div className="bg-gray-900 text-white px-6 py-3 sticky top-[80px] z-30 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-2xl border-b-4 border-x-4 border-t-0 border-gold w-[95%] md:w-1/2 mx-auto rounded-b-2xl">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-gray-800 rounded-full flex items-center justify-center text-xl shrink-0">📋</div>
                        <div>
                            <div className="text-[10px] font-black uppercase tracking-widest text-gold mb-0.5">Currently Curating</div>
                            <div className="text-base font-bold text-white truncate max-w-[150px] sm:max-w-[250px]">{activeBoardName}</div>
                        </div>
                    </div>
                    <button 
                        onClick={() => {
                            sessionStorage.removeItem('active_curation_board_id');
                            sessionStorage.removeItem('active_curation_board_name');
                            sessionStorage.removeItem('client_margin');
                            sessionStorage.removeItem('verified_pro_referral');
                            router.push('/my-account#boards');
                        }}
                        className="relative overflow-hidden bg-red-500 hover:bg-red-600 text-white px-6 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest transition-colors w-full sm:w-auto text-center cursor-pointer outline-none shrink-0 shadow-[0_0_15px_rgba(239,68,68,0.5)] group"
                    >
                        <span className="absolute top-1 left-2 text-[10px] animate-ping opacity-75">✨</span>
                        <span className="absolute bottom-1 right-2 text-[10px] animate-pulse opacity-75">✨</span>
                        <span className="relative z-10 px-2">Finish & Return</span>
                    </button>
                </div>
            )}

            <div className="flex-1 max-w-[1400px] mx-auto px-4 py-10 w-full flex flex-col lg:flex-row gap-10 relative">
              
              {/* MOBILE TITLE */}
              {renderTitleBlock(false)}

          {/* LEFT COLUMN */}
          <div className="flex-1 w-full lg:min-w-[450px] lg:sticky lg:top-24 self-start z-10">
            <div className="w-full aspect-[4/3] rounded-lg bg-gray-50 border border-gray-200 overflow-hidden relative cursor-zoom-in group" onClick={toggleLightbox}>
                {activeView === 'VIDEO' ? (
                    <video src={getMediaPath('VIDEO') || ''} className="w-full h-full object-cover" controls autoPlay loop muted playsInline />
                ) : (
                    <SafeImage 
                        src={getMediaPath(activeView) || FALLBACK_IMG} 
                        fallbacks={[FALLBACK_IMG]}
                        alt={`${activeTitle || 'Flooring'} - ${activeColor?.name || ''}`} 
                        sizes="(max-width: 1024px) 100vw, 50vw"
                        priority
                        className={`bg-white transition-opacity duration-200 group-hover:opacity-85 ${activeView === 'MAIN' ? 'object-cover' : 'object-contain'}`} 
                    />
                )}
            </div>

            {productData?.views && (
                <div className="mt-4 flex gap-3 overflow-x-auto pb-2 min-h-[85px] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {productData.views.filter(v => !failedViews[`${activeColor?.sku}-${v}`]).map(v => {
                         const isVideo = v.includes('VIDEO');
                         const viewKey = `${activeColor?.sku}-${v}`;
                         const isLoaded = isVideo || loadedViews[viewKey];

                         return (
                             <div key={`${activeColor?.sku}-${v}`} className={`relative shrink-0 transition-opacity duration-200 ${isLoaded ? 'opacity-100' : 'opacity-0'}`}>
                                 {isVideo && (
                                     <video 
                                        key={activeColor?.sku}
                                        src={getMediaPath(v) || ''} 
                                        className="hidden" 
                                        preload="metadata"
                                        onError={() => handleViewError(v)} 
                                     />
                                 )}
                                 <div
                                    onClick={() => setActiveView(v)}
                                    className={`w-[75px] h-[75px] min-w-[75px] shrink-0 border-2 rounded cursor-pointer transition overflow-hidden relative ${activeView === v ? 'border-gold shadow-md' : 'border-gray-200 bg-gray-100'}`}
                                 >
                                    <SafeImage
                                       src={isVideo ? 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%23c5a059" width="48px" height="48px"><path d="M0 0h24v24H0V0z" fill="none"/><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/></svg>' : (getMediaPath(v) || FALLBACK_IMG)}
                                       alt={`View ${v}`}
                                       sizes="75px"
                                       loading="lazy"
                                       className="object-cover"
                                       onLoad={() => setLoadedViews(prev => ({ ...prev, [viewKey]: true }))}
                                       onAllFailed={() => handleViewError(v)}
                                    />
                                 </div>
                                 {isVideo && (
                                     <div className="absolute top-1 right-1 bg-black/70 rounded-sm px-1.5 py-0.5 text-[8px] text-white font-bold tracking-widest pointer-events-none">MP4</div>
                                 )}
                             </div>
                         );
                    })}
                </div>
            )}

            <div className="flex gap-4 mt-6">
                {!isClientMode && (
                    <Link href={`/quote?product=${encodeURIComponent(activeTitle || '')}&color=${encodeURIComponent(activeColor?.name || '')}`} rel="nofollow" className="flex-1 bg-black text-white text-center py-4 rounded font-bold uppercase tracking-widest text-sm hover:bg-gold transition-colors border-2 border-black hover:border-gold" style={{ textDecoration: 'none' }}>Get A Quote</Link>
                )}
                {!productData?.isAccessory && (
                    <Link href={`/order-sample?product=${encodeURIComponent(activeTitle || '')}&color=${encodeURIComponent(activeColor?.name || '')}`} rel="nofollow" className="flex-1 bg-white text-black text-center py-4 rounded font-bold uppercase tracking-widest text-sm hover:text-gold transition-colors border-2 border-gray-200 hover:border-gold" style={{ textDecoration: 'none' }}>Order Sample</Link>
                )}
            </div>

            {renderColorSwatches(false)}
          </div>

          {/* RIGHT COLUMN */}
          <div className="flex-1 w-full lg:min-w-[400px]">
            {renderTitleBlock(true)}

            <div className="text-[1.05rem] text-gray-500 mb-6 italic mt-4 lg:mt-0 leading-relaxed" dangerouslySetInnerHTML={{ __html: productData?.desc || 'Premium flooring collection.' }} />

            <div className="my-5 p-4 border-l-4 border-gold bg-[#fdfdfd] relative overflow-hidden">
                {isClientMode ? (
                    <>
                        <div className="absolute top-0 right-0 bg-gray-900 text-white text-[10px] font-bold px-3 py-1 rounded-bl-xl uppercase tracking-widest shadow-sm">Client Pricing</div>
                        <div className="mt-1">
                            <span className="text-[1.1rem] text-gray-900 font-bold mr-2">Price:</span>
                            {renderPriceBlock()}
                        </div>
                    </>
                ) : user && !user.isAnonymous ? (
                    <>
                        <div className="absolute top-0 right-0 bg-gold text-white text-[10px] font-bold px-3 py-1 rounded-bl-xl uppercase tracking-widest flex items-center gap-2 shadow-sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-white inline-block animate-pulse"></span> Wholesale Live
                        </div>
                        <span className="text-[0.9rem] text-gray-500 line-through mb-1 block">Retail: ${displayRetailPrice} <span className="text-sm">/</span><span className="text-sm">{productData?.unit || 'sqft'}</span></span>
                        <div className="mt-3 pt-3 border-t border-gray-200 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-end gap-2">
                                <span className="text-[1.1rem] text-gray-900 font-bold text-gold mb-1">Wholesale Price:</span>
                                {renderWholesalePriceBlock()}
                            </div>
                            <button
                                onClick={() => setIsBuilderOpen(true)}
                                className="bg-gray-900 hover:bg-gold text-white hover:text-black px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer outline-none"
                            >
                                + Build Turnkey Proposal
                            </button>
                        </div>
                    </>
                ) : (
                    <>
                        <span className="text-[1.5rem] text-gray-900 font-bold mb-1 block">Retail: ${displayRetailPrice} <span className="text-sm">/</span><span className="text-sm">{productData?.unit || 'sqft'}</span></span>
                        <div className="mt-3 pt-3 border-t border-gray-200 space-y-2">
                            <button onClick={() => window.dispatchEvent(new Event('open-login-modal'))} className="block w-full text-left text-[10px] font-bold uppercase tracking-widest text-gold hover:text-black transition-colors underline bg-transparent border-none cursor-pointer outline-none">Verified Pros: Sign in for trade pricing</button>
                        </div>
                    </>
                )}
            </div>

            {/* QUICK SAVE TO BOARD */}
            {!isClientMode && user && !user.isAnonymous && (
                <div className="mb-6 p-4 bg-gray-50 rounded-xl border border-gray-200">
                     <h4 className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-3">Quick Save to Client Presentation</h4>
                     {proBoards.length > 0 ? (
                         <div className="flex gap-2">
                             <div className="flex-1 flex flex-col">
                                 <select 
                                     value={selectedBoardId} 
                                     onChange={e => setSelectedBoardId(e.target.value)} 
                                     disabled={!!activeBoardId}
                                     className={`w-full p-3 border border-gray-200 rounded-lg text-sm font-bold focus:border-gold outline-none ${activeBoardId ? 'bg-gray-100 text-gray-500 cursor-not-allowed' : 'bg-white cursor-pointer'}`}
                                 >
                                     {proBoards.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                                 </select>
                                 {activeBoardId && <span className="text-[9px] font-black text-gray-400 mt-1 uppercase tracking-widest px-1">Locked to Active Session</span>}
                             </div>
                             <button onClick={handleSaveToBoard} disabled={isSavingToBoard} className="bg-black text-white px-6 py-3 rounded-lg font-bold uppercase tracking-widest text-xs hover:bg-gold hover:text-black transition-colors shrink-0 disabled:opacity-50 cursor-pointer">
                                 {boardSaveMessage && !isBuilderOpen ? "Saved ✓" : (isSavingToBoard && !isBuilderOpen ? "Saving..." : "Save Product")}
                             </button>
                         </div>
                     ) : (
                         <div className="text-xs text-gray-500 italic">Go to <Link href="/my-account" className="text-gold font-bold not-italic hover:underline">My Account</Link> to create a Client Board.</div>
                     )}
                </div>
            )}

            {renderColorSwatches(true)}

            {productData?.specs && productData.specs.length > 0 && (
                <div className="bg-gray-50 p-6 rounded-lg mt-8 border border-gray-200">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                        <h4 className="m-0 uppercase tracking-widest text-gold text-sm font-bold">Technical Specifications</h4>
                        <button
                            onClick={handleDownloadSalesSheet}
                            className="text-[11px] font-bold uppercase tracking-widest text-gray-700 hover:text-black bg-white hover:border-gold border border-gray-200 px-3 py-1.5 rounded-full transition flex items-center gap-1.5 cursor-pointer"
                        >
                            <span>📄</span> Download Sales Sheet
                        </button>
                    </div>
                    <ul className="list-disc pl-5 space-y-2 text-gray-600 text-sm">
                        {productData.specs.map((s, i) => {
                            const [label, ...rest] = s.split(':');
                            if (rest.length === 0) return <li key={i}>{s}</li>;
                            return <li key={i}><strong>{label}:</strong> {rest.join(':')}</li>;
                        })}
                    </ul>
                </div>
            )}
          </div>

          {/* SLIDE OUT PROPOSAL BUILDER DRAWER */}
          {isBuilderOpen && (
              <div className="fixed inset-0 z-50 flex justify-end">
                  <div className="absolute inset-0 bg-black/60 transition-opacity" onClick={() => setIsBuilderOpen(false)}></div>
                  
                  <div className="w-full max-w-md bg-white h-full overflow-y-auto shadow-2xl relative z-10 animate-in slide-in-from-right flex flex-col">
                      
                      <div className="p-6 border-b border-gray-100 bg-gray-50 flex justify-between items-center sticky top-0 z-20">
                          <div>
                              <h3 className="text-lg font-black uppercase tracking-tight text-gray-900">Proposal Builder</h3>
                              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">{activeTitle}</p>
                          </div>
                          <button onClick={() => setIsBuilderOpen(false)} className="text-gray-400 hover:text-black text-2xl font-bold bg-transparent border-none cursor-pointer outline-none p-2">✕</button>
                      </div>

                      <div className="p-6 space-y-8 flex-1">

                          {/* PROPOSAL DETAILS */}
                          <div className="bg-gray-50 p-4 rounded-xl border border-gray-200">
                              <h4 className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-3">Proposal Details</h4>
                              <div className="space-y-3">
                                  <div>
                                      <input type="text" placeholder="Client Name (e.g. Smith Family) *" value={quoteClientName} onChange={e => setQuoteClientName(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg focus:border-gold outline-none text-sm bg-white" />
                                  </div>
                                  <div>
                                      <input type="text" placeholder="Project / Room (e.g. Kitchen Remodel)" value={quoteProjectName} onChange={e => setQuoteProjectName(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg focus:border-gold outline-none text-sm bg-white" />
                                  </div>
                              </div>
                          </div>
                          
                          {/* STEP 1: MEASUREMENTS */}
                          <div>
                              <h4 className="text-xs font-black uppercase tracking-widest text-gold mb-3 flex items-center gap-2"><span>1</span> Measurements</h4>
                              <div className="grid grid-cols-2 gap-3 mb-3">
                                  <div>
                                      <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Net Square Footage</label>
                                      <input type="number" value={calcNetSqft} onChange={e => setCalcNetSqft(e.target.value)} placeholder="e.g. 500" className="w-full p-2.5 border border-gray-200 rounded-lg focus:border-gold outline-none text-sm bg-gray-50" />
                                  </div>
                                  <div>
                                      <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Waste Factor</label>
                                      <select value={calcWaste} onChange={e => setCalcWaste(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg focus:border-gold outline-none text-sm bg-gray-50">
                                          <option value="1.00">Exact Net (0%)</option>
                                          <option value="1.05">Standard (5%)</option>
                                          <option value="1.10">Safe (10%)</option>
                                          <option value="1.15">Complex / Diagonal (15%)</option>
                                      </select>
                                  </div>
                              </div>
                              <div className="bg-blue-50 border border-blue-100 p-3 rounded-lg flex justify-between items-center text-xs font-bold text-blue-900">
                                  <span>Coverage Required:</span>
                                  <span>{finalMaterialCoverageSqft.toFixed(1)} sqft ({finalMaterialQty} {finalMaterialUnit})</span>
                              </div>
                          </div>

                          {/* STEP 2: ACCESSORIES */}
                          <div>
                              <h4 className="text-xs font-black uppercase tracking-widest text-gold mb-3 flex items-center gap-2"><span>2</span> Add-Ons & Accessories</h4>
                              
                              {isCarpet && (
                                  <div className="mb-4">
                                      <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Select Carpet Cushion</label>
                                      <select value={padSelection} onChange={e => setPadSelection(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg focus:border-gold outline-none text-sm bg-white cursor-pointer mb-2">
                                          <option value="none">No Pad Included</option>
                                          {availablePads.map(pad => (
                                              <option key={pad.id} value={pad.id}>{pad.name || pad.displayTitle}</option>
                                          ))}
                                          <option value="custom_legacy">Legacy Pad / Custom</option>
                                      </select>
                                      {padSelection !== 'none' && (
                                          <div className="flex items-center justify-between bg-gray-50 p-2 rounded-lg border border-gray-100">
                                              <label className="text-[10px] font-bold uppercase text-gray-500">Your Cost per sqft ($)</label>
                                              <input type="number" step="0.01" value={padCost} onChange={e => setPadCost(e.target.value)} className="w-24 p-2 border border-gray-200 rounded-lg focus:border-gold outline-none text-sm text-right bg-white" />
                                          </div>
                                      )}
                                  </div>
                              )}

                              <div className="space-y-3 bg-gray-50 p-4 rounded-xl border border-gray-100">
                                  {selectedAddons.map((addon, index) => (
                                      <div key={index} className="grid grid-cols-[1fr_auto_auto_auto] gap-2 items-center bg-white p-2 rounded border border-gray-200">
                                          <input type="text" value={addon.name} onChange={e => {
                                              const newAddons = [...selectedAddons];
                                              newAddons[index].name = e.target.value;
                                              setSelectedAddons(newAddons);
                                          }} className="w-full p-1 text-xs outline-none focus:border-gold border border-transparent focus:border-gray-200 rounded" placeholder="Accessory Name" />
                                          <input type="number" value={addon.qty} onChange={e => {
                                              const newAddons = [...selectedAddons];
                                              newAddons[index].qty = parseInt(e.target.value) || 0;
                                              setSelectedAddons(newAddons);
                                          }} className="w-12 p-1 text-xs border border-gray-200 rounded text-center outline-none focus:border-gold" min="1" placeholder="Qty" />
                                          <div className="flex items-center gap-1 text-xs text-gray-400">
                                              $<input type="number" value={addon.cost} onChange={e => {
                                                  const newAddons = [...selectedAddons];
                                                  newAddons[index].cost = parseFloat(e.target.value) || 0;
                                                  setSelectedAddons(newAddons);
                                              }} className="w-14 p-1 text-xs border border-gray-200 rounded text-right outline-none focus:border-gold" step="0.01" />
                                          </div>
                                          <button onClick={() => {
                                              setSelectedAddons(selectedAddons.filter((_, i) => i !== index));
                                          }} className="text-red-400 hover:text-red-600 font-black px-2 outline-none cursor-pointer">✕</button>
                                      </div>
                                  ))}

                                  <select onChange={(e) => {
                                      if (e.target.value) {
                                          if (e.target.value === 'custom') {
                                              setSelectedAddons([...selectedAddons, { name: 'Custom Accessory', cost: 0.00, qty: 1 }]);
                                          } else {
                                              const selected = categoryAddons.find(a => a.name === e.target.value);
                                              if (selected) {
                                                  const resolvedCost = selected.cost !== undefined ? selected.cost : (selected.defaultCost || 0);
                                                  setSelectedAddons([...selectedAddons, { ...selected, cost: resolvedCost, qty: 1 }]);
                                          }
                                      }
                                      e.target.value = '';
                                  }
                                  }} className="w-full p-2 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 outline-none focus:border-gold cursor-pointer bg-white">
                                      <option value="">+ Add Accessory / Trim...</option>
                                      {categoryAddons.map(a => {
                                          const resolvedCost = a.cost !== undefined ? a.cost : (a.defaultCost || 0);
                                          return <option key={a.name} value={a.name}>{a.name} (${parseFloat(resolvedCost).toFixed(2)})</option>
                                      })}
                                      <option value="custom">Create Custom Accessory...</option>
                                  </select>
                              </div>
                          </div>

                          {/* STEP 3: LABOR */}
                          <div>
                              <h4 className="text-xs font-black uppercase tracking-widest text-gold mb-3 flex items-center gap-2"><span>3</span> Labor & Logistics (Your Cost)</h4>
                              <div className="space-y-3">
                                  <div className="flex items-center justify-between">
                                      <label className="text-xs font-bold text-gray-700">Basic Install <span className="text-[10px] text-gray-400 font-normal ml-1">/ sqft</span></label>
                                      <input type="number" placeholder="0.00" value={laborInstallPerSqft} onChange={e => setLaborInstallPerSqft(e.target.value)} className="w-24 p-2 border border-gray-200 rounded-lg text-sm text-right outline-none focus:border-gold bg-gray-50" />
                                  </div>
                                  <div className="flex items-center justify-between">
                                      <label className="text-xs font-bold text-gray-700">Tear Out & Prep <span className="text-[10px] text-gray-400 font-normal ml-1">Lump Sum</span></label>
                                      <input type="number" placeholder="0.00" value={laborPrep} onChange={e => setLaborPrep(e.target.value)} className="w-24 p-2 border border-gray-200 rounded-lg text-sm text-right outline-none focus:border-gold bg-gray-50" />
                                  </div>
                                  <div className="flex items-center justify-between">
                                      <label className="text-xs font-bold text-gray-700">Fuel & Delivery <span className="text-[10px] text-gray-400 font-normal ml-1">Lump Sum</span></label>
                                      <input type="number" placeholder="0.00" value={laborDelivery} onChange={e => setLaborDelivery(e.target.value)} className="w-24 p-2 border border-gray-200 rounded-lg text-sm text-right outline-none focus:border-gold bg-gray-50" />
                                  </div>

                                  <div className="pt-2 mt-2 border-t border-gray-100 space-y-2">
                                      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Additional Custom Labor</p>
                                      <div className="flex gap-2">
                                          <input type="text" placeholder="e.g. Stair Labor" value={customLabor1Name} onChange={e => setCustomLabor1Name(e.target.value)} className="flex-1 p-2 border border-gray-200 rounded-lg text-xs outline-none focus:border-gold bg-white" />
                                          <input type="number" placeholder="$ 0.00" value={customLabor1Cost} onChange={e => setCustomLabor1Cost(e.target.value)} className="w-20 p-2 border border-gray-200 rounded-lg text-xs text-right outline-none focus:border-gold bg-gray-50" />
                                      </div>
                                      <div className="flex gap-2">
                                          <input type="text" placeholder="e.g. Moving Appliances" value={customLabor2Name} onChange={e => setCustomLabor2Name(e.target.value)} className="flex-1 p-2 border border-gray-200 rounded-lg text-xs outline-none focus:border-gold bg-white" />
                                          <input type="number" placeholder="$ 0.00" value={customLabor2Cost} onChange={e => setCustomLabor2Cost(e.target.value)} className="w-20 p-2 border border-gray-200 rounded-lg text-xs text-right outline-none focus:border-gold bg-gray-50" />
                                      </div>
                                  </div>
                              </div>
                          </div>

                      </div>

                      {/* STEP 4: FOOTER & SAVE */}
                      <div className="bg-gray-900 text-white p-6 sticky bottom-0 z-20 shadow-[0_-10px_20px_rgba(0,0,0,0.1)]">
                          <div className="flex justify-between items-end mb-4">
                              <div>
                                  <div className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">Your Base Cost</div>
                                  <div className="text-lg font-mono text-gray-200">${totalWholesaleProjectCost.toFixed(2)}</div>
                              </div>
                              <div className="text-right flex flex-col items-end">
                                  <div className="text-[10px] text-gold font-bold uppercase tracking-widest mb-1 flex flex-col items-end">
                                      <span>Markup: {builderMargin}%</span>
                                      <span className="text-[9px] text-gray-400 capitalize">Yields Margin: {builderMargin > 0 ? ((builderMargin / (100 + builderMargin)) * 100).toFixed(1) : '0.0'}%</span>
                                  </div>
                                  <div className="text-2xl font-black text-white font-mono">${turnkeyRetailPrice.toFixed(2)}</div>
                                  <div className="text-[9px] text-emerald-400 font-bold uppercase tracking-widest mt-1">Gross Profit: ${(turnkeyRetailPrice - totalWholesaleProjectCost).toFixed(2)}</div>
                              </div>
                          </div>
                          
                          <input type="range" min="0" max="100" step="1" value={builderMargin} onChange={e => setBuilderMargin(Number(e.target.value))} className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-gold mb-6" />

                          <div className="mb-6">
                              <label className="block text-[10px] font-bold uppercase text-gray-400 mb-2">Presentation Branding</label>
                              <select 
                                  value={proposalBrand} 
                                  onChange={e => setProposalBrand(e.target.value)} 
                                  className="w-full p-3 border border-gray-700 rounded-xl text-sm font-bold bg-gray-800 text-white focus:border-gold outline-none cursor-pointer"
                              >
                                  {!isStaff && <option value="custom">Your Custom Branding</option>}
                                  <option value="f55">Floors 55 Pro</option>
                                  {isStaff && <option value="abbey">Abbey Carpet & Floor</option>}
                                  {isStaff && <option value="private">Unbranded (Hide Manufacturer)</option>}
                              </select>
                          </div>

                          <div className="space-y-3">
                              <button onClick={handleSaveStandaloneQuote} disabled={isSavingToBoard || netSqftNum === 0 || !quoteClientName.trim()} className="w-full bg-gold text-black hover:bg-white font-black uppercase tracking-widest py-4 rounded-xl transition-colors disabled:opacity-50 cursor-pointer outline-none">
                                  {boardSaveMessage ? `✓ ${boardSaveMessage}` : (isSavingToBoard ? "Saving..." : "Save Turnkey Proposal")}
                              </button>
                              {(!quoteClientName.trim() || netSqftNum === 0) && (
                                  <div className="text-[10px] text-red-400 text-center uppercase tracking-widest font-bold">Client Name & SqFt Required</div>
                              )}
                          </div>
                      </div>

                  </div>
              </div>
          )}

          {/* LIGHTBOX */}
          {isLightboxOpen && (
              <div className="fixed inset-0 bg-black/90 z-[9999] flex items-center justify-center backdrop-blur-sm transition-opacity" onClick={(e) => { if (e.target === e.currentTarget) setIsLightboxOpen(false); }}>
                  <button className="absolute top-5 right-5 bg-black/60 text-white border-2 border-white rounded-full w-11 h-11 text-2xl flex items-center justify-center cursor-pointer hover:bg-gold hover:border-gold hover:text-black transition-colors z-[10000] outline-none" onClick={() => setIsLightboxOpen(false)}>✕</button>
                  <div 
                      className="w-[90vw] max-w-[1200px] h-[85vh] relative rounded-lg lg:overflow-hidden cursor-crosshair lg:touch-none" 
                      onMouseMove={handleZoomPan} 
                      onTouchMove={handleZoomPan} 
                      onMouseLeave={() => setZoomPos({x:50, y:50})} 
                      onTouchEnd={() => setZoomPos({x:50, y:50})}
                  >
                      <SafeImage 
                          src={getMediaPath(activeView) || FALLBACK_IMG} 
                          fallbacks={[FALLBACK_IMG]}
                          alt="Zoomed Product" 
                          sizes="90vw"
                          loading="eager"
                          className="object-contain transition-transform duration-150 ease-out lg:hover:scale-[2.2]"
                          style={{ transformOrigin: `${zoomPos.x}% ${zoomPos.y}%` }}
                      />
                  </div>
              </div>
          )}
        </div>
      </div>
    );
}

export default function ProductViewer({ initialProduct, hideBadges }) {
    return (
        <Suspense fallback={<div className="flex-1 flex items-center justify-center min-h-[50vh]"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gold border-t-transparent"></div></div>}>
            <ProductViewerContent initialProduct={initialProduct} hideBadges={hideBadges} />
        </Suspense>
    );
}