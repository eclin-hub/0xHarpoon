'use strict';
(() => {
  const get = id => document.getElementById(id);
  const el = (tag, text, cls) => {const e=document.createElement(tag); if(text!=null)e.textContent=String(text); if(cls)e.className=cls; return e;};
  const usd = new Intl.NumberFormat('fr-FR',{style:'currency',currency:'USD',maximumFractionDigits:2});
  const eur = new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:2});
  const percent = new Intl.NumberFormat('fr-FR',{style:'percent',maximumFractionDigits:2});
  const f=(v,formatter)=>Number.isFinite(v)?formatter.format(v):'Non estimé';
  const labels={directional:'Un compte · directionnel','alternate-timing':'Un compte · activité alternée','cash-hedge':'Un compte + couverture cash','opposing-pair':'Deux comptes · expositions opposées','paired-prop':'Deux comptes · expositions opposées','prop-pair':'Deux comptes · expositions opposées','paired-evaluations':'Deux comptes · expositions opposées','paired-alternating':'Deux comptes · sans chevauchement'};
  const help={directional:'Référence avec un compte simulé.','alternate-timing':'Un seul compte : une session sur deux reste inactive.','cash-hedge':'Jambe externe opposée fictive. Le capital réellement nécessaire n’est pas estimé.','opposing-pair':'Qualification = au moins un des deux comptes, avec deux frais.','prop-pair':'Qualification = au moins un des deux comptes, avec deux frais.','paired-evaluations':'Qualification = au moins un des deux comptes, avec deux frais.','paired-alternating':'Deux comptes alternent sans positions simultanées ; deux frais et arrêt séparé. Ce n’est pas un feu vert contractuel.'};
  const intent={
    directional:['Direction','direction','Cherche à profiter d’une hausse. Baisse et mauvaise séquence font perdre ce compte.'],
    'alternate-timing':['Rythme','rhythm','N’est exposé qu’un jour sur deux, sans choisir le jour après coup. Moins de frais, mais aussi des hausses manquées.'],
    'cash-hedge':['Couverture','hedge','Le compte de challenge garde son pari directionnel. La jambe cash en sens inverse change le résultat total, pas le taux de passage du challenge.'],
    'paired-evaluations':['Amplitude / volatilité','vol','Cherche à ce qu’un mouvement dans l’un des deux sens permette à un compte de passer. Ce n’est ni une stratégie long-vol pure ni une preuve de profit : les deux comptes peuvent échouer.'],
    'paired-alternating':['Rythme + direction','rhythm','Les deux comptes prennent des jours différents. On teste l’effet du calendrier, pas une méthode permettant de rendre le montage conforme.'],
  };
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
    const profiles=Array.isArray(list.namedProfiles)?list.namedProfiles:[];
    const firm=el('select');firm.id='prop-firm';
    const firmLabel=el('label','Profil à comparer');firmLabel.htmlFor=firm.id;
    for(const entry of [{id:'x',label:'Prop Firm X (fictive, EUR)'},...profiles]){
      const op=el('option',entry.label);op.value=entry.id;firm.append(op);
    }
    const size=el('select');size.id='prop-size';
    const sizeLabel=el('label','Taille demandée (équivalents mini en simulation)');sizeLabel.htmlFor=size.id;
    const named=el('div');
    const select=el('select');select.id='prop-regime';
    const label=el('label','Régime simulé');label.htmlFor=select.id;
    list.regimes.forEach((g,i)=>{const op=el('option',g.label);op.value=i;select.append(op);});
    const policy=el('select');policy.id='prop-policy';
    const policyLabel=el('label','Règles de couverture');policyLabel.htmlFor=policy.id;
    for(const [key,name] of [['hypothetical-permits','Prop Firm X : couverture permise (fictif)'],['unknown','Permission non vérifiée'],['prohibits','Montage interdit par le contrat']]){
      const op=el('option',name);op.value=key;policy.append(op);
    }
    const info=el('p',null,'prop-muted');
    get('sample').replaceChildren(firmLabel,firm,named,sizeLabel,size,label,select,policyLabel,policy,info);
    function showNamed(profile){
      const replay=profile.replays.find(x=>x.size===Number(size.value))??profile.replays[0],d=replay.result, p=d.simulation.namedProfile;
      const summary=el('article');
      const rules=el('ul');
      for(const rule of profile.rules)rules.append(el('li',rule));
      summary.append(el('h3',profile.label),el('p',profile.price),rules,el('p',profile.caveat,'prop-muted'));
      for(const [name,url] of profile.sources){const a=el('a',name);a.href=url;a.target='_blank';a.rel='noopener noreferrer';summary.append(a,el('span',' · '));}
      const note=profile.cap==null
        ? "Plafond cumulé non vérifié : aucun plafond de taille n’est appliqué, et le résultat n’est pas assimilable à une validation."
        : "Taille maximale documentée : "+profile.cap+" minis. Demande "+replay.size+", simulation "+Math.min(replay.size,profile.cap)+". Intensité de P&L mise à l’échelle de façon illustrative ; pas de valeur de contrat ni de marge reproduite.";
      info.textContent=note+" · "+d.simulation.paths.toLocaleString('fr-FR')+" trajectoires journalières UTC. Pas de versement ni de bénéfice réel calculé.";
      const cards=d.scenarios.filter(r=>r.status==='simulated').map(r=>{
        const a=el('article');const guide=intent[r.id];
        a.append(el('h3',labels[r.id]),el('span',guide[0],"prop-purpose prop-purpose-"+guide[1]),el('p',guide[2],'prop-muted'),
          el('p','Seuils simplifiés atteints : '+f(r.passRate,percent),'prop-neutral'),
          el('p','Filtre indicatif de phase 1, pas une réussite du fournisseur.','prop-muted'));
        return a;
      });
      const stop=el('article');stop.append(el('h3','Stratégies combinées'),el('p','Non simulées sur ce profil nommé. Réservées à Prop Firm X, sauf permission écrite pour le montage exact.','prop-warn'));
      get('results').replaceChildren(summary,...cards,stop);
    }
    // boutons à la place des listes : la liste native reste cachée et garde la valeur
    const sets=[[firm,firmLabel],[size,sizeLabel],[select,label],[policy,policyLabel]];
    const pills=()=>{
      if(!firm.after)return;
      for(const [s,l] of sets){
        s.pills?.remove();s.className='prop-native';s.tabIndex=-1;s.ariaHidden='true';l.htmlFor='';
        const box=s.pills=el('div',null,'seg');box.role='group';box.ariaLabel=l.textContent;box.hidden=s.hidden;
        for(const o of s.options){
          const b=el('button',o.textContent);b.type='button';b.ariaPressed=String(o.value===s.value);
          b.onclick=()=>{const i=[...s.options].indexOf(o);s.value=o.value;s.onchange();s.pills.children[i]?.focus();};box.append(b);
        }
        s.after(box);
      }
    };
    const render=()=>{paint();pills();};
    const paint=()=>{
      const profile=profiles.find(p=>p.id===firm.value);
      size.hidden=sizeLabel.hidden=!profile||profile.cap==null;
      for(const item of [select,label,policy,policyLabel])item.hidden=!!profile;
      if(profile){showNamed(profile);return;}
      const g=list.regimes[Number(select.value)], d=g.results[policy.value] || g.results.unknown;
      const money=eur;
      const e=d.evaluation;
      const limit=[e.floor==="fixed"?"plancher fixe":"plancher suiveur",e.dailyLoss!=null?"perte journalière "+f(e.dailyLoss,percent):null,e.consistency!=null?"meilleur jour ≤ "+f(e.consistency,percent)+" du gain total":null,e.trailingCap!=null?"plafond du plancher à "+f(e.trailingCap,percent)+" au-dessus du capital initial":null,e.minWinningDays>0?"minimum "+e.minWinningDays+" jours gagnants clôturés":null].filter(Boolean).join(" · ");
      info.textContent=d.simulation.paths.toLocaleString('fr-FR')+' trajectoires communes · '+d.simulation.days+' jours maximum par évaluation · objectif '+f(d.evaluation.target,percent)+' · marge de perte '+f(d.evaluation.buffer,percent)+' · '+limit+' · coûts de '+d.simulation.commissionBpsPerActiveDay+' pb par jour actif. Pour le premier versement fictif : compte neuf, objectif et perte limite à 4 %, 20 jours, part du trader de 80 %. Pas de remboursement ni de retrait ultérieur.';
      const cards=d.scenarios.map(s=>{
        const a=el('article');
        const q=s.requirements;
        a.append(el('h3',labels[s.id]||s.id),el('p',help[s.id]||'Comparaison purement mathématique.'));
        const why=intent[s.id];
        if(why)a.append(el('span',why[0],"prop-purpose prop-purpose-"+why[1]),el('p',why[2],'prop-muted'));
        if(q.genericPermissionRequired)a.append(el('p','Contrat fictif permissif uniquement. Bloqué si la permission est inconnue ou si le contrat l’interdit.','prop-warn'));
        a.append(el('p',q.accountCount+' compte(s) · '+f(q.simulatedStartingCapitalUsd,money)+' virtuels · '+f(q.assumedEvaluationFeesUsd,money)+' de frais d’évaluation supposés.'));
        if(s.status!=='simulated'){a.append(el('p',s.blockedReason==='policy-prohibits'?'Interdit par le contrat : non simulé.':'Permission non vérifiée : non simulé.','prop-warn'));return a;}
        const net=s.combinedEconomics?.meanNetUsdPerEvaluation;
        const known=Number.isFinite(net), tone=!known?"neutral":net>0?"gain":net<0?"loss":"neutral";
        const status=!known?"Non estimé":net>0?"Gain simulé":net<0?"Perte simulée":"À l’équilibre en simulation";
        a.append(el('p',status+(known?" · "+f(net,money)+" en moyenne":""),"prop-result prop-"+tone));
        const dl=el('dl');
        for(const [name,value] of [
          ['Évaluation réussie',f(s.passRate,percent)],
          ['Commissions moyennes des comptes',f(s.meanAccountCommissions,money)],
          ['Flux moyen avant financement (frais et jambe cash)',f(s.meanPreFundingExternalCashFlow,money)],
          ['Premier versement / évaluation (hypothétique)',f(s.fundedPayout?.probabilityPerEvaluation,percent)],
          ['Versement moyen / évaluation (hypothétique)',f(s.fundedPayout?.meanUsdPerEvaluation,money)],
          ['Résultat financier global (hypothétique)',f(net,money)]
        ])dl.append(el('dt',name),el('dd',value,name.startsWith('Résultat financier')?'prop-'+tone:undefined));
        a.append(dl);
        if(Number.isFinite(s.combinedEconomics?.meanFundedExternalHedgePnl)) dl.append(el('dt','Jambe cash en phase financée'),el('dd',f(s.combinedEconomics.meanFundedExternalHedgePnl,money)));
        if(s.fundedPayout)a.append(el('p','Versement modélisé uniquement sous les hypothèses du rapport, pas sur un contrat réel.','prop-muted'));
        return a;
      });
      const basis=list.propFirmX?.euBasis;
      if(policy.value==="hypothetical-permits" && basis){
        const x=el('article');
        x.append(el('h3','X · Écart de prix en euros'),el('span','Arbitrage de prix théorique','prop-purpose prop-purpose-hedge'),
          el('p','Deux prix fictifs du même sous-jacent en EUR. On mesure si le rapprochement des prix paie les quatre passages de frais. Ce spread revient vers sa moyenne par construction ; aucun écart exécutable ni compte réel n’est testé.'),
          el('p',basis.paths.toLocaleString("fr-FR")+" trajectoires · "+f(basis.notionalPerLeg,eur)+" notionnels par jambe · hors funding, change et marge.",'prop-muted'));
        const dl=el('dl',null,'prop-stack');
        for(const z of basis.costCases)dl.append(el('dt',z.sideCostBps+" pb par jambe et par exécution"),el('dd',f(z.meanNet,eur)+" nets moyens par trajectoire",z.meanNet>0?'prop-gain':z.meanNet<0?'prop-loss':'prop-neutral'));
        x.append(dl);cards.push(x);
      }
      get('results').replaceChildren(...cards);
    };
    firm.onchange=()=>{
      const profile=profiles.find(p=>p.id===firm.value);
      size.replaceChildren(...(profile?.replays??[]).map(r=>{const op=el('option',r.size);op.value=r.size;return op;}));
      if(profile)size.value=String(profile.replays.find(r=>r.size===5)?.size??profile.replays[0].size);
      render();
    };
    select.onchange=policy.onchange=size.onchange=render;firm.onchange();
  }
  json('./prop-lab-results.json').then(report).catch(()=>{get('sample').textContent='Le rapport de simulation n’a pas pu être chargé.';});
  json('./paper/x_alpha.json').catch(()=>json('/api/paper/x_alpha.json')).then(paperList).catch(()=>paperList(null));
})();
