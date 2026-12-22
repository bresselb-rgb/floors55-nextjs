// src/app/api/proposal/respond/route.js
import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const APP_ID = 'floors55-admin';
const FIREBASE_PROJECT_ID = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'floors-55';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

const ADMIN_CC_EMAIL = 'admin@floors55pro.com';
const F55_DEFAULT_PHONE = '(503) 662-9230';

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getBearerToken(request) {
  const authHeader = request.headers.get('authorization') || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

function getStringField(docJson, fieldName) {
  const val = docJson?.fields?.[fieldName]?.stringValue;
  return typeof val === 'string' ? val.trim() : '';
}

function getBooleanField(docJson, fieldName) {
  const val = docJson?.fields?.[fieldName]?.booleanValue;
  return typeof val === 'boolean' ? val : undefined;
}

function getNumberField(mapFields, fieldName) {
  const raw = mapFields?.[fieldName];
  if (!raw) return 0;
  if (raw.doubleValue !== undefined) return Number(raw.doubleValue) || 0;
  if (raw.integerValue !== undefined) return Number(raw.integerValue) || 0;
  return 0;
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  return { stringValue: String(val) };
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

export async function POST(request) {
  try {
    const idToken = getBearerToken(request);
    const body = await request.json().catch(() => null);

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    const quoteId = String(body.quoteId || '').trim();
    const action = String(body.action || '').trim();
    const clientName = String(body.clientName || '').trim();
    const clientEmail = String(body.clientEmail || '').trim();
    const clientPhone = String(body.clientPhone || '').trim();
    const clientNote = String(body.clientNote || '').trim();

    if (!quoteId || quoteId.includes('/') || quoteId.includes('..') || quoteId.length > 128) {
      return NextResponse.json({ error: 'A valid proposal ID is required.' }, { status: 400 });
    }

    if (action !== 'approved' && action !== 'changes_requested') {
      return NextResponse.json(
        { error: 'Action must be either "approved" or "changes_requested".' },
        { status: 400 }
      );
    }

    if (action === 'approved' && !clientName) {
      return NextResponse.json(
        { error: 'Please type your full name to sign and approve this proposal.' },
        { status: 400 }
      );
    }

    if (action === 'changes_requested' && !clientNote) {
      return NextResponse.json(
        { error: 'Please include a short note describing the changes you would like.' },
        { status: 400 }
      );
    }

    const quotePath = `artifacts/${APP_ID}/public/data/pro_quotes/${encodeURIComponent(quoteId)}`;
    const quoteDoc = await getFirestoreDoc(quotePath, idToken);

    if (!quoteDoc) {
      return NextResponse.json({ error: 'Proposal not found.' }, { status: 404 });
    }

    const currentStatus = getStringField(quoteDoc, 'status').toLowerCase();
    if (currentStatus === 'approved') {
      return NextResponse.json(
        { error: 'This proposal has already been approved and cannot be overwritten.' },
        { status: 409 }
      );
    }

    const respondedAt = new Date().toISOString();
    const existingClientName = getStringField(quoteDoc, 'clientName');
    const projectName = getStringField(quoteDoc, 'projectName') || 'Flooring Project';
    const totalsFields = quoteDoc?.fields?.totals?.mapValue?.fields || {};
    const turnkeyRetail = getNumberField(totalsFields, 'turnkeyRetail');

    const updateFields = {
      status: toFirestoreValue(action),
      respondedAt: toFirestoreValue(respondedAt),
    };
    const updateMask = ['status', 'respondedAt'];

    if (action === 'approved') {
      updateFields.clientSignatureName = toFirestoreValue(clientName);
      updateMask.push('clientSignatureName');
    }

    if (clientNote) {
      updateFields.clientNote = toFirestoreValue(clientNote);
      updateMask.push('clientNote');
    }

    if (clientEmail || clientPhone) {
      const contactFields = {};
      if (clientEmail) contactFields.email = toFirestoreValue(clientEmail);
      if (clientPhone) contactFields.phone = toFirestoreValue(clientPhone);
      updateFields.clientContact = { mapValue: { fields: contactFields } };
      updateMask.push('clientContact');
    }

    const maskParams = updateMask.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
    const patchHeaders = { 'Content-Type': 'application/json' };
    if (idToken) patchHeaders.Authorization = `Bearer ${idToken}`;

    const patchRes = await fetch(`${FIRESTORE_BASE}/${quotePath}?${maskParams}`, {
      method: 'PATCH',
      headers: patchHeaders,
      body: JSON.stringify({ fields: updateFields }),
      cache: 'no-store',
    });

    if (!patchRes.ok) {
      const errText = await patchRes.text().catch(() => '');
      console.error('Firestore pro_quotes PATCH failed:', patchRes.status, errText);
      return NextResponse.json(
        { error: 'Unable to save your response right now. Please try again shortly.' },
        { status: 500 }
      );
    }

    // Resolve public-facing Pro contact info (never exposing wholesale cost fields)
    const proId = getStringField(quoteDoc, 'proId');
    const brand = getStringField(quoteDoc, 'brand');
    const brandOverride = getStringField(quoteDoc, 'brandOverride');
    const useCustomBranding = getBooleanField(quoteDoc, 'useCustomBranding');

    const isAbbey = brand === 'Abbey Carpet & Floor' || brandOverride === 'abbey';
    const isF55 = brand === 'Floors 55' || brandOverride === 'f55' || useCustomBranding === false;

    const proDoc = proId
      ? await getFirestoreDoc(`artifacts/${APP_ID}/public/data/users/${encodeURIComponent(proId)}`, idToken)
      : null;

    const proName = isAbbey
      ? 'Abbey Carpet & Floor'
      : isF55
        ? 'Floors 55 Pro'
        : getStringField(proDoc, 'business') ||
          getStringField(proDoc, 'displayName') ||
          getStringField(proDoc, 'name') ||
          'Your Flooring Professional';

    const rawProPhone =
      getStringField(proDoc, 'phone') ||
      getStringField(proDoc, 'businessPhone') ||
      getStringField(proDoc, 'cellPhone') ||
      getStringField(proDoc, 'contactPhone');

    const rawProEmail =
      getStringField(proDoc, 'email') ||
      getStringField(proDoc, 'businessEmail') ||
      getStringField(proDoc, 'contactEmail');

    const proPhone = rawProPhone || (isF55 || isAbbey ? F55_DEFAULT_PHONE : '');
    const proEmail = rawProEmail || (isF55 || isAbbey ? ADMIN_CC_EMAIL : '');

    // Best-effort email notification to the Pro (gracefully skips if SMTP env vars are missing)
    const notifyTo = proEmail || ADMIN_CC_EMAIL;
    const smtpHost = process.env.SMTP_HOST || 'smtp.gmail.com';
    const smtpPort = Number(process.env.SMTP_PORT || 465);
    const smtpUser = process.env.SMTP_USER;
    const smtpPass = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
    const fromName = process.env.SMTP_FROM_NAME || 'Floors 55 Pro';
    const fromEmail = process.env.SMTP_FROM_EMAIL || smtpUser;

    if (smtpUser && smtpPass && notifyTo) {
      try {
        const origin =
          request.headers.get('origin') ||
          (request.headers.get('host') ? `https://${request.headers.get('host')}` : 'https://www.floors55pro.com');
        const proposalUrl = `${origin}/proposal/${encodeURIComponent(quoteId)}`;

        const actionLabel = action === 'approved' ? 'Approved' : 'Changes Requested';
        const formattedTotal = turnkeyRetail.toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
        const displayClientName = clientName || existingClientName || 'Client';
        const subject = `Proposal ${actionLabel}: ${displayClientName} - ${projectName}`;

        const textLines = [
          `A client has responded to your proposal.`,
          ``,
          `Action: ${actionLabel}`,
          `Client Name: ${displayClientName}`,
          `Project / Room: ${projectName}`,
          `Total Amount: $${formattedTotal}`,
          action === 'approved' ? `Signature: ${clientName}` : null,
          clientEmail ? `Client Email: ${clientEmail}` : null,
          clientPhone ? `Client Phone: ${clientPhone}` : null,
          clientNote ? `Client Note: ${clientNote}` : null,
          ``,
          `View Proposal: ${proposalUrl}`,
        ].filter((line) => line !== null);

        const htmlBody = `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 640px; margin: 0 auto; color: #111827; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden;">
            <div style="background: #111827; padding: 20px 28px; border-bottom: 4px solid #c5a059;">
              <span style="font-size: 20px; font-weight: 900; letter-spacing: 1px; color: #ffffff;">FLOORS <span style="color: #c5a059;">55</span> PRO</span>
            </div>
            <div style="padding: 28px; font-size: 15px; line-height: 1.65; color: #1f2937;">
              <p style="margin-top: 0; font-weight: 700; font-size: 18px; color: ${action === 'approved' ? '#047857' : '#b45309'};">
                Proposal ${escapeHtml(actionLabel)}
              </p>
              <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;">
                <tr><td style="padding: 6px 0; color: #6b7280; width: 140px;">Client Name</td><td style="padding: 6px 0; font-weight: 600;">${escapeHtml(displayClientName)}</td></tr>
                <tr><td style="padding: 6px 0; color: #6b7280;">Project / Room</td><td style="padding: 6px 0; font-weight: 600;">${escapeHtml(projectName)}</td></tr>
                <tr><td style="padding: 6px 0; color: #6b7280;">Total Amount</td><td style="padding: 6px 0; font-weight: 700;">$${escapeHtml(formattedTotal)}</td></tr>
                ${action === 'approved' ? `<tr><td style="padding: 6px 0; color: #6b7280;">Signature</td><td style="padding: 6px 0; font-weight: 600;">${escapeHtml(clientName)}</td></tr>` : ''}
                ${clientEmail ? `<tr><td style="padding: 6px 0; color: #6b7280;">Client Email</td><td style="padding: 6px 0;">${escapeHtml(clientEmail)}</td></tr>` : ''}
                ${clientPhone ? `<tr><td style="padding: 6px 0; color: #6b7280;">Client Phone</td><td style="padding: 6px 0;">${escapeHtml(clientPhone)}</td></tr>` : ''}
              </table>
              ${clientNote ? `<div style="background: #f9fafb; border-left: 4px solid #c5a059; padding: 12px 16px; margin: 16px 0; border-radius: 4px;"><strong>Client Note:</strong><br>${escapeHtml(clientNote).replace(/\r?\n/g, '<br>')}</div>` : ''}
              <p style="margin: 24px 0 0 0;">
                <a href="${escapeHtml(proposalUrl)}" style="display: inline-block; background: #111827; color: #ffffff; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em;">View Proposal</a>
              </p>
            </div>
            <div style="background: #f9fafb; padding: 16px 28px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #6b7280;">
              Sent automatically by Floors 55 Pro &bull; <a href="https://www.floors55pro.com" style="color: #111827; font-weight: 600; text-decoration: none;">www.floors55pro.com</a>
            </div>
          </div>
        `;

        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: smtpPort,
          secure: smtpPort === 465,
          auth: { user: smtpUser, pass: smtpPass },
        });

        const mailOptions = {
          from: `"${fromName}" <${fromEmail}>`,
          to: notifyTo,
          subject,
          text: textLines.join('\n'),
          html: htmlBody,
        };

        if (clientEmail && clientEmail.includes('@')) {
          mailOptions.replyTo = clientEmail;
        }
        if (notifyTo.toLowerCase() !== ADMIN_CC_EMAIL) {
          mailOptions.cc = ADMIN_CC_EMAIL;
        }

        await transporter.sendMail(mailOptions);
      } catch (mailErr) {
        console.warn('Proposal response email notification failed (Firestore update succeeded):', mailErr?.message || mailErr);
      }
    } else {
      console.warn('SMTP_USER/SMTP_PASS not configured; skipping proposal response email notification.');
    }

    return NextResponse.json({
      ok: true,
      status: action,
      respondedAt,
      proPhone,
      proName,
      proEmail,
    });
  } catch (err) {
    console.error('Proposal respond API error:', err);
    return NextResponse.json(
      { error: err.message || 'Unexpected error submitting proposal response.' },
      { status: 500 }
    );
  }
}
