import { randomUUID } from 'node:crypto';
import { firebase } from '../server/firebase.js';
import { addressData, fail, field, quote, orderTransitions, serviceTransitions } from '../server/domain.js';
import { notifyOrder, razor } from '../server/providers.js';

function docId(value) {
  if (typeof value !== 'string' || !/^[\w-]{1,128}$/.test(value)) fail(400, 'Invalid record ID.');
  return value;
}
function roleCheck(profile, role) {
  if (profile?.role !== role) fail(403, 'This action requires a different account role.');
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });

  try {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) fail(401, 'Sign in first.');
    const { db, auth, messaging } = firebase();
    const identity = await auth.verifyIdToken(token).catch(() => fail(401, 'Sign in again.'));
    const uid = identity.uid;
    const userRef = db.doc(`users/${uid}`);
    const profile = (await userRef.get()).data();
    const { action, ...body } = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    let result;
    if (action === 'register') {
      const dealer = body.role === 'dealer';
      await db.runTransaction(async transaction => {
        const current = (await transaction.get(userRef)).data();
        if (current) return;
        transaction.create(userRef, {
          email: identity.email || '', name: field(body.name, 90, 'name'),
          role: dealer ? 'dealer' : 'customer', approval: dealer ? 'pending' : 'approved',
          company: dealer ? field(body.company, 120, 'business name') : '', createdAt: Date.now()
        });
      });
      result = { ok: true };
    } else {
      if (!profile) fail(403, 'Finish creating your profile.');
      if (action === 'profile') {
        await userRef.update({ name: field(body.name, 90, 'name') });
        result = { ok: true };
      } else if (action === 'push') {
        const token = field(body.token, 4096, 'device token', 20);
        await db.runTransaction(async transaction => {
          const current = (await transaction.get(userRef)).data();
          const devices = { ...current.devices, [token]: Date.now() };
          const entries = Object.entries(devices).sort((a,b) => b[1] - a[1]).slice(0,5);
          transaction.update(userRef, { devices: Object.fromEntries(entries) });
        });
        result = { ok: true };
      } else if (action === 'unpush') {
        const token = field(body.token, 4096, 'device token', 20);
        await db.runTransaction(async transaction => {
          const current = (await transaction.get(userRef)).data();
          const devices = { ...current.devices };
          delete devices[token];
          transaction.update(userRef, { devices });
        });
        result = { ok: true };
      } else if (action === 'dealer') {
        roleCheck(profile, 'admin');
        if (!['approved','rejected'].includes(body.approval)) fail(400, 'Invalid dealer decision.');
        const target = db.doc(`users/${docId(body.id)}`);
        await db.runTransaction(async transaction => {
          roleCheck((await transaction.get(target)).data(), 'dealer');
          transaction.update(target, { approval: body.approval, updatedAt: Date.now() });
        });
        result = { ok: true };
      } else if (['orderStatus','serviceStatus'].includes(action)) {
        roleCheck(profile, 'admin');
        const service = action === 'serviceStatus';
        const ref = db.doc(`${service ? 'services' : 'orders'}/${docId(body.id)}`);
        await db.runTransaction(async transaction => {
          const record = (await transaction.get(ref)).data();
          if (!record) fail(404, 'Record not found.');
          const transitions = service ? serviceTransitions : orderTransitions;
          if (!transitions[record.status]?.includes(body.status)) fail(409, 'Refresh to see the current status.');
          transaction.update(ref, { status: body.status, updatedAt: Date.now(), ...(service ?
            { adminNote: typeof body.note === 'string' ? body.note.trim().slice(0,400) : '' } : {}) });
        });
        result = { ok: true };
      } else if (action === 'book') {
        roleCheck(profile, 'customer');
        const date = field(body.date, 10, 'service date');
        const today = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata', year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
        const parsed = new Date(date + 'T00:00:00Z');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(+parsed) ||
          parsed.toISOString().slice(0,10) !== date || date < today) fail(400, 'Choose today or a future date.');
        const record = await db.collection('services').add({
          uid, email: profile.email, name: profile.name, ...addressData(body), date,
          issue: field(body.issue, 400, 'service details'), status: 'requested', createdAt: Date.now()
        });
        result = { id: record.id };
      } else if (action === 'checkout') {
        if (profile.role === 'admin' || profile.approval !== 'approved') fail(403, 'An approved store account is required.');
        const id = randomUUID();
        const order = {
          uid, role: profile.role, name: profile.name, email: profile.email,
          ...addressData(body), ...quote(body.items, profile.role), createdAt: Date.now()
        };
        const link = await razor('', {
          amount: order.amount, currency: 'INR', reference_id: id, accept_partial: false,
          description: 'AquaCart test order', notify: { sms: false, email: false }, reminder_enable: false,
          expire_by: Math.floor(Date.now() / 1000) + 3600
        });
        if (!link.id || !link.short_url?.startsWith('https://')) fail(502, 'Payment link was unavailable.');
        await db.doc(`attempts/${id}`).create({ ...order, linkId: link.id, url: link.short_url });
        result = { id, url: link.short_url };
      } else if (action === 'pending') {
        const attempts = await db.collection('attempts').where('uid','==',uid).get();
        result = attempts.docs.filter(doc => !doc.data().final).map(doc => ({
          id: doc.id, url: doc.data().url, createdAt: doc.data().createdAt, amount: doc.data().amount
        })).sort((a,b) => b.createdAt - a.createdAt);
      } else if (action === 'confirm') {
        const id = docId(body.id);
        const attemptRef = db.doc(`attempts/${id}`);
        const orderRef = db.doc(`orders/${id}`);
        const attempt = (await attemptRef.get()).data();
        if (!attempt || attempt.uid !== uid) fail(404, 'Checkout not found.');
        if (attempt.final === 'paid') return res.status(200).json({ id, status: 'paid' });
        const link = await razor('/' + encodeURIComponent(attempt.linkId));
        if (['cancelled','expired'].includes(link.status)) {
          await attemptRef.update({ final: link.status });
          return res.status(200).json({ id, status: link.status });
        }
        if (link.status !== 'paid') return res.status(200).json({ id, status: 'pending' });
        if (link.reference_id !== id || link.currency !== 'INR' ||
          link.amount !== attempt.amount || link.amount_paid !== attempt.amount) fail(409, 'Payment details did not match the order.');
        const { linkId, url, ...order } = attempt;
        const created = await db.runTransaction(async transaction => {
          if ((await transaction.get(orderRef)).exists) return false;
          transaction.create(orderRef, { ...order, status: 'paid', paidAt: Date.now(), paymentLinkId: linkId });
          transaction.update(attemptRef, { final: 'paid' });
          return true;
        });
        if (created) {
          try { await orderRef.update({ notifications: await notifyOrder(db, messaging, order, id) }); }
          catch { console.error('Order notification processing failed'); }
        }
        result = { id, status: 'paid' };
      } else fail(404, 'Unknown action.');
    }
    return res.status(200).json(result);
  } catch (error) {
    if (!error.status) console.error(error.code || error.name);
    return res.status(error.status || (error instanceof SyntaxError ? 400 : 500))
      .json({ error: error.status ? error.message : 'The server could not complete this action.' });
  }
}
