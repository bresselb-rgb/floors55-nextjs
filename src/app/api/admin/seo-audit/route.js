import { NextResponse } from 'next/server';
import crypto from 'crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_BASE_URL = 'https://www.floors55pro.com';
const LEGACY_PATTERNS = [
  { pattern: /491[-.\s]?1776/, severity: 'fail', label: 'Legacy Portland phone (503-491-1776) in live HTML' },
  { pattern: /673[-.\s]?1333/, severity: 'fail', label: 'Legacy Lake Oswego phone (503-673-1333) in live HTML' },
  { pattern: /312\s+Oswego\s+Pointe/i, severity: 'fail', label: 'Old Lake Oswego address (312 Oswego Pointe) in live HTML' },
  { pattern: /\b\d+Styles\s+Available/i, severity: 'warn', label: 'Missing space before "Styles Available" in JSX output' },
  { pattern: /[a-z0-9]\.\.\s+[A-Z0-9]/, severity: 'warn', label: 'Double period ("..") typo in copy or metadata' },
];

async function verifyAdminConsoleUser(request) {
  const authHeader = request.headers.get('authorization') || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!idToken) {
    return { ok: false, status: 401, error: 'Missing admin authorization token.' };
  }

  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyCSO1glwpfcl6zMsDsxalO1_zTW89qiTqI';
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'floors-55';

  const verifyRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );
  const verifyData = await verifyRes.json();
  const firebaseUser = verifyData?.users?.[0];
  if (!verifyRes.ok || !firebaseUser?.localId) {
    return { ok: false, status: 401, error: 'Invalid or expired admin session. Please sign in again.' };
  }

  const staffUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/artifacts/floors55-admin/public/data/staff/${firebaseUser.localId}`;
  const staffRes = await fetch(staffUrl, {
    headers: { Authorization: `Bearer ${idToken}` },
  });

  if (!staffRes.ok) {
    return { ok: false, status: 403, error: 'Access denied: Staff record not found.' };
  }

  const staffDoc = await staffRes.json();
  const fields = staffDoc.fields || {};
  const hasConsoleAccess =
    fields.hasConsoleAccess?.booleanValue === true ||
    (fields.hasConsoleAccess === undefined && fields.role?.stringValue === 'admin');

  if (!hasConsoleAccess) {
    return { ok: false, status: 403, error: 'Access denied: Console permission required.' };
  }

  return { ok: true, email: firebaseUser.email };
}

function decodeEntities(str = '') {
  return String(str)
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&bull;/gi, '•')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html = '') {
  return decodeEntities(String(html).replace(/<[^>]*>/g, ' '));
}

function extractMetaContent(headHtml, attrName, attrValue) {
  const tags = headHtml.match(/<meta\b[^>]*>/gi) || [];
  const attrRegex = new RegExp(`\\b${attrName}\\s*=\\s*["']${attrValue}["']`, 'i');
  for (const tag of tags) {
    if (attrRegex.test(tag)) {
      const contentMatch = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (contentMatch) return decodeEntities(contentMatch[1] ?? contentMatch[2] ?? '');
    }
  }
  return '';
}

function extractCanonical(headHtml) {
  const linkTags = headHtml.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    if (/\brel\s*=\s*["']canonical["']/i.test(tag)) {
      const hrefMatch = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (hrefMatch) return (hrefMatch[1] ?? hrefMatch[2] ?? '').trim();
    }
  }
  return '';
}

function classifyUrlGroup(urlStr) {
  try {
    const p = new URL(urlStr).pathname;
    if (p === '/' || p === '') return 'Core';
    if (p.startsWith('/category')) return 'Categories';
    if (p.startsWith('/service-areas')) return 'Service Areas';
    if (p.startsWith('/product/')) return 'Products';
    return 'Core';
  } catch {
    return 'Other';
  }
}

function checkSlugIssues(urlStr) {
  const issues = [];
  try {
    const u = new URL(urlStr);
    const segments = u.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] || '';
    if (last.includes('_')) {
      issues.push({
        severity: 'warn',
        code: 'SLUG_UNDERSCORE',
        msg: `Slug contains underscores ("${last}") — prefer hyphens`,
      });
    }
    const parts = last.toLowerCase().split(/[-_]+/).filter(Boolean);
    for (let i = 1; i < parts.length; i++) {
      if (parts[i].length > 2 && parts[i] === parts[i - 1]) {
        issues.push({
          severity: 'warn',
          code: 'SLUG_DUPLICATE',
          msg: `Repeated word "${parts[i]}" in slug`,
        });
        break;
      }
    }
  } catch {}
  return issues;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function auditSingleUrl(targetUrl) {
  const started = Date.now();
  const issues = [];
  const group = classifyUrlGroup(targetUrl);

  try {
    const res = await fetchWithTimeout(targetUrl, {
      redirect: 'follow',
      headers: {
        'User-Agent': 'Floors55Pro-SEO-Auditor/1.0 (+https://www.floors55pro.com)',
        Accept: 'text/html,application/xhtml+xml',
      },
      cache: 'no-store',
    });

    const ms = Date.now() - started;
    const status = res.status;
    const finalUrl = res.url || targetUrl;
    const xRobots = res.headers.get('x-robots-tag') || '';
    const html = await res.text();

    if (status >= 400) {
      issues.push({ severity: 'fail', code: `HTTP_${status}`, msg: `Returned HTTP ${status}` });
    } else if (finalUrl.replace(/\/$/, '') !== targetUrl.replace(/\/$/, '')) {
      issues.push({ severity: 'warn', code: 'REDIRECTED', msg: `Redirects to ${finalUrl}` });
    }

    if (ms > 2500) {
      issues.push({ severity: 'warn', code: 'SLOW_TTFB', msg: `Slow response (${ms} ms)` });
    }

    const headMatch = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
    const headHtml = headMatch ? headMatch[1] : html.slice(0, 20000);

    const titleMatch = headHtml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripTags(titleMatch[1]) : '';
    const description = extractMetaContent(headHtml, 'name', 'description');
    const metaRobots = extractMetaContent(headHtml, 'name', 'robots');
    const ogImage = extractMetaContent(headHtml, 'property', 'og:image');
    const canonical = extractCanonical(headHtml);

    const bodyClean = html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
    const h1Matches = [...bodyClean.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
    const h1Count = h1Matches.length;
    const h1 = h1Count > 0 ? stripTags(h1Matches[0][1]) : '';

    const ldMatches = [
      ...html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
    ];
    const schemaTypes = [];
    for (const m of ldMatches) {
      try {
        const parsed = JSON.parse(m[1].trim());
        const items = Array.isArray(parsed) ? parsed : parsed['@graph'] ? parsed['@graph'] : [parsed];
        for (const item of items) {
          if (item && item['@type']) {
            const t = Array.isArray(item['@type']) ? item['@type'].join(', ') : item['@type'];
            if (!schemaTypes.includes(t)) schemaTypes.push(t);
          }
        }
      } catch {
        issues.push({ severity: 'fail', code: 'INVALID_SCHEMA', msg: 'Broken JSON-LD structured data syntax' });
      }
    }

    if (!title) {
      issues.push({ severity: 'fail', code: 'MISSING_TITLE', msg: 'Missing <title> tag' });
    } else {
      if (title.length > 60) {
        issues.push({ severity: 'warn', code: 'TITLE_LONG', msg: `Title is ${title.length} chars (>60 truncates in Google)` });
      } else if (title.length < 25) {
        issues.push({ severity: 'warn', code: 'TITLE_SHORT', msg: `Title is short (${title.length} chars)` });
      }
    }

    if (!description) {
      issues.push({ severity: 'fail', code: 'MISSING_DESC', msg: 'Missing <meta name="description">' });
    } else {
      if (description.length > 160) {
        issues.push({ severity: 'warn', code: 'DESC_LONG', msg: `Meta description is ${description.length} chars (>160 truncates)` });
      } else if (description.length < 65) {
        issues.push({ severity: 'warn', code: 'DESC_SHORT', msg: `Meta description is short (${description.length} chars)` });
      }
    }

    if (!canonical) {
      issues.push({ severity: 'warn', code: 'MISSING_CANONICAL', msg: 'Missing <link rel="canonical">' });
    } else {
      if (/^https?:\/\/floors55pro\.com(\/|$)/i.test(canonical)) {
        issues.push({ severity: 'fail', code: 'NON_WWW_CANONICAL', msg: `Non-www canonical (${canonical})` });
      } else {
        const normCanon = canonical.replace(/\/$/, '');
        const normTarget = finalUrl.split('?')[0].replace(/\/$/, '');
        if (normCanon && normCanon !== normTarget) {
          issues.push({ severity: 'warn', code: 'CANONICAL_MISMATCH', msg: `Canonical points to ${canonical}` });
        }
      }
    }

    if (h1Count === 0) {
      issues.push({ severity: 'fail', code: 'MISSING_H1', msg: 'Missing <h1> heading' });
    } else if (h1Count > 1) {
      issues.push({ severity: 'warn', code: 'MULTI_H1', msg: `${h1Count} <h1> headings on page (keep 1)` });
    }

    const isNoindex = `${metaRobots} ${xRobots}`.toLowerCase().includes('noindex');
    const isUtilityPath = /\/(admin\.html|db-manager\.html|order-sample)/i.test(targetUrl);
    if (isNoindex && !isUtilityPath) {
      issues.push({ severity: 'fail', code: 'UNEXPECTED_NOINDEX', msg: 'Public page is marked noindex' });
    }

    if (!ogImage && !isUtilityPath) {
      issues.push({ severity: 'warn', code: 'MISSING_OG_IMAGE', msg: 'Missing og:image social preview tag' });
    }

    issues.push(...checkSlugIssues(targetUrl));
    for (const check of LEGACY_PATTERNS) {
      if (check.pattern.test(bodyClean) || check.pattern.test(headHtml)) {
        issues.push({ severity: check.severity, code: 'CONTENT_HYGIENE', msg: check.label });
      }
    }

    const failCount = issues.filter((i) => i.severity === 'fail').length;
    const warnCount = issues.filter((i) => i.severity === 'warn').length;
    const score = Math.max(0, 100 - failCount * 25 - warnCount * 8);
    const health = failCount > 0 ? 'fail' : warnCount > 0 ? 'warn' : 'pass';

    return {
      url: targetUrl,
      group,
      status,
      ms,
      title,
      titleLen: title.length,
      description,
      descLen: description.length,
      canonical,
      h1,
      h1Count,
      ogImage: Boolean(ogImage),
      schemaTypes,
      isNoindex,
      score,
      health,
      issues,
    };
  } catch (err) {
    return {
      url: targetUrl,
      group,
      status: 0,
      ms: Date.now() - started,
      title: '',
      titleLen: 0,
      description: '',
      descLen: 0,
      canonical: '',
      h1: '',
      h1Count: 0,
      ogImage: false,
      schemaTypes: [],
      isNoindex: false,
      score: 0,
      health: 'fail',
      issues: [
        {
          severity: 'fail',
          code: 'FETCH_ERROR',
          msg: err.name === 'AbortError' ? 'Request timed out (>9s)' : err.message || 'Fetch failed',
        },
      ],
    };
  }
}

async function getGscAccessToken() {
  let clientEmail = process.env.GSC_CLIENT_EMAIL || '';
  let privateKey = process.env.GSC_PRIVATE_KEY || '';

  if (process.env.GSC_SERVICE_ACCOUNT_JSON) {
    try {
      const parsed = JSON.parse(process.env.GSC_SERVICE_ACCOUNT_JSON);
      clientEmail = parsed.client_email || clientEmail;
      privateKey = parsed.private_key || privateKey;
    } catch {}
  }

  if (!clientEmail || !privateKey) return null;
  privateKey = privateKey.replace(/\\n/g, '\n');

  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/webmasters.readonly',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  ).toString('base64url');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  const signature = signer.sign(privateKey, 'base64url');
  const assertion = `${header}.${payload}.${signature}`;

  const tokenRes = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    const errData = await tokenRes.json().catch(() => ({}));
    throw new Error(errData.error_description || 'GSC token exchange failed.');
  }
  const tokenData = await tokenRes.json();
  return tokenData.access_token || null;
}

async function fetchGscOverview(token) {
  const candidates = [
    process.env.GSC_SITE_URL,
    'sc-domain:floors55pro.com',
    'https://www.floors55pro.com/',
  ].filter(Boolean);

  const end = new Date();
  end.setDate(end.getDate() - 2);
  const start = new Date(end);
  start.setDate(start.getDate() - 27);
  const fmt = (d) => d.toISOString().slice(0, 10);

  for (const siteUrl of candidates) {
    const encoded = encodeURIComponent(siteUrl);
    const queryEndpoint = `https://www.googleapis.com/webmasters/v3/sites/${encoded}/searchAnalytics/query`;

    const [totalsRes, queriesRes, pagesRes] = await Promise.all([
      fetchWithTimeout(queryEndpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate: fmt(start), endDate: fmt(end) }),
      }),
      fetchWithTimeout(queryEndpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate: fmt(start), endDate: fmt(end), dimensions: ['query'], rowLimit: 25 }),
      }),
      fetchWithTimeout(queryEndpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate: fmt(start), endDate: fmt(end), dimensions: ['page'], rowLimit: 250 }),
      }),
    ]);

    if (totalsRes.ok) {
      const totalsJson = await totalsRes.json();
      const queriesJson = queriesRes.ok ? await queriesRes.json() : {};
      const pagesJson = pagesRes.ok ? await pagesRes.json() : {};
      const tRow = totalsJson.rows?.[0] || { clicks: 0, impressions: 0, ctr: 0, position: 0 };

      return {
        connected: true,
        siteUrl,
        dateRange: `${fmt(start)} to ${fmt(end)}`,
        totals: {
          clicks: tRow.clicks || 0,
          impressions: tRow.impressions || 0,
          ctr: Number(((tRow.ctr || 0) * 100).toFixed(2)),
          position: Number((tRow.position || 0).toFixed(1)),
        },
        topQueries: (queriesJson.rows || []).map((r) => ({
          query: r.keys?.[0] || '',
          clicks: r.clicks || 0,
          impressions: r.impressions || 0,
          ctr: Number(((r.ctr || 0) * 100).toFixed(1)),
          position: Number((r.position || 0).toFixed(1)),
        })),
        pageMetrics: (pagesJson.rows || []).reduce((acc, r) => {
          const u = r.keys?.[0];
          if (u) {
            acc[u] = {
              clicks: r.clicks || 0,
              impressions: r.impressions || 0,
              position: Number((r.position || 0).toFixed(1)),
            };
          }
          return acc;
        }, {}),
      };
    }
  }

  return {
    connected: false,
    reason: 'Service Account authenticated, but needs User permission added in Google Search Console.',
  };
}

async function runSiteHealthChecks(baseUrl) {
  const checks = [];
  const urls = [];

  try {
    const smRes = await fetchWithTimeout(`${baseUrl}/sitemap.xml`, { cache: 'no-store' });
    const smXRobots = smRes.headers.get('x-robots-tag') || '';
    const smXml = await smRes.text();

    if (smRes.ok) {
      const locs = [...smXml.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map((m) => decodeEntities(m[1]));
      for (const loc of locs) {
        if (!loc.endsWith('.xml') && !urls.includes(loc)) urls.push(loc);
      }
      checks.push({
        label: 'XML Sitemap (/sitemap.xml)',
        status: 'pass',
        detail: `${urls.length} URLs discovered`,
      });
      checks.push({
        label: 'Sitemap SERP Hygiene (X-Robots-Tag)',
        status: smXRobots.toLowerCase().includes('noindex') ? 'pass' : 'warn',
        detail: smXRobots.toLowerCase().includes('noindex')
          ? 'X-Robots-Tag: noindex active'
          : 'Missing X-Robots-Tag: noindex (raw XML can appear in SERPs)',
      });
    } else {
      checks.push({ label: 'XML Sitemap (/sitemap.xml)', status: 'fail', detail: `HTTP ${smRes.status}` });
    }
  } catch (e) {
    checks.push({ label: 'XML Sitemap (/sitemap.xml)', status: 'fail', detail: e.message || 'Unreachable' });
  }

  try {
    const rbRes = await fetchWithTimeout(`${baseUrl}/robots.txt`, { cache: 'no-store' });
    const rbTxt = await rbRes.text();
    if (rbRes.ok) {
      const blocksAdmin = /Disallow:\s*\/admin\.html/i.test(rbTxt);
      checks.push({
        label: 'Robots.txt Admin Disallow',
        status: blocksAdmin ? 'pass' : 'warn',
        detail: blocksAdmin ? 'Blocks /admin.html from crawlers' : 'Add Disallow: /admin.html & /db-manager.html to robots.txt',
      });
    } else {
      checks.push({ label: 'Robots.txt', status: 'fail', detail: `HTTP ${rbRes.status}` });
    }
  } catch (e) {
    checks.push({ label: 'Robots.txt', status: 'fail', detail: e.message || 'Unreachable' });
  }

  try {
    const adRes = await fetchWithTimeout(`${baseUrl}/admin.html`, { cache: 'no-store' });
    const adHtml = await adRes.text();
    const adRobots = extractMetaContent(adHtml.slice(0, 4000), 'name', 'robots');
    const hasNoindex = adRobots.toLowerCase().includes('noindex');
    checks.push({
      label: 'Admin Console Noindex Shield',
      status: hasNoindex ? 'pass' : 'warn',
      detail: hasNoindex ? 'admin.html has noindex, nofollow' : 'admin.html is missing <meta name="robots" content="noindex">',
    });
  } catch {}

  try {
    const nonWww = baseUrl.replace('://www.', '://');
    if (nonWww !== baseUrl) {
      const nwRes = await fetchWithTimeout(nonWww, { redirect: 'manual', cache: 'no-store' });
      const loc = nwRes.headers.get('location') || '';
      const isGoodRedirect = [301, 308].includes(nwRes.status) && loc.includes('www.floors55pro.com');
      checks.push({
        label: 'Canonical Domain Redirect (non-www → www)',
        status: isGoodRedirect ? 'pass' : 'warn',
        detail: isGoodRedirect ? `HTTP ${nwRes.status} → ${loc}` : `Returned HTTP ${nwRes.status} (${loc || 'no redirect'})`,
      });
    }
  } catch {}

  if (urls.length === 0) {
    urls.push(`${baseUrl}/`, `${baseUrl}/locations`, `${baseUrl}/category`, `${baseUrl}/service-areas`);
  }

  return { urls, checks };
}

export async function POST(request) {
  try {
    const authCheck = await verifyAdminConsoleUser(request);
    if (!authCheck.ok) {
      return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
    }

    const body = await request.json().catch(() => ({}));
    const action = body.action || 'discover';
    const baseUrl = (body.baseUrl || process.env.SEO_AUDIT_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '');

    if (action === 'discover') {
      const { urls, checks } = await runSiteHealthChecks(baseUrl);

      let gsc = {
        connected: false,
        reason: 'Add GSC_CLIENT_EMAIL & GSC_PRIVATE_KEY in .env.local / Vercel to unlock 28-day Search Console clicks, queries & live Googlebot crawl timestamps.',
      };
      try {
        const token = await getGscAccessToken();
        if (token) {
          gsc = await fetchGscOverview(token);
        }
      } catch (gscErr) {
        gsc = { connected: false, reason: `GSC Auth Error: ${gscErr.message}` };
      }

      return NextResponse.json({ ok: true, baseUrl, urls, checks, gsc });
    }

    if (action === 'audit_batch') {
      const batchUrls = Array.isArray(body.urls) ? body.urls.slice(0, 15) : [];
      const results = await Promise.all(batchUrls.map((u) => auditSingleUrl(u)));
      return NextResponse.json({ ok: true, results });
    }

    if (action === 'inspect_url') {
      const rawUrl = String(body.url || '').trim();
      if (!rawUrl) {
        return NextResponse.json({ error: 'Please enter a URL to inspect.' }, { status: 400 });
      }
      const fullUrl = rawUrl.startsWith('http') ? rawUrl : `${baseUrl}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
      const pageAudit = await auditSingleUrl(fullUrl);

      let gscInspection = null;
      try {
        const token = await getGscAccessToken();
        if (token) {
          const siteCandidates = [
            process.env.GSC_SITE_URL,
            'sc-domain:floors55pro.com',
            'https://www.floors55pro.com/',
          ].filter(Boolean);

          for (const siteUrl of siteCandidates) {
            const inspRes = await fetchWithTimeout('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ inspectionUrl: fullUrl, siteUrl }),
            });
            if (inspRes.ok) {
              const inspData = await inspRes.json();
              const idx = inspData.inspectionResult?.indexStatusResult || {};
              gscInspection = {
                verdict: idx.verdict || 'UNKNOWN',
                coverageState: idx.coverageState || 'N/A',
                lastCrawlTime: idx.lastCrawlTime || null,
                googleCanonical: idx.googleCanonical || '',
                pageFetchState: idx.pageFetchState || '',
              };
              break;
            }
          }
        }
      } catch {}

      return NextResponse.json({ ok: true, pageAudit, gscInspection });
    }

    return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err) {
    console.error('SEO Audit API error:', err);
    return NextResponse.json({ error: err.message || 'SEO Audit failed.' }, { status: 500 });
  }
}