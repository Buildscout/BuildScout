function clean(v){return String(v==null?"":v).trim();}

async function authenticate(req){
  const header=String(req.headers?.authorization||"");
  const token=header.startsWith("Bearer ")?header.slice(7).trim():"";
  if(!token)return null;
  const base=clean(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/$/,"");
  const key=clean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if(!base||!key)return null;
  try{
    const r=await fetch(base+"/auth/v1/user",{headers:{apikey:key,Authorization:"Bearer "+token}});
    return r.ok?await r.json():null;
  }catch(_){return null;}
}

function strip(s){
  return clean(s).replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/&lt;/g,"<").replace(/&gt;/g,">");
}

function decodeXml(s){
  return String(s||"")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1")
    .replace(/&amp;/g,"&")
    .replace(/&lt;/g,"<")
    .replace(/&gt;/g,">")
    .replace(/&quot;/g,'"')
    .replace(/&#39;/g,"'");
}

function resultsFromBingRss(xml){
  const out=[];
  const re=/<item>([\s\S]*?)<\/item>/gi;
  let m;
  while((m=re.exec(xml))&&out.length<10){
    const item=m[1];
    const title=(item.match(/<title>([\s\S]*?)<\/title>/i)||[])[1];
    const link=(item.match(/<link>([\s\S]*?)<\/link>/i)||[])[1];
    const description=(item.match(/<description>([\s\S]*?)<\/description>/i)||[])[1];
    const url=decodeXml(link).trim(), t=strip(decodeXml(title)), snippet=strip(decodeXml(description));
    if(url&&t)out.push({title:t,url,snippet});
  }
  return out;
}

function resultsFromHtml(html){
  const out=[];
  const re=/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while((m=re.exec(html))&&out.length<30){
    const url=strip(m[1]),title=strip(m[2]);
    if(!url||!title||title.length<3)continue;
    if(!/^https?:\/\//i.test(url))continue;
    if(/duckduckgo\.com|google\.com|bing\.com/i.test(url))continue;
    out.push({title,url,snippet:""});
  }
  return out;
}

function normalizeCompany(raw){
  return clean(raw)
    .replace(/\*{2,}MAIN\*{2,}/gi,"")
    .replace(/\s{2,}/g," ")
    .replace(/\s*\([^)]*\)\s*$/,"")
    .trim();
}

function companyVariants(company){
  const base=normalizeCompany(company);
  const variants=[base];
  if(/harvey[-\s]+cleary/i.test(base)){
    variants.push("Harvey Cleary","Harvey-Cleary","Harvey | Harvey-Cleary");
  }
  return [...new Set(variants.filter(Boolean))];
}

function escapeRegExp(s){
  return String(s).replace(/[.*+?^\$()|[\]\\]/g,"\\function escapeRegExp(s){
  return String(s).replace(/[.*+?^\$()|[\]\\]/g,"\\$&");
}");
}

function likelyPerson(r,company){
  const t=r.title||"",s=r.snippet||"",url=r.url||"";
  if(!/linkedin\.com\/in/i.test(url))return null;
  const name=(t.split(/\s+[-|]\s+/)[0]||"").trim();
  if(!/^[A-Z][A-Za-z'’-]+(?:\s+[A-Z][A-Za-z'’-]+){1,3}$/.test(name))return null;
  const roleMatch=(t+" "+s).match(/(?:[-|,:]\s*)?(Estimator|Senior Estimator|Project Manager|Senior Project Manager|Assistant Project Manager|Preconstruction[^-|,:]*|Purchasing[^-|,:]*|Procurement[^-|,:]*|Project Executive|Vice President[^-|,:]*|President[^-|,:]*)/i);
  const role=roleMatch?String(roleMatch[1]).trim():"";
  const aliases=companyVariants(company);
  const hay=(s+" "+t).toLowerCase();
  const companyMatch=aliases.some(alias=>{
    const normalized=alias.toLowerCase().replace(/[^a-z0-9]+/g,"").trim();
    return normalized && hay.replace(/[^a-z0-9]+/g,"").includes(normalized);
  });
  if(!role&&!companyMatch)return null;
  return {name,role:role||"Construction professional",company,source:url,title:t,snippet:s,confidence:role?80:60};
}

export default async function handler(req,res){
  res.setHeader("Cache-Control","no-store");
  try{
    if(req.method==="GET")return res.status(200).json({status:"ok",service:"public-web-research",version:"20261214-5"});
    if(req.method!=="POST")return res.status(405).json({error:"method_not_allowed"});

    const user=await authenticate(req);
    if(!user?.id)return res.status(401).json({error:"unauthorized"});

    const body=req.body||{};
    const rawCompany=clean(body.company);
    const company=normalizeCompany(rawCompany);
    const location=clean(body.location)||"Austin, TX";
    const project=clean(body.project);
    if(!company)return res.status(400).json({error:"company_required"});

    const names=companyVariants(company);
    const searchNames=names.slice(0,3);
    const qs=[
      '"'+searchNames[0]+'" estimator '+location,
      '"'+searchNames[0]+'" "project manager" '+location,
      '"'+searchNames[0]+'" preconstruction '+location,
      '"'+searchNames[0]+'" purchasing procurement '+location,
      'site:linkedin.com/in "'+searchNames[0]+'" estimator '+location,
      'site:linkedin.com/in "'+searchNames[0]+'" "project manager" '+location,
      project?'"'+searchNames[0]+'" "'+project+'"':null,
      searchNames[1]&&searchNames[1]!==searchNames[0]?'site:linkedin.com/in "'+searchNames[1]+'" Austin':null
    ].filter(Boolean);

    const all=[];
    for(const q of qs){
      try{
        const bing="https://www.bing.com/search?format=rss&q="+encodeURIComponent(q);
        const r=await fetch(bing,{headers:{"User-Agent":"Mozilla/5.0 BuildScout public research","Accept":"application/rss+xml,application/xml,text/xml,*/*"}});
        if(r.ok){
          const body=await r.text();
          resultsFromBingRss(body).forEach(x=>all.push({...x,query:q}));
        }
        if(!all.some(x=>x.query===q)){
          const u="https://html.duckduckgo.com/html/?q="+encodeURIComponent(q);
          const fallback=await fetch(u,{headers:{"User-Agent":"Mozilla/5.0 BuildScout public research"}});
          if(fallback.ok){
            const html=await fallback.text();
            resultsFromHtml(html).forEach(x=>all.push({...x,query:q}));
          }
        }
      }catch(error){
        console.error("public-web query failed",q,error?.message||String(error));
      }
    }

    const seen=new Set();
    const companyTerms=names.map(x=>x.toLowerCase().replace(/[^a-z0-9]+/g," ").trim()).filter(Boolean);
    const results=all.filter(x=>{
      if(seen.has(x.url))return false;
      const hay=(x.title+" "+x.snippet+" "+x.url).toLowerCase();
      const relevant=companyTerms.some(term=>{
        const compact=term.replace(/\s+/g,"");
        return hay.includes(term)||hay.replace(/[^a-z0-9]+/g,"").includes(compact);
      });
      if(!relevant)return false;
      seen.add(x.url);
      return true;
    }).slice(0,30);

    const people=[],pseen=new Set();
    results.forEach(r=>{
      const p=likelyPerson(r,company);
      if(p&&!pseen.has(p.name)){pseen.add(p.name);people.push(p);}
    });

    return res.status(200).json({status:"complete",company,location,project,queries:qs,result_count:results.length,people:people.slice(0,12),results});
  }catch(e){
    console.error("public web research failed",e);
    return res.status(500).json({error:"public_web_research_failed",message:e?.message||String(e)});
  }
}