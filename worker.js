// Quran Literacy Academy payments: runs on Cloudflare Workers (free plan).
// Routes:  GET /config   GET /check   POST /create   POST /webhook
// Secret:  PAYSTACK_SECRET_KEY (set in Cloudflare as a Secret, never in this file)

const SITE = 'https://quranliteracyacademy.com';
const ALLOWED_ORIGINS = [
  'https://quranliteracyacademy.com',
  'https://www.quranliteracyacademy.com',
  'https://quranliteracyacademy.netlify.app',
];

// Prices shown to families, and fixed conversion rates to Ghana cedis (1 USD = 13 GHS, 1 GBP = 17 GHS).
const CONFIG = {
  plans: {
    p2: { label: '2 days a week · 8 classes a month',  display: { GHS: 600,  USD: 70,  GBP: 70  } },
    p3: { label: '3 days a week · 12 classes a month', display: { GHS: 800,  USD: 110, GBP: 110 } },
    p4: { label: '4 days a week · 16 classes a month', display: { GHS: 1000, USD: 150, GBP: 150 } },
    p5: { label: '5 days a week · 20 classes a month', display: { GHS: 1200, USD: 180, GBP: 180 } },
  },
  ratesToGHS: { USD: 13, GBP: 17 },
  // "Pay any amount" (part payments): smallest and largest single payment, in the currency the family chose.
  custom: { label: 'Part payment (amount chosen by payer)', min: { GHS: 50, USD: 5, GBP: 5 }, max: { GHS: 6000, USD: 450, GBP: 350 } },
};

const enc = new TextEncoder();

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}
function json(request, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(request) },
  });
}
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const getSecret = (env) => String(env.PAYSTACK_SECRET_KEY || '').trim().replace(/^["']+|["']+$/g, '').trim();

// Amount in cedis charged at Paystack for a plan and the currency the family chose.
function chargeFor(cur, id) {
  const plan = CONFIG.plans[id];
  if (!plan) return null;
  if (cur === 'GHS') return plan.display.GHS;
  const rate = CONFIG.ratesToGHS[cur], price = plan.display[cur];
  if (!(rate > 0) || !(price > 0)) return null;
  return Math.round(price * rate * 100) / 100;
}

function publicConfig() {
  const out = { plans: {}, currencies: { GHS: {}, USD: {}, GBP: {} } };
  for (const [id, p] of Object.entries(CONFIG.plans)) {
    out.plans[id] = { label: p.label, display: p.display };
    for (const cur of Object.keys(out.currencies)) out.currencies[cur][id] = chargeFor(cur, id);
  }
  out.custom = CONFIG.custom;
  return out;
}

function selfCheck(env) {
  const k = getSecret(env);
  return {
    keyFound: k.length > 0,
    keyLooksRight: /^sk_(test|live)_/.test(k),
    mode: /^sk_test_/.test(k) ? 'test' : /^sk_live_/.test(k) ? 'live' : 'unknown',
    keyLength: k.length,
    paystackVariableNamesSeen: Object.keys(env).filter((n) => /paystack/i.test(n)).sort(),
  };
}

function randomHex(bytes) {
  const a = new Uint8Array(bytes); crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

async function createPayment(request, env) {
  const secret = getSecret(env);
  if (!secret) return json(request, 500, { error: 'Payments are not set up yet. Please pay through WhatsApp.' });

  let b;
  try { b = await request.json(); } catch (e) { return json(request, 400, { error: 'Bad request' }); }

  const plan = clean(b.plan, 10), currency = clean(b.currency, 5).toUpperCase();
  const name = clean(b.name, 80), student = clean(b.student, 80), whatsapp = clean(b.whatsapp, 30);
  const email = clean(b.email, 120).toLowerCase();

  const isCustom = plan === 'custom';
  if (!isCustom && !CONFIG.plans[plan]) return json(request, 400, { error: 'Please choose a plan.' });
  if (!['GHS', 'USD', 'GBP'].includes(currency)) return json(request, 400, { error: 'Please choose a currency.' });
  if (!name) return json(request, 400, { error: 'Please enter the payer name.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(request, 400, { error: 'Please enter a valid email address.' });

  let ghs, shown;
  if (isCustom) {
    const amt = Math.round(Number(b.amount) * 100) / 100, lo = CONFIG.custom.min[currency], hi = CONFIG.custom.max[currency];
    const sym = { GHS: 'GH₵', USD: '$', GBP: '£' }[currency];
    if (!Number.isFinite(amt) || amt < lo) return json(request, 400, { error: 'The smallest amount is ' + sym + lo + '.' });
    if (amt > hi) return json(request, 400, { error: 'The largest single payment is ' + sym + hi + '. Please message us on WhatsApp for more.' });
    shown = amt;
    ghs = currency === 'GHS' ? amt : Math.round(amt * CONFIG.ratesToGHS[currency] * 100) / 100;
  } else {
    shown = CONFIG.plans[plan].display[currency];
    ghs = chargeFor(currency, plan);
  }
  const planLabel = isCustom ? CONFIG.custom.label : CONFIG.plans[plan].label;
  if (!(ghs > 0)) return json(request, 503, { error: 'This currency is not available yet. Please contact us on WhatsApp.' });

  const reference = 'QLA-' + Date.now().toString(36).toUpperCase() + '-' + randomHex(4);
  const payload = {
    email,
    amount: Math.round(ghs * 100), // pesewas
    currency: 'GHS',
    reference,
    callback_url: SITE + '/payment-thanks',
    metadata: {
      plan, plan_label: planLabel,
      display_currency: currency, display_amount: shown, charge_ghs: ghs,
      payer_name: name, student_name: student, whatsapp,
      custom_fields: [
        { display_name: 'Plan', variable_name: 'plan', value: planLabel },
        { display_name: 'Student', variable_name: 'student', value: student || name },
      ],
    },
  };

  try {
    const res = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.status || !data.data || !data.data.authorization_url) {
      console.log('Paystack initialize failed', res.status, data && data.message);
      return json(request, 502, { error: 'We could not start the payment. Please try again or contact us on WhatsApp.' });
    }
    return json(request, 200, { url: data.data.authorization_url, reference });
  } catch (e) {
    console.log('Paystack initialize error', e && e.message);
    return json(request, 502, { error: 'We could not reach the payment service. Please try again.' });
  }
}

async function hmacSha512Hex(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function webhook(request, env) {
  const secret = getSecret(env);
  if (!secret) return new Response('Not configured', { status: 500 });
  const raw = await request.text();
  const sig = request.headers.get('x-paystack-signature') || '';
  if (!safeEqual(await hmacSha512Hex(secret, raw), sig)) return new Response('Invalid signature', { status: 401 });

  let evt;
  try { evt = JSON.parse(raw); } catch (e) { return new Response('Bad JSON', { status: 400 }); }
  if (evt.event !== 'charge.success' || !evt.data || !evt.data.reference) return new Response('ignored');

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
    console.log('verify error', reference, e && e.message);
    return new Response('verify error', { status: 500 }); // Paystack will retry
  }

  const m = tx.metadata || {};
  const expected = Number(m.charge_ghs);
  const good = tx.status === 'success' && tx.currency === 'GHS' && Number.isFinite(expected) && expected > 0
    && (!!CONFIG.plans[m.plan] || m.plan === 'custom') && tx.amount === Math.round(expected * 100);
  await notify(good ? 'paid' : 'CHECK MANUALLY', reference, tx, m);
  return new Response(good ? 'recorded' : 'flagged');
}

// Adds an entry to the Netlify form "payment-received" (emails info@ when notifications are on).
async function notify(status, reference, tx, m) {
  const body = new URLSearchParams({
    'form-name': 'payment-received', status, reference,
    payer_name: m.payer_name || '', student_name: m.student_name || '', whatsapp: m.whatsapp || '',
    email: (tx.customer && tx.customer.email) || '',
    plan: m.plan_label || m.plan || '',
    shown_to_customer: (m.display_currency || '') + ' ' + (m.display_amount || ''),
    charged: 'GHS ' + (tx.amount / 100).toFixed(2),
    paid_at: tx.paid_at || '',
  }).toString();
  try {
    await fetch(SITE + '/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  } catch (e) { console.log('notify error', e && e.message); }
  console.log('PAYMENT', status, reference, 'GHS', tx.amount / 100, m.payer_name || '');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request) });
    if (request.method === 'GET' && path === '/config') return json(request, 200, publicConfig());
    if (request.method === 'GET' && path === '/check') return json(request, 200, selfCheck(env));
    if (request.method === 'POST' && path === '/create') return createPayment(request, env);
    if (request.method === 'POST' && path === '/webhook') return webhook(request, env);
    if (request.method === 'GET' && path === '/') return new Response('Quran Literacy Academy payments are running.', { headers: { 'Content-Type': 'text/plain' } });
    return json(request, 404, { error: 'Not found' });
  },
};
