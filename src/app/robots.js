export default function robots() {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/admin.html',
        '/db-manager.html',
        '/my-account',
        '/proposal/',
        '/client/',
        '/order-sample',
      ],
    },
    sitemap: 'https://www.floors55pro.com/sitemap.xml',
  };
}