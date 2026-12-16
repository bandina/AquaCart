import './style.css';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { Browser } from '@capacitor/browser';
import { PushNotifications } from '@capacitor/push-notifications';
import { backend, demo } from './backend.js';
import { catalog, categories, minimum, productById, productPrice } from './catalog.js';
import { orderTransitions, serviceTransitions } from '../server/domain.js';

const root = document.querySelector('#app');
const store = backend();
const adminPage = new URLSearchParams(location.search).has('admin');
const native = Capacitor.isNativePlatform();
const state = { ready:false, view: 'shop', category:'All', search:'', orders:[], services:[], users:[],
  cart:{}, mode:'login', loginRole:adminPage ? 'admin' : 'customer', pin:null, pending:[], adminTab:'orders' };
const money = new Intl.NumberFormat('en-IN',{ style:'currency',currency:'INR',maximumFractionDigits:0 });
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const label = value => String(value || '').replace(/^./, c => c.toUpperCase());
const stamp = value => value ? new Date(value).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}) : '';
const role = () => state.profile?.role || 'customer';
const cartKey = () => 'aquacart-cart:' + state.user?.uid;
let profileStop, subscriptions = [], currentMap, currentMarker, timer, deviceToken, toastTimer;
let checking = false;
document.documentElement.dataset.theme = localStorage.getItem('aqua-theme') || 'light';
function toast(message) {
  const el = document.querySelector('#toast');
  el.textContent = message;
  el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'),4300);
}
function stopWatching() {
  subscriptions.forEach(stop => stop());
  subscriptions = [];
}
function watchCollections() {
  stopWatching();
  if (!state.profile) return;
  const uid = role() === 'admin' ? null : state.user.uid;
  for (const name of role() === 'admin' ? ['orders','users','services'] : ['orders','services']) {
    subscriptions.push(store.watch(name,uid,records => {
      state[name] = records.sort((a,b) => (b.paidAt || b.createdAt) - (a.paidAt || a.createdAt));
      if (['admin','history'].includes(state.view)) render();
    },error => toast(error.message)));
  }
}
store.auth(user => {
  profileStop?.();
  stopWatching();
  clearInterval(timer);
  state.user = user;
  state.profile = undefined;
  state.ready = true;
  state.pending = [];
  state.orders = [];
  state.services = [];
  state.users = [];
  state.view = 'shop';
  state.pin = null;
  state.cart = user ? JSON.parse(localStorage.getItem(cartKey()) || '{}') : {};
  render();
  if (!user) return;
  state.loadingProfile = true;
  render();
  profileStop = store.profile(user.uid,profile => {
    const previous = state.profile;
    state.profile = profile;
    state.loadingProfile = false;
    if (profile && (!previous || previous.role !== profile.role)) {
      state.view = role() === 'admin' ? 'admin' : 'shop';
      watchCollections();
      if (role() !== 'admin') {
        loadPending();
        if (!demo) timer = setInterval(checkPending,10000);
      }
    }
    if (!previous || previous.role !== profile?.role || previous.approval !== profile?.approval ||
        ['profile'].includes(state.view)) render();
  },error => {state.loadingProfile=false; render(); toast(error.message);});
});

function banner() {
  return demo ? '<aside class="demo">Local demo · Payments, notifications and database sync are simulated on this browser.</aside>' : '';
}
function header() {
  const links = role() === 'admin' ? [] : [['shop','Shop'],['cart',`Cart (${Object.values(state.cart).reduce((a,b)=>a+b,0)})`],['history','History'], ...(role() === 'customer' ? [['service','Book service']] : []), ['profile','Profile']];
  return `<header><div class="topbar"><div class="brand"><span class="mark">≈</span> AquaCart</div><button class="icon secondary" data-act="theme" aria-label="Toggle dark mode">◐</button>
  ${state.user ? '<button class="secondary" data-act="logout">Sign out</button>' : ''}</div>
  ${state.profile && links.length ? `<nav>${links.map(([key,name]) => `<button class="${state.view===key?'selected':''}" data-act="nav" data-value="${key}">${name}</button>`).join('')}</nav>` : ''}</header>`;
}
function access() {
  if (!state.ready || state.loadingProfile) return '<section class="panel">Loading account…</section>';
  const signup = state.mode === 'signup' || state.user;
  const dealer = state.loginRole === 'dealer';
  return `<section class="access"><div class="intro"><span class="eyebrow">WATER CARE STORE</span><h1>${adminPage ? 'Store operations' : 'Better water starts here.'}</h1><p>${adminPage ? 'Manage orders, dealer access and service requests.' : 'Find water purifiers, replacement filters and supplies for your home or business.'}</p></div>
  <div class="panel"><h2>${state.user ? 'Finish your profile' : signup ? 'Create your account' : label(state.loginRole)+' sign in'}</h2>
  ${!adminPage && !state.user ? `<div class="chips"><button data-act="role" data-value="customer" class="${!dealer?'selected':''}">Customer</button><button data-act="role" data-value="dealer" class="${dealer?'selected':''}">Dealer</button></div>` : ''}
  ${adminPage && state.user ? '<p>Your account needs administrator access. Contact the store owner.</p>' :
    `<form data-form="access">${signup ? '<label>Full name<input name="name" required maxlength="90" autocomplete="name"></label>' : ''}
    ${signup && dealer ? '<label>Business name<input name="company" required maxlength="120" autocomplete="organization"></label>' : ''}
    ${!state.user ? `<label>Email<input type="email" name="email" required autocomplete="email"></label><label>Password<input type="password" name="password" required minlength="6" autocomplete="${signup?'new-password':'current-password'}"></label>` : ''}
    <button class="primary">${signup?'Create account':'Sign in'}</button></form>`}
  ${!adminPage && !state.user ? `<button class="link" data-act="mode">${signup?'Already have an account? Sign in':'New here? Create an account'}</button>` : ''}
  ${demo && !state.user ? `<button class="secondary wide" data-act="demo-login">Open demo ${state.loginRole} account</button>` : ''}
  </div></section>`;
}
function shop() {
  if (role() === 'dealer' && state.profile.approval !== 'approved') return `<div class="panel"><h1>Dealer access ${esc(state.profile.approval)}</h1><p>Your business account requires store approval before you can browse wholesale products.</p></div>`;
  return `<section class="hero"><span class="eyebrow">${role()==='dealer'?'WHOLESALE CATALOG':'WATER CARE STORE'}</span><h1>${role()==='dealer'?'Stock your business.':'Find your next water upgrade.'}</h1><p>${role()==='dealer'?'Wholesale pricing · Minimum 5 units per product':'Purifiers, dispensers, pumps, filters and replacement parts'}</p></section>
  <section class="catalog"><div class="section-head"><h2>Shop products</h2><input id="product-search" type="search" placeholder="Search products" aria-label="Search products" value="${esc(state.search)}"></div>
  <div class="chips">${categories.map(category=>`<button data-act="category" data-value="${category}" class="${state.category===category?'selected':''}">${category}</button>`).join('')}</div>
  <div id="grid" class="grid">${products()}</div></section>`;
}
function products() {
  const found = catalog.filter(p => (state.category === 'All' || p.category === state.category) &&
    [p.name,p.id,p.category].join(' ').toLowerCase().includes(state.search.toLowerCase().trim()));
  return found.map(p=>`<article class="product">
    <button class="photo" data-act="detail" data-value="${p.id}" aria-label="View ${esc(p.name)}"><img src="${p.image}" alt="${esc(p.name)}" loading="lazy"></button>
    <div class="product-body"><small>${p.category}</small><h3>${esc(p.name)}</h3><div class="product-foot"><strong>${money.format(productPrice(p,role()))}</strong><button class="primary" data-act="add" data-value="${p.id}" aria-label="Add ${esc(p.name)} to cart">Add</button></div></div></article>`).join('') || '<p>No matching products.</p>';
}
function locationFields() {
  return `<label>Street address, city and PIN code<textarea name="address" required minlength="8" maxlength="350" placeholder="House or flat, street, city and PIN code"></textarea></label>
  <label>Indian mobile number<input name="phone" type="tel" required pattern="[6-9][0-9]{9}" maxlength="10" autocomplete="tel-national"></label>
  <div class="section-head"><strong>Map pin</strong><button type="button" class="secondary" data-act="locate">Use my location</button></div>
  <div id="map" aria-label="Delivery or service map"></div>
  <p id="pin-label" class="muted">${state.pin ? coordinateText() : 'Tap the map to drop a pin.'}</p>
  <div class="coordinates"><label>Latitude<input id="latitude" type="number" step="any" min="-90" max="90" value="${state.pin?.lat ?? ''}"></label><label>Longitude<input id="longitude" type="number" step="any" min="-180" max="180" value="${state.pin?.lng ?? ''}"></label><button type="button" class="secondary" data-act="coordinates">Set pin</button></div>`;
}
function cart() {
  const lines = Object.entries(state.cart).filter(([id])=>productById.has(id));
  if (!lines.length) return '<section class="panel"><h1>Your cart</h1><p>Your cart is empty.</p><button class="primary" data-act="nav" data-value="shop">Browse products</button></section>';
  const sum = lines.reduce((total,[id,num])=>total+productPrice(productById.get(id),role())*num,0);
  return `<h1>Your cart</h1><div class="split"><section class="panel"><h2>Order summary</h2>${lines.map(([id,quantity])=>{
    const item = productById.get(id);
    return `<article class="cart-row"><img src="${item.image}" alt=""><div><strong>${esc(item.name)}</strong><div>${money.format(productPrice(item,role()))} each</div><button class="link" data-act="remove" data-value="${id}">Remove</button></div><label>Qty<input aria-label="Quantity" type="number" min="${minimum(role())}" max="100" value="${quantity}" data-quantity="${id}"></label></article>`;
  }).join('')}<div class="total">Total <strong id="cart-total">${money.format(sum)}</strong></div></section>
  <section class="panel"><h2>Delivery & payment</h2><form data-form="checkout">${locationFields()}<button class="primary">${demo?'Simulate test payment':'Open Razorpay test checkout'}</button></form></section></div>`;
}
function orderList(rows, admin = false) {
  return rows.map(order=>`<article class="panel record"><div class="section-head"><div><h3>${money.format(order.amount/100)} · ${label(esc(order.role))}</h3><small class="order-id">${esc(order.id)}</small></div><span class="status">${esc(label(order.status))}</span></div>
  <p>${stamp(order.paidAt || order.createdAt)}${admin ? ' · '+esc(order.name)+' · '+esc(order.phone) : ''}</p>
  <ul>${order.lines.map(line=>`<li>${esc(line.name)} × ${line.quantity}</li>`).join('')}</ul>
  ${admin ? `<p>${esc(order.address)} <a href="https://www.openstreetmap.org/?mlat=${order.lat}&amp;mlon=${order.lng}#map=17/${order.lat}/${order.lng}" target="_blank" rel="noopener">Map</a></p>` : ''}
  ${order.notifications ? `<small>${Object.entries(order.notifications).map(([channel,status])=>esc(channel+': '+status)).join(' · ')}</small>` : ''}
  ${admin ? (orderTransitions[order.status] || []).map(next=>`<button class="secondary" data-act="orderStatus" data-value="${esc(order.id)}" data-next="${next}">Mark ${next}</button>`).join('') : ''}</article>`).join('') || '<p>No orders yet.</p>';
}
function serviceList(rows, admin = false) {
  return rows.map(item=>`<article class="panel record"><div class="section-head"><div><h3>${esc(item.date)} · ${esc(item.name)}</h3><small>${esc(item.id)}</small></div><span class="status">${esc(label(item.status))}</span></div><p>${esc(item.issue)}</p>
  <p>${esc(item.address)} · ${esc(item.phone)}</p>${item.adminNote ? `<p><strong>Service note</strong> ${esc(item.adminNote)}</p>` : ''}
  ${admin && serviceTransitions[item.status] ? `<label>Service note<input id="note-${esc(item.id)}" maxlength="400" value="${esc(item.adminNote)}"></label>
  ${serviceTransitions[item.status].map(next=>`<button class="secondary" data-act="serviceStatus" data-value="${esc(item.id)}" data-next="${next}">Mark ${next}</button>`).join(' ')}` : ''}</article>`).join('') || '<p>No service bookings yet.</p>';
}
function history() {
  return `<h1>Order history</h1><div id="payments">${state.pending.map(item=>`<article class="panel record"><h3>Awaiting payment · ${money.format(item.amount/100)}</h3><small class="order-id">${esc(item.id)}</small>
  <div class="actions">${item.url ? `<button class="primary" data-act="pay" data-value="${esc(item.id)}">Resume test payment</button>` : ''}<button class="secondary" data-act="confirm" data-value="${esc(item.id)}">${demo?'Simulate success':'Check payment'}</button></div></article>`).join('')}</div>
  ${orderList(state.orders)}${role()==='customer'?`<h2>Service bookings</h2>${serviceList(state.services)}`:''}`;
}
function service() {
  return `<section class="panel form-panel"><h1>Book a service</h1><form data-form="book"><label>Preferred date<input name="date" type="date" required></label><label>What needs attention?<textarea name="issue" required maxlength="400"></textarea></label>${locationFields()}<button class="primary">Request service</button></form></section>`;
}
function profile() {
  return `<section class="panel form-panel"><h1>Your profile</h1><p>${esc(state.profile.email)} · ${esc(label(role()))}${role()==='dealer'?' · '+esc(state.profile.approval):''}</p>
    <form data-form="profile"><label>Full name<input name="name" required maxlength="90" value="${esc(state.profile.name)}"></label><button class="primary">Save profile</button></form>
    ${native && !demo ? '<button data-act="push" class="secondary">Enable push notifications</button>' : ''}</section>`;
}
function admin() {
  const dealerList = state.users.filter(item=>item.role==='dealer');
  return `<section class="hero"><span class="eyebrow">STORE OPERATIONS</span><h1>Admin dashboard</h1><p>Orders, dealer approvals and service requests update live.</p></section>
  <div class="chips admin-tabs">${[['orders','Orders',state.orders.length],['users','Dealers',dealerList.length],['services','Service desk',state.services.length]].map(([tab,title,count])=>`<button class="${state.adminTab===tab?'selected':''}" data-act="admin-tab" data-value="${tab}">${title} · ${count}</button>`).join('')}</div>
  ${state.adminTab==='orders'?orderList(state.orders,true):state.adminTab==='services'?serviceList(state.services,true):
  dealerList.map(item=>`<article class="panel record"><div class="section-head"><div><h3>${esc(item.company)}</h3><p>${esc(item.name)} · ${esc(item.email)}</p></div><span class="status">${esc(label(item.approval))}</span></div>
  ${['approved','rejected'].filter(next=>next!==item.approval).map(next=>`<button class="secondary" data-act="dealer" data-next="${next}" data-value="${esc(item.id)}">${next==='approved'?'Approve dealer':'Reject dealer'}</button>`).join(' ')}</article>`).join('') || '<p>No dealer applications.</p>'}`;
}
function render() {
  if (currentMap) currentMap.stop().remove();
  currentMap = null;
  currentMarker = null;
  const content = !state.profile || state.loadingProfile || (adminPage && role() !== 'admin') ? access() :
    ({ shop,cart,history,service,profile,admin }[state.view] || shop)();
  root.innerHTML = banner() + header() + '<div class="shell">' + content + '</div><dialog id="details"></dialog>';
  if (document.querySelector('#map')) initMap();
}
function coordinateText() {
  return `Pin: ${state.pin.lat.toFixed(5)}, ${state.pin.lng.toFixed(5)}`;
}
function setPin(point, center = false) {
  state.pin = {lat:point.lat,lng:point.lng};
  if (currentMarker) currentMarker.setLatLng(point);
  else currentMarker = L.circleMarker(point,{radius:8,color:'#fff',weight:3,fillColor:'#00847b',fillOpacity:1}).addTo(currentMap);
  if (center) currentMap.setView(point,16,{animate:false});
  document.querySelector('#pin-label').textContent = coordinateText();
  document.querySelector('#latitude').value = point.lat.toFixed(6);
  document.querySelector('#longitude').value = point.lng.toFixed(6);
}
function initMap() {
  currentMap = L.map('map', {zoomAnimation:false,fadeAnimation:false,inertia:false}).setView(state.pin || [13.047,80.227],state.pin ? 16 : 12);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(currentMap);
  currentMap.on('click',event=>setPin(event.latlng.wrap()));
  if (state.pin) setPin(state.pin);
}
function saveCart() {
  localStorage.setItem(cartKey(),JSON.stringify(state.cart));
  const cartNav = document.querySelector('[data-act="nav"][data-value="cart"]');
  if (cartNav) cartNav.textContent = `Cart (${Object.values(state.cart).reduce((a,b)=>a+b,0)})`;
  const total = document.querySelector('#cart-total');
  if (total) total.textContent = money.format(Object.entries(state.cart).reduce((sum,[id,n])=>sum+productPrice(productById.get(id),role())*n,0));
}
function go(view) {
  state.view = view;
  state.pin = null;
  render();
  window.scrollTo(0,0);
  if (view === 'history') loadPending();
}
async function loadPending() {
  try {
    const uid = state.user?.uid;
    const pending = await store.call('pending');
    if (state.user?.uid !== uid) return;
    if (JSON.stringify(state.pending) !== JSON.stringify(pending)) {
      state.pending = pending;
      if (state.view === 'history') render();
    }
  } catch (error) { toast(error.message); }
}
async function verify(id, explicit = false) {
  const result = await store.call('confirm',{id});
  if (result.status === 'paid') {
    toast('Payment confirmed. Order ' + id);
    if (state.checkoutCart?.id === id) {
      for (const [sku, quantity] of Object.entries(state.checkoutCart.items)) {
        if (state.cart[sku] === quantity) delete state.cart[sku];
      }
      delete state.checkoutCart;
      saveCart();
    }
    go('history');
  } else if (explicit) toast(result.status === 'pending' ? 'Payment is still pending.' : `Payment link ${result.status}.`);
  if (result.status !== 'pending') await loadPending();
}
async function checkPending() {
  if (checking || !state.pending.length || !state.user) return;
  checking = true;
  try { for (const pending of state.pending.slice(0,5)) await verify(pending.id); }
  catch (error) { console.warn(error.message); }
  finally { checking = false; }
}
async function payment(url) {
  if (!url?.startsWith('https://')) throw new Error('Payment link is unavailable.');
  if (native) return Browser.open({url});
  window.open(url,'_blank','noopener');
}
async function push() {
  if ((await PushNotifications.requestPermissions()).receive !== 'granted') throw new Error('Enable notifications in Android settings.');
  if (!deviceToken) await PushNotifications.register();
  else await store.call('push',{token:deviceToken});
}
if (native && !demo) {
  PushNotifications.addListener('registration',async ({value})=>{
    deviceToken = value;
    try { await store.call('push',{token:value}); toast('Push notifications enabled.'); }
    catch (error) { toast(error.message); }
  });
  PushNotifications.addListener('registrationError',()=>toast('FCM registration failed. Check Android Firebase setup.'));
  PushNotifications.addListener('pushNotificationReceived',notification=>toast(notification.body || notification.title));
  Browser.addListener('browserFinished',checkPending);
}
root.addEventListener('input',event=>{
  if (event.target.id === 'product-search') {
    state.search = event.target.value;
    document.querySelector('#grid').innerHTML = products();
  }
});
root.addEventListener('change',event=>{
  const input = event.target;
  const id = input.dataset.quantity;
  if (!id) return;
  const value = Math.max(minimum(role()),Math.min(100,Math.floor(Number(input.value)) || minimum(role())));
  input.value = value;
  state.cart[id] = value;
  saveCart();
});
root.addEventListener('click',async event=>{
  const button = event.target.closest('[data-act]');
  if (!button) return;
  const {act,value,next} = button.dataset;
  try {
    if (act === 'theme') {
      const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = theme;
      localStorage.setItem('aqua-theme',theme);
    }
    if (act === 'role') {state.loginRole=value;render();}
    if (act === 'mode') {state.mode=state.mode==='signup'?'login':'signup';render();}
    if (act === 'demo-login') await store.login(state.loginRole+'@demo.local');
    if (act === 'logout') {
      if (deviceToken && state.profile && !demo) await store.call('unpush',{token:deviceToken});
      await store.logout();
    }
    if (act === 'nav') go(value);
    if (act === 'category') {state.category=value;render();}
    if (act === 'admin-tab') {state.adminTab=value;render();}
    if (act === 'add') {
      state.cart[value]=Math.min(100,(state.cart[value] || 0) + minimum(role()));
      saveCart(); toast('Added to cart.');
    }
    if (act === 'remove') {delete state.cart[value];saveCart();render();}
    if (act === 'detail') {
      const product = productById.get(value);
      const dialog = document.querySelector('#details');
      dialog.innerHTML = `<div class="section-head"><h2>${esc(product.name)}</h2><button class="secondary" data-act="close">Close</button></div><button class="zoom" data-act="zoom" aria-label="Zoom product image"><img src="${product.image}" alt="${esc(product.name)}"></button><div class="product-foot"><strong>${money.format(productPrice(product,role()))}</strong><button class="primary" data-act="add" data-value="${value}">Add to cart</button></div>`;
      dialog.showModal();
    }
    if (act === 'close') button.closest('dialog').close();
    if (act === 'zoom') button.classList.toggle('zoomed');
    if (act === 'locate') {
      try {
        const originMap = currentMap;
        if (native) await Geolocation.requestPermissions();
        const {coords} = await Geolocation.getCurrentPosition({timeout:10000});
        if (currentMap && currentMap === originMap) setPin({lat:coords.latitude,lng:coords.longitude},true);
      } catch { toast('Location unavailable. Tap the map or enter coordinates.'); }
    }
    if (act === 'coordinates') {
      const lat = document.querySelector('#latitude').valueAsNumber;
      const lng = document.querySelector('#longitude').valueAsNumber;
      if (!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180) throw new Error('Enter valid coordinates.');
      setPin({lat,lng},true);
    }
    if (act === 'pay') await payment(state.pending.find(item=>item.id===value)?.url);
    if (act === 'confirm') await verify(value,true);
    if (act === 'push') await push();
    if (['dealer','orderStatus','serviceStatus'].includes(act)) {
      await store.call(act,{id:value,approval:next,status:next,note:document.getElementById('note-'+value)?.value});
      toast('Updated.');
    }
  } catch (error) { toast(error.message); }
});
root.addEventListener('submit',async event=>{
  const form = event.target;
  event.preventDefault();
  const button = form.querySelector('button:not([type="button"])');
  if (button.disabled) return;
  button.disabled = true;
  let paymentTab;
  try {
    const body = Object.fromEntries(new FormData(form));
    const {form:action} = form.dataset;
    if (action === 'access') {
      const details = {name:body.name,company:body.company || '',role:state.loginRole};
      if (state.user) await store.call('register',details);
      else if (state.mode === 'signup') await store.signup(body.email,body.password,details);
      else await store.login(body.email,body.password);
    } else if (action === 'profile') {
      await store.call(action,body); toast('Profile saved.');
    } else if (action === 'book' || action === 'checkout') {
      if (!state.pin) throw new Error('Tap the map to place a pin.');
      Object.assign(body,state.pin);
      if (action === 'checkout') {
        const items = {...state.cart};
        body.items = Object.entries(items).map(([id,quantity])=>({id,quantity}));
        if (!demo && !native) {
          paymentTab = window.open('about:blank','_blank');
          if (paymentTab) {
            paymentTab.opener = null;
            paymentTab.document.title = 'Opening test payment';
            paymentTab.document.body.textContent = 'Opening AquaCart test payment…';
          }
        }
        const result = await store.call(action,body);
        state.checkoutCart = {id:result.id,items};
        if (demo) await verify(result.id,true);
        else {
          go('history');
          if (paymentTab && result.url?.startsWith('https://')) paymentTab.location.replace(result.url);
          else if (native) await payment(result.url);
          else toast('Choose Resume test payment to open Razorpay.');
        }
      } else {
        const result = await store.call(action,body);
        go('history'); toast('Service requested. Reference ' + result.id);
      }
    }
  } catch (error) { paymentTab?.close(); toast(error.message); }
  finally { button.disabled = false; }
});
render();
