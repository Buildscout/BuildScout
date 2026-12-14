function clean(v){return String(v==null?"":v).trim();}
async function authenticate(req){
  const header=String(req.headers?.authorization||"");
  const token=header.startsWith("Bearer ")?header.slice(7).trim():"";
  if(!token)return null;
  const base=clean(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/$/,"");
  const key=clean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if(!base||!key)return null;
  const r=await fetch(base+"/auth/v1/user",{headers:{apikey:key,Authorization:"Bearer "+token}});
  return r.ok?r.json():null;
}
function strip(s){return clean(s).replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/&lt;/g,"<").replace(/&gt;/g,">");}
function resultsFromHtml(html){
  const out=[];
  const re=/<a[^>]+class=["']result__a["'][^>]+href=["']([^"']+)["'][^>]*>([\\s\\S]*?)<\\/a>[\\s\\S]*?<a[^>]+class=["']result__snippet["'][^>]*>([\\s\\S]*?)<\\/a>/gi;
  let m;
  while((m=re.exec(html))&&out.length<10){
    const url=strip(m[1]),title=strip(m[2]),snippet=strip(m[3]);
    if(url&&title)out.push({title,url,snippet});
  }
  return out;
}
function likelyPerson(r,company){
  const t=r.title||"",s=r.snippet||"";
  if(!/linkedin\\.com\\/in/i.test(r.url))return null;
  const name=(t.split(/\\s[-|]\\s/)[0]||"").trim();
  if(!/^[A-Z][A-Za-z'’-]+(?:\\s+[A-Z][A-Za-z'’-]+){1,3}$/.test(name))return null;
  const roleMatch=t.match(/(?:[-|]\\s*)(Estimator|Project Manager|Preconstruction[^-|]*|Purchasing[^-|]*|Procurement[^-|]*|Project Executive|Vice President[^-|]*|President[^-|]*)/i);
  const role=(roleMatch&&roleMatch[1]||"").trim();
  if(!role&&!new RegExp(company.replace(/[.*+?^()|[\\]\\\\]/g,"\\\\$&"),"i").test(s+t))return null;
  return {name,role:role||"Construction professional",company,source:r.url,title:t,snippet:s,confidence:role?75:55};
}
export default async function handler(req,res){
  try{
    res.setHeader("Cache-Control","no-store");
    if(req.method==="GET"){
      return res.status(200).json({status:"ok",service:"public-web-research",version:"20261214-3"});
    }
    if(req.method!=="POST")return res.status(405).json({error:"method_not_allowed"});
    const user=await authenticate(req);
    if(!user?.id)return res.status(401).json({error:"unauthorized"});
    const body=req.body||{},company=clean(body.company),location=clean(body.location)||"Austin, TX",project=clean(body.project);
    if(!company)return res.status(400).json({error:"company_required"});
    const qs=[
      '"'+company+'" estimator '+location,
      '"'+company+'" "project manager" '+location,
      '"'+company+'" preconstruction '+location,
      '"'+company+'" purchasing procurement '+location,
      'site:linkedin.com/in "'+company+'" estimator '+location,
      'site:linkedin.com/in "'+company+'" "project manager" '+location,
      project?'"'+company+'" "'+project+'"':null
    ].filter(Boolean).slice(0,7);
    const all=[];
    for(const q of qs){
      const u="https://html.duckduckgo.com/html/?q="+encodeURIComponent(q);
      const r=await fetch(u,{headers:{"User-Agent":"Mozilla/5.0 BuildScout public research"}});
      if(!r.ok)continue;
      const html=await r.text();
      resultsFromHtml(html).forEach(x=>all.push({...x,query:q}));
    }
    const seen=new Set(),results=all.filter(x=>{if(seen.has(x.url))return false;seen.add(x.url);return true;}).slice(0,30);
    const people=[],pseen=new Set();
    results.forEach(r=>{const p=likelyPerson(r,company);if(p&&!pseen.has(p.name)){pseen.add(p.name);people.push(p);}});
    return res.status(200).json({status:"complete",company,location,project,queries:qs,result_count:results.length,people:people.slice(0,12),results});
  }catch(e){
    console.error("public web research failed",e);
    return res.status(500).json({error:"public_web_research_failed",message:e?.message||String(e)});
  }
}
