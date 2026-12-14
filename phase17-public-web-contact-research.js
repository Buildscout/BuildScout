(() => {
  if (window.BuildScoutPhase17?.open) return;
  const esc=v=>String(v??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[m]));
  const clean=v=>String(v??"").trim();
  const companyOf=p=>p?.general_contractor||p?.contractor||p?.generalContractor||p?.gc_company||p?.gc||"";
  const locationOf=p=>[p?.address,p?.city,p?.state].filter(Boolean).join(", ");
  const nameOf=c=>[c.first,c.last].filter(Boolean).join(" ")||c.name||"Unnamed candidate";
  const google=q=>"https://www.google.com/search?q="+encodeURIComponent(q);
  const state={project:null,projectId:null,candidates:[],results:[]};

  function styles(){
    if(document.getElementById("bs17-css"))return;
    const s=document.createElement("style");s.id="bs17-css";
    s.textContent=".bs17{position:fixed;inset:0;z-index:120002;background:rgba(2,10,16,.88);display:flex;align-items:center;justify-content:center;padding:18px;color:#edf4f8}.bs17-shell{width:min(1280px,98vw);max-height:95vh;overflow:auto;background:#0d1e29;border:1px solid #35576b;border-radius:20px;padding:24px;box-shadow:0 28px 90px #0009}.bs17-head{display:flex;justify-content:space-between;gap:16px}.bs17-k{color:#ff9f35;font-weight:900;letter-spacing:.18em;font-size:12px}.bs17 h2{font-size:34px;margin:6px 0}.bs17-muted{color:#9eb0bc}.bs17-x{width:44px;height:44px;border:0;border-radius:12px;background:#1d3646;color:#fff;font-size:25px;cursor:pointer}.bs17-context{margin:16px 0;padding:14px 16px;border-radius:12px;background:#081721}.bs17-toolbar{display:flex;gap:9px;flex-wrap:wrap;margin:14px 0}.bs17-btn{border:1px solid #41677c;background:#193546;color:#fff;border-radius:10px;padding:10px 14px;font-weight:900;cursor:pointer}.bs17-btn.primary{background:#ff9f35;border-color:#ff9f35;color:#08131a}.bs17-btn:disabled{opacity:.55}.bs17-status{min-height:22px;color:#9eb0bc;margin:10px 0}.bs17-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.bs17-panel{border:1px solid #2f4e61;border-radius:14px;padding:16px;background:#0a1923}.bs17-panel h3{margin:0 0 5px}.bs17-results{display:grid;gap:9px;margin-top:12px}.bs17-result{padding:13px;border:1px solid #2f4e61;border-radius:11px;background:#081721}.bs17-result b{display:block}.bs17-result a{color:#8bc9ef;word-break:break-all}.bs17-snippet{color:#9eb0bc;font-size:13px;line-height:1.4;margin-top:5px}.bs17-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:9px}.bs17-pill{display:inline-block;margin-left:7px;padding:3px 7px;border-radius:999px;font-size:10px;font-weight:900;background:#173a2d;color:#7ee2aa}.bs17-person{display:grid;grid-template-columns:1fr auto;gap:12px;padding:14px;border:1px solid #2f4e61;border-radius:11px;background:#081721}.bs17-person small{color:#91a6b3}.bs17-empty{padding:16px;color:#9eb0bc;background:#081721;border-radius:10px}@media(max-width:850px){.bs17-grid{grid-template-columns:1fr}.bs17-person{grid-template-columns:1fr}}";
    document.head.appendChild(s);
  }

  async function sessionToken(){
    const B=window.BuildScoutBackend;
    const s=await B?.getSession?.();
    return s?.access_token||s?.session?.access_token||s?.user?.access_token||"";
  }

  async function runResearch(root){
    const p=state.project,co=companyOf(p),loc=locationOf(p),name=p?.name||"";
    const btn=root.querySelector("#bs17-run"),status=root.querySelector("#bs17-status");
    btn.disabled=true;btn.textContent="Researching public web…";status.textContent="Searching multiple public-web queries for company, role and project evidence.";
    try{
      const token=await sessionToken();
      if(!token)throw new Error("Your session expired. Please sign in again.");
      const r=await fetch("/api/public-web-research",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({company:co,location:loc,project:name})});
      const raw=await r.text();
      let data=null;
      try{data=raw?JSON.parse(raw):null;}catch(_){
        throw new Error("Research API returned HTTP "+r.status+" instead of JSON. Response starts: "+raw.slice(0,180));
      }
      if(!r.ok)throw new Error(data?.message||data?.error||"Public web research failed (HTTP "+r.status+").");
      state.results=data.results||[];
      state.candidates=(data.people||[]).map(x=>({name:x.name,first:x.name?.split(" ")[0]||"",last:x.name?.split(" ").slice(1).join(" ")||"",company:x.company||co,role:x.role||"Construction professional",source:x.source||"",notes:x.snippet||"",verified:false,saved:false}));
      status.textContent="Research complete: "+state.results.length+" source results and "+state.candidates.length+" likely people found. Review the evidence before saving anyone.";
      render(root);
    }catch(e){status.textContent=e?.message||String(e);}
    finally{btn.disabled=false;btn.textContent="Run public-web research";}
  }

  async function addCRM(c,status){
    const B=window.BuildScoutBackend;
    if(!B?.getSession||!B?.saveContact)throw new Error("CRM contact service is not available in this build.");
    if(!c.verified)throw new Error("Verify the source before adding this contact to CRM.");
    const s=await B.getSession(),uid=s?.user?.id;
    if(!uid)throw new Error("Your session expired. Please sign in again.");
    await B.saveContact({user_id:uid,project_id:state.projectId,first_name:c.first||null,last_name:c.last||null,company:c.company||null,role:c.role||null,email:null,phone:null,source:c.source||null,notes:c.notes||null,is_primary:false});
    c.saved=true;status.textContent=nameOf(c)+" was added to the project CRM.";render(rootForStatus(status));
  }
  function rootForStatus(el){return el.closest(".bs17-shell")?.parentElement||document.getElementById("bs17");}

  function render(root){
    const people=root.querySelector("#bs17-people"),sources=root.querySelector("#bs17-sources");
    people.innerHTML=state.candidates.length?state.candidates.map((c,i)=>"<div class='bs17-person'><div><b>"+esc(nameOf(c))+"</b>"+(c.verified?"<span class='bs17-pill'>SOURCE VERIFIED</span>":"")+"<br><span>"+esc(c.role)+" • "+esc(c.company)+"</span><br><small>"+esc(c.notes||"Public-web candidate")+"</small></div><div class='bs17-actions'><button class='bs17-btn' data-open='"+i+"'>Open source</button><button class='bs17-btn' data-verify='"+i+"' "+(c.verified?"disabled":"")+">"+(c.verified?"Verified":"Verify source")+"</button><button class='bs17-btn primary' data-crm='"+i+"' "+((!c.verified||c.saved)?"disabled":"")+">"+(c.saved?"In CRM":"Add to CRM")+"</button></div></div>").join(""):"<div class='bs17-empty'>No likely people were extracted yet. Review the source results below and add a candidate manually in the next step.";
    sources.innerHTML=state.results.length?state.results.map((r,i)=>"<article class='bs17-result'><b>"+esc(r.title)+"</b><a href='"+esc(r.url)+"' target='_blank' rel='noopener'>"+esc(r.url)+"</a><div class='bs17-snippet'>"+esc(r.snippet||"")+"</div><div class='bs17-actions'><button class='bs17-btn' data-capture='"+i+"'>Use as candidate evidence</button></div></article>").join(""):"<div class='bs17-empty'>Run public-web research to populate evidence.</div>";
    people.querySelectorAll("[data-open]").forEach(b=>b.onclick=()=>window.open(state.candidates[+b.dataset.open].source,"_blank","noopener"));
    people.querySelectorAll("[data-verify]").forEach(b=>b.onclick=()=>{const c=state.candidates[+b.dataset.verify];c.verified=true;root.querySelector("#bs17-status").textContent=nameOf(c)+" marked source verified. Project-specific involvement still requires evidence.";render(root);});
    people.querySelectorAll("[data-crm]").forEach(b=>b.onclick=async()=>{const c=state.candidates[+b.dataset.crm],st=root.querySelector("#bs17-status");b.disabled=true;try{await addCRM(c,st);}catch(e){st.textContent=e?.message||String(e);b.disabled=false;}});
    sources.querySelectorAll("[data-capture]").forEach(b=>b.onclick=()=>{const r=state.results[+b.dataset.capture];const st=root.querySelector("#bs17-status");st.textContent="Source selected. Use the project CRM/contact form to capture the person's name if the source identifies one: "+r.title;window.open(r.url,"_blank","noopener");});
  }

  async function open(projectIdOverride=null,projectDataOverride=null){
    styles();
    const B=window.BuildScoutBackend;if(!B?.getProjects)return;
    const id=projectIdOverride;if(!id){alert("BuildScout could not identify the current project.");return;}
    const p=projectDataOverride||(await B.getProjects()).find(x=>String(x.id)===String(id));
    if(!p){alert("BuildScout could not load the current project.");return;}
    state.project=p;state.projectId=id;state.candidates=[];state.results=[];
    document.getElementById("bs17")?.remove();
    const co=companyOf(p),loc=locationOf(p),name=p?.name||"Project";
    const root=document.createElement("div");root.id="bs17";root.className="bs17";
    root.innerHTML="<div class='bs17-shell'><div class='bs17-head'><div><div class='bs17-k'>PUBLIC-WEB CONTACT RESEARCH</div><h2>Find the people behind the project</h2><div class='bs17-muted'>BuildScout now searches the public web directly instead of sending you to Google one query at a time.</div></div><button class='bs17-x'>×</button></div><div class='bs17-context'><b>"+esc(name)+"</b><br><span class='bs17-muted'>Target: "+esc(co||"Company not identified")+" • "+esc(loc||"Location unavailable")+"</span></div><div class='bs17-toolbar'><button id='bs17-run' class='bs17-btn primary'>Run public-web research</button><button id='bs17-company' class='bs17-btn'>Open company search</button><button id='bs17-linkedin' class='bs17-btn'>Open LinkedIn search</button></div><div id='bs17-status' class='bs17-status'>Ready. Click Run public-web research.</div><div class='bs17-grid'><section class='bs17-panel'><h3>Likely people</h3><div class='bs17-muted'>Candidates are only suggestions. Verify the source before saving to CRM.</div><div id='bs17-people' class='bs17-results'></div></section><section class='bs17-panel'><h3>Source evidence</h3><div class='bs17-muted'>Titles, snippets and source URLs returned by public-web search.</div><div id='bs17-sources' class='bs17-results'></div></section></div></div>";
    document.body.appendChild(root);
    root.querySelector(".bs17-x").onclick=()=>root.remove();
    root.onclick=e=>{if(e.target===root)root.remove();};
    root.querySelector("#bs17-run").onclick=()=>runResearch(root);
    root.querySelector("#bs17-company").onclick=()=>window.open(google('"'+co+'" '+loc),'_blank','noopener');
    root.querySelector("#bs17-linkedin").onclick=()=>window.open(google('site:linkedin.com/in "'+co+'" construction estimator project manager preconstruction'),'_blank','noopener');
    render(root);
  }

  window.BuildScoutPhase17={open};
  window.BuildScoutPhase16=window.BuildScoutPhase17;
  window.BuildScoutPhase15=window.BuildScoutPhase17;
})();