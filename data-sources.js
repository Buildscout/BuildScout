window.BuildScoutDataSources = (() => {
  const markets = [
    {country:"United States", region:"Federal", market:"SAM.gov", source:"Federal contract opportunities", status:"Planned", records:0, lastSync:"—", kind:"Project discovery"},
    {country:"United States", region:"Federal", market:"USAspending", source:"Federal contract awards", status:"Planned", records:0, lastSync:"—", kind:"Project evidence"},
    {country:"Canada", region:"Federal", market:"CanadaBuys", source:"Federal tender opportunities", status:"Planned", records:0, lastSync:"—", kind:"Project discovery"},
    {country:"United States", region:"Texas", market:"Dallas–Fort Worth", source:"Planning / bid / project sources", status:"Planned", records:0, lastSync:"—", kind:"Project discovery"},
    {country:"United States", region:"Texas", market:"Houston", source:"Planning / bid / project sources", status:"Planned", records:0, lastSync:"—", kind:"Project discovery"},
    {country:"United States", region:"Texas", market:"Austin", source:"Planning / bid / project sources", status:"Planned", records:0, lastSync:"—", kind:"Project discovery"},
    {country:"United States", region:"Illinois", market:"Chicago", source:"Planning / bid / project sources", status:"Planned", records:0, lastSync:"—", kind:"Project discovery"},
    {country:"United States", region:"New York", market:"New York City", source:"Planning / bid / project sources", status:"Planned", records:0, lastSync:"—", kind:"Project discovery"},
    {country:"Canada", region:"Ontario", market:"Toronto", source:"Planning / bid / project sources", status:"Planned", records:0, lastSync:"—", kind:"Project discovery"},
    {country:"Canada", region:"British Columbia", market:"Vancouver", source:"Planning / bid / project sources", status:"Planned", records:0, lastSync:"—", kind:"Project discovery"},
    {country:"Canada", region:"Alberta", market:"Calgary", source:"Planning / bid / project sources", status:"Planned", records:0, lastSync:"—", kind:"Project discovery"},
    {country:"Canada", region:"Quebec", market:"Montréal", source:"Planning / bid / project sources", status:"Planned", records:0, lastSync:"—", kind:"Project discovery"}
  ];
  function sourcePageHTML(){
    const connected = markets.filter(x=>x.status==="Ready" || x.status==="Live").length;
    const imported = markets.reduce((sum,m)=>sum+(Number(m.records)||0),0);
    return `
      <div class="pagehead">
        <div>
          <h1>North America Data Sources</h1>
          <div class="muted">BuildScout discovers real construction projects first. Permits and awards are supporting evidence, not the project itself.</div>
        </div>
        <button class="btn primary" onclick="BuildScoutDataSources.openImport()">Data sync status</button>
      </div>
      <div class="statline">
        <div class="stat"><small>Countries</small><b>2</b></div>
        <div class="stat"><small>Markets configured</small><b>${markets.length}</b></div>
        <div class="stat"><small>Connected / ready</small><b>${connected}</b></div>
        <div class="stat"><small>Source records</small><b>${imported.toLocaleString()}</b></div>
      </div>
      <div class="panel">
        <div class="filterbar">
          <input id="ds-search" placeholder="Search country, state/province, city..." oninput="BuildScoutDataSources.filter()">
          <select id="ds-country" onchange="BuildScoutDataSources.filter()">
            <option value="All">All countries</option>
            <option>United States</option>
            <option>Canada</option>
          </select>
          <select id="ds-status" onchange="BuildScoutDataSources.filter()">
            <option value="All">All statuses</option>
            <option>Live</option>
            <option>Ready</option>
            <option>Planned</option>
          </select>
        </div>
        <div id="ds-table"></div>
      </div>
      <div class="panel" style="margin-top:14px">
        <h2>How North America coverage works</h2>
        <p class="muted">BuildScout separates project discovery from supporting evidence. A project must come from a real project signal such as a planning record, procurement notice, bid opportunity, development announcement or licensed project source. Permits can corroborate a project but cannot qualify by themselves.</p>
        <div class="grid">
          <div class="source-card"><h3>1. Discover</h3><p class="muted">Find real project signals from planning, procurement, bid and development sources.</p></div>
          <div class="source-card"><h3>2. Qualify</h3><p class="muted">Reject permit-only records and score candidates using project-specific evidence.</p></div>
          <div class="source-card"><h3>3. Enrich</h3><p class="muted">Attach plans, specs, companies, contacts, dates and project events when evidence supports them.</p></div>
          <div class="source-card"><h3>4. Verify</h3><p class="muted">Keep source URLs, timestamps and confidence with every important project fact.</p></div>
        </div>
      </div>
    `;
  }

  function badge(status){
    if(status==="Live") return '<span class="badge-good">● Live</span>';
    if(status==="Ready") return '<span class="badge-good">● Ready</span>';
    if(status==="Error") return '<span class="badge-warn">● Error</span>';
    return '<span class="badge-warn">● Planned</span>';
  }

  function tableHTML(rows){
    return `<div style="overflow:auto"><table><thead><tr>
      <th>Country</th><th>Region</th><th>Market</th><th>Source</th><th>Coverage</th><th>Status</th><th>Records</th><th>Last sync</th><th></th>
    </tr></thead><tbody>${rows.map(m=>`
      <tr>
        <td>${esc2(m.country)}</td>
        <td>${esc2(m.region)}</td>
        <td><b>${esc2(m.market)}</b></td>
        <td>${esc2(m.source)}</td>
        <td>${esc2(m.kind||"Project discovery")}</td>
        <td>${badge(m.status)}</td>
        <td>${Number(m.records||0).toLocaleString()}</td>
        <td>${esc2(m.lastSync)}</td>
        <td><button class="btn secondary" onclick="BuildScoutDataSources.marketAction('${encodeURIComponent(m.country)}','${encodeURIComponent(m.region)}','${encodeURIComponent(m.market)}')">${m.status==="Live"?"Status":m.status==="Ready"?"Open":"Plan"}</button></td>
      </tr>`).join("")}</tbody></table></div>`;
  }

  function render(){
    const main=document.getElementById("main");
    if(!main) return;
    main.innerHTML=sourcePageHTML();
    filter();
    refreshStatus();
  }

  function filter(){
    const q=(document.getElementById("ds-search")?.value||"").toLowerCase();
    const country=document.getElementById("ds-country")?.value||"All";
    const status=document.getElementById("ds-status")?.value||"All";
    const rows=markets.filter(m=>{
      const hay=`${m.country} ${m.region} ${m.market} ${m.source}`.toLowerCase();
      return (!q || hay.includes(q)) && (country==="All" || m.country===country) && (status==="All" || m.status===status);
    });
    const target=document.getElementById("ds-table");
    if(target) target.innerHTML=tableHTML(rows);
  }

  async function refreshStatus(){
    const bindings=[
      {key:"austin", market:"Austin"},
      {key:"nyc", market:"New York City"}
    ];
    try{
      const response=await fetch("/api/sync-status");
      if(!response.ok) throw new Error(`HTTP ${response.status}`);
      const data=await response.json();
      bindings.forEach(({key,market})=>{
        const row=markets.find(m=>m.market===market);
        const status=data?.sources?.[key];
        if(!row || !status) return;
        row.status=status.status==="live" ? "Live" : "Ready";
        row.records=Number(status.records||0);
        const latest=status.latestSync;
        if(latest?.completed_at){
          row.lastSync=`${new Date(latest.completed_at).toLocaleString()} · ${latest.status}`;
        }else if(status.health?.state==="telemetry_pending"){
          row.lastSync=row.records ? "Live source · telemetry pending" : "Awaiting first sync";
        }
      });
    }catch(error){
      bindings.forEach(({market})=>{
        const row=markets.find(m=>m.market===market);
        if(row) row.lastSync="Status unavailable";
      });
    }
    filter();
  }

  function openImport(){
    const austin=markets.find(m=>m.market==="Austin");
    alert(`Austin is live with ${Number(austin?.records||0).toLocaleString()} source-backed projects. Production syncing now runs through the protected server-side ingestion endpoint.`);
  }

  function marketAction(country,region,market){
    country=decodeURIComponent(country); region=decodeURIComponent(region); market=decodeURIComponent(market);
    const row=markets.find(m=>m.market===market && m.region===region && m.country===country);
    if(row?.status==="Live"){
      alert(`${market} is live. Records: ${Number(row.records||0).toLocaleString()}. Last sync: ${row.lastSync}.`);
      return;
    }
    alert(`${market}, ${region} (${country}) is configured in the North America market plan. Its official/licensed connector is not live yet.`);
  }

  function esc2(v){return String(v??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[m]))}

  return {render,filter,refreshStatus,openImport,marketAction,markets};
})();
