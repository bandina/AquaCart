import { firebase } from '../server/firebase.js';
const email = process.argv[2];
if (!email) throw new Error('Usage: node --env-file=.env.local scripts/promote-admin.js admin@example.com');
const { auth,db } = firebase();
const user = await auth.getUserByEmail(email);
await db.doc('users/'+user.uid).set({
  name:user.displayName || 'Store administrator', email:user.email,
  role:'admin', approval:'approved', createdAt:Date.now()
},{merge:true});
console.log('Administrator provisioned for',user.email);
