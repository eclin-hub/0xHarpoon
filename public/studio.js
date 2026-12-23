"use strict";
const $=id=>document.getElementById(id), H=globalThis.Harpoon;
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const fmt=(x,d=2)=>Number.isFinite(x)?x.toLocaleString("fr-FR",{minimumFractionDigits:d,maximumFractionDigits:d}):"—";
const sign=(v,u="",d=2)=>Number.isFinite(v)?'<span class="'+(v<0?'down':v>0?'up':'')+'">'+(v>0?'+':'')+fmt(v,d)+u+'</span>':"—";
const date=t=>Number.isFinite(new Date(t).valueOf())&&t!=null?new Date(t).toISOString().slice(0,16).replace("T"," ")+" UTC":"—";
const day=t=>date(t).slice(5,10).split("-").reverse().join("/");
const table=(heads,rows)=>'<div class="scroll"><table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr'+(r.id!=null?' data-id="'+r.id+'" class="'+(r.id===idx?'chosen':'')+'"':'')+'>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
// colonnes secondaires masquées, rappelées par un bouton
let wide=false;const compact=t=>t.replace("<table>",'<table class="hc'+(wide?' allcols':'')+'">')+'<div class="xbar"><button type="button" data-wide aria-pressed="'+wide+'">'+(wide?"Colonnes essentielles":"Toutes les colonnes")+'</button></div>';
const cards=items=>'<div class="kpis">'+items.map(([l,v])=>'<div><small>'+l+'</small><span>'+v+'</span></div>').join("")+'</div>';
const block=(title,body)=>'<section><h2>'+title+'</h2>'+body+'</section>';
const tabs=["Ligues","Polymarket","Delta neutre","Robustesse","Journal"];
const online="https://eclin-hub.github.io/0xHarpoon/",local=location.protocol==="file:";
let snapshot,tape,rows=[],idx=0,tab=0,mode="",budget=25,reserve=1,stress=1,request=0;
const embedded=JSON.parse($("snapshot").textContent);
if(local)$("origin").href=online+"#ligues";
function chart(pts){
 if(pts.length<2)return "<p>Historique insuffisant</p>";
 const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),a=Math.min(...xs),b=Math.max(...xs),lo=Math.min(...ys,0),hi=Math.max(...ys,0);
 const P=(globalThis.innerWidth||1440)<=760?286:670;   // téléphone : tracé plus étroit, textes à leur taille réelle
 const x=t=>58+(t-a)*P/(b-a||1),y=v=>18+190*(hi-v)/(hi-lo||1);
 const d=pts.map(([t,v],i)=>(i?'L':'M')+x(t).toFixed(2)+','+y(v).toFixed(2)).join("");
 const color=ys.at(-1)<0?'var(--r)':'var(--a)';
 return '<div class="scroll"><svg viewBox="0 0 '+(P+74)+' 246" role="img" aria-label="Rendement cumulé en pourcentage"><defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="'+color+'" stop-opacity=".24"/><stop offset="1" stop-color="'+color+'" stop-opacity=".01"/></linearGradient></defs>'+
 Array.from({length:5},(_,i)=>{const v=hi-i*(hi-lo)/4;return '<path d="M58 '+y(v)+'h'+P+'" stroke="var(--line)"/><text x="0" y="'+(y(v)+4)+'" fill="var(--dim)" font-size="12">'+fmt(v,1)+' %</text>'}).join('')+
 '<path d="'+d+'L'+(P+58)+' 208H58Z" fill="url(#fill)"/><path d="M58 '+y(0)+'h'+P+'" stroke="var(--dim)" stroke-dasharray="4 5"/><path d="'+d+'" stroke="'+color+'" stroke-width="2.3" fill="none"/>'+
 Array.from({length:5},(_,i)=>'<text fill="var(--dim)" font-size="12" x="'+(42+i*(P-6)/4)+'" y="234">'+day(a+i*(b-a)/4)+'</text>').join("")+
 pts.map(([t,v])=>'<circle cx="'+x(t)+'" cy="'+y(v)+'" r="5" fill="transparent"><title>'+date(t)+' · '+fmt(v)+' %</title></circle>').join("")+'</svg></div>';
}
function selector(){
 return '<div class="seg" id="strategy" role="group" aria-label="Stratégie">'+rows.map(({e},i)=>'<button type="button" data-pick="'+i+'" aria-pressed="'+(i===idx)+'">'+esc(e.name)+' · '+esc(e.id.slice(-6))+'</button>').join("")+'</div>';
}
function league(){
 const count=d=>rows.filter(r=>r.e.division===d).length;
 const summary='<div class="flex"><h1>Stratégies en observation</h1><span class="tag">'+count("D2")+' D2　 /　 '+count("D3")+' D3</span></div>';
 if(!rows.length)return summary+'<p>Aucune stratégie active.</p>';
 const {e,b,v,ret,perf,realized,residual,logged,warning}=rows[idx];
 const n=b.trades.length;
 const alert=v&&v.n<n?'<p class="alert">Couverture partielle · '+v.n+' / '+n+' clôtures. Le rendement du livre entier ne valide pas le gain après coûts.</p>':'';
 const detail='<div class="split">'+block('<div class="flex">'+esc(e.name)+'<span class="tag">'+esc(e.division)+'</span></div>',
 '<small>'+esc(e.id)+' · empreinte stratégie '+esc(e.fingerprint||'absente')+' · depuis le '+date(e.d2.since||ret[0]?.[0])+'</small>'+
 cards([['Rendement',sign(perf," %",1)],['Capital initial',fmt(b.capital,0)+' $'],['Valeur du livre',fmt(b.equity)+' $'],['Repli maximal',fmt(100*b.maxDD,1)+' %']])+chart(ret)+
 '<div class="flex sub">Clôtures cumulées '+sign(realized,' $')+'</div><div class="flex sub">Positions ouvertes, frais inclus '+sign(residual,' $')+'</div><small>La courbe reprend Ligues, en % du capital initial de chaque stratégie. Le solde ouvert est la valeur du livre moins le capital initial et les gains clôturés.</small>')+
 '<aside><small>VERDICT DU SERVEUR</small><h2>'+esc(v?.text||"Indisponible")+'</h2><p class="alert">'+esc(warning)+'</p>'+
 '<div class="flex sub">Résultat couvert '+sign(v?.netUsd,' $')+'</div><div class="flex sub">Moyenne par clôture '+sign(v?.meanNetBp,' pb')+'</div><p>Intervalle séquentiel en pb<br>'+fmt(v?.csLowBp)+'　à　'+fmt(v?.csHighBp)+'</p>'+
 '<div class="flex">Coûts couverts <strong>'+esc(v?.n??"—")+' / '+n+'</strong></div><div class="bar"><div style="width:'+((v?.n||0)*100/(n||1))+'%"></div></div>'+
 '<p>'+logged+' journalisés · '+(v?Math.max(0,v.n-logged):"—")+' estimés · '+(v?n-v.n:"—")+' exclus</p><p>Les coûts journalisés proviennent du simulateur. Le résultat couvert porte uniquement sur les clôtures retenues par le serveur.</p><button data-tab="3">Tester les surcoûts →</button></aside></div>';
 return summary+alert+detail+block("Comparer les livres",compact(table(["Stratégie","Division","Rendement","Trades","Couverts","Clôturé USD","Couvert USD","DD max"],rows.map((r,i)=>Object.assign(['<button>'+esc(r.e.name)+'</button><br><small>'+esc(r.e.id.slice(-8))+'</small>',r.e.division,sign(r.perf," %",1),r.b.trades.length,esc(r.v?.n??"—"),sign(r.realized),sign(r.v?.netUsd),fmt(r.b.maxDD*100,1)+' %'],{id:i}))))+'<small>Choisis une ligne pour changer le graphique. Chaque livre a sa propre date de départ.</small>')+
 '<details><summary>Hypothèse et dernières clôtures</summary><p>'+esc(e.blueprint?.thesis||e.excerpt)+'</p>'+table(["Marché","Clôture UTC","PnL USD","Frais","Exécution"],b.trades.slice(-30).reverse().map(t=>[esc(t.T?.length>26?t.T.slice(0,10)+'…'+t.T.slice(-9):t.T),date(t.tClose),sign(t.pnl),fmt(t.fees),fmt(t.exec)]))+'</details>';
}

const study={"pm": {"at": "2026-12-12T21:10:54.456Z", "series": 2859, "withSpread": 279, "signals": 63, "noEntry": 10, "noExit": 21, "all": {"n": 53, "complete": 32, "markets": 24, "gross": -2.0765625, "net": -2.7968749999999987, "worst": -16.62830188679245}, "early": {"n": 40, "complete": 25, "markets": 18, "gross": -5.494, "net": -6.247999999999998, "worst": -17.463749999999997}, "late": {"n": 12, "complete": 7, "markets": 9, "gross": 10.12857142857143, "net": 9.528571428571428, "worst": -8.9375}}, "funding": {"at": "2026-12-12T21:10:54.456Z", "items": [{"sym": "BTC", "n": 8, "avg": 0.0867125, "negative": 1, "spread": 0.39355707728138123}, {"sym": "ETH", "n": 8, "avg": 0.015350000000000003, "negative": 4, "spread": 0.7676157800321236}, {"sym": "SOL", "n": 8, "avg": 0.0366125, "negative": 0, "spread": 0.6128752401940061}]}, "revision": "state cc5260a"};

function pmStudy(){
 const r=study.pm;
 return block("Retour à la moyenne · piste écartée",'<small>ÉTUDE FIXE · '+date(r.at)+' · hors classement · origine '+esc(study.revision)+'</small>'+
 cards([["Signaux",r.signals],["Entrées simulées",r.all.n],["Sorties exploitables",r.all.complete],["Après spread, ¢ / part",sign(r.all.net)]])+
 '<p>La dernière fenêtre paraît favorable sur seulement '+r.late.complete+' sorties. Sur toute la période, '+r.noExit+' sorties manquent. Les marchés sont corrélés et la profondeur est inconnue.</p>'+
 table(["Par part en cents","Entrées","Sorties","Brut¹","Après spread¹","Stress²"],[["Période entière",r.all],["Avant les 72 h finales",r.early],["72 h finales",r.late]].map(([l,x])=>[l,x.n,x.complete,sign(x.gross),sign(x.net),sign(x.worst)]))+
 '<small>¹ Moyenne des sorties observables, sans frais ni impact. ² Prix de sortie ramené à zéro si manquant, scénario extrême sur toutes les entrées. Les fenêtres excluent les signaux chevauchant la coupure.</small>'+
 '<details><summary>Règle et limites</summary><p>Sur '+r.series+' séries, '+r.withSpread+' comportent au moins un spread. Issue Oui à 10–90 cents après une baisse d’au moins 3 points sur trois heures. Spread au signal et à l’entrée ≤ 4 cents. Entrée à la cote suivante majorée du demi-spread, sortie six heures plus tard minorée du demi-spread. '+r.noEntry+' signaux sans entrée exploitable. '+r.all.markets+' marchés avec entrée. Aucun remplissage garanti. Analyse rétrospective, sans sélection indépendante.</p></details>');
}
function fundingStudy(){
 return block("Funding observé · échantillon court",'<small>ÉTUDE FIXE · '+date(study.funding.at)+' · origine '+esc(study.revision)+'</small>'+
 table(["Perpétuel","Relevés","Taux moyen pb/h","Taux négatifs","Écart d’impact moyen pb"],study.funding.items.map(x=>[esc(x.sym),x.n,sign(x.avg,"",4),x.negative,fmt(x.spread,3)]))+
 '<p>Taux indiqués aux heures de collecte, sans preuve de versement. L’écart d’impact est la différence entre les prix d’impact vendeur et acheteur rapportée au milieu du carnet. Ni carnet spot synchronisé ni marge observée. Ces valeurs ne renseignent pas automatiquement le simulateur.</p>');
}


function pm(){
 const pmRows=rows.filter(r=>r.b.trades.some(t=>/^PM/.test(t.T)));
 return '<h1>Polymarket · petits budgets</h1><p>Peut-on acheter autant de parts Oui que de parts Non sur le même marché, dans le budget et après friction ?</p>'+
 block("Livres exposés à Polymarket",table(["Livre entier, y compris les autres marchés","Rendement","Trades PM","Couverts tous marchés","Net couvert USD"],pmRows.map(r=>[esc(r.e.name),sign(r.perf," %",1),r.b.trades.filter(t=>/^PM/.test(t.T)).length,(r.v?.n??"—")+" / "+r.b.trades.length,sign(r.v?.netUsd)])))+
 pmStudy()+block("Capacité des deux carnets",'<div class="flex"><div><small>Budget total USD</small><div class="seg" id="budget" role="group" aria-label="Budget total USD">'+[10,25,50].map(x=>'<button type="button" data-budget="'+x+'" aria-pressed="'+(x===budget)+'">'+x+'</button>').join("")+'</div></div><label>Réserve en cents par paire <input type="number" id="reserve" min="0" max="100" step="0.1" value="'+reserve+'"></label></div><div id="pairs"></div><p>Simulation de consommation des offres par prix croissant, à quantité égale. La réserve est une hypothèse globale pour frais et latence. Écart théorique = parts appariées × 1 USD − budget, si les deux achats aboutissent et si la paire règle 1 USD.</p><small>Rejet si décalage entre carnets > 1 s, âge à la collecte > 60 s, profondeur publiée insuffisante ou taille minimale non atteinte. Un relevé horaire ne garantit ni simultanéité ni exécution. Les marchés suivis constituent un échantillon sélectionné.</small>')+
 block("Expérience à mener","<p>Figer la liste des marchés avant le test. Conserver les échecs et les marchés résolus. Relever les deux jambes à la décision puis après la latence supposée. Comparer les coûts observés à ceux du simulateur pour chaque budget. Mesurer aussi la perte sur une jambe isolée.</p>");
}
function pairs(){
 const t=tape;
 if(!t?.markets?.length){$("pairs").innerHTML="<p>Aucun carnet chargé. Importe pm_book_tape.json pour simuler ces budgets.</p>";return}
 const input=$("reserve");if(!input.checkValidity()||!input.value){$("pairs").textContent="Réserve invalide";return}
 reserve=+input.value;
 // horodatage commun : la fraîcheur des carnets est jugée par rapport au relevé des Ligues affiché, pas au journal lui-même
 const ref=Date.parse(snapshot.updatedAt),gap=Date.parse(t.updatedAt)-ref;
 $("pairs").innerHTML='<p>Échantillon indépendant des Ligues · carnets '+date(t.updatedAt)+' · Ligues '+date(snapshot.updatedAt)+' · écart '+(Number.isFinite(gap)?fmt(gap/60000,0)+' min':'—')+' · '+t.markets.length+' marchés · '+(t.errors?.length||0)+' erreurs de collecte</p>'+
 table(["Marché","Heure UTC","Oui + Non¹","Décalage","Parts","Écart USD / exclusion"],t.markets.map(m=>{
 const z=H.pair(m,budget,reserve,ref),l=m.latest;
 return [esc(m.q),date(l?.at),fmt(l?.parity?.askSum,4),fmt(Math.abs((l?.yes?.bookTs??NaN)-(l?.no?.bookTs??NaN)),0)+' ms',fmt(z.q),z.why||sign(z.net,'',3)];
 }))+'<small>¹ Somme des meilleures offres avant profondeur et réserve. Estimations au moment du relevé.</small>';
}
function delta(){
 return '<h1>Portage à delta neutre</h1><p>Scénario hypothétique · achat au comptant et vente d’un perpétuel sur le même actif, quantités initiales opposées. Aucun taux de marché chargé.</p>'+
 block("Seuil de rentabilité",'<div class="flex">'+[["Notionnel par jambe USD",100,1,1e7],["Durée en heures",72,1,8760],["Funding reçu en pb/h",0.15,-100,100],["Coûts cumulés en pb",16,0,5000],["Base adverse en pb",5,0,5000]].map(([l,x,a,b],i)=>'<label>'+l+'<input required type="number" id="p'+i+'" value="'+x+'" min="'+a+'" max="'+b+'" step="any"></label>').join("")+'</div><div id="carry"></div><small>1 pb = 0,01 %. Coûts des deux jambes à l’entrée et à la sortie, ramenés au notionnel d’une jambe, financement du capital à inclure. Le notionnel ne représente pas la marge disponible. Modèle linéaire à taux constant, hors liquidation et rupture de couverture.</small>')+
 fundingStudy()+block("Protocole prospectif · 60 jours","<p>Suivre BTC et ETH séparément. Figer les règles avant le départ. À chaque heure, conserver le funding réalisé signé, les deux prix exécutables, la taille et la base. Comptabiliser l’entrée et la sortie des deux jambes, les frais, le portage et la valeur de liquidation des positions ouvertes.</p><p>Comparer une exposition couverte fixe à une entrée conditionnée par le funding passé. Rejeter si le résultat net reste négatif ou nul, si la marge de sécurité prédéfinie est dépassée ou si les deux carnets ne sont pas observables.</p>");
}
function carry(){
 const inputs=Array.from({length:5},(_,i)=>$("p"+i));
 if(inputs.some(i=>!i.checkValidity())){$("carry").textContent="Vérifie les paramètres.";return}
 const [n,h,r,c,b]=inputs.map(i=>+i.value),v=H.carry(n,h,r,c,b);
 $("carry").innerHTML=cards([["Funding USD",sign(v.funding,"",3)],["Coûts et base USD",fmt(v.drag,3)],["Net simulé USD",sign(v.net,"",3)],["Seuil en pb/h",fmt(v.threshold,4)]])+table(["Sensibilité","Taux en pb/h","Net USD"],[["Taux inversé",-r],["Taux nul",0],["Hypothèse",r],["Taux doublé",2*r]].map(([l,x])=>[l,fmt(x,4),sign(H.carry(n,h,x,c,b).net,"",3)]));
}
function robust(){
 if(!rows.length)return "Aucun livre actif";
 return '<div class="flex"><h1>Robustesse après coûts</h1>'+selector()+'</div><p>Diagnostic rétrospectif sur trois périodes de 72 heures. Les stratégies sont déjà sélectionnées. Ces données ne constituent pas une validation hors échantillon.</p>'+
 block("Sensibilité des clôtures journalisées",'<label>Surcoût fixe par clôture · <b id="rate"></b><input type="range" min="0" max="30" step="0.5" id="stress" value="'+stress+'"></label><div id="periods"></div><small>Variation du livre entier entre les dernières marques disponibles aux bornes (tolérance 2 h). Les clôtures sont attribuées à leur période de sortie. Le stress porte uniquement sur les trades avec frais et exécution journalisés, en pb du capital initial, sans ajustement du levier. Les tirets signalent une donnée absente.</small>')+
 block("Test suivant · hors échantillon","<p>Geler l’univers et les paramètres, conserver les variantes rejetées et horodater les décisions avant observation. Comparer sur une nouvelle période commune la stratégie, un témoin fixe et l’absence de position. Inclure les pertes latentes, les coûts des deux côtés et les échecs d’exécution. Publier les résultats par marché et régime.</p>");
}
function periods(){
 stress=+$("stress").value;const b=rows[idx].b;
 $("rate").textContent=fmt(stress,1)+" pb soit "+fmt(b.capital*stress/1e4)+" USD";
 const a=H.windows(b,Date.parse(snapshot.updatedAt),stress);
 $("periods").innerHTML=table(["Période UTC","Livre Δ USD","Journalisés","Exclus","À cheval¹","Net stressé USD"],a.map(w=>[day(w.start)+' → '+day(w.end),sign(w.total),w.n,w.excluded,w.cross,sign(w.net)]))+'<p>¹ Clôtures dont l’ouverture précède la fenêtre, tous coûts confondus. Fin des fenêtres à '+date(snapshot.updatedAt).slice(11)+'</p>';
}
function journal(){
 return '<h1>Journal de recherche</h1>'+block("Décisions de la ligue",'<input type="search" id="search" placeholder="Nom, source, motif…" aria-label="Filtrer les stratégies"><div id="history"></div>')+
 block("Pistes à départager","<p><b>Marchés binaires</b> · vérifier si un écart après choc se résorbe sous 30 minutes. Nécessite des relevés plus fréquents que le cycle horaire et une référence indépendante. Prévoir 100 événements distincts avant évaluation.</p><p><b>Marchés météo</b> · comparer la probabilité issue de prévisions datées au prix du carnet avant publication du résultat. Isoler des villes et dates de test, mesurer calibration et résultat après coûts. Aucun résultat revendiqué.</p><p><b>Portage</b> · mesurer la dérive de base et le coût de sortie lors des inversions de funding. Comparer séparément les actifs.</p>");
}
function historyRows(){
 const q=$("search").value.toLowerCase();
 $("history").innerHTML=table(["Stratégie","Division","Source","Motif ou verdict"],snapshot.entries.filter(e=>[e.name,e.src,e.outReason,e.id,e.division].join(" ").toLowerCase().includes(q)).map(e=>[esc(e.name)+'<br><small class="break">'+esc(e.id)+'</small>',esc(e.division),esc(e.src),'<div style="white-space:normal;text-align:left;min-width:260px">'+esc(e.outReason||e.verdict?.text||'—')+'</div>']));
}

function render(){
 $("stamp").textContent=mode+" · "+date(snapshot.updatedAt)+" · "+snapshot.entries.length+" stratégies · "+rows.filter(r=>r.warning).length+" écarts de cohérence";
 $("tabs").innerHTML=tabs.map((l,i)=>'<button data-tab="'+i+'" class="'+(tab===i?'active':'')+'" aria-pressed="'+(tab===i)+'">'+l+'</button>').join("");
 $("view").innerHTML=[league,pm,delta,robust,journal][tab]();
 if(tab===1){$("reserve").oninput=pairs;$("budget").onclick=e=>{const b=e.target.closest("[data-budget]");if(!b)return;budget=+b.dataset.budget;for(const x of $("budget").children)x.setAttribute("aria-pressed",String(x===b));pairs()};pairs()}
 if(tab===2){for(let i=0;i<5;i++)$("p"+i).oninput=carry;carry()}
 if(tab===3&&rows.length){$("strategy").onclick=e=>{const b=e.target.closest("[data-pick]");if(!b)return;idx=+b.dataset.pick;render();document.querySelector('[data-pick="'+idx+'"]').focus()};$("stress").oninput=periods;periods()}
 if(tab===4){$("search").oninput=historyRows;historyRows()}
}
document.addEventListener("click",event=>{
 if(event.target.closest("[data-wide]")){wide=!wide;render();document.querySelector("[data-wide]").focus();return}
 const el=event.target.closest("[data-tab],[data-id]");if(!el)return;
 if(el.dataset.tab!=null)tab=+el.dataset.tab;else{idx=+el.dataset.id;window.scrollTo(0,0)}
 render();
});
function commit(s,t,label){
 const next=H.rows(s),id=rows[idx]?.e.id;
 idx=Math.max(0,next.findIndex(r=>r.e.id===id));rows=next;snapshot=s;tape=t;mode=label;
 $("err").textContent="";render();
}
async function load(){
 const seq=++request;
 $("err").textContent="Actualisation…";
 try {
 const base=local?online+"paper/":location.hostname.endsWith("github.io")?"paper/":"/api/paper/";
 const get=async f=>{const r=await fetch(base+f+".json?t="+Date.now(),{cache:"no-store",signal:AbortSignal.timeout(14000)});if(!r.ok)throw Error(r.status);return r.json()};
 const [s,t]=await Promise.all([get("leagues"),get("pm_book_tape").catch(()=>null)]);
 if(seq===request)commit(s,t,"SOURCE · "+base);
 }catch(error){if(seq===request){$("err").textContent="Actualisation impossible. "+(snapshot?"Relevé précédent conservé.":"Importer leagues.json.")+" "+error.message;if(!snapshot)$("view").textContent=""}}
}
$("import").onchange=async e=>{
 const f=e.target.files[0];if(!f)return;
 const seq=++request;
 try{const x=JSON.parse(await f.text());if(seq!==request)return;
 if(Array.isArray(x.markets)&&snapshot){commit(snapshot,x,mode);tab=1;render()}
 else commit(x,null,"IMPORT LOCAL");
 }catch(error){$("err").textContent=error.message}finally{e.target.value=""}
};
$("refresh").onclick=load;
if(embedded)commit(embedded.leagues,embedded.tape,"ARCHIVE PUBLIÉE");else load();
