// src/app/service-areas/layout.js
const BASE_URL = 'https://www.floors55pro.com';
const DEFAULT_OG_IMAGE = 'https://firebasestorage.googleapis.com/v0/b/floors-55.firebasestorage.app/o/images%2Fheros%2Fmain-hero.jpg?alt=media';

export const metadata = {
  title: 'Portland & SW WA Flooring Service Areas',
  description: 'Interactive map and trade flooring coverage across 15 Portland and SW Washington cities, with on-site measures and Local Warehouse Will-Call.',
  alternates: {
    canonical: `${BASE_URL}/service-areas`,
  },
  openGraph: {
    title: 'Portland & SW WA Flooring Service Areas | Floors 55 Pro',
    description: 'Interactive map and trade flooring coverage across 15 Portland and SW Washington cities, with on-site measures and Local Warehouse Will-Call.',
    url: `${BASE_URL}/service-areas`,
    type: 'website',
    images: [{ url: DEFAULT_OG_IMAGE, width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Portland & SW WA Flooring Service Areas | Floors 55 Pro',
    description: 'Interactive map and trade flooring coverage across 15 Portland and SW Washington cities, with on-site measures and Local Warehouse Will-Call.',
    images: [DEFAULT_OG_IMAGE],
  },
};

export default function ServiceAreasLayout({ children }) {
  return children;
}