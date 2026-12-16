import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { firebase } from '../server/firebase.js';
import { publishDaily } from './publish.js';

const secret = process.env.AUTOMATION_SECRET;
if (!secret || secret.length < 24) throw new Error('Set AUTOMATION_SECRET to a random value of at least 24 characters.');
const expected = Buffer.from('Bearer '+secret);
createServer(async (req,res)=>{
  res.setHeader('Content-Type','application/json');
  if (req.method !== 'POST' || !['/daily','/dry-run'].includes(req.url)) {
    res.writeHead(404).end('{}');
    return;
  }
  const actual = Buffer.from(req.headers.authorization || '');
  if (actual.length !== expected.length || !timingSafeEqual(actual,expected)) {
    res.writeHead(403).end('{"error":"Forbidden"}');
    return;
  }
  try {
    const dryRun = req.url === '/dry-run';
    const result = await publishDaily(dryRun ? null : firebase().db,{dryRun});
    res.end(JSON.stringify(result));
  } catch (error) {
    const safe = error.status || /^(Missing |This date |Instagram (already|container|is still)|Verify the WhatsApp|The caption|Local image)/.test(error.message);
    const message = safe ? error.message : 'Check provider setup and connectivity.';
    console.error('Daily workflow failed',message);
    res.writeHead(502).end(JSON.stringify({error:message}));
  }
}).listen(8081,'0.0.0.0');
