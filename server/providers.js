export async function request(url, options, provider, timeout = 12000) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) });
  if (!response.ok) {
    console.error(provider, response.status);
    throw Object.assign(new Error(`${provider} returned an error. Try again or check its configuration.`), { status: 502 });
  }
  return response;
}
export function json(body, headers = {}) {
  return { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) };
}
export async function razor(path, body) {
  const { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret } = process.env;
  if (!id?.startsWith('rzp_test_') || !secret)
    throw Object.assign(new Error('Razorpay test mode is not configured.'), { status: 503 });
  const headers = { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64') };
  return (await request('https://api.razorpay.com/v1/payment_links' + path,
    body ? json(body, headers) : { headers }, 'Razorpay')).json();
}
export async function notifyOrder(db, messaging, order, id) {
  const profile = (await db.doc(`users/${order.uid}`).get()).data() || {};
  const message = `AquaCart received your test order ${id}. Total: INR ${(order.amount / 100).toFixed(2)}.`;
  const env = process.env;
  const jobs = {};
  if (order.email && env.EMAILJS_SERVICE_ID && env.EMAILJS_TEMPLATE_ID && env.EMAILJS_PUBLIC_KEY && env.EMAILJS_PRIVATE_KEY) {
    jobs.email = request('https://api.emailjs.com/api/v1.0/email/send', json({
      service_id: env.EMAILJS_SERVICE_ID, template_id: env.EMAILJS_TEMPLATE_ID,
      user_id: env.EMAILJS_PUBLIC_KEY, accessToken: env.EMAILJS_PRIVATE_KEY,
      template_params: { to_email: order.email, order_id: id, message }
    }), 'EmailJS');
  }
  if (env.TEXTBEE_API_KEY) {
    jobs.sms = request('https://api.textbee.dev/api/v1/gateway/send-sms', json({
      recipients: ['+91' + order.phone], message,
      ...(env.TEXTBEE_DEVICE_ID ? { deviceId: env.TEXTBEE_DEVICE_ID } : {})
    }, { 'x-api-key': env.TEXTBEE_API_KEY, 'Idempotency-Key': id }), 'TextBee');
  }
  const tokens = Object.keys(profile.devices || {});
  if (tokens.length) jobs.push = messaging.sendEachForMulticast({
    tokens, notification: { title: 'Order confirmed', body: message },
    data: { orderId: id }
  }).then(result => {
    if (result.failureCount === tokens.length) throw new Error('Every FCM delivery failed.');
    return result;
  });
  const statuses = {};
  await Promise.all(Object.entries(jobs).map(async ([channel, job]) => {
    try { await job; statuses[channel] = 'accepted'; }
    catch { statuses[channel] = 'failed'; }
  }));
  return Object.fromEntries(['email','sms','push'].map(channel => [channel, statuses[channel] || 'unconfigured']));
}
