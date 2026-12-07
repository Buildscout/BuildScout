function clean(v){return String(v==null?"":v).trim();}
function normalize(v){return clean(v).toLowerCase().replace(/[^a-z0-9]+/g," ").replace(/\b(llc|inc|incorporated|corp|corporation|co|company|ltd|limited|lp|llp|pllc)\b/g,"").replace(/\s+/g," ").trim();}
function namesAgree(a,b){const x=normalize(a),y=normalize(b);if(!x||!y)return false;if(x===y)return true;const xt=new Set(x.split(" ")),yt=new Set(y.split(" "));let overlap=0;xt.forEach(t=>{if(yt.has(t))overlap++;});return overlap>=Math.max(1,Math.min(xt.size,yt.size)-1);}
async function authenticate(req){
  const header=String(req.headers?.authorization||"");
  const token=header.startsWith("Bearer ")?header.slice(7).trim():"";
  if(!token)return null;
  const base=clean(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/$/,"");
  const key=clean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if(!base||!key)return null;
  const response=await fetch(`${base}/auth/v1/user`,{headers:{apikey:key,Authorization:`Bearer ${token}`}});
  if(!response.ok)return null;
  return response.json();
}
export default async function handler(req,res){
  try{
    const user=await authenticate(req);
    if(!user?.id)return res.status(401).json({error:"unauthorized"});
    if(req.method!=="POST")return res.status(405).json({error:"method_not_allowed"});
    const key=clean(process.env.APOLLO_API_KEY);
    if(!key)return res.status(503).json({error:"apollo_not_configured",message:"Apollo API access is not configured for BuildScout."});
    const body=req.body||{};
    const company=clean(body.company), location=clean(body.location)||"Austin, TX";
    if(!company)return res.status(400).json({error:"company_required"});
    const titles=Array.isArray(body.titles)?body.titles.map(clean).filter(Boolean).slice(0,8):[];
    if(!titles.length)return res.status(400).json({error:"titles_required"});
    const params=new URLSearchParams();
    titles.forEach(v=>params.append("person_titles[]",v));
    params.set("include_similar_titles","true");
    params.set("q_keywords",company);
    params.append("person_locations",location);
    params.set("per_page","25");
    params.set("page","1");
    const response=await fetch(`https://api.apollo.io/api/v1/mixed_people/api_search?${params.toString()}`,{
      method:"POST",
      headers:{"Content-Type":"application/json","Cache-Control":"no-cache",accept:"application/json","x-api-key":key}
    });
    const raw=await response.text();
    let data=null;try{data=raw?JSON.parse(raw):null;}catch{}
    if(!response.ok){
      return res.status(response.status).json({error:"apollo_people_search_failed",message:data?.message||data?.error||raw.slice(0,500)});
    }
    const people=Array.isArray(data?.people)?data.people:[];
    const matches=people.filter(p=>namesAgree(company,p?.organization?.name||p?.organization_name||"")).map(p=>({
      id:p.id||null,
      first_name:p.first_name||null,
      last_name:p.last_name||null,
      name:p.name||[p.first_name,p.last_name].filter(Boolean).join(" "),
      title:p.title||null,
      organization_name:p.organization?.name||p.organization_name||null,
      city:p.city||null,
      state:p.state||null,
      country:p.country||null,
      linkedin_url:p.linkedin_url||null,
      photo_url:p.photo_url||null,
      seniority:p.seniority||null,
      source:"Apollo people search",
      confidence:"Apollo company/title match; project involvement not independently verified"
    }));
    return res.status(200).json({status:"complete",company,location,credits_used:0,total_returned:people.length,matches});
  }catch(error){
    console.error("Apollo project contact search failed",error);
    return res.status(500).json({error:"apollo_project_contact_search_failed",message:error?.message||String(error)});
  }
}
