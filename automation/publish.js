import { createHash, randomUUID } from 'node:crypto';
import { InferenceClient } from '@huggingface/inference';
import { catalog } from '../src/catalog.js';
import { json, request } from '../server/providers.js';

const env = process.env;
const zone = 'Asia/Kolkata';
export function calendarDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:zone}).format(now);
}
export function dailyProduct(day) {
  const number = Math.floor(Date.parse(day+'T00:00:00Z') / 86400000);
  return catalog[((number % catalog.length) + catalog.length) % catalog.length];
}
function need(key) {
  if (!env[key]) throw new Error(`Missing ${key}`);
  return env[key];
}
async function caption(product) {
  const prompt = `Write an Instagram caption for AquaCart's ${product.name} (category ${product.category}, price INR ${product.retail}). Use 1-2 short sentences and 4-7 relevant hashtags. Do not claim health outcomes, certifications, discounts, specifications or compatibility that were not given. Return only the caption.`;
  const remote = !env.OLLAMA_URL;
  const response = remote
    ? await request('https://api.groq.com/openai/v1/chat/completions',json({
      model: env.GROQ_MODEL || 'llama-3.3-70b-versatile',messages:[{role:'user',content:prompt}],max_completion_tokens:230
    },{Authorization:'Bearer '+need('GROQ_API_KEY')}),'Groq',45000)
    : await request(need('OLLAMA_URL')+'/api/generate',json({
      model: env.OLLAMA_MODEL || 'qwen2.5:3b',prompt,stream:false
    }),'Ollama',120000);
  const data = await response.json();
  const content = (remote ? data.choices?.[0]?.message?.content : data.response)?.trim();
  if (!content || content.length > 2200 || (content.match(/#[\p{L}\d_]+/gu) || []).length < 4)
    throw new Error('The caption model returned an invalid caption.');
  return content;
}
async function productImage(product) {
  const prompt = `Realistic single-product ecommerce photograph of a ${product.name} in category ${product.category}. Show that exact type of water treatment product, centered on a soft blue studio background with a clean natural shadow. Square, one item, no text, no logo, no hands, professional product photography.`;
  if (env.LOCAL_SD_URL) {
    const response = await request(need('LOCAL_SD_URL')+'/sdapi/v1/txt2img',json({
      prompt,negative_prompt:'text, logo, watermark, hands, extra objects',width:512,height:512,steps:20
    }),'Stable Diffusion',240000);
    const encoded = (await response.json()).images?.[0];
    if (!encoded) throw new Error('Local image model returned no image.');
    return Buffer.from(encoded,'base64');
  }
  const client = new InferenceClient(need('HF_TOKEN'));
  const blob = await client.textToImage({
    provider: env.HF_IMAGE_PROVIDER || 'auto', model: env.HF_IMAGE_MODEL || 'black-forest-labs/FLUX.1-dev',
    inputs: prompt, parameters:{width:768,height:768}
  },{ signal:AbortSignal.timeout(120000) });
  return Buffer.from(await blob.arrayBuffer());
}
async function cloudinary(image,day) {
  const timestamp = Math.floor(Date.now()/1000);
  const publicId = 'aquacart/daily-'+day;
  const signed = `overwrite=true&public_id=${publicId}&timestamp=${timestamp}`;
  const signature = createHash('sha1').update(signed + need('CLOUDINARY_API_SECRET')).digest('hex');
  const form = new FormData();
  form.set('file', new Blob([image]), 'daily-product');
  form.set('timestamp',String(timestamp));
  form.set('public_id',publicId);
  form.set('overwrite','true');
  form.set('api_key',need('CLOUDINARY_API_KEY'));
  form.set('signature',signature);
  const cloud = encodeURIComponent(need('CLOUDINARY_CLOUD_NAME'));
  const response = await request(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`,{method:'POST',body:form},'Cloudinary',30000);
  const uploaded = await response.json();
  if (!uploaded.version) throw new Error('Cloudinary did not return an asset version.');
  return `https://res.cloudinary.com/${cloud}/image/upload/f_jpg,c_limit,w_1080/v${uploaded.version}/${publicId}.jpg`;
}
async function instagram(path,params) {
  const root = 'https://graph.instagram.com/' + need('META_GRAPH_VERSION') + '/';
  const headers = { Authorization:'Bearer ' + need('INSTAGRAM_ACCESS_TOKEN') };
  const response = await request(root+path,params ?
    {method:'POST',headers,body:new URLSearchParams(params)} : {headers},'Instagram',20000);
  return response.json();
}
async function ready(container) {
  for (let count=0; count<20; count++) {
    const data = await instagram(container+'?fields=status_code,status');
    if (data.status_code === 'FINISHED' || data.status_code === 'PUBLISHED') return data.status_code;
    if (['ERROR','EXPIRED'].includes(data.status_code)) throw new Error('Instagram container '+data.status_code);
    await new Promise(resolve=>setTimeout(resolve,3000));
  }
  throw new Error('Instagram is still processing the image. Retry the same day.');
}
async function whatsapp(url,content) {
  const session = encodeURIComponent(env.WAHA_SESSION || 'default');
  await request(need('WAHA_URL')+`/api/${session}/status/image`,json({
    file:{mimetype:'image/jpeg',url},caption:[...content].slice(0,650).join('')
  },{'X-Api-Key':need('WAHA_API_KEY')}),'WAHA',20000);
}

export async function publishDaily(db, {day=calendarDate(), dryRun=false, services={caption,productImage,cloudinary,instagram,ready,whatsapp}} = {}) {
  const product = dailyProduct(day);
  if (dryRun) return {day, product:product.id, name:product.name, dryRun:true};
  const ref = db.doc('dailyPosts/'+day);
  const owner = randomUUID();
  const record = await db.runTransaction(async tx=>{
    const stored = (await tx.get(ref)).data() || {};
    if (stored.mediaId && (!env.WAHA_URL || stored.whatsappStatus === 'sent')) return {...stored, done:true};
    if (stored.lockUntil > Date.now()) throw new Error('This date already has an active run.');
    tx.set(ref,{productId:product.id, owner,lockUntil:Date.now()+900000}, {merge:true});
    return stored;
  });
  if (record.done) return {day,product:product.id,mediaId:record.mediaId,status:'already published'};
  const checkpoint = data => ref.set({...data,updatedAt:Date.now()}, {merge:true});
  try {
    const content = record.caption || await services.caption(product);
    if (!record.caption) await checkpoint({caption:content});
    const url = record.url || await services.cloudinary(await services.productImage(product),day);
    if (!record.url) await checkpoint({url});
    let mediaId = record.mediaId;
    if (!mediaId) {
      const user = need('INSTAGRAM_USER_ID');
      let container = record.container;
      if (!container) {
        container = (await services.instagram(user+'/media',{image_url:url,caption:content})).id;
        if (!container) throw new Error('Instagram did not return a container ID.');
        await checkpoint({container});
      }
      const status = await services.ready(container);
      if (status === 'PUBLISHED') {
        throw new Error('Instagram already published this container. Match the post in Instagram and add its mediaId to the dailyPosts document.');
      }
      mediaId = (await services.instagram(user+'/media_publish',{creation_id:container})).id;
      if (!mediaId) throw new Error('Instagram did not return a media ID.');
      await checkpoint({mediaId,publishedAt:Date.now()});
    }
    let whatsappStatus = env.WAHA_URL ? (record.whatsappStatus || 'unattempted') : 'disabled';
    if (env.WAHA_URL && whatsappStatus === 'unattempted') {
      await checkpoint({whatsappStatus:'verify'});
      await services.whatsapp(url,content);
      whatsappStatus = 'sent';
      await checkpoint({whatsappStatus});
    }
    if (whatsappStatus === 'verify') throw new Error('Verify the WhatsApp status on the paired phone before retrying.');
    return {day, product:product.id, mediaId, whatsappStatus, status:'published'};
  } catch (error) {
    // Provider error bodies can include credentials or request data.
    await checkpoint({lastError:error.status ? error.message : 'Publishing step failed. Check worker logs.'});
    throw error;
  } finally {
    await db.runTransaction(async tx=>{
      if ((await tx.get(ref)).data()?.owner === owner) tx.update(ref,{lockUntil:0});
    });
  }
}
