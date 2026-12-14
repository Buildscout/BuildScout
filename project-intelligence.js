// BuildScout Phase 24 — verified project intelligence panel
(function(){
  const esc=v=>String(v??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[m]));
  const clean=v=>String(v||"").trim();
  function badge(confidence){const c=clean(confidence)||"unknown";return `<span class="intel-confidence ${esc(c)}">${esc(c.replace("-"," "))}</span>`;}
  let currentProjectData=null;
  async function open(projectId,projectName,projectData){
    currentProjectData=projectData||null;
    const old=document.getElementById("buildScoutIntelligenceModal");if(old)old.remove();
    const modal=document.createElement("div");modal.id="buildScoutIntelligenceModal";modal.className="intel-modal";
    modal.innerHTML=`<div class="intel-box"><button class="close" onclick="BuildScoutIntelligence.close()">×</button><div class="bs-eyebrow">VERIFIED PROJECT INTELLIGENCE</div><h2>${esc(projectName||"Project")}</h2><div id="intelBody" class="muted">Loading project team, contacts and source evidence…</div></div>`;
    document.body.appendChild(modal);
    try{
      const [intel,docs]=await Promise.all([BuildScoutBackend.getProjectIntelligence(projectId),BuildScoutBackend.getProjectDocuments(projectId)]);
      const companies=intel.companies||[],contacts=intel.contacts||[],sources=intel.sources||[];
      document.getElementById("intelBody").innerHTML=`
        <div class="intel-summary"><div><small>Companies</small><b>${companies.length}</b></div><div><small>Contacts</small><b>${contacts.length}</b></div><div><small>Plans & docs</small><b>${docs.length}</b></div><div><small>Source signals</small><b>${sources.length}</b></div></div>
        <section class="intel-section"><div class="intel-title"><div><h3>Project team</h3><span>Only source-backed names are shown</span></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn secondary" onclick="BuildScoutIntelligence.research('${projectId}')">Research project team</button><button class="btn secondary" onclick="BuildScoutCRM.open('${projectId}')">Open CRM</button></div></div>${companies.length?`<div class="intel-list">${companies.map(x=>`<article class="intel-company"><div><small>${esc(x.role)}</small><b>${esc(x.company_name)}</b><p>${x.source?`Evidence: ${esc(x.source.source_name)}${x.source.source_record_id?` · ${esc(x.source.source_record_id)}`:""}`:"Source-backed project record"} · ${x.contact_count||0} verified contact${x.contact_count===1?"":"s"}</p>${x.website||x.phone?`<p>${esc([x.website,x.phone].filter(Boolean).join(" · "))}</p>`:""}</div>${badge(x.confidence)}</article>`).join("")}</div>`:`<div class="intel-empty">No verified project companies yet. BuildScout should enrich this project before recommending outreach.</div>`}</section>
        <section class="intel-section"><div class="intel-title"><div><h3>Decision makers</h3><span>Contact data remains tied to source evidence</span></div><button class="btn secondary" onclick="BuildScoutIntelligence.research('${projectId}')">Research contact</button></div>${contacts.length?`<div class="intel-list">${contacts.map(x=>`<article><div><small>${esc(x.title||"Contact")}</small><b>${esc(x.full_name)}</b><p>${esc([x.email,x.phone].filter(Boolean).join(" · "))}</p></div>${badge(x.confidence)}</article>`).join("")}</div>`:`<div class="intel-empty">No verified decision-maker contacts yet. This company is eligible for source-backed contact research; BuildScout will not guess a person or email.</div>`}</section>
        <section class="intel-section"><div class="intel-title"><h3>Plans & specifications</h3><button class="btn secondary" onclick="BuildScoutProjectDocuments.open('${projectId}',${JSON.stringify(projectName||"Project")})">${docs.length?`Open ${docs.length} document${docs.length===1?"":"s"}`:"Open document center"}</button></div><div class="intel-empty">${docs.length?"Authorized/public project documents are available in the document center.":"No authorized/public plans are attached yet."}</div></section>
        <section class="intel-section"><div class="intel-title"><h3>Source evidence</h3><span>${sources.length} signal${sources.length===1?"":"s"}</span></div>${sources.length?`<div class="intel-list">${sources.map(x=>`<article><div><small>${esc(x.source_type.replaceAll("_"," "))}</small><b>${esc(x.source_name)}</b><p>${esc(x.source_record_id||"")}</p></div>${badge(x.confidence)}</article>`).join("")}</div>`:`<div class="intel-empty">No structured source evidence has been attached yet.</div>`}</section>`;
    }catch(error){
      console.error("Project Intelligence data load failed:",error);
      const p=projectData||{};
      const body=document.getElementById("intelBody");
      if(body){
        body.innerHTML=`
          <div class="intel-summary"><div><small>Companies</small><b>${(p.general_contractor||p.developer)?1:0}</b></div><div><small>Contacts</small><b>0</b></div><div><small>Plans & docs</small><b>${Number(p.document_count||0)}</b></div><div><small>Source signals</small><b>${p.source?1:0}</b></div></div>
          <section class="intel-section"><div class="intel-title"><div><h3>Project team</h3><span>Current verified project record</span></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn secondary" onclick="BuildScoutIntelligence.research('\${projectId}')">Research team</button><button class="btn secondary" onclick="BuildScoutCRM.open('\${projectId}')">Open CRM</button></div></div><div class="intel-list">
            ${p.developer?`<article class="intel-company"><div><small>Developer / Owner</small><b>${esc(p.developer)}</b><p>Stored on the verified project record.</p></div>${badge("source-backed")}</article>`:""}
            ${p.general_contractor?`<article class="intel-company"><div><small>General Contractor</small><b>${esc(p.general_contractor)}</b><p>Stored on the verified project record.</p></div>${badge("source-backed")}</article>`:""}
            ${(!p.developer&&!p.general_contractor)?`<div class="intel-empty">No project team company is identified in the current project record yet.</div>`:""}
          </div></section>
          <section class="intel-section"><div class="intel-title"><h3>Project facts</h3><span>Source record</span></div><div class="intel-list"><article><div><small>Project type</small><b>${esc(p.type||"Unknown")}</b><p>Stage: ${esc(p.stage||"Unknown")} · Source: ${esc(p.source||"Unknown")}</p></div>${badge("source-backed")}</article></div></section>
          <section class="intel-section"><div class="intel-title"><div><h3>Research status</h3><span>Phase 24 foundation</span></div><button class="btn secondary" onclick="BuildScoutIntelligence.research('\${projectId}')">Start research</button></div><div class="intel-empty">The verified project record is loading correctly, but the Phase 24 intelligence tables are not installed in the current Supabase database. BuildScout now includes the migration in the repo; once that migration is run, company relationships, contacts and source evidence will persist here.</div></section>`;
      }
    }
  }
  async function research(projectId){
    const launch=async()=>{
      if(window.BuildScoutPhase17?.open){
        close();
        try{
          await window.BuildScoutPhase17.open(projectId,currentProjectData);
        }catch(error){
          console.error("Project team research failed:",error);
          alert("Project team research failed to open: "+(error?.message||String(error)));
        }
        return true;
      }
      return false;
    };

    // Always prefer the current research engine. Older Phase 15/16 loaders may
    // already be cached on the page and must not block the newer implementation.
    if(await launch()) return;

    document.querySelectorAll('script[data-buildscout-phase15-loader],script[data-buildscout-phase17-loader]').forEach(s=>s.remove());

    const script=document.createElement('script');
    script.src='phase17-public-web-contact-research.js?v=20261214-2';
    script.async=true;
    script.dataset.buildscoutPhase17Loader='1';
    script.onload=async()=>{
      if(!(await launch())){
        alert("Public-web contact research loaded but did not register. Please refresh once and try again.");
      }
    };
    script.onerror=()=>{
      alert("Public-web contact research could not load. Please refresh once and try again.");
    };
    document.body.appendChild(script);
  }

  function close(){document.getElementById("buildScoutIntelligenceModal")?.remove();}
  window.BuildScoutIntelligence={open,close,research};
})();