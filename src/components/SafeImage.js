"use client";

import React, { useState, useEffect, useMemo } from 'react';
import Image from 'next/image';

const FIREBASE_HOST = 'https://firebasestorage.googleapis.com/';

function isOptimizableUrl(url) {
  return typeof url === 'string' && url.startsWith(FIREBASE_HOST);
}

/**
 * Drop-in Next.js <Image> wrapper with:
 * - Safe optimization strictly limited to firebasestorage.googleapis.com URLs
 *   (external Pro logos, data: URIs, and blob: URLs automatically pass unoptimized)
 * - Loop-free state-based fallback chain on error
 */
export default function SafeImage({
  src,
  fallbacks = [],
  alt = '',
  className = '',
  style,
  sizes,
  priority = false,
  loading,
  fill = true,
  width,
  height,
  onLoad,
  onAllFailed,
}) {
  const candidates = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const url of [src, ...fallbacks]) {
      if (url && typeof url === 'string' && !seen.has(url)) {
        seen.add(url);
        list.push(url);
      }
    }
    return list;
  }, [src, fallbacks]);

  const [idx, setIdx] = useState(0);

  // Reset fallback index whenever primary src changes
  useEffect(() => {
    setIdx(0);
  }, [src]);

  const activeSrc = candidates[idx];
  if (!activeSrc) return null;

  const handleError = () => {
    if (idx + 1 < candidates.length) {
      setIdx(idx + 1);
    } else if (onAllFailed) {
      onAllFailed();
    }
  };

  const imgProps = {
    src: activeSrc,
    alt,
    className,
    style,
    unoptimized: !isOptimizableUrl(activeSrc),
    priority,
    onError: handleError,
    onLoad,
  };

  // Next.js <Image> warns if loading="lazy" is set alongside priority
  if (!priority && loading) {
    imgProps.loading = loading;
  }

  if (fill) {
    imgProps.fill = true;
    imgProps.sizes = sizes || '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw';
  } else {
    imgProps.width = width;
    imgProps.height = height;
    if (sizes) imgProps.sizes = sizes;
  }

  return <Image {...imgProps} />;
}
