import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../src/catalog.js';
import { addressData, quote, orderTransitions, serviceTransitions } from '../server/domain.js';
import { calendarDate, dailyProduct, publishDaily } from '../automation/publish.js';

test('catalog has 55 unique SKUs across five families with wholesale discounts',()=>{
  assert.equal(catalog.length,55);
  assert.equal(new Set(catalog.map(p=>p.id)).size,55);
  assert.equal(new Set(catalog.map(p=>p.category)).size,5);
  assert.ok(catalog.every(p=>p.wholesale<p.retail));
});
test('checkout calculates trusted integer paise and enforces dealer minimum',()=>{
  const p = catalog[0];
  const items = [{id:p.id,quantity:5,unitPrice:1}];
  assert.equal(quote(items,'dealer').amount,p.wholesale*500);
  assert.equal(quote(items,'customer').amount,p.retail*500);
  assert.throws(()=>quote([{id:p.id,quantity:4}],'dealer'),/5 to 100/);
});
test('checkout rejects duplicated, unknown and nonintegral items',()=>{
  const row = {id:catalog[0].id,quantity:1};
  for (const items of [[],[row,row],[{...row,id:'unknown'}],[{...row,quantity:1.5}],[{...row,quantity:101}]]) {
    assert.throws(()=>quote(items,'customer'));
  }
});
test('address rejects malformed phone and map coordinates',()=>{
  const address={address:'25 Lake Road, Chennai',phone:'9876543210',lat:13.04,lng:80.22};
  assert.deepEqual(addressData(address),address);
  assert.throws(()=>addressData({...address,phone:'123'}),/mobile/);
  assert.throws(()=>addressData({...address,lat:91}),/pin/);
});
test('admin transitions end after delivery or completion',()=>{
  assert.deepEqual(orderTransitions.shipped,['delivered']);
  assert.equal(orderTransitions.delivered,undefined);
  assert.deepEqual(serviceTransitions.scheduled,['completed','cancelled']);
  assert.equal(serviceTransitions.completed,undefined);
});
test('daily schedule rotates catalog in IST and dry run is side-effect free', async()=>{
  const day = calendarDate(new Date('2026-12-16T20:00:00Z'));
  assert.equal(day,'2026-12-17');
  assert.notEqual(dailyProduct(day).id,dailyProduct('2026-12-18').id);
  assert.equal(dailyProduct(day).id,dailyProduct('2027-02-10').id);
  assert.deepEqual(await publishDaily(null,{day,dryRun:true}),{
    day,product:dailyProduct(day).id,name:dailyProduct(day).name,dryRun:true
  });
});
test('complete publishing stages save a media ID and do not repost the same date',async()=>{
  const old=process.env.INSTAGRAM_USER_ID;
  process.env.INSTAGRAM_USER_ID='example';
  let record={};
  const ref = { set:async data=>Object.assign(record,data) };
  const tx = {get:async()=>({data:()=>({...record})}),set:(_,data)=>Object.assign(record,data),update:(_,data)=>Object.assign(record,data)};
  const db = {doc:()=>ref,runTransaction:fn=>fn(tx)};
  const calls=[];
  const services = {
    caption: async()=>{calls.push('caption');return '#One #Two #Three #Four';},
    productImage: async()=>{calls.push('image');return Buffer.from('fixture');},
    cloudinary: async()=>{calls.push('host');return 'https://example.com/product.jpg';},
    instagram: async path=>{calls.push(path);return {id:path.endsWith('media_publish')?'published-id':'container-id'};},
    ready: async()=> 'FINISHED'
  };
  try {
    const opts={day:'2026-12-16',services};
    assert.equal((await publishDaily(db,opts)).mediaId,'published-id');
    assert.equal((await publishDaily(db,opts)).status,'already published');
    assert.deepEqual(calls,['caption','image','host','example/media','example/media_publish']);
    assert.equal(record.lockUntil,0);
  } finally {
    if (old === undefined) delete process.env.INSTAGRAM_USER_ID;
    else process.env.INSTAGRAM_USER_ID=old;
  }
});
