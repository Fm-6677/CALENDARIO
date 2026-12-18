import { getStore } from '@netlify/blobs';
import crypto from 'node:crypto';
import webpush from 'web-push';
export const subStore=()=>getStore({name:'terra-subs-v4',consistency:'strong'});
export const reminderStore=()=>getStore({name:'terra-reminders-v4',consistency:'strong'});
export const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
export function auth(req){const expected=process.env.PUSH_ACCESS_TOKEN||'';const received=(req.headers.get('authorization')||'').replace(/^Bearer /i,'');if(expected.length<32||!received)return false;const a=crypto.createHash('sha256').update(expected).digest();const b=crypto.createHash('sha256').update(received).digest();return crypto.timingSafeEqual(a,b)}
export const denied=()=>json({error:'Codice privato errato o non configurato su Netlify'},401);
export const digest=(str)=>crypto.createHash('sha256').update(str).digest('hex');
export function configurePush(){const {VAPID_PUBLIC_KEY:pub,VAPID_PRIVATE_KEY:priv,VAPID_SUBJECT:subject}=process.env;if(!pub||!priv||!subject)throw Error('Variabili VAPID mancanti');webpush.setVapidDetails(subject,pub,priv);return webpush}
export function subscriptionValid(s){if(typeof s?.endpoint!=='string'||s.endpoint.length>2000||!s.endpoint.startsWith('https://'))return false;try{const u=new URL(s.endpoint);if(!u.hostname||u.username||u.password)return false}catch{return false}return typeof s.keys?.p256dh==='string'&&s.keys.p256dh.length>20&&typeof s.keys?.auth==='string'&&s.keys.auth.length>8}
export async function pushAll(payload){const push=configurePush(),store=subStore(),{blobs}=await store.list(),body=JSON.stringify(payload);let delivered=0,failed=0;for(const b of blobs.slice(0,50)){const sub=await store.get(b.key,{type:'json'});if(!sub)continue;try{await push.sendNotification(sub,body,{TTL:3600,timeout:3500});delivered++}catch(e){failed++;if(e.statusCode===404||e.statusCode===410)await store.delete(b.key)}}return {delivered,failed}}
