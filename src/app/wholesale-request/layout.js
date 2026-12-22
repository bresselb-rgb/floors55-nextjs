// src/app/wholesale-request/layout.js
const BASE_URL = 'https://www.floors55pro.com';
const DEFAULT_OG_IMAGE = 'https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/images%2Fheros%2Fmain-hero.jpg?alt=media';

export const metadata = {
  title: 'Apply for a Wholesale Trade Account',
  description: 'Request a Floors 55 Pro trade account for wholesale flooring pricing, dedicated rep support, white-label boards, and Local Warehouse Will-Call.',
  alternates: {
    canonical: `${BASE_URL}/wholesale-request`,
  },
  openGraph: {
    title: 'Apply for a Wholesale Trade Account | Floors 55 Pro',
    description: 'Request a Floors 55 Pro trade account for wholesale flooring pricing, dedicated rep support, white-label boards, and Local Warehouse Will-Call.',
    url: `${BASE_URL}/wholesale-request`,
    type: 'website',
    images: [{ url: DEFAULT_OG_IMAGE, width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Apply for a Wholesale Trade Account | Floors 55 Pro',
    description: 'Request a Floors 55 Pro trade account for wholesale flooring pricing, dedicated rep support, white-label boards, and Local Warehouse Will-Call.',
    images: [DEFAULT_OG_IMAGE],
  },
};

export default function WholesaleRequestLayout({ children }) {
  return children;
}
