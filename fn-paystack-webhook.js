// Paystack calls this after a payment. We (1) check the signature, (2) ask Paystack to confirm the
// payment, (3) check the amount against our own price list, and only then (4) tell the academy.
const crypto = require('crypto');
const cfg = require('./pay-config.json');

const ok = (msg) => ({ statusCode: 200, body: msg || 'ok' });

function validSignature(raw, sig, secret) {
  if (!sig || !secret) return false;
  const h = crypto.createHmac('sha512', secret).update(raw).digest('hex');
  const a = Buffer.from(h), b = Buffer.from(String(sig));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

exports.handler = async (event) => {
  const secret = String(process.env.PAYSTACK_SECRET_KEY || '').trim().replace(/^["']+|["']+$/g, '').trim();
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method not allowed' };
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
  if (!validSignature(raw, event.headers['x-paystack-signature'], secret)) {
    return { statusCode: 401, body: 'Invalid signature' };
  }

  let evt;
  try { evt = JSON.parse(raw); } catch (e) { return { statusCode: 400, body: 'Bad JSON' }; }
  if (evt.event !== 'charge.success' || !evt.data || !evt.data.reference) return ok('ignored');

  const reference = evt.data.reference;
  let tx;
  try {
    const r = await fetch('https://api.paystack.co/transaction/verify/' + encodeURIComponent(reference), {
      headers: { Authorization: 'Bearer ' + secret },
    });
    const d = await r.json();
    if (!r.ok || !d.status) throw new Error('verify failed ' + r.status);
    tx = d.data;
  } catch (e) {
    console.error('verify error', reference, e && e.message);
    return { statusCode: 500, body: 'verify error' }; // Paystack will retry
  }

  const m = tx.metadata || {};
  // the cedi amount was fixed by our server when the payment was created and travels in Paystack's metadata
  const expected = Number(m.charge_ghs);
  const good = tx.status === 'success' && tx.currency === 'GHS' && Number.isFinite(expected) && expected > 0 && !!cfg.plans[m.plan] && tx.amount === Math.round(expected * 100);
  if (!good) {
    console.error('payment mismatch', reference, tx.status, tx.currency, tx.amount, expected);
    await notify({ status: 'CHECK MANUALLY', reference, tx, m });
    return ok('flagged');
  }
  await notify({ status: 'paid', reference, tx, m });
  return ok('recorded');
};

// Creates a submission in the Netlify form "payment-received", which emails info@ if notifications are on.
async function notify({ status, reference, tx, m }) {
  const site = (process.env.URL || 'https://quranliteracyacademy.com').replace(/\/$/, '');
  const body = new URLSearchParams({
    'form-name': 'payment-received',
    status, reference,
    payer_name: m.payer_name || '', student_name: m.student_name || '', whatsapp: m.whatsapp || '', email: (tx.customer && tx.customer.email) || '',
    plan: m.plan_label || m.plan || '',
    shown_to_customer: (m.display_currency || '') + ' ' + (m.display_amount || ''),
    charged: 'GHS ' + (tx.amount / 100).toFixed(2),
    paid_at: tx.paid_at || '',
  });
  try {
    await fetch(site + '/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  } catch (e) { console.error('notify error', e && e.message); }
  console.log('PAYMENT', status, reference, 'GHS', tx.amount / 100, m.payer_name || '');
}
