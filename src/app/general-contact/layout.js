// src/app/general-contact/layout.js
const BASE_URL = 'https://www.floors55pro.com';
const DEFAULT_OG_IMAGE = 'https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/images%2Fheros%2Fmain-hero.jpg?alt=media';

export const metadata = {
  title: 'Contact Our Flooring Team',
  description: 'Contact Floors 55 Pro in Portland or Lake Oswego for quotes, sample requests, on-site project measures, and Local Warehouse Will-Call support.',
  alternates: {
    canonical: `${BASE_URL}/general-contact`,
  },
  openGraph: {
    title: 'Contact Our Flooring Team | Floors 55 Pro',
    description: 'Contact Floors 55 Pro in Portland or Lake Oswego for quotes, sample requests, on-site project measures, and Local Warehouse Will-Call support.',
    url: `${BASE_URL}/general-contact`,
    type: 'website',
    images: [{ url: DEFAULT_OG_IMAGE, width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Contact Our Flooring Team | Floors 55 Pro',
    description: 'Contact Floors 55 Pro in Portland or Lake Oswego for quotes, sample requests, on-site project measures, and Local Warehouse Will-Call support.',
    images: [DEFAULT_OG_IMAGE],
  },
};

export default function GeneralContactLayout({ children }) {
  return children;
}
