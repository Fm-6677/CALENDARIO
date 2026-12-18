import { getStore } from '@netlify/blobs';
import {auth,denied,json} from './lib/common.mjs';
const store=()=>getStore({name:'terra-media-backups-v6',consistency:'strong'});
const validId=s=>typeof s==='string'&&/^[a-zA-Z0-9._:-]{1,150}$/.test(s);
const validOwner=s=>typeof s==='string'&&/^(note|event):[a-zA-Z0-9._:-]{1,150}$/.test(s);
const maxSize=4*1024*1024;
export default async function handler(request){
 if(!auth(request))return denied();
 const url=new URL(request.url),id=url.searchParams.get('id');
 try{
  if(request.method==='PUT'){
   const owner=url.searchParams.get('owner'),name=url.searchParams.get('name'),type=url.searchParams.get('type')||'application/octet-stream';
   if(!validId(id)||!validOwner(owner)||!name||name.length>200||type.length>120)return json({error:'Metadati non validi'},400);
   const length=Number(request.headers.get('content-length'));
   if(Number.isFinite(length)&&length>maxSize)return json({error:'File oltre 4 MB'},413);
   const array=await request.arrayBuffer();
   if(array.byteLength>maxSize)return json({error:'File oltre 4 MB'},413);
   const added=Number(url.searchParams.get('added'))||Date.now();
   await store().set('attachment-'+id,array,{metadata:{id,owner,name,type,added,size:array.byteLength}});
   return json({ok:true,id,size:array.byteLength});
  }
  if(request.method==='GET'){
   if(id){if(!validId(id))return json({error:'ID non valido'},400);
    const entry=await store().getWithMetadata('attachment-'+id,{type:'arrayBuffer'});
    if(!entry)return json({error:'Allegato non trovato'},404);
    return new Response(entry.data,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Disposition':'attachment'}});
   }
   const {blobs}=await store().list({prefix:'attachment-'});
   if(blobs.length>5000)return json({error:'Archivio troppo grande'},413);
   const items=[];for(const b of blobs){const entry=await store().getMetadata(b.key);if(entry?.metadata){const m=entry.metadata;items.push({id:m.id,owner:m.owner,name:m.name,type:m.type,added:m.added,size:m.size})}}
   return json({items});
  }
  return json({error:'Metodo non supportato'},405);
 }catch(e){console.error('media-backup error',e);return json({error:'Operazione cloud non riuscita'},500)}
}
