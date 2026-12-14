(() => {
  if (window.BuildScoutPhase16?.open) return;
  const esc = (v='') => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const state={project:null,projectId:null,candidates:[]};

  function projectCompany(p){
    return p?.general_contractor||p?.contractor||p?.generalContractor||p?.gc_company||p?.gc||'';
  }
  function locationText(p){ return [p?.address,p?.city,p?.state].filter(Boolean).join(', '); }
  function google(q){ return 'https://www.google.com/search?q='+encodeURIComponent(q); }
  function confidence(c){
    let s=0;
    if(c.first||c.last)s+=25;
    if(c.company)s+=10;
    if(c.role)s+=15;
    if(c.email)s+=20;
    if((c.phone||'').replace(/\D/g,'').length>=10)s+=20;
    if(c.source)s+=10;
    return Math.min(100,s);
  }
  function candidateName(c){return [c.first,c.last].filter(Boolean).join(' ')||'Unnamed candidate';}

  function styles(){
    if(document.getElementById('bs16-css'))return;
    const s=document.createElement('style');s.id='bs16-css';
    s.textContent='#bs16{position:fixed;inset:0;z-index:120001;background:rgba(2,10,16,.86);display:flex;align-items:center;justify-content:center;padding:20px;color:#edf4f8}.bs16-shell{width:min(1220px,97vw);max-height:94vh;overflow:auto;background:#0d1e29;border:1px solid #35576b;border-radius:20px;padding:26px;box-shadow:0 28px 90px #0009}.bs16-head{display:flex;justify-content:space-between;gap:18px}.bs16-k{color:#ff9f35;font-weight:900;letter-spacing:.18em;font-size:12px}.bs16-head h2{font-size:34px;margin:6px 0}.bs16-muted{color:#9eb0bc}.bs16-x{width:46px;height:46px;border:0;border-radius:12px;background:#1d3646;color:#fff;font-size:25px;cursor:pointer}.bs16-context{margin:20px 0;padding:16px 18px;border-radius:13px;background:#081721}.bs16-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.bs16-panel{border:1px solid #2f4e61;border-radius:14px;padding:18px;background:#0a1923}.bs16-panel h3{margin:0 0 5px}.bs16-searches{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:14px}.bs16-search{display:block;text-decoration:none;border:1px solid #3b6075;background:#153042;color:#eaf2f6;border-radius:10px;padding:11px 12px;font-weight:800}.bs16-search span{display:block;color:#8fa7b5;font-size:11px;font-weight:500;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bs16-form{display:grid;grid-template-columns:1fr 1fr;gap:10px}.bs16-form label{font-size:11px;font-weight:900;letter-spacing:.08em;color:#9eb0bc}.bs16-form input,.bs16-form select{display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:11px;border-radius:9px;border:1px solid #35576b;background:#06151e;color:#fff}.bs16-wide{grid-column:1/-1}.bs16-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:13px}.bs16-btn{border:1px solid #41677c;background:#193546;color:#fff;border-radius:10px;padding:10px 13px;font-weight:900;cursor:pointer}.bs16-btn.primary{background:#ff9f35;border-color:#ff9f35;color:#08131a}.bs16-btn:disabled{opacity:.55;cursor:not-allowed}.bs16-list{margin-top:18px}.bs16-candidate{display:grid;grid-template-columns:1fr auto;gap:14px;padding:15px;border:1px solid #2f4e61;border-radius:12px;margin-top:9px;background:#081721}.bs16-score{color:#ff9f35;font-weight:900}.bs16-badge{display:inline-block;margin-left:8px;padding:3px 7px;border-radius:999px;font-size:10px;font-weight:900;letter-spacing:.06em;background:#173a2d;color:#7ee2aa}.bs16-badge.warn{background:#3a2d17;color:#ffc36d}.bs16-candidate small{color:#91a6b3}.bs16-candidate-actions{display:flex;gap:7px;flex-wrap:wrap;justify-content:flex-end;align-items:center}.bs16-status{min-height:22px;margin-top:12px;color:#9eb0bc}.bs16-tip{margin-top:14px;border-left:3px solid #ff9f35;padding:10px 12px;background:#081721;color:#aebdc6}@media(max-width:800px){.bs16-grid,.bs16-form,.bs16-searches{grid-template-columns:1fr}.bs16-wide{grid-column:auto}.bs16-candidate{grid-template-columns:1fr}.bs16-candidate-actions{justify-content:flex-start}}';
    document.head.appendChild(s);
  }

  function formCandidate(root){
    const v=id=>root.querySelector(id)?.value?.trim()||'';
    return {first:v('#bs16-first'),last:v('#bs16-last'),company:v('#bs16-company'),role:v('#bs16-role'),email:v('#bs16-email'),phone:v('#bs16-phone'),source:v('#bs16-source'),notes:v('#bs16-notes'),verified:false,saved:false};
  }

  async function addToCRM(c,status){
    const B=window.BuildScoutBackend;
    if(!B?.getSession||!B?.saveContact)throw new Error('CRM contact service is not available in this build.');
    if(!c.verified)throw new Error('Verify the source before adding this contact to CRM.');
    const session=await B.getSession();
    const userId=session?.user?.id;
    if(!userId)throw new Error('Your session expired. Please sign in again.');
    const row={
      user_id:userId,
      project_id:state.projectId,
      first_name:c.first||null,
      last_name:c.last||null,
      company:c.company||null,
      role:c.role||null,
      email:c.email||null,
      phone:c.phone||null,
      source:c.source||null,
      notes:[c.notes,c.verification_note?('Source verification: '+c.verification_note):''].filter(Boolean).join('\n')||null,
      is_primary:false
    };
    const saved=await B.saveContact(row);
    c.saved=true;c.crm_id=saved?.id||null;
    if(status)status.textContent=candidateName(c)+' was added to the project CRM.';
  }

  function renderCandidates(root){
    const list=root.querySelector('#bs16-list');
    if(!state.candidates.length){
      list.innerHTML='<div class="bs16-muted">No candidates yet. Use the targeted searches, Apollo, or enter a candidate manually.</div>';
      return;
    }
    list.innerHTML=state.candidates.map((c,i)=>{
      const verified=c.verified;
      const saved=c.saved;
      return '<div class="bs16-candidate"><div><b>'+esc(candidateName(c))+'</b> <span class="bs16-score">'+confidence(c)+'/100</span> '+(verified?'<span class="bs16-badge">SOURCE VERIFIED</span>':'<span class="bs16-badge warn">UNVERIFIED</span>')+
        '<br><span>'+esc(c.role||'Role unknown')+' • '+esc(c.company||'Company unknown')+'</span>'+
        '<br><small>'+esc(c.email||c.phone||'No direct contact yet')+(c.source?' • Source: '+esc(c.source):'')+'</small>'+
        (c.verification_note?'<br><small>Verification: '+esc(c.verification_note)+'</small>':'')+
        '</div><div class="bs16-candidate-actions">'+
        '<button class="bs16-btn" data-research="'+i+'">Research</button>'+
        '<button class="bs16-btn" data-verify="'+i+'" '+(verified?'disabled':'')+'>'+ (verified?'Verified':'Verify source') +'</button>'+
        '<button class="bs16-btn primary" data-crm="'+i+'" '+((!verified||saved)?'disabled':'')+'>'+ (saved?'In CRM':'Add to CRM') +'</button>'+
        '</div></div>';
    }).join('');

    list.querySelectorAll('[data-research]').forEach(b=>b.onclick=()=>{
      const c=state.candidates[Number(b.dataset.research)];
      window.open(google([c.first,c.last,c.company,c.role].filter(Boolean).join(' ')),'_blank','noopener');
    });
    list.querySelectorAll('[data-verify]').forEach(b=>b.onclick=()=>{
      const c=state.candidates[Number(b.dataset.verify)];
      const status=root.querySelector('#bs16-status');
      if(!c.source){status.textContent='Add a source URL or source name before verifying this candidate.';return;}
      c.verified=true;
      c.verification_note='Source reviewed by the BuildScout user. This does not claim project-specific involvement unless the source proves it.';
      status.textContent=candidateName(c)+' marked source verified.';
      renderCandidates(root);
    });
    list.querySelectorAll('[data-crm]').forEach(b=>b.onclick=async()=>{
      const c=state.candidates[Number(b.dataset.crm)],status=root.querySelector('#bs16-status');
      b.disabled=true;b.textContent='Saving…';
      try{await addToCRM(c,status);renderCandidates(root);}
      catch(err){status.textContent=err?.message||String(err);b.disabled=false;b.textContent='Add to CRM';}
    });
  }

  async function open(projectIdOverride=null,projectDataOverride=null){
    styles();
    const B=window.BuildScoutBackend;
    if(!B?.getProjects){console.warn('BuildScout Phase 16: backend unavailable');return;}
    const id=projectIdOverride||document.querySelector('#crm-modal [onclick*="saveOpportunity"]')?.getAttribute('onclick')?.match(/saveOpportunity\(['"]([^'"]+)['"]\)/)?.[1];
    if(!id){alert('BuildScout could not identify the current project.');return;}
    const p=projectDataOverride||(await B.getProjects()).find(x=>String(x.id)===String(id));
    if(!p){alert('BuildScout could not load the current project.');return;}
    state.project=p;state.projectId=id;state.candidates=[];
    document.getElementById('bs16')?.remove();
    const co=projectCompany(p),loc=locationText(p),name=p?.name||'Project';
    const searches=[
      {label:'Estimator',q:'"'+co+'" estimator '+loc},
      {label:'Project manager',q:'"'+co+'" "project manager" '+loc},
      {label:'Preconstruction',q:'"'+co+'" preconstruction '+loc},
      {label:'Purchasing',q:'"'+co+'" purchasing procurement '+loc},
      {label:'Project-specific',q:'"'+co+'" "'+name+'"'},
      {label:'LinkedIn people',q:'site:linkedin.com/in "'+co+'" estimator OR "project manager" OR preconstruction'}
    ];
    const wrap=document.createElement('div');wrap.id='bs16';
    wrap.innerHTML='<div class="bs16-shell"><div class="bs16-head"><div><div class="bs16-k">CONTACT RESEARCH ENGINE</div><h2>Find the person behind the project</h2><div class="bs16-muted">Public-web research first. Paid enrichment stays optional.</div></div><button class="bs16-x">×</button></div>'+
      '<div class="bs16-context"><b>'+esc(name)+'</b><br><span class="bs16-muted">Target: '+esc(co||'Company not identified')+' • '+esc(loc||'Location unavailable')+'</span></div>'+
      '<div class="bs16-grid"><section class="bs16-panel"><h3>1. Run targeted research</h3><div class="bs16-muted">Open focused searches for the roles most likely to influence the job.</div><div class="bs16-searches">'+searches.map(x=>'<a class="bs16-search" href="'+esc(google(x.q))+'" target="_blank" rel="noopener">'+esc(x.label)+'<span>'+esc(x.q)+'</span></a>').join('')+'</div><div class="bs16-tip">Use project-specific evidence whenever possible. A person being employed by the GC is not, by itself, proof that they worked on this permit.</div></section>'+
      '<section class="bs16-panel"><h3>2. Capture a candidate</h3><div class="bs16-form"><label>FIRST NAME<input id="bs16-first"></label><label>LAST NAME<input id="bs16-last"></label><label>COMPANY<input id="bs16-company" value="'+esc(co)+'"></label><label>ROLE<select id="bs16-role"><option>Estimator</option><option>Project Manager</option><option>Preconstruction Manager</option><option>Purchasing / Procurement</option><option>Developer / Owner</option><option>General Contractor</option><option>Other</option></select></label><label>DIRECT EMAIL<input id="bs16-email" type="email"></label><label>DIRECT PHONE<input id="bs16-phone" type="tel"></label><label class="bs16-wide">SOURCE / URL<input id="bs16-source" placeholder="Company page, LinkedIn, directory, permit record..."></label><label class="bs16-wide">NOTES<input id="bs16-notes" placeholder="Why this person looks relevant"></label></div><div class="bs16-actions"><button class="bs16-btn primary" id="bs16-apollo">Search Apollo</button><button class="bs16-btn" id="bs16-add">Add candidate</button><button class="bs16-btn" id="bs16-copy">Copy research brief</button></div><div class="bs16-status" id="bs16-status"></div></section></div>'+
      '<section class="bs16-panel bs16-list"><h3>3. Review, verify & save</h3><div class="bs16-muted">Only contacts you explicitly verify can be saved to CRM.</div><div id="bs16-list"></div></section></div>';
    document.body.appendChild(wrap);
    wrap.querySelector('.bs16-x').onclick=()=>wrap.remove();
    wrap.onclick=e=>{if(e.target===wrap)wrap.remove();};
    renderCandidates(wrap);

    wrap.querySelector('#bs16-apollo').onclick=async()=>{
      const btn=wrap.querySelector('#bs16-apollo'),status=wrap.querySelector('#bs16-status');
      btn.disabled=true;btn.textContent='Searching Apollo…';
      try{
        const result=await B.searchProjectContacts(co,loc,['Estimator','Project Manager','Preconstruction Manager','Purchasing','Procurement','Owner','President','Vice President','Project Executive']);
        const matches=result.matches||[];
        state.candidates=matches.map(x=>({first:x.first_name||'',last:x.last_name||'',company:x.organization_name||co,role:x.title||'Unknown',email:x.email||'',phone:x.phone_number||'',source:x.linkedin_url||'Apollo people search',notes:x.confidence||'',apollo_id:x.id||null,verified:false,saved:false}));
        status.textContent=matches.length?'Apollo returned '+matches.length+' company/title matches. Review the source before treating anyone as project-specific.':'Apollo returned no safe matches. Use the public-web searches on the left.';
        renderCandidates(wrap);
      }catch(err){
        const links=searches.slice(0,3).map(x=>'<a class="bs16-search" href="'+esc(google(x.q))+'" target="_blank" rel="noopener">'+esc(x.label)+'<span>'+esc(x.q)+'</span></a>').join('');
        status.innerHTML='Apollo is unavailable for this account. BuildScout is switching to public-web research.<div class="bs16-searches" style="margin-top:10px">'+links+'</div>';
      }finally{btn.disabled=false;btn.textContent='Search Apollo';}
    };

    wrap.querySelector('#bs16-add').onclick=()=>{
      const c=formCandidate(wrap),status=wrap.querySelector('#bs16-status');
      if(!(c.first||c.last)){status.textContent='Add the candidate’s name first.';return;}
      if(!c.source&&!c.email&&!c.phone){status.textContent='Add a source, email or phone so BuildScout has evidence for this candidate.';return;}
      state.candidates.push(c);
      status.textContent=candidateName(c)+' added. Verify the source before saving to CRM.';
      ['#bs16-first','#bs16-last','#bs16-email','#bs16-phone','#bs16-source','#bs16-notes'].forEach(sel=>{const el=wrap.querySelector(sel);if(el)el.value='';});
      renderCandidates(wrap);
    };

    wrap.querySelector('#bs16-copy').onclick=async()=>{
      const brief='Research '+(co||'the general contractor')+' for '+name+' in '+(loc||'this market')+'. Find the estimator, project manager, preconstruction manager, purchasing contact, developer or owner tied to the work. Verify the current role and capture a source plus direct email or phone when publicly available.';
      try{await navigator.clipboard.writeText(brief);wrap.querySelector('#bs16-status').textContent='Research brief copied.';}
      catch{wrap.querySelector('#bs16-status').textContent='Could not copy automatically.';}
    };
  }

  window.BuildScoutPhase16={open};
  window.BuildScoutPhase15=window.BuildScoutPhase16;
})();