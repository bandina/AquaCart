import { initializeApp } from 'firebase/app';
import { browserSessionPersistence, createUserWithEmailAndPassword, getAuth, onAuthStateChanged,
  setPersistence, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { collection, doc, getFirestore, onSnapshot, query, where } from 'firebase/firestore';
import { addressData, quote } from '../server/domain.js';

const config = import.meta.env.VITE_FIREBASE_CONFIG;
export const demo = !config || new URLSearchParams(location.search).has('demo');
export function backend() {
  if (demo) return localBackend();
  const app = initializeApp(JSON.parse(config));
  const auth = getAuth(app);
  const db = getFirestore(app);
  const ready = setPersistence(auth, browserSessionPersistence);
  async function call(action, body = {}) {
    if (!auth.currentUser) throw new Error('Sign in first.');
    const response = await fetch((import.meta.env.VITE_API_ORIGIN || '') + '/api', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + await auth.currentUser.getIdToken(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...body })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The server could not complete the request.');
    return data;
  }
  return {
    call,
    auth: callback => onAuthStateChanged(auth, callback),
    login: async (email,password) => { await ready; await signInWithEmailAndPassword(auth,email,password); },
    signup: async (email,password,profile) => {
      await ready;
      await createUserWithEmailAndPassword(auth,email,password);
      await call('register',profile);
    },
    logout: () => signOut(auth),
    profile: (uid,next,error) => onSnapshot(doc(db,'users',uid), snapshot => next(snapshot.data()),error),
    watch: (name,uid,next,error) => {
      const ref = collection(db,name);
      return onSnapshot(uid ? query(ref,where('uid','==',uid)) : ref,
        snapshot => next(snapshot.docs.map(item => ({ ...item.data(), id: item.id }))),error);
    }
  };
}
function localBackend() {
  const key = 'aquacart-demo-v1';
  const session = 'aquacart-demo-user';
  const watchers = new Set();
  let identity = () => {};
  const initial = {
    users: {
      'customer@demo.local': { uid:'customer@demo.local',name:'Demo Customer',email:'customer@demo.local',role:'customer',approval:'approved' },
      'dealer@demo.local': { uid:'dealer@demo.local',name:'Demo Dealer',email:'dealer@demo.local',company:'Aqua Supply',role:'dealer',approval:'pending' },
      'admin@demo.local': { uid:'admin@demo.local',name:'Demo Admin',email:'admin@demo.local',role:'admin',approval:'approved' }
    }, orders:{}, services:{}, attempts:{}
  };
  const read = () => JSON.parse(localStorage.getItem(key) || 'null') || structuredClone(initial);
  const user = () => sessionStorage.getItem(session);
  const refresh = () => watchers.forEach(fn => fn());
  const write = data => { localStorage.setItem(key,JSON.stringify(data)); refresh(); };
  function observe(fn) {
    watchers.add(fn);
    queueMicrotask(() => { if (watchers.has(fn)) fn(); });
    return () => watchers.delete(fn);
  }
  window.addEventListener('storage',event => { if (event.key === key) refresh(); });
  function login(email) {
    if (!read().users[email]) throw new Error('Use one of the demo accounts or create a demo profile.');
    sessionStorage.setItem(session,email);
    identity({ uid: email, email });
  }
  return {
    auth(callback) { identity = callback; queueMicrotask(() => identity(user() ? {uid:user(),email:user()} : null)); },
    login,
    signup(email,password,profile) {
      const data = read();
      if (data.users[email]) throw new Error('That demo profile already exists.');
      data.users[email] = { ...profile, email, uid:email, approval: profile.role === 'dealer' ? 'pending' : 'approved' };
      write(data);
      login(email);
    },
    logout() { sessionStorage.removeItem(session); identity(null); },
    profile: (uid,next) => observe(() => next(read().users[uid])),
    watch: (name,uid,next) => observe(() => next(Object.entries(read()[name])
      .filter(([,value]) => !uid || value.uid === uid).map(([id,value]) => ({...value,id})))),
    async call(action,body = {}) {
      const data = read();
      const uid = user();
      const profile = data.users[uid];
      const id = crypto.randomUUID();
      let result = {ok:true};
      if (action === 'profile') profile.name = body.name.trim();
      if (action === 'dealer') data.users[body.id].approval = body.approval;
      if (action === 'orderStatus') data.orders[body.id].status = body.status;
      if (action === 'serviceStatus') Object.assign(data.services[body.id], {status:body.status, adminNote:body.note});
      if (action === 'book') {
        data.services[id] = {...addressData(body), uid, name:profile.name, email:profile.email, issue:body.issue,date:body.date,status:'requested',createdAt:Date.now()};
        result = {id};
      }
      if (action === 'checkout') {
        if (profile.approval !== 'approved') throw new Error('Dealer approval required.');
        data.attempts[id] = {...addressData(body), ...quote(body.items,profile.role),uid,name:profile.name,email:profile.email,role:profile.role,createdAt:Date.now()};
        result = {id};
      }
      if (action === 'pending') return Object.entries(data.attempts).filter(([,x]) => x.uid === uid && !x.final).map(([id,x]) => ({id,...x}));
      if (action === 'confirm') {
        const attempt = data.attempts[body.id];
        if (attempt?.uid !== uid) throw new Error('Checkout not found.');
        attempt.final = true;
        data.orders[body.id] ||= {...attempt,status:'paid',paidAt:Date.now(),notifications:{email:'simulated',sms:'simulated',push:'simulated'}};
        result = {id:body.id,status:'paid'};
      }
      write(data);
      return result;
    }
  };
}
