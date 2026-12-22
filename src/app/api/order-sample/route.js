// src/app/api/order-sample/route.js
import { NextResponse } from 'next/server';
import crypto from 'crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const APP_ID = 'floors55-admin';
const FIREBASE_PROJECT_ID = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'floors-55';
const FIREBASE_API_KEY =
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyCSO1glwpfcl6zMsDsxalO1_zTW89qiTqI';

const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

// Lightweight in-memory duplicate suppression (60s window per server instance)
const recentSubmissions = new Map();
const DEDUP_WINDOW_MS = 60 * 1000;

function cleanupRecentSubmissions(now) {
  for (const [key, ts] of recentSubmissions.entries()) {
    if (now - ts > DEDUP_WINDOW_MS) {
      recentSubmissions.delete(key);
    }
  }
}

function getBearerToken(request) {
  const authHeader = request.headers.get('authorization') || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

async function lookupFirebaseUser(idToken) {
  if (!idToken) return null;
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
      cache: 'no-store',
    }
  );
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  return data?.users?.[0] || null;
}

async function getFirestoreDoc(relativePath, idToken) {
  const headers = idToken ? { Authorization: `Bearer ${idToken}` } : {};
  const res = await fetch(`${FIRESTORE_BASE}/${relativePath}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

function getStringField(docJson, fieldName) {
  const val = docJson?.fields?.[fieldName]?.stringValue;
  return typeof val === 'string' ? val.trim() : '';
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  return { stringValue: String(val) };
}

async function verifyAccess(idToken, referral) {
  // 1. Check authenticated, non-anonymous Pro or Staff user
  const firebaseUser = await lookupFirebaseUser(idToken);
  const isRealAccount =
    Boolean(firebaseUser?.localId) &&
    Boolean(firebaseUser?.email) &&
    Array.isArray(firebaseUser?.providerUserInfo) &&
    firebaseUser.providerUserInfo.length > 0;

  if (isRealAccount) {
    const uid = firebaseUser.localId;
    const [staffDoc, userDoc] = await Promise.all([
      getFirestoreDoc(`artifacts/${APP_ID}/public/data/staff/${encodeURIComponent(uid)}`, idToken),
      getFirestoreDoc(`artifacts/${APP_ID}/public/data/users/${encodeURIComponent(uid)}`, idToken),
    ]);

    if (staffDoc) {
      return {
        ok: true,
        authType: 'staff',
        verifiedBy: uid,
        proId: uid,
        proPartner: getStringField(userDoc, 'business') || 'Floors 55 Staff',
        referralType: null,
        referralId: null,
      };
    }

    if (userDoc) {
      return {
        ok: true,
        authType: 'pro',
        verifiedBy: uid,
        proId: uid,
        proPartner: getStringField(userDoc, 'business') || firebaseUser.email,
        referralType: null,
        referralId: null,
      };
    }
  }

  // 2. Otherwise verify a Pro referral document directly in Firestore
  if (referral && typeof referral === 'object') {
    const refType = String(referral.type || '').trim();
    const refId = String(referral.refId || referral.id || '').trim();
    const proId = String(referral.proId || '').trim();

    if (refType === 'client_board' && refId) {
      const boardDoc = await getFirestoreDoc(
        `artifacts/${APP_ID}/public/data/client_boards/${encodeURIComponent(refId)}`,
        idToken
      );
      if (boardDoc) {
        const boardProId = getStringField(boardDoc, 'proId') || proId || null;
        const brand =
          getStringField(boardDoc, 'businessName') ||
          String(referral.brand || '').trim() ||
          'Pro Client Board';
        return {
          ok: true,
          authType: 'referral',
          verifiedBy: `client_board:${refId}`,
          proId: boardProId,
          proPartner: brand,
          referralType: 'client_board',
          referralId: refId,
        };
      }
    }

    if (refType === 'proposal' && refId) {
      const propDoc = await getFirestoreDoc(
        `artifacts/${APP_ID}/public/data/pro_quotes/${encodeURIComponent(refId)}`,
        idToken
      );
      if (propDoc) {
        const propProId = getStringField(propDoc, 'proId') || proId || null;
        const brand =
          getStringField(propDoc, 'brand') ||
          String(referral.brand || '').trim() ||
          'Pro Proposal';
        return {
          ok: true,
          authType: 'referral',
          verifiedBy: `proposal:${refId}`,
          proId: propProId,
          proPartner: brand,
          referralType: 'proposal',
          referralId: refId,
        };
      }
    }

    if (refType === 'short_link' && refId) {
      const shortDoc = await getFirestoreDoc(
        `artifacts/${APP_ID}/public/data/short_links/${encodeURIComponent(refId)}`,
        idToken
      );
      if (shortDoc) {
        return {
          ok: true,
          authType: 'referral',
          verifiedBy: `short_link:${refId}`,
          proId: proId || null,
          proPartner: String(referral.brand || '').trim() || 'Shared Pro Link',
          referralType: 'short_link',
          referralId: refId,
        };
      }
    }

    if ((refType === 'pro_link' || !refType) && proId) {
      const proDoc = await getFirestoreDoc(
        `artifacts/${APP_ID}/public/data/users/${encodeURIComponent(proId)}`,
        idToken
      );
      if (proDoc) {
        return {
          ok: true,
          authType: 'referral',
          verifiedBy: `pro_link:${proId}`,
          proId,
          proPartner: getStringField(proDoc, 'business') || 'Floors 55 Pro Partner',
          referralType: 'pro_link',
          referralId: proId,
        };
      }
    }
  }

  return { ok: false };
}

export async function POST(request) {
  try {
    const idToken = getBearerToken(request);
    if (!idToken) {
      return NextResponse.json(
        { error: 'Authentication or a verified Pro referral is required to order physical samples.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    const product = String(body.product || '').trim();
    const color = String(body.color || '').trim();
    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim();
    const street = String(body.street || '').trim();
    const city = String(body.city || '').trim();
    const state = String(body.state || '').trim();
    const zip = String(body.zip || '').trim();

    if (!product || !color || !name || !phone || !email || !street || !city || !state || !zip) {
      return NextResponse.json(
        { error: 'Please complete all required product, contact, and shipping fields.' },
        { status: 400 }
      );
    }

    // Verify caller is an authenticated Pro/Staff user OR holds a verified Pro referral in Firestore
    const access = await verifyAccess(idToken, body.referral);
    if (!access.ok) {
      return NextResponse.json(
        {
          error:
            'Physical sample ordering is reserved for Floors 55 Pro trade partners and clients referred via a verified Pro link.',
        },
        { status: 403 }
      );
    }

    // Duplicate suppression: block identical email+product+color+zip orders within 60 seconds
    const now = Date.now();
    cleanupRecentSubmissions(now);
    const dedupKey = crypto
      .createHash('sha256')
      .update(`${email.toLowerCase()}|${product.toLowerCase()}|${color.toLowerCase()}|${zip.toLowerCase()}`)
      .digest('hex');

    if (recentSubmissions.has(dedupKey)) {
      return NextResponse.json(
        {
          error:
            'This sample request was just submitted. Please wait a minute before submitting another identical order.',
          duplicate: true,
        },
        { status: 409 }
      );
    }

    recentSubmissions.set(dedupKey, now);

    const formattedAddress = `${street}\n${city}, ${state} ${zip}`;
    const proPartner = access.proPartner || (body.proPartner ? String(body.proPartner).trim() : null);

    const firestorePayload = {
      fields: {
        name: toFirestoreValue(name),
        phone: toFirestoreValue(phone),
        email: toFirestoreValue(email),
        product: toFirestoreValue(product),
        color: toFirestoreValue(color),
        address: toFirestoreValue(formattedAddress),
        proPartner: toFirestoreValue(proPartner),
        proId: toFirestoreValue(access.proId),
        authType: toFirestoreValue(access.authType),
        verifiedBy: toFirestoreValue(access.verifiedBy),
        referralType: toFirestoreValue(access.referralType),
        referralId: toFirestoreValue(access.referralId),
        status: toFirestoreValue('new'),
        timestamp: { timestampValue: new Date().toISOString() },
      },
    };

    const createRes = await fetch(
      `${FIRESTORE_BASE}/artifacts/${APP_ID}/public/data/sample_requests`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(firestorePayload),
        cache: 'no-store',
      }
    );

    if (!createRes.ok) {
      recentSubmissions.delete(dedupKey);
      const errText = await createRes.text().catch(() => '');
      console.error('Firestore sample_requests write failed:', createRes.status, errText);
      return NextResponse.json(
        { error: 'Unable to save sample request right now. Please try again or call (503) 662-9230.' },
        { status: 500 }
      );
    }

    const createdDoc = await createRes.json().catch(() => ({}));
    const docId = createdDoc?.name ? createdDoc.name.split('/').pop() : null;

    return NextResponse.json({
      ok: true,
      id: docId,
      authType: access.authType,
    });
  } catch (err) {
    console.error('Order Sample API error:', err);
    return NextResponse.json(
      { error: err.message || 'Unexpected error submitting sample request.' },
      { status: 500 }
    );
  }
}
