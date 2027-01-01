import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { db } from './firebase.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const euro = value => new Intl.NumberFormat('fr-FR', {style:'currency', currency:'EUR', maximumFractionDigits:0}).format(Number(value) || 0);
const number = value => new Intl.NumberFormat('fr-FR', {maximumFractionDigits:1}).format(Number(value) || 0);
const dateKey = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const parseDate = value => {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(`${value}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};
const activityDate = value => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value.toDate === 'function') return value.toDate();
  if (typeof value === 'object' && typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  const d = typeof value === 'string' && /^\\d{4}-\\d{2}-\\d{2}$/.test(value) ? new Date(value+'T12:00:00') : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};
const dateLabel = value => {
  const d = parseDate(value);
  return d ? new Intl.DateTimeFormat('fr-FR',{day:'2-digit',month:'short',year:'numeric'}).format(d) : 'Date non définie';
};
const today = () => { const d = new Date(); d.setHours(0,0,0,0); return d; };
const daysFromToday = value => {
  const d = parseDate(value);
  if (!d) return null;
  const t = today();
  return Math.round((new Date(d.getFullYear(),d.getMonth(),d.getDate()) - t) / 86400000);
};
const monthKey = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
const monthLabel = d => new Intl.DateTimeFormat('fr-FR',{month:'short'}).format(d);
const categoryLabels = {
  housing:'Logement / crédit', energy:'Énergie / eau', insurance:'Assurances', taxes:'Impôts / taxes',
  maintenance:'Entretien / réparations', equipment:'Équipements / mobilier', works:'Travaux',
  subscriptions:'Abonnements', other:'Autre'
};
const taskLabels = {cleaning:'Nettoyage',heating:'Chauffage / climatisation',plumbing:'Plomberie',electrical:'Électricité',garden:'Jardin / extérieur',safety:'Sécurité',appliance:'Équipements',other:'Autre'};
const projectLabels = {planned:'À préparer',in_progress:'En cours',paused:'En pause',completed:'Terminé',cancelled:'Abandonné'};

async function loadData(session) {
  if (!session?.householdId) throw new Error('Aucun foyer actif. Reconnectez-vous.');
  const base = ['rooms','equipment','tasks','expenses','projects','documents','journal'];
  const [profileSnap, budgetSnap, ...snaps] = await Promise.all([
    getDoc(doc(db,'households',session.householdId,'profile','main')),
    getDoc(doc(db,'households',session.householdId,'settings','monthlyBudgets')),
    ...base.map(name => getDocs(collection(db,'households',session.householdId,name)))
  ]);
  const result = Object.fromEntries(base.map((name,i) => [name,snaps[i].docs.map(x => ({id:x.id,...x.data()}))]));
  result.profile = profileSnap.exists() ? profileSnap.data() : {};
  result.monthlyBudgetLimits = budgetSnap.exists() && budgetSnap.data().limits && typeof budgetSnap.data().limits === 'object' ? budgetSnap.data().limits : {};
  return result;
}
function card(label,value,detail,icon,page) {
  return `<button class="insight-card" type="button" data-page="${page}"><span class="insight-card-top"><span>${label}</span><b>${icon}</b></span><strong>${value}</strong><small>${detail}</small></button>`;
}
function barRows(rows, valueKey, labelKey, formatter = number, limit = 6) {
  const selected = rows.slice(0,limit);
  const max = Math.max(1,...selected.map(x => Number(x[valueKey]) || 0));
  if (!selected.length) return '<p class="chart-empty">Pas encore de données pour cette période.</p>';
  return `<div class="hm-bars">${selected.map(row => {
    const value = Number(row[valueKey]) || 0;
    return `<div class="hm-bar-row"><div class="hm-bar-label"><span>${esc(row[labelKey])}</span><b>${formatter(value)}</b></div><div class="hm-bar-track"><span style="width:${Math.max(0,Math.min(100,value/max*100))}%"></span></div></div>`;
  }).join('')}</div>`;
}
function monthlyExpenses(expenses, months = 12) {
  const now = new Date();
  const values = [];
  for (let i=months-1;i>=0;i--) {
    const d = new Date(now.getFullYear(),now.getMonth()-i,1);
    const key = monthKey(d);
    const amount = expenses.filter(x => String(x.date || '').slice(0,7) === key).reduce((s,x)=>s+(Number(x.amount)||0),0);
    values.push({key,label:monthLabel(d),amount});
  }
  return values;
}
function upcomingItems(data) {
  return data.tasks.filter(x => x.status !== 'done' && x.nextDue)
    .map(x => ({...x,delta:daysFromToday(x.nextDue)}))
    .filter(x => x.delta !== null && x.delta <= 30)
    .sort((a,b)=>String(a.nextDue).localeCompare(String(b.nextDue))).slice(0,5);
}
function expiryItems(items, field, limit = 60) {
  return items.filter(x => x[field]).map(x => ({...x,delta:daysFromToday(x[field])}))
    .filter(x => x.delta !== null && x.delta >= 0 && x.delta <= limit)
    .sort((a,b)=>a.delta-b.delta);
}
function buildHouseholdActivities(data) {
  const activities = [];
  data.tasks.forEach(task=>{
    const history=Array.isArray(task.history)?task.history:[];
    history.forEach(entry=>{
      const at=activityDate(entry.date||entry.completedAt||entry.at);
      if(at) activities.push({at,type:'entretien',label:'Entretien terminé',title:task.title||'Tâche d’entretien',detail:entry.note||'Une intervention a été enregistrée',page:'entretien',id:task.id,icon:'✓'});
    });
    if(task.status==='done' && !history.length) {
      const at=activityDate(task.lastDone||task.completedAt||task.updatedAt);
      if(at) activities.push({at,type:'entretien',label:'Échéance régularisée',title:task.title||'Tâche terminée',detail:'Tâche marquée comme terminée',page:'entretien',id:task.id,icon:'✓'});
    }
  });
  data.expenses.forEach(expense=>{
    const at=activityDate(expense.createdAt||expense.registeredAt||expense.date);
    if(at) activities.push({at,type:'depense',label:'Dépense enregistrée',title:expense.title||'Dépense',detail:euro(expense.amount),page:'budget',id:expense.id,icon:'€'});
  });
  data.projects.forEach(project=>{
    const at=activityDate(project.updatedAt||project.modifiedAt);
    if(at) activities.push({at,type:'projet',label:'Projet mis à jour',title:project.title||'Projet',detail:projectLabels[project.status]||'Projet modifié',page:'travaux',id:project.id,icon:'⚒'});
  });
  data.journal.forEach(entry=>{
    const at=activityDate(entry.date);
    if(at) activities.push({at,type:'journal',label:'Journal de la maison',title:entry.title||'Événement',detail:entry.description||'Événement ajouté au journal',page:'journal',id:entry.id,icon:'•'});
  });
  return activities.sort((a,b)=>b.at-a.at);
}
let householdHistoryPeriod='90';
let householdHistoryType='all';
let householdHistorySession=null;
let householdHistorySearch='';
let householdHistoryExportItems=[];
function highlightHistoryText(value,query) {
  const safe=esc(value);
  const term=esc(String(query||'').trim());
  if(!term)return safe;
  const index=safe.toLocaleLowerCase('fr').indexOf(term.toLocaleLowerCase('fr'));
  if(index<0)return safe;
  return safe.slice(0,index)+'<mark class="history-search-match">'+safe.slice(index,index+term.length)+'</mark>'+safe.slice(index+term.length);
}
export async function renderHouseholdHistory(session) {
  householdHistorySession=session||householdHistorySession;
  const host=document.querySelector('#page-body');
  if(!host)return;
  host.innerHTML='<section class="panel loading-panel">Chargement de l’historique du foyer…</section>';
  try {
    const data=await loadData(session);
    if(!document.querySelector('#page-body'))return;
    const cutoff=new Date();
    if(householdHistoryPeriod!=='all') cutoff.setDate(cutoff.getDate()-Number(householdHistoryPeriod));
    const activities=buildHouseholdActivities(data).filter(item=>(householdHistoryPeriod==='all'||item.at>=cutoff)&&(householdHistoryType==='all'||item.type===householdHistoryType));
    const query=householdHistorySearch.trim().toLocaleLowerCase('fr');
    const matches=activities.filter(item=>!query||[item.title,item.label,item.detail].join(' ').toLocaleLowerCase('fr').includes(query));
    householdHistoryExportItems=matches;
    const options=[['all','Toutes les activités'],['entretien','Entretien'],['depense','Dépenses'],['projet','Projets'],['journal','Journal']];
    const rows=matches.length?matches.map(item=>'<button type="button" class="history-activity-row" data-overview-result data-page="'+item.page+'" '+(item.id?'data-overview-id="'+esc(item.id)+'"':'')+'><span class="history-activity-icon">'+item.icon+'</span><span class="history-activity-copy"><b>'+highlightHistoryText(item.title,householdHistorySearch.trim())+'</b><small>'+highlightHistoryText(item.label+' · '+item.detail,householdHistorySearch.trim())+'</small></span><time>'+esc(new Intl.DateTimeFormat('fr-FR',{day:'2-digit',month:'short',year:'numeric'}).format(item.at))+'</time><span class="history-activity-arrow">›</span></button>').join(''):'<div class="history-empty"><strong>'+(query?'Aucun résultat pour cette recherche.':'Aucune activité pour ces filtres.')+'</strong><p>'+(query?'Essayez un autre mot-clé.':'Essayez une période plus large ou une autre catégorie.')+'</p></div>';
    host.innerHTML='<section class="panel household-history-panel"><div class="panel-heading"><div><p class="eyebrow">SUIVI DU FOYER</p><h3>Historique des activités</h3><p class="muted">Retrouvez les événements enregistrés dans les différentes rubriques.</p></div><div class="history-heading-side"><span class="soft-tag">'+matches.length+' / '+activities.length+' activité(s)</span><div class="history-export-actions"><button type="button" class="secondary-btn" data-action="export-history-csv">Exporter CSV</button><button type="button" class="secondary-btn" data-action="print-household-history">PDF / Imprimer</button></div></div></div><div class="history-filters"><label><span>Période</span><select id="history-period"><option value="30" '+(householdHistoryPeriod==='30'?'selected':'')+'>30 derniers jours</option><option value="90" '+(householdHistoryPeriod==='90'?'selected':'')+'>90 derniers jours</option><option value="365" '+(householdHistoryPeriod==='365'?'selected':'')+'>12 derniers mois</option><option value="all" '+(householdHistoryPeriod==='all'?'selected':'')+'>Depuis le début</option></select></label><label><span>Type d’activité</span><select id="history-type">'+options.map(([value,label])=>'<option value="'+value+'" '+(householdHistoryType===value?'selected':'')+'>'+label+'</option>').join('')+'</select></label></div><label class="history-search-field"><span>Rechercher dans l’historique</span><div class="history-search-input-wrap"><span aria-hidden="true">⌕</span><input id="history-search" type="search" value="'+esc(householdHistorySearch)+'" placeholder="Ex. facture, entretien, salle de bains…" autocomplete="off"></div></label><div class="history-activity-list">'+rows+'</div></section>';
  } catch(error) {
    host.innerHTML='<section class="panel error-panel"><h3>Historique indisponible</h3><p>'+esc(error.message)+'</p><button class="secondary-btn" data-action="retry-household-history">Réessayer</button></section>';
  }
}

export function exportHouseholdHistoryCsv() {
  const quote = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const rows = [
    ['Date','Type','Événement','Détail'],
    ...householdHistoryExportItems.map(item => [
      new Intl.DateTimeFormat('fr-FR').format(item.at),
      item.label,
      item.title,
      item.detail
    ])
  ];
  const csv = '\\uFEFF' + rows.map(row => row.map(quote).join(';')).join('\\r\\n');
  const blob = new Blob([csv], {type:'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'home-manager-historique-' + dateKey(new Date()) + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function updateHouseholdHistorySearch(value) {
  householdHistorySearch=String(value||'');
  renderHouseholdHistory(householdHistorySession||{});
}
export function updateHouseholdHistoryFilter(target) {
  if(target.id==='history-period') householdHistoryPeriod=target.value;
  if(target.id==='history-type') householdHistoryType=target.value;
  renderHouseholdHistory(householdHistorySession||{});
}
function dashboardMarkup(data) {
  const now = new Date(), month = monthKey(now);
  const expensesMonth = data.expenses.filter(x=>String(x.date||'').slice(0,7)===month).reduce((s,x)=>s+(Number(x.amount)||0),0);
  const monthlyBudget = Object.values(data.monthlyBudgetLimits || {}).reduce((sum,value)=>sum+(Number(value)>0?Number(value):0),0);
  const budgetRemaining = monthlyBudget > 0 ? monthlyBudget - expensesMonth : null;
  const overdue = data.tasks.filter(x=>x.status!=='done' && x.nextDue && x.nextDue<dateKey(today())).length;
  const tasksSoon = data.tasks.filter(x=>{const delta=x.status!=='done'&&x.nextDue?daysFromToday(x.nextDue):null;return delta!==null&&delta>=0&&delta<=7;}).length;
  const expiredWarranties = data.equipment.filter(x=>x.warrantyEnd && daysFromToday(x.warrantyEnd)<0).length;
  const expiredDocuments = data.documents.filter(x=>x.expiryDate && daysFromToday(x.expiryDate)<0).length;
  const urgentDeadlines = expiryItems(data.equipment,'warrantyEnd',7).length + expiryItems(data.documents,'expiryDate',7).length;
  const expiringSoon = expiryItems(data.equipment,'warrantyEnd',30).length + expiryItems(data.documents,'expiryDate',30).length;
  const budgetRatio = monthlyBudget > 0 ? expensesMonth / monthlyBudget : 0;
  const hasAlert = overdue > 0 || expiredWarranties + expiredDocuments > 0 || (budgetRemaining !== null && budgetRemaining < 0);
  const needsAttention = !hasAlert && (tasksSoon > 0 || urgentDeadlines > 0 || expiringSoon > 0 || (monthlyBudget > 0 && budgetRatio >= .8));
  const householdStatus = hasAlert ? 'À traiter' : needsAttention ? 'À surveiller' : 'Tout est en ordre';
  const householdStatusClass = hasAlert ? 'is-alert' : needsAttention ? 'is-watch' : 'is-good';
  const actions = [];
  data.tasks.filter(x=>x.status!=='done' && x.nextDue).forEach(x=>{
    const delta=daysFromToday(x.nextDue);
    if(delta!==null && delta<0) actions.push({rank:0,level:'danger',icon:'!',title:x.title||'Tâche sans titre',detail:'En retard depuis le '+dateLabel(x.nextDue),page:'entretien',id:x.id,delta});
    else if(delta!==null && delta<=7) actions.push({rank:1,level:'warning',icon:'✓',title:x.title||'Tâche sans titre',detail:delta===0?'À réaliser aujourd’hui':'À réaliser dans '+delta+' jour(s)',page:'entretien',id:x.id,delta});
  });
  [...data.equipment.filter(x=>x.warrantyEnd).map(x=>({...x,deadline:x.warrantyEnd,type:'Garantie'})),...data.documents.filter(x=>x.expiryDate).map(x=>({...x,deadline:x.expiryDate,type:'Document'}))].forEach(x=>{
    const delta=daysFromToday(x.deadline);
    if(delta!==null && delta<0) actions.push({rank:0,level:'danger',icon:'!',title:x.name||x.title||x.type,detail:x.type+' expiré(e) le '+dateLabel(x.deadline),page:x.type==='Garantie'?'equipements':'documents',id:x.id,delta});
    else if(delta!==null && delta<=7) actions.push({rank:1,level:'warning',icon:'⌛',title:x.name||x.title||x.type,detail:x.type+' : échéance le '+dateLabel(x.deadline),page:x.type==='Garantie'?'equipements':'documents',id:x.id,delta});
    else if(delta!==null && delta<=30) actions.push({rank:3,level:'info',icon:'⌛',title:x.name||x.title||x.type,detail:x.type+' à échéance le '+dateLabel(x.deadline),page:x.type==='Garantie'?'equipements':'documents',id:x.id,delta});
  });
  if(monthlyBudget>0 && budgetRemaining<0) actions.push({rank:0,level:'danger',icon:'€',title:'Budget mensuel dépassé',detail:'Dépassement de '+euro(Math.abs(budgetRemaining)),page:'budget'});
  else if(monthlyBudget>0 && budgetRatio>=.8) actions.push({rank:2,level:'warning',icon:'€',title:'Budget mensuel bientôt atteint',detail:Math.round(budgetRatio*100)+' % du plafond déjà utilisé',page:'budget'});
  data.projects.filter(x=>x.status==='in_progress' && x.endDate && daysFromToday(x.endDate)<0).forEach(x=>actions.push({rank:2,level:'warning',icon:'⚒',title:x.title||'Projet en cours',detail:'Date de fin prévue dépassée depuis le '+dateLabel(x.endDate),page:'travaux',id:x.id,delta:daysFromToday(x.endDate)}));
  actions.sort((a,b)=>a.rank-b.rank || (a.delta??0)-(b.delta??0));
  const visibleActions=actions.slice(0,5);
  const actionMarkup=visibleActions.length
    ? '<div class="dashboard-action-list">'+visibleActions.map(x=>'<button type="button" class="dashboard-action-row '+x.level+'" data-overview-result data-page="'+x.page+'" '+(x.id?'data-overview-id="'+esc(x.id)+'"':'')+'><span class="dashboard-action-icon">'+x.icon+'</span><span class="dashboard-action-copy"><b>'+esc(x.title)+'</b><small>'+esc(x.detail)+'</small></span><span class="dashboard-action-arrow">›</span></button>').join('')+'</div>'+(actions.length>5?'<p class="dashboard-overview-note">+'+(actions.length-5)+' autre(s) point(s) à consulter dans les rubriques concernées.</p>':'')
    : '<div class="dashboard-actions-empty"><span>✓</span><p><b>Aucune action urgente</b><small>Les échéances et budgets enregistrés sont sous contrôle.</small></p></div>';
  const activeProjects = data.projects.filter(x=>['planned','in_progress','paused'].includes(x.status)).length;
  const nextTasks = upcomingItems(data);
  const warranties = expiryItems(data.equipment,'warrantyEnd',60).slice(0,3);
  const documents = expiryItems(data.documents,'expiryDate',60).slice(0,3);
  const area = data.profile.area ? `${number(data.profile.area)} m²` : 'Surface non renseignée';
  const address = [data.profile.address,data.profile.postalCode,data.profile.city].filter(Boolean).join(', ');
  const spend12 = monthlyExpenses(data.expenses).reduce((s,x)=>s+x.amount,0);
  const recent = data.journal.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,4);
  const projects = data.projects.filter(x=>['planned','in_progress','paused'].includes(x.status)).slice(0,3);
  const activities=buildHouseholdActivities(data).filter(item=>item.at>=new Date(Date.now()-30*86400000));
  const recentActivities=activities.slice(0,5);
  const activityMarkup=recentActivities.length
    ? '<div class="dashboard-activity-list">'+recentActivities.map(item=>'<button type="button" class="dashboard-activity-row" data-overview-result data-page="'+item.page+'" '+(item.id?'data-overview-id="'+esc(item.id)+'"':'')+'><span class="dashboard-activity-icon">'+item.icon+'</span><span class="dashboard-activity-copy"><b>'+esc(item.title)+'</b><small>'+esc(item.label)+' · '+esc(item.detail)+'</small></span><time>'+esc(new Intl.DateTimeFormat('fr-FR',{day:'2-digit',month:'short'}).format(item.at))+'</time></button>').join('')+'</div>'
    : '<p class="chart-empty dashboard-activity-empty">Aucune activité enregistrée au cours des 30 derniers jours.</p>';
  return `
    <section class="dashboard-welcome"><div><p class="eyebrow">VOTRE ESPACE MAISON</p><h2>Bienvenue chez vous <span>✦</span></h2><p class="muted">Les informations essentielles de votre logement, actualisées depuis votre foyer.</p></div><div class="date-chip">${new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(now)}</div></section>
    <section class="dashboard-household-overview ${householdStatusClass}" aria-label="État général du foyer">
      <div class="dashboard-overview-heading">
        <div><p class="eyebrow">VUE D’ENSEMBLE</p><h3>État du foyer</h3></div>
        <span class="dashboard-overview-status"><i></i>${householdStatus}</span>
      </div>
      ${actionMarkup}
      ${monthlyBudget > 0 ? '<div class="dashboard-overview-budget"><span>Budget mensuel utilisé</span><b>'+Math.round(budgetRatio*100)+' %</b><div class="dashboard-overview-track"><i style="width:'+Math.min(100,Math.max(0,budgetRatio*100))+'%"></i></div></div>' : ''}
      ${hasAlert ? '<p class="dashboard-overview-note">Quelques points nécessitent votre attention.</p>' : needsAttention ? '<p class="dashboard-overview-note">Votre foyer est globalement suivi, avec quelques échéances à anticiper.</p>' : '<p class="dashboard-overview-note">Aucune urgence détectée à partir des informations enregistrées.</p>'}
    </section>
    <section class="panel dashboard-activity-panel">
      <div class="panel-heading"><div><p class="eyebrow">DERNIÈRES ÉVOLUTIONS</p><h3>Historique du foyer</h3></div><button class="text-link" data-page="historique">Voir tout l’historique →</button></div>
      ${activityMarkup}
    </section>
    <section class="insight-grid">
      ${card('Pièces',data.rooms.length,area,'▦','pieces')}
      ${card('Équipements',data.equipment.length,'Dans votre inventaire','⌘','equipements')}
      ${card('Tâches en attente',data.tasks.filter(x=>x.status!=='done').length,overdue ? `${overdue} en retard` : 'Aucun retard','✓','entretien')}
      ${card('Dépenses du mois',euro(expensesMonth),`${euro(spend12)} sur 12 mois`,'€','budget')}
    </section>
    <section class="dashboard-quick-actions panel" aria-label="Actions rapides">
      <div class="panel-heading"><div><p class="eyebrow">ACCÈS DIRECT</p><h3>Actions rapides</h3></div></div>
      <div class="quick-action-grid">
        <button type="button" class="quick-action-card" data-page="budget"><span class="quick-action-icon">€</span><span><b>Ajouter une dépense</b><small>Enregistrer un paiement</small></span><span class="quick-action-arrow">›</span></button>
        <button type="button" class="quick-action-card" data-page="entretien"><span class="quick-action-icon">✓</span><span><b>Créer une tâche</b><small>Planifier un entretien</small></span><span class="quick-action-arrow">›</span></button>
        <button type="button" class="quick-action-card" data-page="equipements"><span class="quick-action-icon">⌘</span><span><b>Ajouter un équipement</b><small>Compléter l’inventaire</small></span><span class="quick-action-arrow">›</span></button>
        <button type="button" class="quick-action-card" data-page="documents"><span class="quick-action-icon">▧</span><span><b>Ajouter un document</b><small>Référencer un justificatif</small></span><span class="quick-action-arrow">›</span></button>
      </div>
    </section>
    <section class="dashboard-columns">
      <article class="panel insight-panel"><div class="panel-heading"><div><p class="eyebrow">VOTRE LOGEMENT</p><h3>${esc(data.profile.name || 'Mon logement')}</h3></div><button class="text-link" data-page="logement">Modifier →</button></div><div class="home-facts"><span>${esc(data.profile.propertyType==='apartment'?'Appartement':data.profile.propertyType==='house'?'Maison':'Logement')}</span><span>${esc(area)}</span><span>${esc(data.profile.energyClass ? 'DPE '+data.profile.energyClass : 'DPE non renseigné')}</span></div><p class="muted">${esc(address || 'Ajoutez votre adresse dans la fiche logement.')}</p><div class="panel-footnote">${data.rooms.length} pièce(s) · ${data.equipment.length} équipement(s) · ${activeProjects} projet(s) actif(s)</div></article>
      <article class="panel insight-panel"><div class="panel-heading"><div><p class="eyebrow">À SURVEILLER</p><h3>Prochaines échéances</h3></div><button class="text-link" data-page="entretien">Voir tout →</button></div>
        ${nextTasks.length ? `<div class="insight-list">${nextTasks.map(x=>`<div class="insight-list-row"><span class="list-marker ${x.delta<0?'is-late':''}">✓</span><span><b>${esc(x.title)}</b><small>${x.delta<0?'En retard':x.delta===0?'Aujourd’hui':`Dans ${x.delta} jour(s)`} · ${dateLabel(x.nextDue)}</small></span></div>`).join('')}</div>` : '<p class="chart-empty">Aucune tâche à échéance dans les 30 prochains jours.</p>'}
        ${overdue ? `<p class="alert-note">${overdue} tâche(s) en retard à traiter.</p>` : ''}
      </article>
    </section>
    <section class="dashboard-columns">
      <article class="panel insight-panel"><div class="panel-heading"><div><p class="eyebrow">BUDGET DU LOGEMENT</p><h3>Dépenses sur 12 mois</h3></div><button class="text-link" data-page="statistiques">Statistiques →</button></div>
        ${barRows(monthlyExpenses(data.expenses), 'amount','label',euro,12)}
      </article>
      <article class="panel insight-panel"><div class="panel-heading"><div><p class="eyebrow">TRAVAUX & PROJETS</p><h3>Projets à suivre</h3></div><button class="text-link" data-page="travaux">Voir tout →</button></div>
        ${projects.length ? `<div class="insight-list">${projects.map(x=>`<div class="insight-list-row"><span class="list-marker">⚒</span><span><b>${esc(x.title)}</b><small>${esc(projectLabels[x.status]||'À suivre')} · ${euro(x.spent)} dépensés / ${euro(x.budget)} prévus</small></span></div>`).join('')}</div>` : '<p class="chart-empty">Aucun projet en cours ou à préparer.</p>'}
      </article>
    </section>
    <section class="dashboard-columns">
      <article class="panel insight-panel"><div class="panel-heading"><div><p class="eyebrow">GARANTIES</p><h3>Échéances des équipements</h3></div><button class="text-link" data-page="equipements">Inventaire →</button></div>
        ${warranties.length ? `<div class="insight-list">${warranties.map(x=>`<div class="insight-list-row"><span class="list-marker">⌘</span><span><b>${esc(x.name)}</b><small>Fin de garantie : ${dateLabel(x.warrantyEnd)}</small></span></div>`).join('')}</div>` : '<p class="chart-empty">Aucune garantie n’expire dans les 60 prochains jours.</p>'}
      </article>
      <article class="panel insight-panel"><div class="panel-heading"><div><p class="eyebrow">DOCUMENTS</p><h3>Échéances administratives</h3></div><button class="text-link" data-page="documents">Documents →</button></div>
        ${documents.length ? `<div class="insight-list">${documents.map(x=>`<div class="insight-list-row"><span class="list-marker">▧</span><span><b>${esc(x.title)}</b><small>Échéance : ${dateLabel(x.expiryDate)}</small></span></div>`).join('')}</div>` : '<p class="chart-empty">Aucun document n’expire dans les 60 prochains jours.</p>'}
      </article>
    </section>
    <article class="panel insight-panel"><div class="panel-heading"><div><p class="eyebrow">VIE DE LA MAISON</p><h3>Activités récentes</h3></div><button class="text-link" data-page="journal">Ouvrir le journal →</button></div>
      ${recent.length ? `<div class="insight-list recent-list">${recent.map(x=>`<div class="insight-list-row"><span class="list-marker">•</span><span><b>${esc(x.title)}</b><small>${dateLabel(x.date)}${Number(x.cost)>0?' · '+euro(x.cost):''}</small></span></div>`).join('')}</div>` : '<p class="chart-empty">Le journal de la maison est encore vide.</p>'}
    </article>`;
}
function periodStart(period) {
  const now = new Date();
  if (period === 'year') return new Date(now.getFullYear(),0,1);
  if (period === 'all') return null;
  return new Date(now.getFullYear(),now.getMonth()-11,1);
}
function inPeriod(value,start) {
  const d=parseDate(value);
  return d && (!start || d >= start);
}

function yearTotal(expenses, year) {
  return expenses.filter(x => String(x.date || '').slice(0,4) === String(year))
    .reduce((sum,x)=>sum+(Number(x.amount)||0),0);
}
function monthlyCategoryMarkup(expenses, period) {
  const now = new Date();
  const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  let firstMonth;
  if (period === 'year') firstMonth = new Date(now.getFullYear(), 0, 1);
  else if (period === 'all') {
    const dates = expenses.map(x => String(x.date || '').slice(0, 7)).filter(x => /^\\d{4}-\\d{2}$/.test(x)).sort();
    firstMonth = dates.length ? new Date(Number(dates[0].slice(0,4)), Number(dates[0].slice(5,7))-1, 1) : currentMonth;
  } else firstMonth = new Date(now.getFullYear(), now.getMonth()-11, 1);
  const months = [];
  for (let d = new Date(firstMonth); d <= currentMonth; d.setMonth(d.getMonth()+1)) months.push(new Date(d));
  const keys = [...new Set(expenses.map(x=>x.category||'other'))];
  const palette = ['#6477d8','#299b70','#d69a42','#8d65bd','#4d9db3','#d16f78','#8b929d','#b2a34b','#4f7c9e'];
  const totals = months.map(d=>expenses.filter(x=>String(x.date||'').slice(0,7)===monthKey(d)).reduce((sum,x)=>sum+(Number(x.amount)||0),0));
  const max = Math.max(1,...totals);
  const legend = keys.map((key,i)=>'<span class="category-legend-item"><i style="background:'+palette[i%palette.length]+'"></i>'+esc(categoryLabels[key]||'Autre')+'</span>').join('');
  const rows = months.map(d=>{
    const key=monthKey(d), entries=keys.map((category,i)=>({category,i,amount:expenses.filter(x=>String(x.date||'').slice(0,7)===key && (x.category||'other')===category).reduce((sum,x)=>sum+(Number(x.amount)||0),0)}));
    const total=entries.reduce((sum,x)=>sum+x.amount,0);
    return '<div class="category-month-row"><span>'+esc(monthLabel(d))+'</span><div class="category-month-track">'+entries.filter(x=>x.amount>0).map(x=>'<i title="'+esc(categoryLabels[x.category]||'Autre')+': '+euro(x.amount)+'" style="width:'+(x.amount/max*100)+'%;background:'+palette[x.i%palette.length]+'"></i>').join('')+'</div><b>'+euro(total)+'</b></div>';
  }).join('');
  return (legend?'<div class="category-legend">'+legend+'</div>':'')+'<div class="category-month-chart">'+rows+'</div>';
}

function projectBudgetMarkup(projects) {
  if (!projects.length) return '<p class="chart-empty">Aucun projet enregistré.</p>';
  return '<div class="project-budget-list">'+projects.map(project=>{
    const budget=Number(project.budget)||0, spent=Number(project.spent)||0;
    const ratio=budget>0?Math.min(100,spent/budget*100):0;
    return '<div class="project-budget-row"><div class="project-budget-heading"><b>'+esc(project.title||'Projet sans nom')+'</b><span>'+euro(spent)+' / '+euro(budget)+'</span></div><div class="project-budget-track"><i style="width:'+ratio+'%"></i></div><small>'+(budget>0?(spent>budget?'Dépassement de '+euro(spent-budget):euro(budget-spent)+' disponibles'):'Budget prévisionnel non renseigné')+'</small></div>';
  }).join('')+'</div>';
}

function statisticsMarkup(data,period) {
  const start=periodStart(period), expenses=data.expenses.filter(x=>inPeriod(x.date,start));
  const tasks=data.tasks, projects=data.projects, equipment=data.equipment;
  const total=expenses.reduce((s,x)=>s+(Number(x.amount)||0),0);
  const categories=Object.entries(expenses.reduce((acc,x)=>{const k=x.category||'other';acc[k]=(acc[k]||0)+(Number(x.amount)||0);return acc;},{}))
    .map(([key,amount])=>({label:categoryLabels[key]||'Autre',amount})).sort((a,b)=>b.amount-a.amount);
  const monthly=monthlyExpenses(data.expenses,12);
  const completed=tasks.filter(x=>x.status==='done').length;
  const overdue=tasks.filter(x=>x.status!=='done' && x.nextDue && x.nextDue<dateKey(today())).length;
  const taskTotal=tasks.length, taskRate=taskTotal?Math.round(completed/taskTotal*100):0;
  const projectBudget=projects.reduce((s,x)=>s+(Number(x.budget)||0),0);
  const projectSpent=projects.reduce((s,x)=>s+(Number(x.spent)||0),0);
  const equipmentValue=equipment.reduce((s,x)=>s+(Number(x.purchasePrice)||0),0);
  const topEquipment=equipment.slice().sort((a,b)=>(Number(b.purchasePrice)||0)-(Number(a.purchasePrice)||0)).slice(0,5);
  const costliestTasks=tasks.slice().sort((a,b)=>(Array.isArray(b.history)?b.history.length:0)-(Array.isArray(a.history)?a.history.length:0)).slice(0,5);
  const journal=data.journal.filter(x=>inPeriod(x.date,start));
  const journalCosts=journal.reduce((s,x)=>s+(Number(x.cost)||0),0);
  const docsExpired=data.documents.filter(x=>x.expiryDate && daysFromToday(x.expiryDate)<0).length;
  const docsSoon=expiryItems(data.documents,'expiryDate',60).length;
  const taskHistory=tasks.reduce((s,x)=>s+(Array.isArray(x.history)?x.history.filter(h=>inPeriod(h.date,start)).length:0),0);
  const monthlyMax=Math.max(1,...monthly.map(x=>x.amount));
  const currentYear = new Date().getFullYear();
  const elapsedMonths = new Date().getMonth()+1;
  const currentYearSpend = yearTotal(data.expenses,currentYear);
  const annualForecast = elapsedMonths >= 3 ? currentYearSpend / elapsedMonths * 12 : null;
  const upcomingCount = tasks.filter(x=>x.status!=='done' && x.nextDue && daysFromToday(x.nextDue)!==null && daysFromToday(x.nextDue)>=0 && daysFromToday(x.nextDue)<=30).length;
  const reportPeriod = period==='year'?'Année en cours':period==='all'?'Depuis le début':'12 derniers mois';
  const reportDate = new Intl.DateTimeFormat('fr-FR',{day:'2-digit',month:'long',year:'numeric'}).format(new Date());
  return `
    <header class="print-report-header"><div class="print-brand">HOME MANAGER</div><div class="print-report-kicker">RAPPORT DU LOGEMENT</div><h1>Bilan de votre foyer</h1><p>${reportPeriod} · Édité le ${reportDate}</p></header>
    <section class="stats-toolbar"><div><label for="stats-period">Période analysée</label><select id="stats-period"><option value="12m" ${period==='12m'?'selected':''}>12 derniers mois</option><option value="year" ${period==='year'?'selected':''}>Année en cours</option><option value="all" ${period==='all'?'selected':''}>Depuis le début</option></select></div><span>Mis à jour à l’ouverture de la page</span><button class="secondary-btn" type="button" data-action="print-insights">Exporter le bilan PDF</button></section>
    <section class="stats-year-compare">
      <article class="panel stats-panel"><div class="panel-heading"><div><p class="eyebrow">COMPARAISON ANNUELLE</p><h3>${new Date().getFullYear()-1} vs ${new Date().getFullYear()}</h3></div></div>
        <div class="year-compare-grid"><div><span>${new Date().getFullYear()-1}</span><strong>${euro(yearTotal(data.expenses,new Date().getFullYear()-1))}</strong></div><div><span>${new Date().getFullYear()}</span><strong>${euro(yearTotal(data.expenses,new Date().getFullYear()))}</strong></div><div><span>Écart</span><strong>${euro(yearTotal(data.expenses,new Date().getFullYear())-yearTotal(data.expenses,new Date().getFullYear()-1))}</strong></div></div>
      </article>
    </section>
    <section class="stats-kpi-grid">
      <article class="stats-kpi"><span>Dépenses enregistrées</span><strong>${euro(total)}</strong><small>${expenses.length} opération(s) sur la période</small></article>
      <article class="stats-kpi"><span>Tâches réalisées</span><strong>${taskRate} %</strong><small>${completed} terminée(s) sur ${taskTotal}</small></article>
      <article class="stats-kpi"><span>Retards d’entretien</span><strong>${overdue}</strong><small>À faire ou en cours</small></article>
      <article class="stats-kpi"><span>Valeur d’achat inventaire</span><strong>${euro(equipmentValue)}</strong><small>${equipment.length} équipement(s) renseigné(s)</small></article>
      <article class="stats-kpi"><span>Projection annuelle</span><strong>${annualForecast===null?'—':euro(annualForecast)}</strong><small>${annualForecast===null?'Disponible après 3 mois de données':`Estimation sur ${elapsedMonths} mois écoulés`}</small></article>
    </section>
    <details class="mobile-section-details" open><summary>Analyses des dépenses</summary><section class="stats-chart-grid">
      <article class="panel stats-panel"><div class="panel-heading"><div><p class="eyebrow">DÉTAIL MENSUEL</p><h3>Dépenses par mois et catégorie</h3></div></div>${monthlyCategoryMarkup(expenses,period)}</article>
      <article class="panel stats-panel"><div class="panel-heading"><div><p class="eyebrow">ÉVOLUTION</p><h3>Dépenses mensuelles</h3></div><span class="soft-tag">12 mois glissants</span></div><div class="monthly-chart">${monthly.map(x=>`<div class="monthly-column"><div class="monthly-value">${x.amount?euro(x.amount):'—'}</div><div class="monthly-bar-area"><span style="height:${Math.max(2,x.amount/monthlyMax*100)}%"></span></div><small>${esc(x.label)}</small></div>`).join('')}</div></article>
      <article class="panel stats-panel"><div class="panel-heading"><div><p class="eyebrow">RÉPARTITION</p><h3>Dépenses par catégorie</h3></div></div>${barRows(categories,'amount','label',euro,9)}</article>
    </section></details>
    <details class="mobile-section-details" open><summary>Entretien et projets</summary><section class="stats-chart-grid">
      <article class="panel stats-panel"><div class="panel-heading"><div><p class="eyebrow">ENTRETIEN</p><h3>État des tâches</h3></div><button class="text-link" data-page="entretien">Gérer →</button></div>
        <div class="stats-split"><div><strong>${completed}</strong><span>Terminées</span></div><div><strong>${tasks.filter(x=>x.status==='in_progress').length}</strong><span>En cours</span></div><div><strong>${tasks.filter(x=>x.status!=='done'&&x.status!=='in_progress').length}</strong><span>À faire</span></div></div><p class="stats-explain">${taskHistory} réalisation(s) historisée(s) sur la période · ${overdue} retard(s) actuellement · ${upcomingCount} échéance(s) dans les 30 jours.</p>
        ${costliestTasks.length?barRows(costliestTasks.map(x=>({label:x.title||'Tâche',amount:Array.isArray(x.history)?x.history.length:0})),'amount','label',v=>`${v} fois`,5):'<p class="chart-empty">Aucune tâche enregistrée.</p>'}
      </article>
      <article class="panel stats-panel"><div class="panel-heading"><div><p class="eyebrow">TRAVAUX</p><h3>Budget des projets</h3></div><button class="text-link" data-page="travaux">Voir les projets →</button></div>
        <div class="stats-budget"><div><span>Budget prévisionnel cumulé</span><strong>${euro(projectBudget)}</strong></div><div><span>Dépenses engagées</span><strong>${euro(projectSpent)}</strong></div><div><span>Écart restant</span><strong>${euro(projectBudget-projectSpent)}</strong></div></div>
        ${projectBudgetMarkup(projects)}
        <p class="stats-explain">Chaque barre compare le montant dépensé au budget prévisionnel du projet.</p>
      </article>
    </section></details>
    <details class="mobile-section-details" open><summary>Équipements et suivi administratif</summary><section class="stats-chart-grid">
      <article class="panel stats-panel"><div class="panel-heading"><div><p class="eyebrow">ÉQUIPEMENTS</p><h3>Équipements les plus coûteux</h3></div><button class="text-link" data-page="equipements">Inventaire →</button></div>
        ${topEquipment.length?barRows(topEquipment.map(x=>({label:x.name||'Équipement',amount:Number(x.purchasePrice)||0})),'amount','label',euro,5):'<p class="chart-empty">Aucun prix d’achat renseigné.</p>'}
        <p class="stats-explain">${expiryItems(equipment,'warrantyEnd',60).length} garantie(s) arrivent à échéance dans les 60 jours.</p>
      </article>
      <article class="panel stats-panel"><div class="panel-heading"><div><p class="eyebrow">DOCUMENTS & JOURNAL</p><h3>Suivi administratif</h3></div><button class="text-link" data-page="documents">Documents →</button></div>
        <div class="stats-split"><div><strong>${data.documents.length}</strong><span>Documents</span></div><div><strong>${docsSoon}</strong><span>Échéances proches</span></div><div><strong>${docsExpired}</strong><span>Expirés</span></div></div><div class="stats-budget"><div><span>Événements du journal</span><strong>${journal.length}</strong></div><div><span>Coûts du journal</span><strong>${euro(journalCosts)}</strong></div><div><span>Surface renseignée</span><strong>${data.profile.area?number(data.profile.area)+' m²':'—'}</strong></div></div>
      </article>
    </section></details>
    <p class="stats-disclaimer">Les statistiques reflètent uniquement les informations saisies dans Home Manager. Les montants des projets et du journal sont présentés séparément des dépenses pour éviter les doubles comptes.</p>`;
}
async function renderWithState(session, host, render) {
  host.innerHTML='<section class="panel loading-panel">Calcul des indicateurs de votre foyer…</section>';
  try {
    const data=await loadData(session);
    if (!document.querySelector('#page-body')) return;
    render(data);
  } catch(error) {
    host.innerHTML=`<section class="panel error-panel"><h3>Impossible de charger les indicateurs</h3><p>${esc(error.message)}</p><button class="secondary-btn" data-action="retry-insights">Réessayer</button></section>`;
  }
}
const dashboardSectionIds = ['metrics','quick','homeTasks','budgetProjects','deadlines','journal'];
function applyDashboardPreferences(host,session) {
  let prefs={};
  try { prefs=JSON.parse(localStorage.getItem('hm-dashboard-'+String(session.user?.uid||'guest'))||'{}')||{}; } catch {}
  const blocks={
    metrics:host.querySelector('.insight-grid'),
    quick:host.querySelector('.dashboard-quick-actions'),
    homeTasks:host.querySelectorAll('.dashboard-columns')[0],
    budgetProjects:host.querySelectorAll('.dashboard-columns')[1],
    deadlines:host.querySelectorAll('.dashboard-columns')[2],
    journal:host.querySelector(':scope > article.panel.insight-panel')
  };
  const visible=prefs.visible||{};
  dashboardSectionIds.forEach(id=>{const el=blocks[id];if(el){el.dataset.dashboardSection=id;el.hidden=visible[id]===false;}});
  const welcome=host.querySelector('.dashboard-welcome');
  const order=Array.isArray(prefs.order)?prefs.order.filter(id=>dashboardSectionIds.includes(id)):[];
  [...order,...dashboardSectionIds.filter(id=>!order.includes(id))].forEach(id=>{
    const el=blocks[id];if(el&&welcome?.parentNode===el.parentNode)welcome.parentNode.appendChild(el);
  });
}
export async function renderDashboard(session) {
  const host=document.querySelector('#page-body');
  if(!host)return;
  await renderWithState(session,host,data=>{
    host.innerHTML=dashboardMarkup(data);
    applyDashboardPreferences(host,session);
  });
}
export async function renderStatistics(session, period='12m') {
  const host=document.querySelector('#page-body');
  if(!host)return;
  await renderWithState(session,host,data=>{
    host.innerHTML=statisticsMarkup(data,period);
    if(window.matchMedia('(max-width: 700px)').matches)host.querySelectorAll('.mobile-section-details').forEach(section=>section.open=false);
    host.querySelector('#stats-period')?.addEventListener('change',event=>renderStatistics(session,event.target.value));
  });
}
