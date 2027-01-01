import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from './firebase.js';

let items = [];
let editingId = null;
const categories = [['housing','Logement / crédit'],['energy','Énergie / eau'],['insurance','Assurances'],['taxes','Impôts / taxes'],['maintenance','Entretien / réparations'],['equipment','Équipements / mobilier'],['works','Travaux'],['subscriptions','Abonnements'],['other','Autre']];
const methods = [['card','Carte bancaire'],['transfer','Virement'],['direct_debit','Prélèvement'],['cash','Espèces'],['cheque','Chèque'],['other','Autre']];
const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const euro = value => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(Number(value)||0);
const dateLabel = value => value ? new Intl.DateTimeFormat('fr-FR').format(new Date(value+'T12:00:00')) : '—';
const options = (list, selected) => list.map(pair => '<option value="'+pair[0]+'" '+(selected===pair[0]?'selected':'')+'>'+pair[1]+'</option>').join('');
function addMonthsClamped(date, months) {
  const day=date.getDate(), target=new Date(date.getFullYear(),date.getMonth()+months,1,12);
  const lastDay=new Date(target.getFullYear(),target.getMonth()+1,0,12).getDate();
  target.setDate(Math.min(day,lastDay));
  return target;
}
function nextRecurrenceDate(item) {
  if(!item.date||item.recurrence==='once')return null;
  const anchor=new Date(item.date+'T12:00:00');
  if(Number.isNaN(anchor.getTime()))return null;
  const step=item.recurrence==='monthly'?1:item.recurrence==='quarterly'?3:item.recurrence==='yearly'?12:0;
  if(!step)return null;
  const today=new Date();today.setHours(0,0,0,0);
  let next=addMonthsClamped(anchor,step),guard=0;
  while(next<today&&guard++<240)next=addMonthsClamped(next,step);
  return next;
}
function recurringExpensesMarkup() {
  const latest=new Map();
  items.filter(x=>x.recurrence&&x.recurrence!=='once'&&x.date).forEach(item=>{
    const key=[String(item.title||'').trim().toLocaleLowerCase('fr'),item.category||'other',item.recurrence].join('|');
    const previous=latest.get(key);
    if(!previous||String(item.date)>String(previous.date))latest.set(key,item);
  });
  const upcoming=[...latest.values()].map(item=>({...item,nextDate:nextRecurrenceDate(item)}))
    .filter(item=>item.nextDate)
    .sort((a,b)=>a.nextDate-b.nextDate).slice(0,6);
  const cards=upcoming.map(item=>{
    const delta=Math.round((new Date(item.nextDate.getFullYear(),item.nextDate.getMonth(),item.nextDate.getDate())-new Date(new Date().getFullYear(),new Date().getMonth(),new Date().getDate()))/86400000);
    const when=delta===0?'Aujourd’hui':delta===1?'Demain':delta<0?'En retard':'Dans '+delta+' jours';
    const frequency={monthly:'Mensuelle',quarterly:'Trimestrielle',yearly:'Annuelle'}[item.recurrence]||'Récurrente';
    return '<article class="recurring-expense-card"><div class="recurring-expense-main"><strong>'+esc(item.title)+'</strong><span>'+esc(frequency)+' · '+euro(item.amount)+'</span><button class="secondary-btn recurring-pay-btn" type="button" data-action="pay-recurring-expense" data-id="'+esc(item.id)+'">Enregistrer comme payée</button></div><div class="recurring-expense-date"><b>'+dateLabel(item.nextDate.getFullYear()+'-'+String(item.nextDate.getMonth()+1).padStart(2,'0')+'-'+String(item.nextDate.getDate()).padStart(2,'0'))+'</b><small>'+when+'</small></div></article>';
  }).join('');
  return '<section class="panel recurring-expenses-panel"><div class="panel-heading"><div><p class="eyebrow">À ANTICIPER</p><h3>Prochaines échéances récurrentes</h3><p class="muted">Estimations calculées à partir de la date de la dernière dépense enregistrée.</p></div></div>'+(cards?'<details class="mobile-section-details" open><summary>Afficher les échéances ('+upcoming.length+')</summary><div class="recurring-expenses-list">'+cards+'</div></details>':'<p class="budget-empty-note">Aucune dépense récurrente. Choisissez une fréquence mensuelle, trimestrielle ou annuelle lors de l’enregistrement d’une dépense.</p>')+'</section>';
}
function monthlyBudgetMarkup(limits, session) {
  const now=new Date(), month=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
  const spent=Object.fromEntries(categories.map(([key])=>[key,items.filter(x=>(x.date||'').slice(0,7)===month&&(x.category||'other')===key).reduce((sum,x)=>sum+(Number(x.amount)||0),0)]));
  const configured=categories.filter(([key])=>Number(limits[key])>0);
  const isAdmin=session.role==='admin';
  const fields=categories.map(([key,label])=>'<label class="form-field budget-limit-field"><span>'+esc(label)+'</span><div class="budget-input-wrap"><input name="'+key+'" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Aucun plafond" value="'+(Number(limits[key])>0?esc(limits[key]):'')+'" '+(!isAdmin?'disabled':'')+'><span>€/mois</span></div></label>').join('');
  const cards=configured.map(([key,label])=>{
    const cap=Number(limits[key]),amount=spent[key]||0,ratio=amount/cap*100,over=amount>cap,near=ratio>=80&&!over;
    const status=over?'Dépassé':near?'Attention':'Dans le budget';
    return '<article class="monthly-budget-card '+(over?'is-over':near?'is-near':'')+'"><div class="monthly-budget-heading"><strong>'+esc(label)+'</strong><span>'+status+'</span></div><div class="monthly-budget-amounts"><b>'+euro(amount)+'</b><span>sur '+euro(cap)+'</span></div><div class="monthly-budget-track"><i style="width:'+Math.min(100,ratio)+'%"></i></div><small>'+(over?'Dépassement de '+euro(amount-cap):'Reste '+euro(Math.max(0,cap-amount)))+'</small></article>';
  }).join('');
  return '<section class="panel monthly-budgets-panel"><div class="panel-heading"><div><p class="eyebrow">PILOTAGE DU MOIS</p><h3>Budgets mensuels par catégorie</h3><p class="muted">Dépenses de '+new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(now)+'. Alerte à 80 % du plafond.</p></div></div>'+
    (configured.length?'<details class="mobile-section-details" open><summary>Afficher les plafonds ('+configured.length+')</summary><div class="monthly-budget-grid">'+cards+'</div></details>':'<p class="budget-empty-note">Aucun plafond mensuel défini pour le moment.</p>')+
    (isAdmin?'<details class="monthly-budget-settings"><summary><span>⚙ Paramétrer les plafonds mensuels</span><small>Modifier les limites par catégorie</small></summary><form id="monthly-budget-form"><div class="budget-limits-grid">'+fields+'</div><div class="budget-form-footer"><p id="budget-save-message" class="save-message">Les plafonds sont partagés avec les membres du foyer.</p><button class="primary-btn" type="submit">Enregistrer les plafonds</button></div></form></details>':'<p class="budget-readonly-note">Seul un administrateur peut modifier les plafonds mensuels.</p>')+
    '</section>';
}
function annualBudgetMarkup(annualData, monthlyLimits, session) {
  const year=new Date().getFullYear();
  const names=Array.from({length:12},(_,i)=>new Intl.DateTimeFormat('fr-FR',{month:'long'}).format(new Date(year,i,1)));
  const baseTarget=categories.reduce((sum,[key])=>sum+(Number(monthlyLimits[key])>0?Number(monthlyLimits[key]):0),0);
  const saved=annualData&&annualData.year===year&&annualData.monthlyTargets&&typeof annualData.monthlyTargets==='object'?annualData.monthlyTargets:null;
  const targets=Object.fromEntries(names.map((_,i)=>{
    const key=String(i+1).padStart(2,'0');
    return [key,saved?(Number(saved[key])>0?Number(saved[key]):0):baseTarget];
  }));
  const actuals=Object.fromEntries(names.map((_,i)=>{
    const key=year+'-'+String(i+1).padStart(2,'0');
    return [String(i+1).padStart(2,'0'),items.filter(x=>(x.date||'').slice(0,7)===key).reduce((sum,x)=>sum+(Number(x.amount)||0),0)];
  }));
  const plannedTotal=Object.values(targets).reduce((sum,x)=>sum+x,0);
  const actualTotal=Object.values(actuals).reduce((sum,x)=>sum+x,0);
  const diff=plannedTotal-actualTotal;
  const savedCategoryTargets=annualData&&annualData.categoryTargets&&typeof annualData.categoryTargets==='object'?annualData.categoryTargets:{};
  const categoryTargets=Object.fromEntries(categories.map(([key])=>[key,Object.prototype.hasOwnProperty.call(savedCategoryTargets,key)?Math.max(0,Number(savedCategoryTargets[key])||0):(Number(monthlyLimits[key])>0?Number(monthlyLimits[key])*12:0)]));
  const categoryActuals=Object.fromEntries(categories.map(([key])=>[key,items.filter(x=>String(x.date||'').slice(0,4)===String(year)&&(x.category||'other')===key).reduce((sum,x)=>sum+(Number(x.amount)||0),0)]));
  const categoryTargetTotal=Object.values(categoryTargets).reduce((sum,x)=>sum+x,0);
  const categoryActualTotal=Object.values(categoryActuals).reduce((sum,x)=>sum+x,0);
  const categoryFields=categories.map(([key,label])=>'<label class="form-field annual-category-field"><span>'+esc(label)+'</span><div class="budget-input-wrap"><input name="'+key+'" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Non défini" value="'+(categoryTargets[key]>0?esc(categoryTargets[key]):'')+'"><span>€/an</span></div></label>').join('');
  const categoryRows=categories.map(([key,label])=>{
    const planned=categoryTargets[key],actual=categoryActuals[key],over=planned>0&&actual>planned,near=planned>0&&actual>=planned*.8,ratio=planned>0?actual/planned*100:0;
    const status=planned<=0?'À prévoir':over?'Dépassé':near?'À surveiller':'Dans le budget';
    return '<article class="annual-category-card '+(over?'is-over':near?'is-near':'')+'"><div class="annual-category-heading"><strong>'+esc(label)+'</strong><span>'+status+'</span></div><div class="annual-category-values"><span>Prévu <b>'+(planned>0?euro(planned):'—')+'</b></span><span>Réel <b>'+euro(actual)+'</b></span></div><div class="monthly-budget-track"><i style="width:'+Math.min(100,ratio)+'%"></i></div><small>'+(planned>0?(over?'Dépassement de '+euro(actual-planned):'Marge restante : '+euro(Math.max(0,planned-actual))):'Définissez un budget annuel pour cette catégorie.')+'</small></article>';
  }).join('');
  const categoryDiff=categoryTargetTotal-categoryActualTotal;
  const categoryMarkup='<section class="annual-category-section"><div class="annual-category-title"><div><p class="eyebrow">RÉPARTITION PAR POSTE</p><h4>Prévisionnel annuel par catégorie</h4></div><div class="annual-category-totals"><span>Prévu <b>'+euro(categoryTargetTotal)+'</b></span><span>Réel <b>'+euro(categoryActualTotal)+'</b></span><span>'+(categoryDiff<0?'Dépassement':'Restant')+' <b>'+euro(Math.abs(categoryDiff))+'</b></span></div></div><details class="mobile-section-details" open><summary>Afficher les 9 catégories</summary><div class="annual-category-grid">'+categoryRows+'</div></details>'+(session.role==='admin'?'<details class="annual-category-settings"><summary><span>⚙ Définir les budgets par catégorie</span><small>Montants annuels pour les 9 postes de dépenses</small></summary><form id="annual-category-form"><div class="annual-category-fields">'+categoryFields+'</div><div class="budget-form-footer"><p id="annual-category-message" class="save-message">Les plafonds mensuels existants sont proposés comme base annuelle (× 12).</p><button class="primary-btn" type="submit">Enregistrer les budgets par catégorie</button></div></form></details>':'<p class="budget-readonly-note">Seul un administrateur peut modifier ces budgets.</p>')+'</section>';
  const fields=names.map((name,i)=>{
    const key=String(i+1).padStart(2,'0');
    return '<label class="form-field annual-target-field"><span>'+esc(name)+'</span><div class="budget-input-wrap"><input name="'+key+'" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Non défini" value="'+(targets[key]>0?esc(targets[key]):'')+'" '+(session.role!=='admin'?'disabled':'')+'><span>€</span></div></label>';
  }).join('');
  const rows=names.map((name,i)=>{
    const key=String(i+1).padStart(2,'0'),planned=targets[key],actual=actuals[key],over=planned>0&&actual>planned,ratio=planned>0?actual/planned*100:0;
    const status=planned<=0?'À prévoir':over?'Dépassé':actual>=planned*.8?'À surveiller':'Dans le budget';
    return '<article class="annual-budget-month '+(over?'is-over':planned>0&&actual>=planned*.8?'is-near':'')+'"><div class="annual-budget-month-heading"><strong>'+esc(name)+'</strong><span>'+status+'</span></div><div class="annual-budget-values"><span>Prévu <b>'+(planned>0?euro(planned):'—')+'</b></span><span>Réel <b>'+euro(actual)+'</b></span></div><div class="monthly-budget-track"><i style="width:'+Math.min(100,ratio)+'%"></i></div><small>'+(planned>0?(over?'Dépassement de '+euro(actual-planned):'Marge restante : '+euro(Math.max(0,planned-actual))):'Définissez un montant prévisionnel pour ce mois.')+'</small></article>';
  }).join('');
  return '<section class="panel annual-budget-panel"><div class="panel-heading"><div><p class="eyebrow">ANTICIPER L’ANNÉE</p><h3>Budget prévisionnel '+year+'</h3><p class="muted">Comparez votre budget prévu aux dépenses réellement enregistrées, mois par mois.</p></div></div>'+
    '<div class="annual-budget-summary"><div><span>Budget annuel prévu</span><strong>'+euro(plannedTotal)+'</strong></div><div><span>Dépenses enregistrées</span><strong>'+euro(actualTotal)+'</strong></div><div class="'+(diff<0?'is-over':'')+'"><span>'+(diff<0?'Dépassement annuel':'Budget restant')+'</span><strong>'+euro(Math.abs(diff))+'</strong></div></div>'+
    categoryMarkup+
    '<details class="mobile-section-details" open><summary>Afficher les 12 mois</summary><div class="annual-budget-months">'+rows+'</div></details>'+ 
    (session.role==='admin'?'<details class="annual-budget-settings"><summary><span>⚙ Modifier le prévisionnel mensuel</span><small>Définir le montant prévu pour chacun des 12 mois</small></summary><form id="annual-budget-form"><div class="annual-target-grid">'+fields+'</div><div class="budget-form-footer"><p id="annual-budget-message" class="save-message">Les montants sont partagés avec les membres du foyer. Les plafonds mensuels existants sont proposés par défaut.</p><button class="primary-btn" type="submit">Enregistrer le prévisionnel</button></div></form></details>':'<p class="budget-readonly-note">Seul un administrateur peut modifier le prévisionnel annuel.</p>')+
    '</section>';
}
function form(item) {
  const d = new Date();
  const today = d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  return '<form id="expense-form" class="expense-form"><section class="panel form-panel"><div class="form-section-heading"><div><p class="eyebrow">'+(editingId?'MODIFICATION':'NOUVELLE DÉPENSE')+'</p><h3>'+(editingId?'Modifier la dépense':'Enregistrer une dépense')+'</h3></div></div><div class="form-grid">'+
    '<label class="form-field"><span>Libellé</span><input name="title" required maxlength="120" value="'+esc(item.title)+'" placeholder="Ex. Facture d’électricité"></label>'+
    '<label class="form-field"><span>Montant (€)</span><input name="amount" type="number" required min="0.01" step="0.01" inputmode="decimal" value="'+esc(item.amount)+'"></label>'+
    '<label class="form-field"><span>Date</span><input name="date" type="date" required value="'+esc(item.date||today)+'"></label>'+
    '<label class="form-field"><span>Catégorie</span><select name="category">'+options(categories,item.category||'housing')+'</select></label>'+
    '<label class="form-field"><span>Moyen de paiement</span><select name="paymentMethod">'+options(methods,item.paymentMethod||'card')+'</select></label>'+
    '<label class="form-field"><span>Fréquence</span><select name="recurrence">'+options([['once','Ponctuelle'],['monthly','Mensuelle'],['quarterly','Trimestrielle'],['yearly','Annuelle']],item.recurrence||'once')+'</select></label></div>'+
    '<label class="form-field full-field"><span>Notes / référence</span><textarea name="notes" rows="3" maxlength="1500">'+esc(item.notes)+'</textarea></label>'+
    '<div class="expense-form-actions"><p id="expense-message" class="save-message">Les dépenses sont partagées avec les membres du foyer.</p><div><button class="secondary-btn" type="button" data-action="cancel-expense">Annuler</button> <button class="primary-btn" type="submit">'+(editingId?'Enregistrer les modifications':'Ajouter la dépense')+'</button></div></div></section></form>';
}
function renderExpenseHistory(host) {
  const section=host.querySelector('#expense-history');
  if(!section)return;
  const query=(section.querySelector('#expense-search')?.value||'').trim().toLocaleLowerCase('fr');
  const category=section.querySelector('#expense-category-filter')?.value||'all';
  const period=section.querySelector('#expense-period-filter')?.value||'all';
  const custom=section.querySelector('#expense-custom-dates');
  if(custom)custom.hidden=period!=='custom';
  let from='',to='';
  const now=new Date();
  if(period==='month'){
    from=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-01';
    to=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(new Date(now.getFullYear(),now.getMonth()+1,0).getDate()).padStart(2,'0');
  } else if(period==='year'){
    from=now.getFullYear()+'-01-01';to=now.getFullYear()+'-12-31';
  } else if(period==='custom'){
    from=section.querySelector('#expense-date-from')?.value||'';
    to=section.querySelector('#expense-date-to')?.value||'';
  }
  const filtered=items.filter(item=>{
    const title=(String(item.title||'')+' '+String(item.notes||'')).toLocaleLowerCase('fr');
    if(query&&!title.includes(query))return false;
    if(category!=='all'&&(item.category||'other')!==category)return false;
    if(from&&(!item.date||item.date<from))return false;
    if(to&&(!item.date||item.date>to))return false;
    return true;
  });
  const total=filtered.reduce((sum,item)=>sum+(Number(item.amount)||0),0);
  section.querySelector('#expense-result-count').textContent=filtered.length+' / '+items.length+' opération(s)';
  section.querySelector('#expense-filter-total').textContent=euro(total);
  const results=section.querySelector('#expense-history-results');
  if(!filtered.length){
    results.innerHTML='<div class="empty-expenses"><div class="empty-illustration">⌕</div><h4>Aucun résultat</h4><p>Modifiez votre recherche ou vos filtres pour retrouver une dépense.</p></div>';
    return;
  }
  results.innerHTML='<div class="expense-table-wrap"><table class="expense-table"><thead><tr><th>Date</th><th>Dépense</th><th>Catégorie</th><th>Paiement</th><th class="amount-cell">Montant</th><th>Actions</th></tr></thead><tbody>'+
    filtered.map(x=>'<tr data-search-id="'+esc(x.id)+'"><td data-label="Date">'+dateLabel(x.date)+'</td><td data-label="Dépense"><strong>'+esc(x.title)+'</strong>'+(x.notes?'<small>'+esc(x.notes)+'</small>':'')+'</td><td data-label="Catégorie">'+esc((categories.find(c=>c[0]===x.category)||categories[8])[1])+'</td><td data-label="Paiement">'+esc((methods.find(m=>m[0]===x.paymentMethod)||methods[5])[1])+'</td><td data-label="Montant" class="amount-cell">'+euro(x.amount)+'</td><td data-label="Actions"><div class="expense-actions"><button class="secondary-btn" type="button" data-action="edit-expense" data-id="'+esc(x.id)+'">Modifier</button><button class="danger-btn" type="button" data-action="delete-expense" data-id="'+esc(x.id)+'">Supprimer</button></div></td></tr>').join('')+
    '</tbody></table></div>';
}
export async function renderBudget(session) {
  const host=document.querySelector('#page-body');
  if(!host)return;
  host.innerHTML='<section class="panel loading-panel">Chargement des dépenses…</section>';
  editingId=null;
  try {
    if(!session.householdId)throw new Error('Aucun foyer actif. Reconnectez-vous.');
    const year=new Date().getFullYear();
    const [snap,budgetSnap,annualSnap]=await Promise.all([getDocs(collection(db,'households',session.householdId,'expenses')),getDoc(doc(db,'households',session.householdId,'settings','monthlyBudgets')),getDoc(doc(db,'households',session.householdId,'settings','annualBudget-'+year))]);
    items=snap.docs.map(x=>Object.assign({id:x.id},x.data())).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
    const budgetLimits=budgetSnap.exists()&&budgetSnap.data().limits&&typeof budgetSnap.data().limits==='object'?budgetSnap.data().limits:{};
    const now=new Date(), month=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
    const totalMonth=items.filter(x=>(x.date||'').slice(0,7)===month).reduce((s,x)=>s+(Number(x.amount)||0),0);
    const totalYear=items.filter(x=>(x.date||'').startsWith(String(year))).reduce((s,x)=>s+(Number(x.amount)||0),0);
    const annualData=annualSnap.exists()?annualSnap.data():null;
    host.innerHTML=annualBudgetMarkup(annualData,budgetLimits,session)+monthlyBudgetMarkup(budgetLimits,session)+recurringExpensesMarkup()+'<section class="expense-summary"><div><strong>'+euro(totalMonth)+'</strong><span>Dépenses du mois</span></div><div><strong>'+euro(totalYear)+'</strong><span>Dépenses de l’année</span></div><div><strong>'+items.length+'</strong><span>Dépenses enregistrées</span></div></section>'+form({})+
      '<section class="expense-list-section" id="expense-history"><div class="panel-heading"><div><p class="eyebrow">HISTORIQUE</p><h3>Vos dépenses</h3></div><span class="soft-tag" id="expense-result-count"></span></div>'+
      '<div class="expense-filters"><label class="form-field"><span>Rechercher un libellé</span><input id="expense-search" type="search" placeholder="Ex. électricité, assurance…"></label><label class="form-field"><span>Catégorie</span><select id="expense-category-filter"><option value="all">Toutes les catégories</option>'+options(categories,'')+'</select></label><label class="form-field"><span>Période</span><select id="expense-period-filter"><option value="all">Tout l’historique</option><option value="month">Ce mois-ci</option><option value="year">Cette année</option><option value="custom">Dates personnalisées</option></select></label></div>'+
      '<div class="expense-custom-dates" id="expense-custom-dates" hidden><label class="form-field"><span>Du</span><input id="expense-date-from" type="date"></label><label class="form-field"><span>Au</span><input id="expense-date-to" type="date"></label></div>'+
      '<div class="expense-filter-total"><span>Total correspondant</span><strong id="expense-filter-total"></strong></div><details class="mobile-section-details" open><summary>Afficher les dépenses correspondantes</summary><div id="expense-history-results"></div></details></section>';
    if(window.matchMedia('(max-width: 700px)').matches)host.querySelectorAll('.mobile-section-details').forEach(section=>section.open=false);
    host.querySelector('#expense-form').addEventListener('submit',e=>saveExpense(e,session));
    const refreshHistory=()=>renderExpenseHistory(host);
    ['expense-search','expense-category-filter','expense-period-filter','expense-date-from','expense-date-to'].forEach(id=>{
      const control=host.querySelector('#'+id);
      control?.addEventListener(id==='expense-search'?'input':'change',refreshHistory);
    });
    renderExpenseHistory(host);
    host.querySelector('#monthly-budget-form')?.addEventListener('submit',e=>saveMonthlyBudgets(e,session));
    host.querySelector('#annual-budget-form')?.addEventListener('submit',e=>saveAnnualBudget(e,session,year));
    host.querySelector('#annual-category-form')?.addEventListener('submit',e=>saveAnnualCategoryBudget(e,session,year));
  } catch(error) {
    host.innerHTML='<section class="panel error-panel"><h3>Impossible de charger les dépenses</h3><p>'+esc(error.message)+'</p><button class="secondary-btn" data-action="retry-expenses">Réessayer</button></section>';
  }
}
async function saveAnnualBudget(event,session,year) {
  event.preventDefault();
  const formEl=event.currentTarget,button=formEl.querySelector('[type="submit"]'),message=formEl.querySelector('#annual-budget-message');
  if(session.role!=='admin')return;
  const monthlyTargets={};
  for(let month=1;month<=12;month++){
    const key=String(month).padStart(2,'0'),raw=String(new FormData(formEl).get(key)||'').trim();
    if(!raw){monthlyTargets[key]=0;continue;}
    const value=Number(raw);
    if(!Number.isFinite(value)||value<0){message.textContent='Les montants doivent être des nombres positifs ou nuls.';message.className='save-message error';return;}
    monthlyTargets[key]=Math.round(value*100)/100;
  }
  button.disabled=true;button.textContent='Enregistrement…';
  try {
    await setDoc(doc(db,'households',session.householdId,'settings','annualBudget-'+year),{year,monthlyTargets,updatedAt:serverTimestamp(),updatedBy:session.user&&session.user.uid||null});
    await renderBudget(session);
  } catch(error){message.textContent='Enregistrement impossible : '+error.message;message.className='save-message error';button.disabled=false;button.textContent='Réessayer';}
}
async function saveAnnualCategoryBudget(event,session,year) {
  event.preventDefault();
  const formEl=event.currentTarget,button=formEl.querySelector('[type="submit"]'),message=formEl.querySelector('#annual-category-message');
  if(session.role!=='admin')return;
  const categoryTargets={};
  const data=new FormData(formEl);
  for(const [key] of categories){
    const raw=String(data.get(key)||'').trim();
    if(!raw){categoryTargets[key]=0;continue;}
    const value=Number(raw);
    if(!Number.isFinite(value)||value<0){message.textContent='Les montants doivent être des nombres positifs ou nuls.';message.className='save-message error';return;}
    categoryTargets[key]=Math.round(value*100)/100;
  }
  button.disabled=true;button.textContent='Enregistrement…';
  try {
    await setDoc(doc(db,'households',session.householdId,'settings','annualBudget-'+year),{year,categoryTargets,updatedAt:serverTimestamp(),updatedBy:session.user&&session.user.uid||null},{merge:true});
    await renderBudget(session);
  } catch(error){message.textContent='Enregistrement impossible : '+error.message;message.className='save-message error';button.disabled=false;button.textContent='Réessayer';}
}
async function saveMonthlyBudgets(event,session) {
  event.preventDefault();
  const formEl=event.currentTarget,button=formEl.querySelector('[type="submit"]'),message=formEl.querySelector('#budget-save-message');
  if(session.role!=='admin')return;
  const limits={};
  for(const [key] of categories){const raw=String(new FormData(formEl).get(key)||'').trim();if(!raw)continue;const value=Number(raw);if(!Number.isFinite(value)||value<=0){message.textContent='Chaque plafond doit être un montant supérieur à 0 €.';message.className='save-message error';return;}limits[key]=Math.round(value*100)/100;}
  button.disabled=true;button.textContent='Enregistrement…';
  try {
    await setDoc(doc(db,'households',session.householdId,'settings','monthlyBudgets'),{limits,updatedAt:serverTimestamp(),updatedBy:session.user&&session.user.uid||null});
    await renderBudget(session);
  } catch(error){message.textContent='Enregistrement impossible : '+error.message;message.className='save-message error';button.disabled=false;button.textContent='Réessayer';}
}
async function saveExpense(event,session) {
  event.preventDefault();
  const formEl=event.currentTarget, button=formEl.querySelector('[type="submit"]'), message=formEl.querySelector('#expense-message');
  const raw=Object.fromEntries(new FormData(formEl).entries());
  raw.title=(raw.title||'').trim();raw.notes=(raw.notes||'').trim();raw.amount=Number(raw.amount);
  if(!raw.title||!raw.date||!Number.isFinite(raw.amount)||raw.amount<=0){message.textContent='Renseignez un libellé, une date et un montant supérieur à 0 €.';message.className='save-message error';return;}
  button.disabled=true;button.textContent='Enregistrement…';
  try {
    const ref=collection(db,'households',session.householdId,'expenses');
    const data=Object.assign({},raw,{updatedAt:serverTimestamp(),updatedBy:session.user&&session.user.uid||null});
    if(editingId)await updateDoc(doc(ref,editingId),data);
    else await addDoc(ref,Object.assign({},data,{createdAt:serverTimestamp(),createdBy:session.user&&session.user.uid||null}));
    await renderBudget(session);
  } catch(error) { message.textContent='Enregistrement impossible : '+error.message;message.className='save-message error';button.disabled=false; }
}
export async function handleBudgetAction(action,session) {
  const id=action.dataset.id;
  if(action.dataset.action==='retry-expenses')return renderBudget(session);
  if(action.dataset.action==='cancel-expense') { editingId=null;const host=document.querySelector('#page-body');const old=host&&host.querySelector('#expense-form');if(old){old.outerHTML=form({});host.querySelector('#expense-form').addEventListener('submit',e=>saveExpense(e,session));}return; }
  if(action.dataset.action==='pay-recurring-expense') {
    const item=items.find(x=>x.id===id);
    if(!item)return;
    const d=new Date(),today=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    editingId=null;
    const host=document.querySelector('#page-body'),old=host&&host.querySelector('#expense-form');
    if(old){
      old.outerHTML=form({...item,date:today});
      const nextForm=host.querySelector('#expense-form');
      nextForm.addEventListener('submit',e=>saveExpense(e,session));
      nextForm.scrollIntoView({behavior:'smooth',block:'start'});
      nextForm.querySelector('[name="title"]')?.focus({preventScroll:true});
      const message=nextForm.querySelector('#expense-message');
      if(message)message.textContent='Vérifiez les informations puis validez pour enregistrer cette dépense.';
    }
    return;
  }
  if(action.dataset.action==='edit-expense') {
    const item=items.find(x=>x.id===id);if(!item)return;editingId=id;
    const host=document.querySelector('#page-body'),old=host&&host.querySelector('#expense-form');if(old){old.outerHTML=form(item);host.querySelector('#expense-form').addEventListener('submit',e=>saveExpense(e,session));host.querySelector('#expense-form').scrollIntoView({behavior:'smooth',block:'start'});}return;
  }
  if(action.dataset.action==='delete-expense') {
    const item=items.find(x=>x.id===id);if(!item||!confirm('Supprimer la dépense « '+item.title+' » de '+euro(item.amount)+' ?'))return;
    try{await deleteDoc(doc(db,'households',session.householdId,'expenses',id));await renderBudget(session);}catch(error){alert('Suppression impossible : '+error.message);}
  }
}
