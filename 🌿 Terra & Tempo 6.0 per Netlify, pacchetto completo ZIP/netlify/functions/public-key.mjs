import {json} from './lib/common.mjs';
export default async request=>{if(request.method!=='GET')return json({error:'Metodo non supportato'},405);const k=process.env.VAPID_PUBLIC_KEY;if(!k)return json({error:'Chiave pubblica Web Push non configurata'},503);return json({publicKey:k})};
