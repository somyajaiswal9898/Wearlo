const { put, list, del } = require('@vercel/blob');
const crypto = require('crypto');
const FILE = 'catalogue/creator-applications.json';
async function readApps(){const found=await list({prefix:FILE,limit:10});const item=found.blobs.find(x=>x.pathname===FILE);if(!item)return [];const r=await fetch(item.url,{headers:{Authorization:'Bearer '+process.env.BLOB_READ_WRITE_TOKEN},cache:'no-store'});if(!r.ok)throw Error('Could not read creator applications');const data=await r.json();return Array.isArray(data)?data:[];}
async function writeApps(rows){const old=await list({prefix:FILE,limit:10});for(const b of old.blobs.filter(x=>x.pathname===FILE))await del(b.url);await put(FILE,JSON.stringify(rows),{access:'private',addRandomSuffix:false,contentType:'application/json',cacheControlMaxAge:0});}
function send(res,status,data){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(data));}
function safeEqual(a,b){const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&crypto.timingSafeEqual(x,y);}
function cookie(req){return (req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('wearlo_admin='))?.slice(13)||'';}
function signature(value){return crypto.createHmac('sha256',process.env.ADMIN_PASSWORD||'').update(value).digest('hex');}
function authenticated(req){if(!process.env.ADMIN_PASSWORD)return false;const parts=cookie(req).split('.');return parts.length===2&&safeEqual(parts[1],signature(parts[0]))&&Number(parts[0])>Date.now();}
function clean(v,max){return typeof v==='string'?v.trim().slice(0,max):'';}
function validUrl(v){try{const u=new URL(v);return u.protocol==='https:'||u.protocol==='http:';}catch{return false;}}
module.exports=async function handler(req,res){
 try{
  if(req.method==='GET'){
   const apps=await readApps();
   if(req.url.includes('admin=1')){if(!authenticated(req))return send(res,401,{error:'Please sign in again'});return send(res,200,{applications:apps});}
   const creators=apps.filter(x=>x.status==='approved').map(({id,name,bio,social,createdAt})=>({id,name,bio,social,createdAt}));
   return send(res,200,{creators});
  }
  if(req.method==='POST'){
   let body=req.body;if(typeof body==='string')body=JSON.parse(body);
   if(clean(body?.website,200))return send(res,200,{ok:true});
   const name=clean(body?.name,60),email=clean(body?.email,120).toLowerCase(),social=clean(body?.social,300),bio=clean(body?.bio,500);
   if(name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!validUrl(social)||bio.length<10)return send(res,400,{error:'Please enter a valid name, email, profile link and a short style description.'});
   const host=new URL(social).hostname.toLowerCase();if(!['instagram.com','www.instagram.com','youtube.com','www.youtube.com','tiktok.com','www.tiktok.com','pinterest.com','www.pinterest.com'].includes(host))return send(res,400,{error:'Please use an Instagram, YouTube, TikTok or Pinterest profile link.'});
   const apps=await readApps();if(apps.length>=2000)return send(res,429,{error:'Applications are temporarily full. Please try later.'});
   if(apps.some(x=>x.email===email&&x.status!=='rejected'))return send(res,409,{error:'An application with this email is already pending or approved.'});
   const app={id:crypto.randomUUID(),name,email,social,bio,status:'pending',createdAt:new Date().toISOString()};
   await writeApps([app,...apps]);return send(res,201,{ok:true});
  }
  if(req.method==='PUT'){
   if(!authenticated(req))return send(res,401,{error:'Please sign in again'});
   let body=req.body;if(typeof body==='string')body=JSON.parse(body);
   const id=clean(body?.id,80),status=body?.status;if(!id||!['approved','rejected'].includes(status))return send(res,400,{error:'Invalid application update'});
   const apps=await readApps(),index=apps.findIndex(x=>x.id===id);if(index<0)return send(res,404,{error:'Application not found'});
   apps[index]={...apps[index],status,reviewedAt:new Date().toISOString()};await writeApps(apps);return send(res,200,{ok:true,status});
  }
  return send(res,405,{error:'Method not allowed'});
 }catch(e){return send(res,500,{error:e.message||'Server error'});}
};
