// Creates a Paystack payment and returns the checkout address.
// GET  -> public price list (no secrets) for the pay page.
// POST -> { plan, currency, name, email, whatsapp, student } -> { url }
// The amount is ALWAYS taken from pay-config.json on the server, never from the browser.
const crypto = require('crypto');
const cfg = require('./pay-config.json');

const json = (status, body) => ({
  statusCode: status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});


// ---- Conversion (USD/GBP -> GHS) ----
// Fixed rates set by the academy in pay-config.json (ratesToGHS): 1 USD = 13 GHS, 1 GBP = 17 GHS.
// A fixed cedi amount for a plan in chargeGHS, if set, overrides the calculation.
async function chargeFor(cur, id) {
  const fixed = cfg.chargeGHS[cur] && cfg.chargeGHS[cur][id];
  if (typeof fixed === 'number' && fixed > 0) return fixed;
  if (cur === 'GHS') return null;
  const rate = cfg.ratesToGHS && cfg.ratesToGHS[cur];
  const price = cfg.plans[id] && cfg.plans[id].display[cur];
  if (!(rate > 0) || !(price > 0)) return null;
  return Math.round(price * rate * 100) / 100;
}
module.exports.chargeFor = chargeFor;


// Reads the Paystack key from Netlify's settings and ignores stray spaces or quote marks around it.
function getSecret() {
  return String(process.env.PAYSTACK_SECRET_KEY || '').trim().replace(/^["']+|["']+$/g, '').trim();
}
module.exports.getSecret = getSecret;

// Safe self-check: GET .../create-payment?check=1 says whether a key is found. It never shows the key.
function selfCheck() {
  const k = getSecret();
  return {
    keyFound: k.length > 0,
    keyLooksRight: /^sk_(test|live)_/.test(k),
    mode: /^sk_test_/.test(k) ? 'test' : /^sk_live_/.test(k) ? 'live' : 'unknown',
    keyLength: k.length,
    paystackVariableNamesSeen: Object.keys(process.env).filter((n) => /paystack/i.test(n)).sort(),
  };
}

const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

async function publicConfig() {
  const out = { plans: {}, currencies: {} };
  for (const [id, p] of Object.entries(cfg.plans)) out.plans[id] = { label: p.label, display: p.display };
  for (const cur of Object.keys(cfg.chargeGHS)) {
    out.currencies[cur] = {};
    for (const id of Object.keys(cfg.plans)) out.currencies[cur][id] = await chargeFor(cur, id); // GH₵ charged at Paystack
  }
  return out;
}

exports.handler = async (event) => {
  if (event.httpMethod === 'GET') {
    if (event.queryStringParameters && event.queryStringParameters.check) return json(200, selfCheck());
    return json(200, await publicConfig());
  }
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  const secret = getSecret();
  if (!secret) return json(500, { error: 'Payments are not set up yet. Please pay through WhatsApp.' });

  let b;
  try { b = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'Bad request' }); }

  const plan = clean(b.plan, 10), currency = clean(b.currency, 5).toUpperCase();
  const name = clean(b.name, 80), student = clean(b.student, 80), whatsapp = clean(b.whatsapp, 30);
  const email = clean(b.email, 120).toLowerCase();

  if (!cfg.plans[plan]) return json(400, { error: 'Please choose a plan.' });
  if (!cfg.chargeGHS[currency]) return json(400, { error: 'Please choose a currency.' });
  if (!name) return json(400, { error: 'Please enter the payer name.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(400, { error: 'Please enter a valid email address.' });

  const ghs = await chargeFor(currency, plan);
  if (typeof ghs !== 'number' || !(ghs > 0)) {
    return json(503, { error: 'This currency is not available yet. Please contact us on WhatsApp.' });
  }

  const reference = 'QLA-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const site = (process.env.URL || 'https://quranliteracyacademy.com').replace(/\/$/, '');

  const payload = {
    email,
    amount: Math.round(ghs * 100),          // pesewas
    currency: 'GHS',
    reference,
    callback_url: site + '/payment-thanks',
    metadata: {
      plan, plan_label: cfg.plans[plan].label,
      display_currency: currency, display_amount: cfg.plans[plan].display[currency], charge_ghs: ghs,
      payer_name: name, student_name: student, whatsapp,
      custom_fields: [
        { display_name: 'Plan', variable_name: 'plan', value: cfg.plans[plan].label },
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
      console.error('Paystack initialize failed', res.status, data && data.message);
      return json(502, { error: 'We could not start the payment. Please try again or contact us on WhatsApp.' });
    }
    return json(200, { url: data.data.authorization_url, reference });
  } catch (e) {
    console.error('Paystack initialize error', e && e.message);
    return json(502, { error: 'We could not reach the payment service. Please try again.' });
  }
};
