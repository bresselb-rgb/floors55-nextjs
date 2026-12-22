// src/components/CategoryViewer.js
"use client";

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { onAuthStateChanged, signInAnonymously, signInWithCustomToken } from "firebase/auth";
import { collection, onSnapshot, doc, getDoc, updateDoc, arrayUnion, arrayRemove } from "firebase/firestore";

let Link;
let usePathname = () => '';
let useRouter = () => ({ push: () => {}, replace: () => {} });
let useSearchParams = () => {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
    return { get: (key) => params.get(key) };
};
let auth, db, appId;

try {
    const nextLink = 'next/link';
    Link = require(nextLink).default || require(nextLink);
    const nextNav = 'next/navigation';
    const nav = require(nextNav);
    usePathname = nav.usePathname;
    useRouter = nav.useRouter;
    useSearchParams = nav.useSearchParams;
} catch (e) {
    Link = ({ href, children, className, style, onClick }) => <a href={href} className={className} style={style} onClick={onClick}>{children}</a>;
    usePathname = () => typeof window !== 'undefined' ? window.location.pathname : '';
    useRouter = () => ({ push: (url) => { if (typeof window !== 'undefined') window.location.href = url; }, replace: (url) => { if (typeof window !== 'undefined') window.location.href = url; } });
    useSearchParams = () => {
        const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
        return { get: (key) => params.get(key) };
    };
}

try {
    const fbPath = '../lib/firebase';
    const fb = require(fbPath);
    auth = fb.auth;
    db = fb.db;
    appId = fb.appId;
} catch (e) {
    console.warn("Firebase lib not found in current environment context.");
}

// Standardizes the labels on the left side of the colon
const normalizeSpecKey = (rawKey, category = '') => {
    const k = rawKey.toLowerCase().trim();
    if (k.includes('core') || k.includes('construction')) return 'Construction / Core';
    if (k.includes('pad') || k.includes('cushion') || k.includes('underlayment')) return 'Attached Pad';
    if (k.includes('style') || k.includes('pattern') || k.includes('visual')) return 'Style Type';
    
    // NEW TILE MAPPINGS
    if (category === 'Tile') {
        if (k.includes('dimension') || k === 'size' || k.includes('tile size')) return 'Tile Size';
        if (k.includes('composition') || k.includes('material') || k === 'type') return 'Material';
        if (k.includes('format')) return 'Tile Format';
        if (k.includes('finish')) return 'Finish'; // 'glaze' removed to prevent 5 and 7 from showing up
        if (k.includes('edge')) return 'Edge';
        if (k.includes('shade') || k.includes('variation')) return 'Shade Variation';
    }
    
    // Force Laminate wear layers to group under AC Rating
    if (category === 'Laminate' && (k.includes('wear') || k.includes('ac rating') || k.includes('ac class'))) return 'AC Rating';
    
    if (k.includes('wear layer') || k.includes('wearlayer') || k.includes('veneer')) return 'Wear Layer';
    if (k.includes('ac rating') || k.includes('ac class')) return 'AC Rating';
    if (k.includes('thickness') && !k.includes('wear')) return 'Thickness'; 
    if (k.includes('waterproof') || k.includes('water resistant') || k.includes('water resistance') || k.includes('moisture')) {
        return category === 'Laminate' ? 'Water Resistant' : 'Waterproof';
    }
    if (k.includes('weight')) return 'Face Weight';
    if (k.includes('fiber') || k.includes('yarn') || k.includes('material')) return 'Fiber Type';
    if (k.includes('species')) return 'Species';
    return rawKey.trim();
};

// Standardizes the values on the right side of the colon into specific buckets
const normalizeSpecValue = (key, rawValue, category = '') => {
    const val = rawValue.trim();
    const lowerVal = val.toLowerCase();

    if (key.toLowerCase() === "thickness") {
        // EXCLUSIVELY for Hardwood inch bucketing
        if (category === 'Hardwood') {
            let num = 0;
            
            if (val.includes("1/4")) num = 0.25;
            else if (val.includes("5/16")) num = 0.3125;
            else if (val.includes("3/8")) num = 0.375;
            else if (val.includes("7/16")) num = 0.4375;
            else if (val.includes("1/2")) num = 0.5;
            else if (val.includes("9/16")) num = 0.5625;
            else if (val.includes("5/8")) num = 0.625;
            else if (val.includes("3/4")) num = 0.75;
            else {
                const inchMatch = val.match(/([\d.]+)\s*(?:"|''|in|inch)/i);
                if (inchMatch) {
                    num = parseFloat(inchMatch[1]);
                } else {
                    const mmMatch = val.match(/([\d.]+)\s*mm/i);
                    if (mmMatch) {
                        num = parseFloat(mmMatch[1]) / 25.4;
                    } else {
                        const match = val.match(/([\d.]+)/);
                        if (match) {
                            num = parseFloat(match[1]);
                            if (num > 2) num = num / 25.4;
                        }
                    }
                }
            }

            // Strict Hardwood Buckets
            if (num > 0) {
                if (num < 0.40625) return "3/8\"";
                if (num >= 0.40625 && num < 0.46875) return "7/16\"";
                if (num >= 0.46875 && num < 0.53125) return "1/2\"";
                if (num >= 0.53125 && num < 0.59375) return "9/16\"";
                if (num >= 0.59375 && num < 0.6875) return "5/8\"";
                return "3/4\"+";
            }
            return val;
        }

        // EXCLUSIVELY for Laminate mm bucketing
        if (category === 'Laminate') {
            const match = val.match(/[\d.]+/);
            if (match) {
                const num = parseFloat(match[0]);
                if (num < 8) return "< 8mm";
                if (num >= 8 && num < 10) return "8mm";
                if (num >= 10 && num < 12) return "10mm";
                if (num >= 12) return "12mm+";
            }
            return val;
        }
        
        // LVP, Tile fallback (Standard mm bucketing)
        const match = val.match(/[\d.]+/);
        if (match) {
            const num = parseFloat(match[0]);
            if (num < 5) return "< 5mm";
            if (num >= 5 && num <= 7) return "5mm - 7mm";
            if (num > 7 && num <= 10) return "7mm - 10mm";
            if (num > 10) return "10mm+";
        }
    }

    if (key.toLowerCase() === "construction / core") {
        // Hardwood strict bucketing (Must be checked before SPC to prevent 'solid' hijack)
        if (category === 'Hardwood') {
            if (lowerVal.includes("solid")) return "Solid";
            return "Engineered"; 
        }

        // Explicitly catch COREtec's patent phrasing and WPC
        if (lowerVal.includes("wpc") || lowerVal.includes("wood foamed") || lowerVal.includes("wood plastic")) return "WPC";
        if (lowerVal.includes("spc") || lowerVal.includes("rigid") || lowerVal.includes("solid") || lowerVal.includes("stone")) return "SPC";
        if (category === 'Luxury Vinyl (LVP)') return "SPC"; // Strict fallback
        return val;
    }

    if (key.toLowerCase() === "attached pad" || key.toLowerCase() === "pad") {
        if (lowerVal.includes("cork")) return "Attached Cork";
        if (lowerVal.includes("no") || lowerVal === "none" || lowerVal === "n/a" || lowerVal === "false") return "None";
        return "Attached Pad"; // Forces anything else into 'Attached Pad'
    }

    if (key.toLowerCase() === "style type" || key.toLowerCase() === "visual") {
        
        // 1. EXCLUSIVELY for Carpet style bucketing
        if (category === 'Carpet') {
            // Must check 'cut and loop' first so it doesn't get prematurely grabbed by just 'cut' or 'loop'
            if (lowerVal.includes("cut and loop") || lowerVal.includes("cut & loop") || lowerVal.includes("pattern")) return "Cut and Loop";
            if (lowerVal.includes("loop") || lowerVal.includes("berber/Loop")) return "Loop";
            if (lowerVal.includes("cut") || lowerVal.includes("texture") || lowerVal.includes("plush") || lowerVal.includes("frieze") || lowerVal.includes("tonal") || lowerVal.includes("twist")) return "Cut Pile";
            
            // Return "None" to instantly vaporize random dimensions and style numbers!
            return "None"; 
        }

        // 2. Hard Surface visual bucketing (LVP, Laminate, Hardwood, Tile)
        if (lowerVal.includes("tile") || lowerVal.includes("stone") || lowerVal.includes("slate") || lowerVal.includes("concrete") || lowerVal.includes("marble")) return "Tile Visual";
        return "Wood Visual"; 
    }
    
    if (key.toLowerCase() === "wear layer" || key.toLowerCase() === "ac rating") {
         // EXCLUSIVELY for Hardwood mm bucketing
         if (category === 'Hardwood') {
             const match = val.match(/([\d.]+)/);
             if (match) {
                 const num = parseFloat(match[1]);
                 if (num < 2) return "1mm - 2mm";
                 if (num >= 2 && num < 3) return "2mm - 3mm";
                 return "3mm+";
             }
         }
         
         // EXCLUSIVELY for Laminate AC Ratings
         if (category === 'Laminate') {
             if (lowerVal.includes("ac3") || lowerVal.includes("ac 3") || lowerVal.includes("ac-3")) return "AC3";
             if (lowerVal.includes("ac4") || lowerVal.includes("ac 4") || lowerVal.includes("ac-4")) return "AC4";
             if (lowerVal.includes("ac5") || lowerVal.includes("ac 5") || lowerVal.includes("ac-5")) return "AC5";
             // Fallback if they just type the number
             if (val.includes("3")) return "AC3";
             if (val.includes("4")) return "AC4";
             if (val.includes("5")) return "AC5";
             return "None"; // Hide if it doesn't match an AC rating
         }
         
         // LVP fallback (Defaults back to standard mil processing)
         if (key.toLowerCase() === "wear layer") {
             const match = val.match(/(\d+)/);
             if (match) return `${match[1]} mil`;
         }
         return val;
    }
    
    if (key.toLowerCase() === "waterproof" || key.toLowerCase() === "water resistant") {
        if (lowerVal.includes("no") || lowerVal === "false") return "None";
        if (category === 'Laminate') return "Water Resistant";
        return "100% Waterproof";
    }

    if (key.toLowerCase() === "fiber type") {
        if (lowerVal.includes("nylon")) return "Nylon";
        if (lowerVal.includes("triexta") || lowerVal.includes("smartstrand") || lowerVal.includes("sorona")) return "Triexta";
        if (lowerVal.includes("wool")) return "Wool";
        if (lowerVal.includes("poly") || lowerVal.includes("pet")) return "Polyester";
        return val;
    }

    if (key.toLowerCase() === "face weight") {
        const match = val.match(/[\d.]+/);
        if (match) {
            const num = parseFloat(match[0]);
            if (num < 15) return "< 15 oz";
            if (num >= 15 && num < 20) return "15 - 20 oz";
            if (num >= 20 && num < 25) return "20 - 25 oz";
            if (num >= 25 && num < 35) return "25 - 35 oz";
            if (num >= 35 && num < 45) return "35 - 45 oz";
            if (num >= 45 && num < 55) return "45 - 55 oz";
            if (num >= 55 && num < 65) return "55 - 65 oz";
            if (num >= 65) return "65+ oz";
        }
    }

    if (key.toLowerCase() === "species") {
        if (lowerVal.includes("oak")) return "Oak";
        if (lowerVal.includes("hickory") || lowerVal.includes("pecan")) return "Hickory";
        if (lowerVal.includes("maple")) return "Maple";
        if (lowerVal.includes("pine")) return "Pine";
        if (lowerVal.includes("walnut")) return "Walnut";
        if (lowerVal.includes("chestnut")) return "Chestnut";
        if (lowerVal.includes("elm")) return "Elm";
        if (lowerVal.includes("acacia")) return "Acacia";
        if (lowerVal.includes("birch")) return "Birch";
        return val;
    }

    if (key.toLowerCase() === "tile size") {
        // Upgraded regex to catch quotation marks like 12"x24"
        const match = lowerVal.match(/([\d.]+)\s*(?:"|in|inch|''|”)?\s*[xX*]\s*([\d.]+)/);
        if (match) return `${match[1]}" x ${match[2]}"`;
        return val;
    }

    if (key.toLowerCase() === "material") {
        // Strictly limits outputs to your requested list
        if (lowerVal.includes('porcelain')) return "Porcelain";
        if (lowerVal.includes('ceramic')) return "Ceramic";
        if (lowerVal.includes('glass')) return "Glass";
        if (lowerVal.includes('deco')) return "Deco";
        return "None"; // Vaporizes any other materials from showing up
    }

    if (key.toLowerCase() === "tile format") {
        if (lowerVal.includes('mosaic') || lowerVal.includes('mesh')) return "Mosaic";
        if (lowerVal.includes('bullnose') || lowerVal.includes('trim') || lowerVal.includes('base') || lowerVal.includes('cove')) return "Trim & Bullnose";
        if (lowerVal.includes('deco')) return "Deco";
        return "Field Tile";
    }

    if (key.toLowerCase() === "finish") {
        if (lowerVal.includes('gloss') || lowerVal.includes('polished') || lowerVal.includes('brilho')) return "Glossy";
        if (lowerVal.includes('matte') || lowerVal.includes('honed')) return "Matte";
        if (lowerVal.includes('texture') || lowerVal.includes('slip')) return "Textured";
        return "None"; // Eliminates 5, 7, and random text
    }

    if (key.toLowerCase() === "edge") {
        if (lowerVal.includes('rectified')) return "Rectified";
        if (lowerVal.includes('pressed')) return "Pressed";
        return val;
    }

    if (key.toLowerCase() === "shade variation") {
        // Find any number 1-4, with or without a V, and force it to be strictly V1, V2, etc.
        const match = lowerVal.match(/v?([1-4])/i);
        if (match) return `V${match[1]}`;
        
        // Fallback catchers if the DB only contains words
        if (lowerVal.includes('uniform')) return "V1";
        if (lowerVal.includes('slight')) return "V2";
        if (lowerVal.includes('moderate')) return "V3";
        if (lowerVal.includes('substantial') || lowerVal.includes('random')) return "V4";
        return val;
    }

    return val;
};

const THICKNESS_ORDER = { 
    "< 5mm": 1, "5mm - 7mm": 2, "7mm - 10mm": 3, "10mm+": 4,
    "< 8mm": 4.1, "8mm": 4.2, "10mm": 4.3, "12mm+": 4.4,
    "3/8\"": 5, "7/16\"": 6, "1/2\"": 7, "9/16\"": 8, "5/8\"": 9, "3/4\"+": 10
};
const FACE_WEIGHT_ORDER = { 
    "< 15 oz": 1, 
    "15 - 20 oz": 2, 
    "20 - 25 oz": 3, 
    "25 - 35 oz": 4, 
    "35 - 45 oz": 5, 
    "45 - 55 oz": 6, 
    "55 - 65 oz": 7, 
    "65+ oz": 8 
};

// Custom hook to debounce high-frequency state changes
function useDebounce(value, delay) {
    const [debouncedValue, setDebouncedValue] = useState(value);
    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedValue(value);
        }, delay);
        return () => {
            clearTimeout(handler);
        };
    }, [value, delay]);
    return debouncedValue;
}

function CategoryViewerContent({ initialCategory }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [user, setUser] = useState(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  
  // NEW: State for active curation session
  const [activeBoardId, setActiveBoardId] = useState(null);
  const [activeBoardName, setActiveBoardName] = useState('');
  
  const [isProcessingLink, setIsProcessingLink] = useState(() => {
      if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          return params.has('pro') || params.has('cb') || params.has('cm') || params.has('pl');
      }
      return false;
  });

  const [clientMargin, setClientMargin] = useState(null);
  const [isMagicLink, setIsMagicLink] = useState(false);
  const [isPrivateLabel, setIsPrivateLabel] = useState(false);

  const [liveProductsRaw, setLiveProductsRaw] = useState([]);
  const [activeCategory, setActiveCategory] = useState(initialCategory);
  const [isDataLoaded, setIsDataLoaded] = useState(false);

  // --- NEW: Restore Saved Filters from Session Storage ---
  const getSavedFilters = (cat) => {
      if (typeof window !== 'undefined') {
          try { return JSON.parse(sessionStorage.getItem(`cv_filters_${cat}`)) || {}; } catch (e) {}
      }
      return {};
  };
  const savedFilters = getSavedFilters(initialCategory);

  const [userFavorites, setUserFavorites] = useState([]); // Array of product IDs
  const [proFavorites, setProFavorites] = useState([]); 
  const [showProPicks, setShowProPicks] = useState(savedFilters.showProPicks || false);

  // Raw input states (for the UI)
  const [searchQueryInput, setSearchQueryInput] = useState(() => {
      if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          return params.get('search') || savedFilters.searchQueryInput || '';
      }
      return '';
  });
  const [maxPriceInput, setMaxPriceInput] = useState(savedFilters.maxPriceInput || 10000); 

  // Debounced states (for the heavy filter logic)
  const searchQuery = useDebounce(searchQueryInput, 300);
  const maxPrice = useDebounce(maxPriceInput, 300);

  const [selectedPrograms, setSelectedPrograms] = useState(savedFilters.selectedPrograms || []);
  const [selectedBrands, setSelectedBrands] = useState(savedFilters.selectedBrands || []);
  const [selectedSpecs, setSelectedSpecs] = useState(savedFilters.selectedSpecs || {});
  const [showOnlyFavorites, setShowOnlyFavorites] = useState(savedFilters.showOnlyFavorites || false);
  
  const [sortMode, setSortMode] = useState(savedFilters.sortMode || 'price-asc');
  const [isListView, setIsListView] = useState(savedFilters.isListView || false);
  const [glueDownOnly, setGlueDownOnly] = useState(savedFilters.glueDownOnly || false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  // --- NEW: Automatically save active filters as they change ---
  useEffect(() => {
      if (typeof window !== 'undefined') {
          sessionStorage.setItem(`cv_filters_${activeCategory}`, JSON.stringify({
              searchQueryInput, maxPriceInput, selectedPrograms, selectedBrands, 
              selectedSpecs, showOnlyFavorites, showProPicks, sortMode, isListView, glueDownOnly
          }));
      }
  }, [activeCategory, searchQueryInput, maxPriceInput, selectedPrograms, selectedBrands, selectedSpecs, showOnlyFavorites, showProPicks, sortMode, isListView, glueDownOnly]);
  const [activePreviews, setActivePreviews] = useState({});
  const [toastMessage, setToastMessage] = useState('');

  const showToast = (msg) => {
      setToastMessage(msg);
      setTimeout(() => setToastMessage(''), 3000);
  };

  // 1. Helper function to save the exact scroll pixel before leaving the page
  const saveScrollPosition = () => {
      sessionStorage.setItem('categoryScrollPosition', window.scrollY);
  };

  // 2. Automatically restore the scroll position once Firebase finishes loading the grid
  useEffect(() => {
      if (isDataLoaded) {
          const savedScroll = sessionStorage.getItem('categoryScrollPosition');
          if (savedScroll) {
              // A tiny 100ms delay ensures the DOM has fully painted the images before scrolling
              setTimeout(() => {
                  window.scrollTo(0, parseInt(savedScroll, 10));
                  sessionStorage.removeItem('categoryScrollPosition');
              }, 100);
          }
      }
  }, [isDataLoaded]);

  const handleShare = async (e, p) => {
      e.preventDefault();
      const displaySku = activePreviews[p.id] || (p.colors?.[0]?.sku || '01');
      
      let targetPath = `/product/${p.id}?color=${displaySku}`;
      
      if (isPrivateLabel) targetPath += `&pl=1`;
      
      if (clientMargin !== null) {
          const encodedMargin = btoa(clientMargin.toString());
          targetPath += `&cm=${encodedMargin}`;
          
          if (user && !user.isAnonymous) {
              targetPath += `&pro=${user.uid}`;
              const storedBrand = sessionStorage.getItem('client_brand');
              if (storedBrand && storedBrand.includes('Abbey')) {
                  targetPath += `&cb=${btoa('Abbey Carpet & Floor')}`;
              }
          } else {
              const storedBrand = sessionStorage.getItem('client_brand');
              if (storedBrand) targetPath += `&cb=${btoa(storedBrand)}`;
          }
      }

      const shortCode = Math.random().toString(36).substring(2, 8);
      let finalUrl = `${window.location.origin}/s/${shortCode}`;
      
      try {
          // Changed to use getDoc and setDoc from firestore properly
          const { doc, setDoc } = require("firebase/firestore");
          await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'short_links', shortCode), {
              target: targetPath,
              createdAt: new Date().toISOString()
          });
      } catch(err) {
          console.warn("Short link generation failed, using long URL.", err);
          finalUrl = `${window.location.origin}${targetPath}`;
      }

      const displayTitle = isPrivateLabel && p.privateName ? p.privateName : p.displayTitle;
      const title = displayTitle;
      const plainText = `${title}\n${finalUrl}`;
      
      const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
      const isDesktop = !isMobile;

      if (navigator.share && isMobile) {
          navigator.share({ title: title, text: title, url: finalUrl }).catch(console.error);
      } else {
          const copyRichLink = async () => {
              try {
                  await navigator.clipboard.writeText(plainText);
              } catch (e) {
                  const textArea = document.createElement("textarea");
                  textArea.value = plainText;
                  document.body.appendChild(textArea);
                  textArea.select();
                  document.execCommand('copy');
                  document.body.removeChild(textArea);
              }
              showToast("Product link copied!");
          };
          copyRichLink();
      }
  };

  const handleToggleFavorite = async (e, productId) => {
      e.preventDefault();
      if (!user || user.isAnonymous) {
          window.dispatchEvent(new Event('open-login-modal'));
          return;
      }

      const isFav = userFavorites.includes(productId);
      const newFavs = isFav ? userFavorites.filter(id => id !== productId) : [...userFavorites, productId];
      
      // Optimistic UI update
      setUserFavorites(newFavs);

      try {
          const userRef = doc(db, 'artifacts', appId, 'public', 'data', 'users', user.uid);
          if (isFav) {
              await updateDoc(userRef, { favorites: arrayRemove(productId) });
              showToast("Removed from favorites");
          } else {
              await updateDoc(userRef, { favorites: arrayUnion(productId) });
              showToast("Added to favorites");
          }
      } catch (err) {
          console.error("Failed to update favorites:", err);
          // Revert on failure
          setUserFavorites(userFavorites);
          showToast("Error updating favorites.");
      }
  };

 useEffect(() => {
      if (typeof window !== 'undefined') {
          const cmParam = searchParams.get('cm');
          const proParam = searchParams.get('pro');
          const cbParam = searchParams.get('cb'); 
          const plParam = searchParams.get('pl');

          const hasMagicParams = proParam || cmParam || cbParam || plParam;

          // THE ULTIMATE FIX: Wait for a valid Firebase User before processing custom links.
          // In a fresh Incognito window, triggering a reload before anonymous auth completes 
          // aborts the network request, kills the link parameters, and breaks the page.
          if (hasMagicParams && !user) return;

          const prog = searchParams.get('program');
          if (prog === 'propmgt' || prog === 'contractor') {
              setSelectedPrograms([prog]);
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
              
              if (cmParam) {
                  const decoded = parseInt(atob(cmParam), 10);
                  if (!isNaN(decoded)) sessionStorage.setItem('client_margin', decoded);
              }
              
              sessionStorage.setItem('magic_link_client', 'true');
              window.history.replaceState(null, '', window.location.pathname);
              window.location.reload();
          } else if (proParam) {
                const fetchProBranding = async () => {
                    try {
                        const proDoc = await getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', proParam));
                        if (proDoc.exists()) {
                            const pData = proDoc.data();
                            if (pData.favorites && Array.isArray(pData.favorites)) {
                                sessionStorage.setItem('pro_favorites', JSON.stringify(pData.favorites));
                            }
                            
                            sessionStorage.setItem('client_brand', pData.business || 'Premium Floors');
                            if (pData.logoUrl) sessionStorage.setItem('client_logo', pData.logoUrl);
                            else sessionStorage.removeItem('client_logo');
                            
                            sessionStorage.setItem('client_bg', pData.brandBgColor || '#ffffff');
                            sessionStorage.setItem('client_text', pData.brandTextColor || '#000000');
                            
                            if (cmParam) {
                                const decoded = parseInt(atob(cmParam), 10);
                                if (!isNaN(decoded)) sessionStorage.setItem('client_margin', decoded);
                            } else if (pData.clientMargin !== undefined) {
                                sessionStorage.setItem('client_margin', pData.clientMargin);
                            }
                            
                            sessionStorage.setItem('magic_link_client', 'true');
                            sessionStorage.setItem('verified_pro_referral', JSON.stringify({
                                type: 'pro_link',
                                refId: proParam,
                                proId: proParam,
                                brand: pData.business || 'Premium Floors',
                                verifiedAt: Date.now()
                            }));
                        }
                    } catch(err) {
                        console.error("Error fetching pro branding:", err);
                    } finally {
                        window.history.replaceState(null, '', window.location.pathname);
                        window.location.reload();
                    }
                };
                fetchProBranding();
          } else {
              let shouldReplace = false;
              if (plParam === '1') shouldReplace = true;
              
              if (cmParam) {
                  try {
                      const decoded = parseInt(atob(cmParam), 10);
                      if (!isNaN(decoded)) {
                          sessionStorage.setItem('client_margin', decoded);
                          sessionStorage.setItem('magic_link_client', 'true');
                          shouldReplace = true;
                      }
                  } catch(e) {}
              }
              if (cbParam && !isAbbey) {
                  try {
                      const decodedBrand = atob(cbParam);
                      sessionStorage.setItem('client_brand', decodedBrand);
                      shouldReplace = true;
                  } catch(e) {}
              }
              
              if (shouldReplace) {
                  window.history.replaceState(null, '', window.location.pathname);
                  window.location.reload();
              }
          }

          const storedMargin = sessionStorage.getItem('client_margin');
          if (storedMargin !== null) setClientMargin(parseInt(storedMargin, 10));
          const storedProFavs = sessionStorage.getItem('pro_favorites');
          if (storedProFavs) {
              try {
                  setProFavorites(JSON.parse(storedProFavs));
              } catch(e) {}
          }

          if (sessionStorage.getItem('magic_link_client') === 'true') setIsMagicLink(true);
      }
  }, [searchParams, user]); // CRITICAL FIX: Updated dependency array to listen for the user!
  
  // NEW: Check for an active curation session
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
    const initAuth = async () => {
      try {
        if (!auth.currentUser) {
            if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
                await signInWithCustomToken(auth, __initial_auth_token).catch(() => signInAnonymously(auth).catch(() => {}));
            } else {
                await signInAnonymously(auth).catch(() => {});
            }
        }
      } catch (err) {
        console.warn("Auth init error:", err);
      }
    };
    initAuth();
    
    const unsub = onAuthStateChanged(auth, (currentUser) => {
        if (isMounted) {
            setUser(currentUser);
            setIsAuthReady(true);
        }
    });
    return () => {
        isMounted = false;
        unsub();
    };
  }, []);

  // Listen for user favorites
  useEffect(() => {
      if (!user || user.isAnonymous || !db) {
          setUserFavorites([]);
          return;
      }
      
      const unsub = onSnapshot(doc(db, 'artifacts', appId, 'public', 'data', 'users', user.uid), (docSnap) => {
          if (docSnap.exists()) {
              const data = docSnap.data();
              setUserFavorites(data.favorites || []);
          }
      }, (error) => {
          console.error("Error fetching favorites:", error);
      });

      return () => unsub();
  }, [user]);

  useEffect(() => {
    if (!isAuthReady) return;
    
    let isMounted = true;
    const failsafeTimeout = setTimeout(() => {
        if (isMounted && !isDataLoaded) setIsDataLoaded(true);
    }, 4000);

    const unsubDb = onSnapshot(collection(db, 'artifacts', appId, 'public', 'data', 'pricing'), (snap) => {
      if (!isMounted) return;
      const arr = [];
      snap.forEach(d => {
              try {
                const data = d.data();
                if (data.isVisible !== false) {
          data.displayTitle = (data.usePrivateName && data.privateName) ? data.privateName : (data.name || 'Unnamed Product');
          
          let cat = (data.category || '').trim();
          if (cat.toUpperCase() === 'LVP' || cat.toLowerCase() === 'luxury vinyl' || cat.toLowerCase() === 'luxury vinyl plank') {
              data.category = 'Luxury Vinyl (LVP)';
          } else {
              data.category = cat || 'Uncategorized';
          }

          const fullDesc = (data.desc || '').toLowerCase();
                
                // BULLETPROOF SAFEGUARD: Handle formatting hallucinations where specs is an object instead of an array
                let existingSpecs = [];
                if (Array.isArray(data.specs)) {
                    existingSpecs = data.specs.filter(s => typeof s === 'string');
                } else if (typeof data.specs === 'object' && data.specs !== null) {
                    existingSpecs = Object.entries(data.specs).map(([k, v]) => `${k}: ${v}`);
                }
                
                const hasSpec = (targetKey) => {
                    return existingSpecs.some(s => {
                        if (typeof s !== 'string') return false;
                        const parts = s.split(':');
                        return parts.length > 1 && normalizeSpecKey(parts[0], data.category) === targetKey;
                    });
                };
          
          if (data.category === 'Luxury Vinyl (LVP)') {
              // 1. Purge unwanted DB tags (Nuke Waterproof AND old Species data to force a clean rebuild)
              existingSpecs = existingSpecs.filter(s => {
                  const k = s.toLowerCase();
                  return !k.includes('waterproof') && !k.includes('species');
              });

              // 2. Attached Pad
              if (!hasSpec('Attached Pad')) {
                  if (fullDesc.includes('cork')) existingSpecs.push('Attached Pad: Attached Cork');
                  else existingSpecs.push('Attached Pad: Attached Pad');
              }
              
              // 3. Construction / Core (with COREtec WPC safety net)
              if (!hasSpec('Construction / Core')) {
                  if (fullDesc.includes('wpc') || fullDesc.includes('wood foamed') || fullDesc.includes('wood plastic') || data.displayTitle.toLowerCase().includes('coretec originals')) {
                      existingSpecs.push('Construction / Core: WPC');
                  } else {
                      existingSpecs.push('Construction / Core: SPC'); // Default LVP to SPC
                  }
              }

              // 4. Species Extraction (Forced Rebuild from Names, Desc, and Colors)
              const searchNet = `${data.displayTitle} ${fullDesc} ${(data.colors || []).map(c => c.name || '').join(' ')}`.toLowerCase();
              
              if (searchNet.includes('oak')) existingSpecs.push('Species: Oak');
              else if (searchNet.includes('hickory') || searchNet.includes('pecan')) existingSpecs.push('Species: Hickory');
              else if (searchNet.includes('maple')) existingSpecs.push('Species: Maple');
              else if (searchNet.includes('pine')) existingSpecs.push('Species: Pine');
              else if (searchNet.includes('walnut')) existingSpecs.push('Species: Walnut');
              else if (searchNet.includes('chestnut')) existingSpecs.push('Species: Chestnut');
              else if (searchNet.includes('elm')) existingSpecs.push('Species: Elm');
              else if (searchNet.includes('acacia')) existingSpecs.push('Species: Acacia');
              else if (searchNet.includes('birch')) existingSpecs.push('Species: Birch');

              // 5. Visual / Style Type
              if (!hasSpec('Style Type')) {
                  let widthValue = 0;
                  
                  // 1. Try to find an explicit "Width" or "Wide" spec
                  const widthSpec = existingSpecs.find(s => s.toLowerCase().includes('width') || s.toLowerCase().includes('wide'));
                  if (widthSpec) {
                      const match = widthSpec.match(/([\d.]+)/);
                      if (match) widthValue = parseFloat(match[1]);
                  }
                  
                  // 2. If no width found, aggressively parse Dimensions anywhere in the specs or description
                  // This easily jumps over quotes and words: matches 12x24, 12" x 24", 12" Wide x 24", etc.
                  if (widthValue === 0) {
                      const searchTarget = existingSpecs.join(' ') + ' ' + fullDesc;
                      const dimMatch = searchTarget.match(/([\d.]+)\s*(?:"|''|in|inch|inches)?\s*(?:wide|w)?\s*(?:x|\*|by)\s*[\d.]+/);
                      if (dimMatch) widthValue = parseFloat(dimMatch[1]);
                  }

                  // Safeguard: If the number is huge (e.g., 300mm), mathematically convert it back to inches
                  if (widthValue > 50) {
                      widthValue = widthValue / 25.4; 
                  }

                  // Only LVP products strictly wider than 11.5" become Tile Visuals
                  if (widthValue > 11.5) {
                       existingSpecs.push('Style Type: Tile Visual');
                  } else {
                       existingSpecs.push('Style Type: Wood Visual');
                  }
              }

          } else if (data.category === 'Hardwood') {
              if (!hasSpec('Construction / Core')) {
                  if (fullDesc.includes('solid') || data.displayTitle.toLowerCase().includes('solid')) {
                      existingSpecs.push('Construction / Core: Solid');
                  } else {
                      existingSpecs.push('Construction / Core: Engineered');
                  }
              }
          } else if (data.category === 'Carpet') {
              if (!hasSpec('Fiber Type')) {
                  if (fullDesc.includes('nylon')) existingSpecs.push('Fiber Type: Nylon');
                  else if (fullDesc.includes('triexta') || fullDesc.includes('smartstrand') || fullDesc.includes('sorona')) existingSpecs.push('Fiber Type: Triexta');
                  else if (fullDesc.includes('wool')) existingSpecs.push('Fiber Type: Wool');
                  else if (fullDesc.includes('polyester') || fullDesc.includes(' pet ')) existingSpecs.push('Fiber Type: Polyester');
              }
          } else if (data.category === 'Laminate') {
              // 1. Aggressively scan description and ALL specs for hidden pad references
              if (!hasSpec('Attached Pad')) {
                  const searchNet = `${fullDesc} ${existingSpecs.join(' ')}`.toLowerCase();
                  if (searchNet.includes('cork')) {
                      existingSpecs.push('Attached Pad: Attached Cork');
                  } else if (searchNet.includes('pad') || searchNet.includes('underlayment') || searchNet.includes('cushion')) {
                      existingSpecs.push('Attached Pad: Attached Pad');
                  }
              }
              
              // 2. Aggressively scan description for any moisture/water claims if no spec exists
              if (!hasSpec('Water Resistant')) {
                  if (fullDesc.includes('waterproof') || fullDesc.includes('water resistant') || fullDesc.includes('moisture resistant') || fullDesc.includes('water proof') || fullDesc.includes('topically water')) {
                      existingSpecs.push('Water Resistant: Water Resistant');
                  }
              }
          } else if (data.category === 'Tile') {
              const searchNet = `${data.displayTitle} ${fullDesc} ${(data.colors || []).map(c => c.name || '').join(' ')} ${existingSpecs.join(' ')}`.toLowerCase();

              // 1. Material (Independent 'if' statements so a tile can be BOTH Ceramic and Deco)
              if (searchNet.includes('porcelain')) existingSpecs.push('Material: Porcelain');
              if (searchNet.includes('ceramic')) existingSpecs.push('Material: Ceramic');
              if (searchNet.includes('glass')) existingSpecs.push('Material: Glass');
              if (searchNet.includes('deco')) existingSpecs.push('Material: Deco');

              // 2. Tile Format (Removed hasSpec blocker so the text scanner overrides bad DB tags)
              if (searchNet.includes('bullnose') || searchNet.includes('trim') || data.isAccessory) {
                  existingSpecs.push('Tile Format: Trim & Bullnose');
              } else if (searchNet.includes('deco') || searchNet.includes('decorative')) {
                  existingSpecs.push('Tile Format: Deco');
              } else if (searchNet.includes('mosaic') || searchNet.includes('mesh') || data.displayTitle.toLowerCase().includes('m12')) {
                  existingSpecs.push('Tile Format: Mosaic');
              } else if (!hasSpec('Tile Format')) {
                  existingSpecs.push('Tile Format: Field Tile');
              }

              // 3. Finish
              if (!hasSpec('Finish')) {
                  if (searchNet.includes('gloss') || searchNet.includes('polished')) existingSpecs.push('Finish: Glossy');
                  else if (searchNet.includes('matte') || searchNet.includes('honed')) existingSpecs.push('Finish: Matte');
              }

              // 4. Tile Size (Dimensions) with quote support
              if (!hasSpec('Tile Size')) {
                  const dimMatch = data.displayTitle.match(/([\d.]+)\s*(?:"|in|inch|''|”)?\s*[xX*]\s*([\d.]+)/);
                  if (dimMatch) {
                      existingSpecs.push(`Tile Size: ${dimMatch[1]}" x ${dimMatch[2]}"`);
                  }
              }
          } else {
              if (fullDesc.includes('cork') && !hasSpec('Attached Pad')) {
                  existingSpecs.push('Attached Pad: Attached Cork');
              }
              if (!hasSpec('Construction / Core')) {
                  if (fullDesc.includes('wpc')) existingSpecs.push('Construction / Core: WPC');
                  else if (fullDesc.includes('spc') || fullDesc.includes('rigid') || fullDesc.includes('solid')) existingSpecs.push('Construction / Core: SPC');
              }
          }

          data.specs = existingSpecs;
                    arr.push({ id: d.id, ...data });
                  }
              } catch (err) {
                  console.error("Failed to parse product:", d.id, err);
              }
            });
            setLiveProductsRaw(arr);
      setIsDataLoaded(true);
      clearTimeout(failsafeTimeout);
    }, (error) => {
      if (isMounted) setIsDataLoaded(true);
      clearTimeout(failsafeTimeout);
    });
    
    return () => {
        isMounted = false;
        unsubDb();
        clearTimeout(failsafeTimeout);
    };
  }, [isAuthReady, user]); 

  const isWholesale = user && !user.isAnonymous;
  const isClientMode = clientMargin !== null;

  // Memoize the price bounds so we only recalculate them when the raw data or category changes
  const priceBounds = useMemo(() => {
    let min = 0; let max = 15;
    
    const categoryProducts = liveProductsRaw.filter(p => {
        if (activeCategory === "All Products") return p.category !== 'Carpet Cushion';
        if (activeCategory === "Hot Buys") return p.isSale === true;
        if (activeCategory === "Property Management") return p.isPropMgt === true;
        if (activeCategory === "Pro Select") return p.isContractor === true;
        return p.category === activeCategory;
    });

    const prices = categoryProducts.map(p => {
        if (isClientMode) return p.price * (1 + clientMargin / 100);
        return isWholesale ? p.price : (p.retailPrice ? parseFloat(p.retailPrice) : p.price * 2.2);
    }).filter(v => !isNaN(v));
    
    if (prices.length > 0) {
        min = Math.floor(Math.min(...prices));
        max = Math.ceil(Math.max(...prices));
    }
    return { min, max };
  }, [liveProductsRaw, activeCategory, isWholesale, isClientMode, clientMargin]);

  // Synchronize the input and debounced states when category changes
  useEffect(() => {
     if (liveProductsRaw.length > 0) {
         let savedMax = null;
         if (typeof window !== 'undefined') {
             try { 
                 const saved = JSON.parse(sessionStorage.getItem(`cv_filters_${activeCategory}`)) || {}; 
                 savedMax = saved.maxPriceInput;
             } catch(e) {}
         }
         
         // Only snap to the absolute top if they didn't have a customized limit saved
         if (savedMax && savedMax < priceBounds.max) {
             setMaxPriceInput(savedMax);
         } else {
             setMaxPriceInput(priceBounds.max);
         }
     }
  }, [priceBounds.max, activeCategory]);

  const dynamicBrands = useMemo(() => {
      const brands = new Set();
      const relevantProducts = liveProductsRaw.filter(p => 
          (activeCategory === "All Products" && p.category !== 'Carpet Cushion') || 
          (activeCategory === "Hot Buys" && p.isSale) || 
          (activeCategory === "Property Management" && p.isPropMgt) || 
          (activeCategory === "Pro Select" && p.isContractor) || 
          p.category === activeCategory
      );
      
      relevantProducts.forEach(p => {
          const targetBrand = isPrivateLabel && p.privateManufacturer ? p.privateManufacturer : p.manufacturer;
          if (targetBrand) {
              brands.add(targetBrand.trim());
          }
      });

      return [...brands].sort();
  }, [liveProductsRaw, activeCategory, isPrivateLabel]);

  const dynamicSpecs = useMemo(() => {
      let TARGET_SPECS = [
          "Waterproof",
          "Construction / Core",
          "Thickness",
          "Wear Layer",
          "AC Rating",
          "Attached Pad",
          "Style Type",
          "Fiber Type",
          "Face Weight",
          "Tile Size",
          "Tile Format",
          "Material",
          "Finish",
          "Edge",
          "Shade Variation"
      ];

      if (activeCategory === 'Carpet' || activeCategory === 'Carpet Cushion') {
          TARGET_SPECS = TARGET_SPECS.filter(s => 
              s !== "Construction / Core" && 
              s !== "Thickness" && 
              s !== "Waterproof" && 
              s !== "Wear Layer" &&
              s !== "AC Rating" &&
              s !== "Tile Size" &&
              s !== "Tile Format" &&
              s !== "Material" &&
              s !== "Finish" &&
              s !== "Edge" &&
              s !== "Shade Variation"
          );
      } else if (['Luxury Vinyl (LVP)', 'Hardwood', 'Laminate', 'Tile'].includes(activeCategory)) {
              // Strictly eliminate carpet specs from hard surface categories
              TARGET_SPECS = TARGET_SPECS.filter(s => 
                  s !== "Face Weight" && 
                  s !== "Fiber Type"
              );
              
              if (activeCategory === 'Tile') {
                  // Keep Tile-specific specs and generic ones like Thickness
                  TARGET_SPECS = TARGET_SPECS.filter(s => 
                      s !== "Wear Layer" && 
                      s !== "Construction / Core" && 
                      s !== "Attached Pad" && 
                      s !== "Waterproof" && 
                      s !== "AC Rating" && 
                      s !== "Style Type"
                  );
              } else if (activeCategory === 'Laminate') {
                  // Laminate category rules
                  TARGET_SPECS = TARGET_SPECS.filter(s => 
                      s !== "Wear Layer" && 
                      s !== "Construction / Core" && 
                      s !== "Style Type" &&
                      s !== "Tile Size" &&
                      s !== "Tile Format" &&
                      s !== "Material" &&
                      s !== "Finish" &&
                      s !== "Edge" &&
                      s !== "Shade Variation"
                  );
                  TARGET_SPECS = TARGET_SPECS.map(s => s === "Waterproof" ? "Water Resistant" : s);
              } else {
                  // LVP and Hardwood rules
                  TARGET_SPECS = TARGET_SPECS.filter(s => 
                      s !== "AC Rating" &&
                      s !== "Tile Size" &&
                      s !== "Tile Format" &&
                      s !== "Material" &&
                      s !== "Finish" &&
                      s !== "Edge" &&
                      s !== "Shade Variation"
                  );
              }
          }
      
      const specMap = {}; 
      
      const relevantProducts = liveProductsRaw.filter(p => 
          (activeCategory === "All Products" && p.category !== 'Carpet Cushion') || 
          (activeCategory === "Hot Buys" && p.isSale) || 
          p.category === activeCategory
      );

      relevantProducts.forEach(p => {
          (p.specs || []).forEach(s => {
              if (typeof s !== 'string') return;
              const parts = s.split(':');
              if (parts.length >= 2) {
                  const rawKey = parts[0].trim();
                  const val = parts.slice(1).join(':').trim();
                  
                  const key = normalizeSpecKey(rawKey, p.category);
                  const matchedSpec = TARGET_SPECS.find(t => t.toLowerCase() === key.toLowerCase());
                  
                  if (matchedSpec && val.length > 0 && val.length < 40) {
                      const normalizedVal = normalizeSpecValue(matchedSpec, val, p.category);
                      
                      if (normalizedVal !== "None") {
                          if (!specMap[matchedSpec]) specMap[matchedSpec] = new Set();
                          specMap[matchedSpec].add(normalizedVal);
                      }
                  }
              }
          });
      });

      const result = {};
      TARGET_SPECS.forEach(specName => {
          if (specMap[specName] && specMap[specName].size > 0) { 
              result[specName] = [...specMap[specName]].sort((a, b) => {
                  if (specName === "Thickness") {
                      return (THICKNESS_ORDER[a] || 99) - (THICKNESS_ORDER[b] || 99);
                  }
                  if (specName === "Face Weight") {
                      return (FACE_WEIGHT_ORDER[a] || 99) - (FACE_WEIGHT_ORDER[b] || 99);
                  }
                  if (specName === "Tile Size") {
                      const matchA = a.match(/([\d.]+)/);
                      const matchB = b.match(/([\d.]+)/);
                      const numA = matchA ? parseFloat(matchA[1]) : 999;
                      const numB = matchB ? parseFloat(matchB[1]) : 999;
                      if (numA !== numB) return numA - numB;
                  }
                  const numA = parseFloat(a);
                  const numB = parseFloat(b);
                  if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
                  return a.localeCompare(b);
              });
          }
      });
      return result;
  }, [liveProductsRaw, activeCategory]);

  const handleProgramToggle = (val) => {
      setSelectedPrograms(prev => prev.includes(val) ? prev.filter(p => p !== val) : [...prev, val]);
  };

  const handleBrandToggle = (brand) => {
      setSelectedBrands(prev => prev.includes(brand) ? prev.filter(b => b !== brand) : [...prev, brand]);
  };

  const handleSpecToggle = (key, val) => {
      setSelectedSpecs(prev => {
          const current = prev[key] || [];
          if (current.includes(val)) {
              const next = current.filter(v => v !== val);
              if (next.length === 0) {
                  const copy = { ...prev };
                  delete copy[key];
                  return copy;
              }
              return { ...prev, [key]: next };
          }
          return { ...prev, [key]: [...current, val] };
      });
  };

  // Uses the debounced searchQuery and maxPrice to prevent rapid re-rendering stutter!
  const filteredProducts = useMemo(() => {
    const searchVal = searchQuery.toLowerCase().trim();
    
    return liveProductsRaw.filter(p => {
        // FAST FAIL: Favorite & Glue Down Filters
        if (showOnlyFavorites && !userFavorites.includes(p.id)) return false;
        if (showProPicks && !proFavorites.includes(p.id)) return false;
        if (glueDownOnly && !p.isGlueDown) return false;

        const priceValue = isClientMode ? p.price * (1 + clientMargin / 100) : (isWholesale ? p.price : (p.retailPrice ? parseFloat(p.retailPrice) : (p.price * 2.2)));

        const activeTitle = isPrivateLabel && p.privateName ? p.privateName : p.displayTitle;
        const nameLower = (activeTitle || '').toLowerCase();
        
        const skuLower = isPrivateLabel ? (p.privateSku || '').toLowerCase() : (p.sku || '').toLowerCase();
        const mfgLower = isPrivateLabel ? (p.privateManufacturer || '').toLowerCase() : (p.manufacturer || '').toLowerCase();
        
        const descLower = (p.desc || '').toLowerCase();
        const specTextCombined = (p.specs || []).join(' ').toLowerCase();
        const catLower = (p.category || '').toLowerCase();
        
        const colorsTextCombined = (p.colors || []).map(c => `${c.name || ''} ${c.sku || ''}`).join(' ').toLowerCase();

        const hiddenKeywords = catLower === 'carpet cushion' ? 'pad pads underlayment' : '';

        const matchesSearch = !searchVal || 
                              nameLower.includes(searchVal) || 
                              skuLower.includes(searchVal) || 
                              mfgLower.includes(searchVal) || 
                              descLower.includes(searchVal) || 
                              specTextCombined.includes(searchVal) ||
                              catLower.includes(searchVal) ||
                              colorsTextCombined.includes(searchVal) ||
                              hiddenKeywords.includes(searchVal);

        // Bypasses the category restriction if a user wants to view a global list of curated favorites
        const matchesCategory = showOnlyFavorites || showProPicks || 
                                (activeCategory === "All Products" && (searchVal !== '' || p.category !== 'Carpet Cushion')) || 
                                (activeCategory === "Hot Buys" && p.isSale === true) || 
                                (activeCategory === "Property Management" && p.isPropMgt === true) || 
                                (activeCategory === "Pro Select" && p.isContractor === true) || 
                                (p.category === activeCategory);

        const matchesPrice = isNaN(maxPrice) || (priceValue <= maxPrice);

        let matchesProgs = true;
        if (selectedPrograms.length > 0) {
            matchesProgs = selectedPrograms.every(prog => {
                if (prog === 'propmgt') return p.isPropMgt === true;
                if (prog === 'contractor') return p.isContractor === true;
                return false;
            });
        }

        let matchesBrands = true;
        if (selectedBrands.length > 0) {
            matchesBrands = selectedBrands.includes(isPrivateLabel && p.privateManufacturer ? p.privateManufacturer.trim() : p.manufacturer?.trim());
        }

        let matchesSpecs = true;
        if (Object.keys(selectedSpecs).length > 0) {
            matchesSpecs = Object.entries(selectedSpecs).every(([key, vals]) => {
                return p.specs?.some(s => {
                    const parts = s.split(':');
                    if (parts.length >= 2) {
                        const rawKey = parts[0].trim();
                        const pVal = parts.slice(1).join(':').trim();
                        
                        const pKey = normalizeSpecKey(rawKey, p.category);
                        
                        if (pKey.toLowerCase() === key.toLowerCase()) {
                            const normalizedPVal = normalizeSpecValue(key, pVal, p.category);
                            return vals.includes(normalizedPVal);
                        }
                    }
                    return false;
                });
            });
        }

        return matchesSearch && matchesCategory && matchesPrice && matchesProgs && matchesBrands && matchesSpecs;
        
    }).sort((a, b) => {
        const pA = isClientMode ? a.price * (1 + clientMargin / 100) : (isWholesale ? a.price : (a.retailPrice ? parseFloat(a.retailPrice) : (a.price * 2.2)));
        const pB = isClientMode ? b.price * (1 + clientMargin / 100) : (isWholesale ? b.price : (b.retailPrice ? parseFloat(b.retailPrice) : (b.price * 2.2)));

        const aTitle = isPrivateLabel && a.privateName ? a.privateName : a.displayTitle;
        const bTitle = isPrivateLabel && b.privateName ? b.privateName : b.displayTitle;

        if (sortMode === 'propmgt') {
            if (a.isPropMgt && !b.isPropMgt) return -1;
            if (!a.isPropMgt && b.isPropMgt) return 1;
        }
        if (sortMode === 'contractor') {
            if (a.isContractor && !b.isContractor) return -1;
            if (!a.isContractor && b.isContractor) return 1;
        }
        if (sortMode === 'price-asc') return pA - pB;
        if (sortMode === 'price-desc') return pB - pA;
        if (sortMode === 'name-asc') return (aTitle || '').localeCompare(bTitle || '');
        
        const catCompare = (a.category || '').localeCompare(b.category || '');
        if (catCompare !== 0) return catCompare;
        return (aTitle || '').localeCompare(bTitle || '');
    });
  }, [liveProductsRaw, activeCategory, searchQuery, maxPrice, selectedPrograms, selectedBrands, selectedSpecs, sortMode, isWholesale, isClientMode, clientMargin, isPrivateLabel, showOnlyFavorites, userFavorites, showProPicks, proFavorites, glueDownOnly]);

  const resetAllFilters = () => {
      setSearchQueryInput('');
      setMaxPriceInput(priceBounds.max);
      setSelectedPrograms([]);
      setSelectedBrands([]);
      setSelectedSpecs({});
      setSortMode('price-asc');
      setShowOnlyFavorites(false);
      setShowProPicks(false);
      setGlueDownOnly(false);
      if (isMobileDrawerOpen) setIsMobileDrawerOpen(false);
  };

  const getCategorySlug = (catName) => {
      if (catName === 'All Products') return '/category';
      if (catName === 'Hot Buys') return '/category/hot-buys';
      if (catName === 'Property Management') return '/category/property-management';
      if (catName === 'Pro Select') return '/category/pro-select';
      if (catName === 'Luxury Vinyl (LVP)') return '/category/luxury-vinyl';
      return `/category/${catName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  };

  const handleCategorySwitch = (catName) => {
      setIsMobileDrawerOpen(false);
      router.push(getCategorySlug(catName), { scroll: true });
  };

  const renderSpecFilters = () => {
      return (
          <>
            {dynamicBrands.length > 0 && !isPrivateLabel && (
                <div className="pt-4 mt-4 border-t border-gray-100">
                    <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-3">Brands & Manufacturers</label>
                    <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
                        {dynamicBrands.map(brand => (
                            <label key={brand} className="flex items-center gap-2 text-xs text-gray-600 cursor-pointer hover:text-gold transition">
                                <input 
                                    type="checkbox" 
                                    checked={selectedBrands.includes(brand)}
                                    onChange={() => handleBrandToggle(brand)}
                                    className="accent-gold h-3.5 w-3.5 rounded border-gray-300" 
                                /> 
                                <span className="truncate">{brand}</span>
                            </label>
                        ))}
                    </div>
                </div>
            )}

            {Object.keys(dynamicSpecs).length > 0 && activeCategory !== 'All Products' && activeCategory !== 'Hot Buys' && (
                <div className="pt-4 mt-4 border-t border-gray-100">
                    <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-3">Specifications</label>
                    <div className="space-y-4">
                        {Object.entries(dynamicSpecs).map(([specKey, specVals]) => (
                            <div key={specKey}>
                                <div className="text-[10px] font-bold text-gray-700 uppercase tracking-widest mb-2">{specKey}</div>
                                <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
                                    {specVals.map(val => (
                                        <label key={val} className="flex items-center gap-2 text-xs text-gray-600 cursor-pointer hover:text-gold transition">
                                            <input 
                                                type="checkbox" 
                                                checked={selectedSpecs[specKey]?.includes(val) || false}
                                                onChange={() => handleSpecToggle(specKey, val)}
                                                className="accent-gold h-3.5 w-3.5 rounded border-gray-300" 
                                            /> 
                                            <span className="truncate">{val}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
          </>
      );
  };

  let heroImage = 'images/heros/main-hero.jpg';
  if (activeCategory === 'Luxury Vinyl (LVP)') heroImage = 'images/heros/lvp.jpg';
  else if (activeCategory === 'Carpet' || activeCategory === 'Carpet Cushion') heroImage = 'images/heros/carpet.jpg';
  else if (activeCategory === 'Laminate') heroImage = 'images/heros/laminate.jpg';
  else if (activeCategory === 'Hardwood') heroImage = 'images/heros/hardwood.jpg';
  else if (activeCategory === 'Tile') heroImage = 'images/heros/tile-hero.jpg';

  const heroFbUrl = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(heroImage)}?alt=media`;
  const TBD_IMG = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent('images/tbd.jpg')}?alt=media`;

  const exitBtnBg = typeof window !== 'undefined' ? (sessionStorage.getItem('client_bg') || '#ef4444') : '#ef4444';
  const exitBtnText = typeof window !== 'undefined' ? (sessionStorage.getItem('client_text') || '#ffffff') : '#ffffff';

  if (isProcessingLink) {
      return (
          <main className="bg-gray-50 flex-1 flex flex-col items-center justify-center min-h-[70vh]">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gold border-t-transparent mb-4"></div>
              <p className="text-gray-500 font-bold text-xs uppercase tracking-widest animate-pulse">Loading Custom Catalog...</p>
          </main>
      );
  }

  return (
    <main className="bg-gray-50 text-gray-900 font-sans flex flex-col flex-1">
      {isClientMode && !isMagicLink && (
          <button 
              onClick={() => { 
                  sessionStorage.removeItem('client_margin'); 
                  sessionStorage.removeItem('client_brand'); 
                  sessionStorage.removeItem('verified_pro_referral');
                  sessionStorage.removeItem('client_logo');
                  sessionStorage.removeItem('client_bg');
                  sessionStorage.removeItem('client_text');
                  sessionStorage.removeItem('magic_link_client');
                  sessionStorage.removeItem('private_label');
                  sessionStorage.removeItem('active_curation_board_id');
                  sessionStorage.removeItem('active_curation_board_name');
                  window.location.reload(); 
              }} 
              className="fixed bottom-6 left-6 px-5 py-3 rounded-full font-bold text-xs uppercase tracking-widest shadow-2xl z-[200] transition-opacity hover:opacity-80 flex items-center gap-2 border border-black/10 cursor-pointer"
              style={{ backgroundColor: exitBtnBg, color: exitBtnText }}
          >
              <span>✕</span> Exit Client Mode
          </button>
      )}

      {/* NEW: ACTIVE CURATION SESSION BANNER */}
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
                      // Clear the active session and route them back to the boards tab
                      sessionStorage.removeItem('active_curation_board_id');
                      sessionStorage.removeItem('active_curation_board_name');
                      sessionStorage.removeItem('client_margin');
                      router.push('/my-account#boards');
                  }}
                  className="relative overflow-hidden bg-red-500 hover:bg-red-600 text-white px-6 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest transition-colors w-full sm:w-auto text-center cursor-pointer outline-none shrink-0 shadow-[0_0_15px_rgba(239,68,68,0.5)] group"
              >
                  {/* The Twinkle Stars */}
                  <span className="absolute top-1 left-2 text-[10px] animate-ping opacity-75">✨</span>
                  <span className="absolute bottom-1 right-2 text-[10px] animate-pulse opacity-75">✨</span>
                  
                  {/* The Button Text */}
                  <span className="relative z-10 px-2">Finish & Return</span>
              </button>
          </div>
      )}
      
      <header 
        className="relative min-h-[250px] md:min-h-[320px] py-12 flex items-center justify-center text-center text-white transition-all duration-500"
        style={{ 
            backgroundImage: `linear-gradient(rgba(0,0,0,0.35), rgba(0,0,0,0.55)), url('${heroFbUrl}')`, 
            backgroundSize: "cover", 
            backgroundPosition: "center"
        }}
      >
        <div className="max-w-3xl px-4">
            <h1 className="text-3xl md:text-5xl font-black mb-3 tracking-tight">{activeCategory === 'Hot Buys' ? '🔥 Hot Buys' : activeCategory}</h1>
            <p className="text-xs md:text-sm text-gray-200 uppercase tracking-widest font-bold">Curated collections of premium flooring solutions</p>
        </div>
      </header>

      {/* LVP SEO Description */}
      {activeCategory === 'Luxury Vinyl (LVP)' && !isClientMode && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-2">
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100">
            <h2 className="text-3xl font-bold text-gray-900 mb-4">100% Waterproof Luxury Vinyl Plank (LVP) in Portland & Lake Oswego</h2>
            <p className="text-gray-600 leading-relaxed">
              Shop commercial-grade, 100% waterproof Luxury Vinyl Plank (LVP) with fast local warehouse will-call or turnkey installation. Designed for Pacific Northwest homes, multi-family property turnovers, and custom builds, our WPC and SPC rigid-core collections feature heavy-duty 20-mil wear layers and attached acoustical pads. View full-size displays at our Portland and Lake Oswego showrooms—verified pros sign in for exclusive trade pricing.
            </p>
          </div>
        </div>
      )}

      {/* Hardwood SEO Description */}
      {activeCategory === 'Hardwood' && !isClientMode && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-2">
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100">
            <h2 className="text-3xl font-bold text-gray-900 mb-4">Engineered & Solid Hardwood Flooring in Portland & Lake Oswego</h2>
            <p className="text-gray-600 leading-relaxed">
              Elevate your home or custom build with wide-plank European White Oak, Hickory, and Maple engineered and solid hardwood flooring. Sourced for dimensional stability in the Pacific Northwest climate, our hardwood collections are available for local warehouse will-call or turnkey installation. Visit our Portland or Lake Oswego showrooms to compare samples—verified contractors, builders, and designers sign in for trade pricing.
            </p>
          </div>
        </div>
      )}

      {/* Tile SEO Description */}
      {activeCategory === 'Tile' && !isClientMode && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-2">
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100">
            <h2 className="text-3xl font-bold text-gray-900 mb-4">Porcelain, Ceramic & Mosaic Tile in Portland & Lake Oswego</h2>
            <p className="text-gray-600 leading-relaxed">
              Explore large-format porcelain field tile, decorative mosaics, and coordinating bullnose trims for custom showers, bathrooms, entries, and commercial spaces. Curated for Portland and Lake Oswego homeowners, architects, builders, and interior designers with fast local warehouse will-call or turnkey installation. Order samples to your jobsite or visit our showrooms—verified pros sign in for trade pricing.
            </p>
          </div>
        </div>
      )}

      {/* Carpet SEO Description */}
      {activeCategory === 'Carpet' && !isClientMode && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-2">
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100">
            <h2 className="text-3xl font-bold text-gray-900 mb-4">Designer Residential & Multi-Family Carpet in Portland & Lake Oswego</h2>
            <p className="text-gray-600 leading-relaxed">
              From plush stain-resistant nylon, SmartStrand Triexta, and wool carpets for luxury bedrooms to stocked apartment-turn broadloom for property managers, Floors 55 delivers fast local warehouse will-call and turnkey installation across the Portland and SW Washington metro. Browse samples at our Portland or Lake Oswego showrooms—verified pros sign in for trade pricing.
            </p>
          </div>
        </div>
      )}

      {/* Laminate SEO Description */}
      {activeCategory === 'Laminate' && !isClientMode && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-2">
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100">
            <h2 className="text-3xl font-bold text-gray-900 mb-4">Water-Resistant AC4/AC5 Laminate Flooring in Portland & Lake Oswego</h2>
            <p className="text-gray-600 leading-relaxed">
              Get unmatched scratch and dent resistance with our waterproof and water-resistant laminate flooring collections. Featuring heavy-duty AC4 and AC5 wear ratings and realistic embossed wood textures, our laminate lines are built for active Oregon households, pets, and high-traffic remodels with fast local warehouse will-call or turnkey installation—verified pros sign in for trade pricing.
            </p>
          </div>
        </div>
      )}

      <section className="py-6 flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:flex-row gap-8">
            
            <aside className="hidden lg:block w-72 shrink-0 space-y-6 sticky top-24 self-start bg-white p-6 rounded-2xl border border-gray-100 shadow-sm overflow-y-auto max-h-[85vh]">
                <div>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-2">Search Catalog</label>
                    <div className="relative">
                        <input type="text" value={searchQueryInput} onChange={(e) => setSearchQueryInput(e.target.value)} placeholder="Product, Species, SKU, specs..." className="w-full bg-gray-50 border border-gray-200 text-xs rounded-xl pl-3 pr-8 py-2.5 outline-none focus:border-gold" />
                        <span className="absolute right-3 top-3 text-gray-400 text-xs">🔍</span>
                    </div>
                </div>

                <div>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-2">Collections</label>
                    <div className="space-y-1.5 flex flex-col">
                        
                        {/* MY FAVORITES FILTER (Pro View) */}
                        {!isClientMode && user && !user.isAnonymous && (
                            <button onClick={() => { setShowOnlyFavorites(!showOnlyFavorites); setIsMobileDrawerOpen(false); }} className={`flex items-center gap-2 text-left py-2.5 px-3 rounded-xl text-xs font-bold transition-all outline-none cursor-pointer mb-2 border ${showOnlyFavorites ? 'bg-red-50 text-red-600 border-red-100' : 'bg-gray-50 text-gray-500 hover:bg-gray-100 border-transparent'}`}>
                                <svg className="w-4 h-4" fill={showOnlyFavorites ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path></svg>
                                My Curated Favorites
                            </button>
                        )}
                        
                        {/* PRO'S TOP PICKS FILTER (Client View) */}
                        {isClientMode && proFavorites.length > 0 && (
                            <button onClick={() => { setShowProPicks(!showProPicks); setIsMobileDrawerOpen(false); }} className={`flex items-center gap-2 text-left py-2.5 px-3 rounded-xl text-xs font-bold transition-all outline-none cursor-pointer mb-2 border ${showProPicks ? 'bg-gold text-black font-black border-yellow-300' : 'bg-gray-50 text-gray-500 hover:bg-gray-100 border-transparent'}`}>
                                <span className="text-base">⭐</span> View Pro's Top Picks
                            </button>
                        )}

                        {['All Products', 'Hot Buys', 'Property Management', 'Pro Select', 'Luxury Vinyl (LVP)', 'Hardwood', 'Carpet', 'Laminate', 'Tile', 'Carpet Cushion'].map(cat => {
                            const isSpecial = cat === 'Hot Buys' || cat === 'Property Management' || cat === 'Pro Select';
                            
                            // Hide these special categories from standard retail clients
                            if (isSpecial && (!isWholesale || isClientMode)) return null;
                            
                            // Auto-hide Hot Buys if nothing is currently on sale
                            if (cat === 'Hot Buys' && !liveProductsRaw.some(p => p.isSale)) return null;
                            
                            let label = cat;
                            if (cat === 'All Products') label = '🌐 All Collections';
                            if (cat === 'Hot Buys') label = '🔥 Hot Buys (On Sale)';
                            if (cat === 'Property Management') label = '🏠 Property Management';
                            if (cat === 'Pro Select') label = '🛠️ Pro Select';

                            return (
                                <button key={cat} onClick={() => handleCategorySwitch(cat)} className={`text-left py-2.5 px-3 rounded-xl text-xs font-bold transition-all outline-none cursor-pointer ${activeCategory === cat ? 'bg-gold text-black font-black' : (cat === 'Hot Buys' ? 'text-red-600 hover:bg-red-50' : 'text-gray-500 hover:bg-gray-100')}`}>
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div>
                    <div className="flex justify-between items-center mb-2">
                        <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400">Max Price Limit</label>
                        <span className="text-xs font-bold text-gold font-mono">${maxPriceInput.toFixed(2)}</span>
                    </div>
                    <input type="range" min={priceBounds.min} max={priceBounds.max} step="0.5" value={maxPriceInput} onChange={(e) => setMaxPriceInput(parseFloat(e.target.value))} className="w-full h-1 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-gold" />
                    <div className="flex justify-between text-[9px] text-gray-400 font-bold mt-1">
                        <span>${priceBounds.min.toFixed(2)}</span>
                        <span>${priceBounds.max.toFixed(2)}</span>
                    </div>
                </div>

                {activeCategory === 'Luxury Vinyl (LVP)' && (
                    <div className="pt-4 mt-4 border-t border-gray-100">
                        <label className="flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer hover:text-gold transition-colors">
                            <input 
                                type="checkbox" 
                                checked={glueDownOnly} 
                                onChange={(e) => setGlueDownOnly(e.target.checked)}
                                className="w-4 h-4 accent-gold"
                            />
                            🧴 Show Glue Down Only
                        </label>
                    </div>
                )}
               
                {renderSpecFilters()}
                <div className="pt-4 border-t border-gray-100">
                    <button onClick={resetAllFilters} className="w-full bg-gray-50 hover:bg-gray-100 text-gray-500 hover:text-black border border-gray-200 font-bold text-[10px] uppercase py-2 rounded-xl transition outline-none cursor-pointer">
                        Clear Active Filters
                    </button>
                </div>
            </aside>

            <div className="flex-1 flex flex-col">
                <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                    <div className="flex items-center justify-between w-full sm:w-auto gap-4">
                        <button onClick={() => setIsMobileDrawerOpen(true)} className="lg:hidden bg-black text-white hover:bg-gold hover:text-black transition-colors px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 outline-none cursor-pointer shrink-0">
                            <span>⚙️</span> Filters
                        </button>
                        
                        {/* Mobile-only inline search bar */}
                        <div className="relative flex-1 lg:hidden">
                            <input 
                                type="text" 
                                value={searchQueryInput} 
                                onChange={(e) => setSearchQueryInput(e.target.value)} 
                                placeholder="Search products..." 
                                className="w-full bg-gray-50 border border-gray-200 text-xs rounded-xl pl-3 pr-8 py-2.5 outline-none focus:border-gold" 
                            />
                            <span className="absolute right-3 top-2.5 text-gray-400 text-xs">🔍</span>
                        </div>

                        <span className="hidden sm:inline-block text-xs font-bold text-gray-400 uppercase tracking-widest shrink-0">
                            {isDataLoaded && liveProductsRaw.length > 0 ? `Showing ${filteredProducts.length} Results` : 'Interactive Catalog'}
                        </span>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end w-full sm:w-auto gap-4">
                        <span className="sm:hidden text-xs font-bold text-gray-400 uppercase tracking-widest">
                            {isDataLoaded && liveProductsRaw.length > 0 ? `${filteredProducts.length} Results` : 'Catalog'}
                        </span>
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Sort:</span>
                            <select value={sortMode} onChange={e => setSortMode(e.target.value)} className="bg-gray-50 border border-gray-200 text-xs rounded-xl px-3 py-2 outline-none focus:border-gold font-bold text-gray-700 cursor-pointer">
                                <option value="default">Category & Name</option>
                                {!isClientMode && <option value="propmgt">Property Mgt First</option>}
                                {!isClientMode && <option value="contractor">Contractor Pro First</option>}
                                <option value="price-asc">Price: Low to High</option>
                                <option value="price-desc">Price: High to Low</option>
                                <option value="name-asc">Name: A-Z</option>
                            </select>
                        </div>
                        <div className="hidden sm:flex border border-gray-200 rounded-xl p-0.5 bg-gray-50">
                            <button onClick={() => setIsListView(false)} className={`p-1.5 rounded-lg transition text-xs outline-none cursor-pointer ${!isListView ? 'bg-white shadow-sm text-gold' : 'text-gray-400 hover:text-gold'}`}>📱 Grid</button>
                            <button onClick={() => setIsListView(true)} className={`p-1.5 rounded-lg transition text-xs outline-none cursor-pointer ${isListView ? 'bg-white shadow-sm text-gold' : 'text-gray-400 hover:text-gold'}`}>📋 List</button>
                        </div>
                    </div>
                </div>

                {!isDataLoaded || liveProductsRaw.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 bg-white border border-gray-100 rounded-2xl text-center px-4">
                        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-gold border-t-transparent mb-4"></div>
                        <p className="text-xs font-bold uppercase tracking-widest text-gray-500">Loading interactive filters &amp; color swatches…</p>
                        <p className="text-[11px] text-gray-400 mt-1">Browse the complete direct collection links in the catalog index below.</p>
                    </div>
                ) : filteredProducts.length === 0 ? (
                    <div className="text-center py-20 text-gray-400 text-sm italic bg-white border border-gray-200 rounded-2xl">No products matched your currently selected active filters.</div>
                ) : (
                    <div className={isListView ? "flex flex-col gap-4" : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"}>
                        {filteredProducts.filter((p, index, self) => {
                            // FAST FILTER: Smart group Tile Families by prioritizing Field Tiles over Accessories
                            if (p.category === 'Tile' && p.styleFamily) {
                                const mainRepIndex = self.findIndex(s => s.styleFamily === p.styleFamily && s.isAccessory !== true);
                                const targetIndex = mainRepIndex !== -1 ? mainRepIndex : self.findIndex(s => s.styleFamily === p.styleFamily);
                                return index === targetIndex;
                            }
                            return true;
                        }).map(p => {
                            const isTileFamily = p.category === 'Tile' && p.styleFamily;
                            
                            const finalPrice = isClientMode 
                                ? (p.price * (1 + clientMargin / 100)).toFixed(2)
                                : (isWholesale ? p.price.toFixed(2) : (p.retailPrice ? parseFloat(p.retailPrice).toFixed(2) : (p.price * 2.2).toFixed(2)));
                            
                            const retailPriceValue = p.retailPrice ? parseFloat(p.retailPrice) : (p.price * 2.2);
                            const retailPriceFormatted = !isNaN(retailPriceValue) ? retailPriceValue.toFixed(2) : '--';
                            const wholesalePriceFormatted = p.price ? p.price.toFixed(2) : '--';
                            
                            const displayTitle = isPrivateLabel && p.privateName ? p.privateName : p.displayTitle;
                            const safeDesc = p.desc || 'Premium flooring collection.';
                            const safePrefix = p.imgPrefix || '';
                            const colors = Array.isArray(p.colors) ? p.colors : [{ sku: '01', name: 'Default' }];
                            const displaySku = activePreviews[p.id] || (colors[0] ? colors[0].sku : '01');
                            
                            const safeName = (p.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
                            const safeSku = (p.sku || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
                            let folderName = p.imageFolder ? p.imageFolder : 'images'; 
                            if (!p.imageFolder) {
                                if (safeName && safeSku) folderName = `${safeName}-${safeSku}`;
                                else if (safeName) folderName = safeName;
                                folderName = folderName.replace(/-+$/, '');
                            }

                            const viewsUpper = Array.isArray(p.views) ? p.views.map(v => String(v).toUpperCase()) : [];
                            let mainType = p.category === 'Carpet' ? 'swatch' : 'main';
                            if (viewsUpper.length > 0 && !viewsUpper.includes(mainType.toUpperCase())) {
                                const firstValidView = viewsUpper.find(v => v !== 'VIDEO');
                                if (firstValidView) mainType = firstValidView.toLowerCase();
                            }
                            const rawPath = `images/${folderName}/${safePrefix}${displaySku}_${mainType}.jpg`.toLowerCase();
                            const fbPath = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(rawPath)}?alt=media`;
                            
                            const isFavorite = userFavorites.includes(p.id);

                            return (
                                <div key={p.id} className={isListView ? "bg-white rounded-xl border border-gray-200 overflow-hidden flex flex-col sm:flex-row items-center p-4 gap-6 hover:shadow-md transition relative" : "bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden flex flex-col hover:shadow-lg transition relative"}>
                                    
                                    {!isClientMode && !isPrivateLabel && (
                                        <div className={`absolute z-10 flex flex-col items-start ${isListView ? 'top-2 left-2 gap-1' : 'top-4 left-4 gap-1.5'}`}>
                                            {p.isSale && <div className={`bg-red-600 text-white font-black rounded-full uppercase tracking-widest shadow-md ${isListView ? 'text-[9px] px-2.5 py-1' : 'text-[9px] px-3 py-1.5 flex items-center gap-1 animate-pulse'}`}><span>🔥</span> HOT BUY</div>}
                                            {p.isPropMgt && <div className={`bg-black text-gold font-black rounded-full uppercase tracking-widest shadow-md flex items-center border border-gold/30 ${isListView ? 'text-[9px] px-2.5 py-1 gap-1.5' : 'text-[9px] px-3 py-1.5 gap-1.5'}`}><span className="text-[12px] bg-white rounded px-0.5 shadow-sm text-black">🏢</span> Prop Mgt</div>}
                                            {p.isContractor && <div className={`bg-purple-100 text-purple-800 font-black rounded-full uppercase tracking-widest shadow-md flex items-center ${isListView ? 'text-[9px] px-2.5 py-1 gap-1' : 'text-[9px] px-3 py-1.5 gap-1'}`}><span>🛠️</span> Pro Select</div>}
                                        </div>
                                    )}

                                    {/* HEART BUTTON OVERLAY */}
                                    {!isClientMode && (
                                        <button 
                                            onClick={(e) => handleToggleFavorite(e, p.id)}
                                            className={`absolute z-20 ${isListView ? 'top-2 right-2' : 'top-4 right-4'} w-8 h-8 rounded-full flex items-center justify-center bg-white/90 backdrop-blur shadow-sm border border-gray-200 transition-all hover:scale-110 outline-none cursor-pointer group/heart`}
                                            title={isFavorite ? "Remove from Favorites" : "Add to Favorites"}
                                        >
                                            <svg className={`w-4 h-4 transition-colors ${isFavorite ? 'text-red-500 fill-red-500' : 'text-gray-400 group-hover/heart:text-red-400'}`} viewBox="0 0 24 24" fill={isFavorite ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
                                            </svg>
                                        </button>
                                    )}

                                    <Link href={`/product/${p.id}${isPrivateLabel ? '?pl=1' : ''}`} onClick={saveScrollPosition} className={isListView ? "w-full sm:w-40 h-28 rounded-lg overflow-hidden shrink-0 bg-gray-50 mt-8 sm:mt-0 block" : "block overflow-hidden h-52 bg-gray-50 relative"} style={{ textDecoration: 'none' }}>
                                        <img 
                                            src={fbPath} 
                                            alt={displayTitle}
                                            loading="lazy"
                                            decoding="async"
                                            className="w-full h-full object-cover transition duration-300 hover:scale-105" 
                                            onError={e => {
                                                const cur = e.currentTarget.src;
                                                if (cur.includes('_swatch.jpg')) {
                                                    e.currentTarget.src = cur.replace('_swatch.jpg', '_main.jpg');
                                                } else if (cur.includes('_main.jpg')) {
                                                    e.currentTarget.src = cur.replace('_main.jpg', '_room.jpg');
                                                } else if (cur !== TBD_IMG) {
                                                    e.currentTarget.src = TBD_IMG;
                                                }
                                            }} 
                                        />
                                    </Link>

                                    {!isListView && (
                                        <div className="px-4 py-2 border-b border-gray-50 bg-gray-50/50 flex flex-wrap gap-1.5 min-h-[40px] items-center">
                                            {colors.slice(0, 6).map(c => {
                                                const sType = p.category === 'Carpet' ? 'main' : 'main';
                                                const swatchRawPath = `images/${folderName}/${safePrefix}${c.sku}_${sType}.jpg`.toLowerCase();
                                                const swatchFbPath = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(swatchRawPath)}?alt=media`;
                                                
                                                const fallbackMainPath = `images/${folderName}/${safePrefix}${c.sku}_main.jpg`.toLowerCase();
                                                const fallbackMainFbPath = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(fallbackMainPath)}?alt=media`;

                                                return (
                                                    <button key={c.sku} onMouseEnter={() => setActivePreviews(prev => ({...prev, [p.id]: c.sku}))} onClick={(e) => { e.preventDefault(); setActivePreviews(prev => ({...prev, [p.id]: c.sku})); }} className="w-6 h-6 rounded-full border border-gray-200 overflow-hidden shrink-0 transition-transform hover:scale-125 focus:scale-125 focus:outline-none bg-gray-100 cursor-pointer" title={c.name}>
                                                        <img 
                                                            src={swatchFbPath} 
                                                            className="w-full h-full object-cover pointer-events-none" 
                                                            onError={(e) => {
                                                                if (e.target.src.includes('_swatch.jpg')) {
                                                                    e.target.src = fallbackMainFbPath;
                                                                } else if (e.target.src !== TBD_IMG) {
                                                                    e.target.src = TBD_IMG;
                                                                }
                                                            }} 
                                                        />
                                                    </button>
                                                )
                                            })}
                                            {colors.length > 6 && <span className="text-[9px] font-bold text-gray-400 self-center ml-1">+{colors.length - 6} more</span>}
                                        </div>
                                    )}

                                    <div className={isListView ? "flex-1 min-w-0 space-y-1 text-center sm:text-left" : "p-5 flex-1 flex flex-col justify-between"}>
                                        <div className={isListView ? "flex items-center justify-center sm:justify-start gap-2 mt-4 sm:mt-0" : "space-y-1 mb-4"}>
                                            <div className={isListView ? "flex items-center gap-2" : "flex justify-between text-[10px] font-bold text-gray-400 uppercase tracking-wider"}>
                                                <span className={isListView ? "text-[10px] font-black text-gold uppercase tracking-widest" : ""}>{p.category}</span>
                                                {!isClientMode && !isPrivateLabel && !isTileFamily && <span className={isListView ? "text-[10px] text-gray-400 font-bold uppercase font-mono" : ""}>{p.sku}</span>}
                                            </div>
                                            {!isListView && (
                                                <>
                                                <h3 className="text-lg font-bold text-gray-900 truncate">
                                                    <Link href={`/product/${p.id}${isPrivateLabel ? '?pl=1' : ''}`} onClick={saveScrollPosition} style={{ textDecoration: 'none', color: 'inherit' }}>
                                                        {isTileFamily ? `${displayTitle.split(' ')[0]} Series` : displayTitle}
                                                    </Link>
                                                </h3>
                                                <p className="text-gray-500 text-xs line-clamp-2">{safeDesc}</p>
                                                </>
                                            )}
                                        </div>

                                        {isListView && (
                                            <>
                                                <h3 className="text-lg font-bold text-gray-900 truncate">
                                                    <Link href={`/product/${p.id}${isPrivateLabel ? '?pl=1' : ''}`} onClick={saveScrollPosition} style={{ textDecoration: 'none', color: 'inherit' }}>
                                                        {isTileFamily ? `${displayTitle.split(' ')[0]} Series` : displayTitle}
                                                    </Link>
                                                </h3>
                                                <p className="text-gray-500 text-xs line-clamp-2">{safeDesc}</p>
                                                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 pt-1.5">
                                                    {colors.slice(0, 6).map(c => {
                                                        const sType = p.category === 'Carpet' ? 'main' : 'main';
                                                        const swatchRawPath = `images/${folderName}/${safePrefix}${c.sku}_${sType}.jpg`.toLowerCase();
                                                        const swatchFbPath = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(swatchRawPath)}?alt=media`;
                                                        
                                                        const fallbackMainPath = `images/${folderName}/${safePrefix}${c.sku}_main.jpg`.toLowerCase();
                                                        const fallbackMainFbPath = `https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/${encodeURIComponent(fallbackMainPath)}?alt=media`;

                                                        return (
                                                            <button key={c.sku} onMouseEnter={() => setActivePreviews(prev => ({...prev, [p.id]: c.sku}))} onClick={(e) => { e.preventDefault(); setActivePreviews(prev => ({...prev, [p.id]: c.sku})); }} className="w-6 h-6 rounded-full border border-gray-200 overflow-hidden shrink-0 transition-transform hover:scale-125 focus:scale-125 focus:outline-none bg-gray-100 cursor-pointer" title={c.name}>
                                                                <img 
                                                                    src={swatchFbPath} 
                                                                    className="w-full h-full object-cover pointer-events-none" 
                                                                    onError={(e) => {
                                                                        if (e.target.src.includes('_swatch.jpg')) {
                                                                            e.target.src = fallbackMainFbPath;
                                                                        } else if (e.target.src !== TBD_IMG) {
                                                                            e.target.src = TBD_IMG;
                                                                        }
                                                                    }} 
                                                                />
                                                            </button>
                                                        )
                                                    })}
                                                    {colors.length > 6 && <span className="text-[9px] font-bold text-gray-400 self-center ml-1">+{colors.length - 6} more</span>}
                                                </div>
                                            </>
                                        )}

                                        <div className={isListView ? "w-full sm:w-44 border-t sm:border-t-0 sm:border-l border-gray-100 pt-4 sm:pt-0 sm:pl-6 text-center sm:text-right shrink-0 flex flex-col justify-center" : "space-y-3 pt-3 border-t border-gray-50"}>
                                            
                                            {isTileFamily ? (
                                                <div className="flex-1 flex items-end justify-center sm:justify-end">
                                                    <div className="text-[11px] font-bold text-gray-500 italic w-full text-center sm:text-right mb-2">Multiple Formats & Finishes</div>
                                                </div>
                                            ) : (
                                                <>
                                                {isClientMode ? (
                                                    isListView ? (
                                                        <>
                                                            <div className="text-xs text-gray-400 font-bold uppercase tracking-wider mb-0.5">Price</div>
                                                            <div className="text-xl font-black text-gray-950 mb-3 font-mono">${finalPrice} <span className="text-xs font-bold text-gray-400 font-sans">/{p.unit || 'sqft'}</span></div>
                                                        </>
                                                    ) : (
                                                        <div className="flex justify-between items-baseline mt-1">
                                                            <span className="text-[10px] text-gray-400 uppercase font-black tracking-wider">Price</span>
                                                            <span className="text-base font-black text-gray-900 font-mono">${finalPrice} <span className="text-[10px] font-bold text-gray-400 font-sans">/{p.unit || 'sqft'}</span></span>
                                                        </div>
                                                    )
                                                ) : isWholesale ? (
                                                    isListView ? (
                                                        <>
                                                            <div className="text-[10px] text-gold font-bold uppercase tracking-wider mb-0.5">Wholesale</div>
                                                            <div className="text-xl font-black text-gray-950 mb-0 font-mono">${wholesalePriceFormatted} <span className="text-xs font-bold text-gray-400 font-sans">/{p.unit || 'sqft'}</span></div>
                                                            <div className="text-[9px] text-gray-400 line-through mb-2">Retail: ${retailPriceFormatted}</div>
                                                        </>
                                                    ) : (
                                                        <div className="flex flex-col mt-1">
                                                            <span className="text-[9px] text-gray-400 line-through self-end mb-0.5">Retail: ${retailPriceFormatted}</span>
                                                            <div className="flex justify-between items-baseline">
                                                                <span className="text-[10px] text-gold uppercase font-black tracking-wider">Wholesale</span>
                                                                <span className="text-base font-black text-gray-900 font-mono">${wholesalePriceFormatted} <span className="text-[10px] font-bold text-gray-400 font-sans">/{p.unit || 'sqft'}</span></span>
                                                            </div>
                                                        </div>
                                                    )
                                                ) : (
                                                    isListView ? (
                                                        <>
                                                            <div className="text-xs text-gray-400 font-bold uppercase tracking-wider mb-0.5">Est. Retail Price</div>
                                                            <div className="text-xl font-black text-gray-950 mb-3 font-mono">${retailPriceFormatted} <span className="text-xs font-bold text-gray-400 font-sans">/{p.unit || 'sqft'}</span></div>
                                                        </>
                                                    ) : (
                                                        <div className="flex justify-between items-baseline">
                                                            <span className="text-[10px] text-gray-400 uppercase font-black tracking-wider">Retail Price</span>
                                                            <span className="text-base font-black text-gray-900 font-mono">${retailPriceFormatted} <span className="text-[10px] font-bold text-gray-400 font-sans">/{p.unit || 'sqft'}</span></span>
                                                        </div>
                                                    )
                                                )}
                                                </>
                                            )}

                                            <div className={`flex gap-2 w-full ${isListView ? 'mt-2' : ''}`}>
                                                <Link href={`/product/${p.id}${isPrivateLabel ? '?pl=1' : ''}`} onClick={saveScrollPosition} className={isListView ? "flex-1 w-full block text-center bg-black hover:bg-gold text-white hover:text-black font-black uppercase py-2 rounded-lg transition text-[10px] tracking-widest" : "flex-1 w-full block text-center border border-black hover:bg-black text-black hover:text-white font-black uppercase py-2.5 rounded-xl transition text-[10px] tracking-widest"} style={{ textDecoration: 'none' }}>
                                                    {isTileFamily ? "View Series Options" : "View Details"}
                                                </Link>
                                                <button onClick={(e) => handleShare(e, p)} className={`shrink-0 flex items-center justify-center border border-gray-200 text-gray-500 hover:text-gold hover:border-gold transition-colors cursor-pointer outline-none ${isListView ? 'w-9 rounded-lg' : 'w-10 rounded-xl'}`} title="Share Product">
                                                   <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316M15 12a3 3 0 100 6 3 3 0 000-6zm0-6a3 3 0 100 6 3 3 0 000-6z"></path></svg>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
      </section>

      {/* Mobile Drawer */}
      {isMobileDrawerOpen && (
          <div className="fixed inset-0 bg-black/70 z-[100] flex justify-end transition-opacity duration-300">
            <div className="w-full max-w-sm bg-white h-full overflow-y-auto p-6 flex flex-col space-y-6 shadow-2xl animate-in slide-in-from-right duration-300">
                <div className="flex justify-between items-center border-b border-gray-150 pb-3">
                    <span className="text-base font-black uppercase tracking-wider text-black">Filter Suite</span>
                    <button onClick={() => setIsMobileDrawerOpen(false)} className="text-gray-400 hover:text-black font-black text-lg p-1 outline-none bg-transparent border-none cursor-pointer">✕</button>
                </div>

                <div>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-2">Search Catalog</label>
                    <div className="relative">
                        <input type="text" value={searchQueryInput} onChange={(e) => setSearchQueryInput(e.target.value)} placeholder="Product, Species, SKU, specs..." className="w-full bg-gray-50 border border-gray-200 text-xs rounded-xl pl-3 pr-8 py-2.5 outline-none focus:border-gold" />
                    </div>
                </div>

                <div>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-2">Collections</label>
                    <div className="space-y-1.5 flex flex-col">
                        {/* MY FAVORITES FILTER (Pro View) */}
                        {!isClientMode && user && !user.isAnonymous && (
                            <button onClick={() => { setShowOnlyFavorites(!showOnlyFavorites); setTimeout(() => setIsMobileDrawerOpen(false), 50); }} className={`flex items-center gap-2 text-left py-2.5 px-3 rounded-xl text-xs font-bold transition-all outline-none cursor-pointer mb-2 border ${showOnlyFavorites ? 'bg-red-50 text-red-600 border-red-100' : 'bg-gray-50 text-gray-500 hover:bg-gray-100 border-transparent'}`}>
                                <svg className="w-4 h-4" fill={showOnlyFavorites ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path></svg>
                                My Curated Favorites
                            </button>
                        )}
                        
                        {/* PRO'S TOP PICKS FILTER (Client View) */}
                        {isClientMode && proFavorites.length > 0 && (
                            <button onClick={() => { setShowProPicks(!showProPicks); setTimeout(() => setIsMobileDrawerOpen(false), 50); }} className={`flex items-center gap-2 text-left py-2.5 px-3 rounded-xl text-xs font-bold transition-all outline-none cursor-pointer mb-2 border ${showProPicks ? 'bg-gold text-black font-black border-yellow-300' : 'bg-gray-50 text-gray-500 hover:bg-gray-100 border-transparent'}`}>
                                <span className="text-base">⭐</span> View Pro's Top Picks
                            </button>
                        )}
                        {['All Products', 'Hot Buys', 'Property Management', 'Pro Select', 'Luxury Vinyl (LVP)', 'Hardwood', 'Carpet', 'Laminate', 'Tile', 'Carpet Cushion'].map(cat => {
                            const isSpecial = cat === 'Hot Buys' || cat === 'Property Management' || cat === 'Pro Select';
                            
                            // Hide these special categories from standard retail clients
                            if (isSpecial && (!isWholesale || isClientMode)) return null;
                            
                            // Auto-hide Hot Buys if nothing is currently on sale
                            if (cat === 'Hot Buys' && !liveProductsRaw.some(p => p.isSale)) return null;
                            
                            let label = cat;
                            if (cat === 'All Products') label = '🌐 All Collections';
                            if (cat === 'Hot Buys') label = '🔥 Hot Buys (On Sale)';
                            if (cat === 'Property Management') label = '🏠 Property Management';
                            if (cat === 'Pro Select') label = '🛠️ Pro Select';

                            return (
                                <button key={cat} onClick={() => handleCategorySwitch(cat)} className={`text-left py-2.5 px-3 rounded-xl text-xs font-bold transition-all outline-none cursor-pointer ${activeCategory === cat ? 'bg-gold text-black font-black' : (cat === 'Hot Buys' ? 'text-red-600 hover:bg-red-50' : 'text-gray-500 hover:bg-gray-100')}`}>
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div>
                    <div className="flex justify-between items-center mb-2">
                        <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400">Max Price Limit</label>
                        <span className="text-xs font-bold text-gold font-mono">${maxPriceInput.toFixed(2)}</span>
                    </div>
                    <input type="range" min={priceBounds.min} max={priceBounds.max} step="0.5" value={maxPriceInput} onChange={(e) => setMaxPriceInput(parseFloat(e.target.value))} className="w-full h-1 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-gold" />
                    <div className="flex justify-between text-[9px] text-gray-400 font-bold mt-1">
                        <span>${priceBounds.min.toFixed(2)}</span>
                        <span>${priceBounds.max.toFixed(2)}</span>
                    </div>
                </div>

                {activeCategory === 'Luxury Vinyl (LVP)' && (
                    <div className="pt-4 mt-4 border-t border-gray-100">
                        <label className="flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer hover:text-gold transition-colors">
                            <input 
                                type="checkbox" 
                                checked={glueDownOnly} 
                                onChange={(e) => setGlueDownOnly(e.target.checked)}
                                className="w-4 h-4 accent-gold"
                            />
                            🧴 Show Glue Down Only
                        </label>
                    </div>
                )}
                                
                {renderSpecFilters()}

                <div className="pt-4 flex gap-3">
                    <button onClick={resetAllFilters} className="flex-1 bg-gray-50 border border-gray-200 font-bold text-xs uppercase py-3 rounded-xl transition text-center text-gray-500 outline-none cursor-pointer">Reset</button>
                    <button onClick={() => setIsMobileDrawerOpen(false)} className="flex-1 bg-black hover:bg-gold text-white font-black text-xs uppercase py-3 rounded-xl transition text-center outline-none cursor-pointer">View Results</button>
                </div>
            </div>
          </div>
      )}

      {toastMessage && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-black text-white px-6 py-3 rounded-full shadow-2xl flex items-center gap-3 transition-all duration-300 z-[9999] animate-in slide-in-from-bottom-5">
              <span className="font-black text-gold">✓</span>
              <p className="font-bold text-xs uppercase tracking-widest m-0">{toastMessage}</p>
          </div>
      )}
    </main>
  );
}

export default function CategoryViewer(props) {
    return (
        <Suspense fallback={
            <div className="flex-1 flex items-center justify-center min-h-[50vh]">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gold border-t-transparent"></div>
            </div>
        }>
            <CategoryViewerContent {...props} />
        </Suspense>
    );
}