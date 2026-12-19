'use strict';
(() => {
  const get = id => document.getElementById(id);
  const el = (tag, text, cls) => {const e=document.createElement(tag); if(text!=null)e.textContent=String(text); if(cls)e.className=cls; return e;};
  const usd = new Intl.NumberFormat('fr-FR',{style:'currency',currency:'USD',maximumFractionDigits:2});
  const percent = new Intl.NumberFormat('fr-FR',{style:'percent',maximumFractionDigits:2});
  const f=(v,formatter)=>Number.isFinite(v)?formatter.format(v):'Non estimé';
  const labels={directional:'Un compte · directionnel','alternate-timing':'Un compte · activité alternée','cash-hedge':'Un compte + couverture cash','opposing-pair':'Deux comptes · expositions opposées','paired-prop':'Deux comptes · expositions opposées','prop-pair':'Deux comptes · expositions opposées','paired-evaluations':'Deux comptes · expositions opposées','paired-alternating':'Deux comptes · sans chevauchement'};
  const help={directional:'Référence avec un compte simulé.','alternate-timing':'Un seul compte : une session sur deux reste inactive.','cash-hedge':'Jambe externe opposée fictive. Le capital réellement nécessaire n’est pas estimé.','opposing-pair':'Qualification = au moins un des deux comptes, avec deux frais.','prop-pair':'Qualification = au moins un des deux comptes, avec deux frais.','paired-evaluations':'Qualification = au moins un des deux comptes, avec deux frais.','paired-alternating':'Deux comptes alternent sans positions simultanées ; deux frais et arrêt séparé. Ce n’est pas un feu vert contractuel.'};
  const doi = /^ssrn:10\.2139\/ssrn\.(\d+)$/i;
  const curated=[
    {id:'ssrn:10.2139/ssrn.7445798',title:'Prop-Firm Challenges: A Barrier Model of Pass Rates and Expected Value',track:'Méthode : seuils de qualification et plancher suiveur'},
    {id:'ssrn:10.2139/ssrn.7260819',title:'Valuing Proprietary Trading Firm Evaluation Contracts',track:'Résumé : contrats à barrières et paramètres de drawdown'},
    {id:'ssrn:10.2139/ssrn.7178078',title:'The Price of a Funded Account',track:'Résumé : évaluation, financement et versements'},
    {id:'ssrn:10.2139/ssrn.7453580',title:'Gate Design and Stage-Dependent Incentives in Retail Proprietary-Trading Evaluations',track:'Résumé : qualification et premier versement'},
    {id:'ssrn:10.2139/ssrn.7579458',title:'The Payoff Structure of Hedged Prop Firm Evaluation Accounts with Static Drawdown',track:'Résumé : effet d’une couverture sur un modèle de contrat statique'}
  ];
  async function json(url) {
    const r=await fetch(url,{cache:'no-store'});
    if(!r.ok)throw Error('HTTP '+r.status);
    return r.json();
  }
  function paperList(data) {
    const src=data?.ssrn || {};
    const prop=Array.isArray(src.propRecords)?src.propRecords:(src.records||[]).filter(p=>/\b(?:proprietary[\s\-‐‑–]+trading[\s\-‐‑–]+firms?|prop[\s\-‐‑–]+(?:trading[\s\-‐‑–]+)?firms?|funded[\s\-‐‑–]+(?:trading[\s\-‐‑–]+)?(?:traders?|accounts?)|trad(?:er|ing)[\s\-‐‑–]+(?:funding|evaluation|challenge)s?|ftmo|topstep|funding[\s\-‐‑–]+pips)\b/i.test(p.title));
    const map=new Map();
    for(const row of [...curated,...prop])if(doi.test(row.id)&&row.title)map.set(row.id,{...map.get(row.id),...row});
    get('papers-status').textContent=prop.length?'Catalogue : '+prop.length+' références SSRN repérées comme prop firms, plus les lectures de départ. Le classement se fait par thème, pas par preuve de rentabilité.':'Lectures de départ. Le flux SSRN en direct n’est pas encore accessible ici.';
    const draw=()=>{
      const q=get('papers-filter').value.toLocaleLowerCase('fr').trim();
      const nodes=[];
      for(const row of map.values()){
        if(q&&![row.title,row.author,row.track].join(' ').toLocaleLowerCase('fr').includes(q))continue;
        const li=el('li'), a=el('a',row.title);
        a.href='https://doi.org/10.2139/ssrn.'+row.id.match(doi)[1];a.target='_blank';a.rel='noopener noreferrer';
        li.append(a);
        const info=[row.author,row.publishedAt,row.track].filter(Boolean).join(' · ');
        if(info)li.append(el('div',info,'prop-muted'));
        nodes.push(li);
      }
      get('papers').replaceChildren(...(nodes.length?nodes:[el('li','Aucun résultat pour cette recherche.')]));
    };
    get('papers-filter').oninput=draw;draw();
  }
  function report(list) {
    if(!Array.isArray(list?.regimes)||!list.regimes.length)throw Error('Rapport invalide');
    const select=el('select');select.id='prop-regime';
    const label=el('label','Régime simulé');label.htmlFor=select.id;
    list.regimes.forEach((g,i)=>{const op=el('option',g.label);op.value=i;select.append(op);});
    const policy=el('select');policy.id='prop-policy';
    const policyLabel=el('label','Règles de couverture');policyLabel.htmlFor=policy.id;
    for(const [key,name] of [['unknown','Contrat non vérifié (par défaut)'],['prohibits','Contrat qui interdit le montage'],['hypothetical-permits','Contrat fictif permissif']]){
      const op=el('option',name);op.value=key;policy.append(op);
    }
    const info=el('p',null,'prop-muted');
    get('sample').replaceChildren(label,select,policyLabel,policy,info);
    const render=()=>{
      const g=list.regimes[Number(select.value)], d=g.results[policy.value] || g.results.unknown;
      info.textContent=d.simulation.paths.toLocaleString('fr-FR')+' trajectoires communes · '+d.simulation.days+' jours maximum par évaluation · objectif '+f(d.evaluation.target,percent)+' · marge de perte '+f(d.evaluation.buffer,percent)+' · coûts de '+d.simulation.commissionBpsPerActiveDay+' pb par jour actif. Pour le premier versement fictif : compte neuf, objectif et perte limite à 4 %, 20 jours, part du trader de 80 %. Pas de remboursement ni de retrait ultérieur.';
      const cards=d.scenarios.map(s=>{
        const a=el('article');
        const q=s.requirements;
        a.append(el('h3',labels[s.id]||s.id),el('p',help[s.id]||'Comparaison purement mathématique.'));
        if(q.genericPermissionRequired)a.append(el('p','Contrat fictif permissif uniquement. Bloqué si la permission est inconnue ou si le contrat l’interdit.','prop-warn'));
        a.append(el('p',q.accountCount+' compte(s) · '+f(q.simulatedStartingCapitalUsd,usd)+' virtuels · '+f(q.assumedEvaluationFeesUsd,usd)+' de frais d’évaluation supposés.'));
        if(s.status!=='simulated'){a.append(el('p','Non simulé pour cette politique.','prop-warn'));return a;}
        const dl=el('dl');
        for(const [name,value] of [
          ['Évaluation réussie',f(s.passRate,percent)],
          ['Commissions moyennes des comptes',f(s.meanAccountCommissions,usd)],
          ['Flux moyen avant financement (frais et jambe cash)',f(s.meanPreFundingExternalCashFlow,usd)],
          ['Premier versement / évaluation (hypothétique)',f(s.fundedPayout?.probabilityPerEvaluation,percent)],
          ['Versement moyen / évaluation (hypothétique)',f(s.fundedPayout?.meanUsdPerEvaluation,usd)],
          ['Résultat financier global (hypothétique)',f(s.combinedEconomics?.meanNetUsdPerEvaluation,usd)]
        ])dl.append(el('dt',name),el('dd',value));
        a.append(dl);
        if(s.fundedPayout)a.append(el('p','Versement modélisé uniquement sous les hypothèses du rapport, pas sur un contrat réel.','prop-muted'));
        return a;
      });
      get('results').replaceChildren(...cards);
    };
    select.onchange=policy.onchange=render;render();
  }
  json('./prop-lab-results.json').then(report).catch(()=>{get('sample').textContent='Le rapport de simulation n’a pas pu être chargé.';});
  json('./paper/x_alpha.json').catch(()=>json('/api/paper/x_alpha.json')).then(paperList).catch(()=>paperList(null));
})();
