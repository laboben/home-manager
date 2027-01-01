import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, setDoc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase.js';
import { renderBudget, handleBudgetAction } from './budget.js';
import { renderMeters, handleMeterAction } from './meters.js';
import { renderProjects, handleProjectAction } from './projects.js';
import { renderDocuments, handleDocumentAction } from './documents.js';
import { renderJournal, handleJournalAction } from './journal.js';
import { renderHousehold, handleHouseholdAction } from './household.js';
import { renderDashboard, renderStatistics, renderHouseholdHistory, updateHouseholdHistoryFilter, updateHouseholdHistorySearch, exportHouseholdHistoryCsv } from './insights.js';
import { renderSettings, handleSettingsAction, handleSettingsFileChange, loadNotificationPreferences, saveNotificationPreferences, loadDashboardPreferences, saveDashboardPreferences, moveDashboardPreference } from './settings.js';

const modules = [
  { id: 'dashboard', label: 'Vue d’ensemble', icon: '⌂', group: 'home' },
  { id: 'logement', label: 'Mon logement', icon: '▦', group: 'home' },
  { id: 'pieces', label: 'Pièces', icon: '▤', group: 'home' },
  { id: 'equipements', label: 'Équipements', icon: '⌘', group: 'home' },
  { id: 'entretien', label: 'Entretien & tâches', icon: '✓', group: 'suivi' },
  { id: 'budget', label: 'Budget & dépenses', icon: '€', group: 'suivi' },
  { id: 'compteurs', label: 'Relevés de compteurs', icon: '⌁', group: 'suivi' }, 
  { id: 'travaux', label: 'Travaux & projets', icon: '⚒', group: 'suivi' },
  { id: 'documents', label: 'Documents', icon: '▧', group: 'suivi' },
  { id: 'journal', label: 'Journal de la maison', icon: '☷', group: 'suivi' },
  { id: 'foyer', label: 'Membres du foyer', icon: '♙', group: 'organisation' },
  { id: 'statistiques', label: 'Statistiques', icon: '▥', group: 'organisation' },
  { id: 'historique', label: 'Historique du foyer', icon: '◷', group: 'organisation' },
  { id: 'parametres', label: 'Paramètres', icon: '⚙', group: 'organisation' }
];

const titles = {
  dashboard: ['Vue d’ensemble', 'Retrouvez les informations essentielles de votre maison.'],
  logement: ['Mon logement', 'Les informations générales de votre habitation.'],
  pieces: ['Pièces', 'Organisez les espaces de votre logement.'],
  equipements: ['Équipements', 'Inventaire, garanties et suivi de vos équipements.'],
  entretien: ['Entretien & tâches', 'Planifiez et suivez les tâches de la maison.'],
  budget: ['Budget & dépenses', 'Centralisez les dépenses liées au logement.'],
  compteurs: ['Relevés de compteurs', 'Suivez les index et les consommations d’électricité, de gaz et d’eau.'], 
  travaux: ['Travaux & projets', 'Préparez et suivez vos projets.'],
  documents: ['Documents', 'Retrouvez vos documents importants au même endroit.'],
  journal: ['Journal de la maison', 'Gardez une trace de la vie de votre logement.'],
  foyer: ['Membres du foyer', 'Gérez les personnes et leurs accès.'],
  statistiques: ['Statistiques', 'Suivez les indicateurs de votre logement.'],
  historique: ['Historique du foyer', 'Consultez les événements enregistrés dans votre maison.'],
  parametres: ['Paramètres', 'Personnalisez votre application.']
};

let active = 'dashboard';
let sidebarOpen = false;
let currentSession = {};
let roomsCache = [];
let editingRoomId = null;
let equipmentCache = [];
let equipmentRooms = [];
let editingEquipmentId = null;
let taskCache = [];
let editingTaskId = null;
let globalSearchData = null;
let globalSearchPromise = null;
let pendingSearchTarget = null;
let globalSearchClickBound = false;
let notificationRequestId = 0;
let notificationsOpen = false;

function normalizeSearch(value) {
  return String(value || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLocaleLowerCase('fr');
}
async function loadGlobalSearchData() {
  if (globalSearchData) return globalSearchData;
  if (globalSearchPromise) return globalSearchPromise;
  const householdId = currentSession.householdId;
  if (!householdId) throw new Error('Aucun foyer actif.');
  globalSearchPromise = Promise.all([
    ['expenses','budget','Dépense'],['equipment','equipements','Équipement'],
    ['tasks','entretien','Tâche'],['documents','documents','Document'],
    ['projects','travaux','Projet']
  ].map(async ([collectionName,page,label]) => {
    const snap = await getDocs(collection(db,'households',householdId,collectionName));
    return snap.docs.map(item => ({id:item.id,page,label,data:item.data()}));
  })).then(groups => { globalSearchData=groups.flat(); return globalSearchData; })
    .catch(error => { globalSearchPromise=null; throw error; });
  return globalSearchPromise;
}
function localDateString(date = new Date()) {
  return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
}
function dateDistance(value) {
  if(!value)return null;
  const parsed=new Date(String(value)+'T12:00:00');
  if(Number.isNaN(parsed.getTime()))return null;
  const today=new Date();today.setHours(12,0,0,0);
  return Math.round((parsed-today)/86400000);
}
function notificationDate(value) {
  if(!value)return '';
  const date=new Date(String(value)+'T12:00:00');
  return Number.isNaN(date.getTime())?String(value):new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',year:'numeric'}).format(date);
}
async function renderNotifications() {
  const requestId=++notificationRequestId;
  const householdId=currentSession.householdId;
  const panel=document.querySelector('#notification-panel');
  const badge=document.querySelector('#notification-count');
  if(!panel||!householdId)return;
  panel.innerHTML='<p class="notification-loading">Analyse des échéances…</p>';
  try {
    const base=['households',householdId];
    const [taskSnap,equipmentSnap,documentSnap,expenseSnap,budgetSnap,preferencesSnap]=await Promise.all([
      getDocs(collection(db,...base,'tasks')),
      getDocs(collection(db,...base,'equipment')),
      getDocs(collection(db,...base,'documents')),
      getDocs(collection(db,...base,'expenses')),
      getDoc(doc(db,...base,'settings','monthlyBudgets')),
      getDoc(doc(db,...base,'settings','notificationPreferences'))
    ]);
    if(requestId!==notificationRequestId||!document.querySelector('#notification-panel'))return;
    const preferences=preferencesSnap.exists()?preferencesSnap.data():{};
    const enabled=preferences.enabled!==false;
    const leadDays=[7,15,30].includes(Number(preferences.leadDays))?Number(preferences.leadDays):30;
    const alerts=[];
    if(enabled&&preferences.tasks!==false)taskSnap.docs.forEach(snapshot=>{
      const item=snapshot.data(),days=dateDistance(item.nextDue);
      if(item.status==='done'||days===null||days>leadDays)return;
      alerts.push({kind:'task',page:'entretien',id:snapshot.id,level:days<0?'danger':days===0?'warning':'info',icon:'✓',title:item.title||'Tâche d’entretien',message:days<0?'En retard depuis le '+notificationDate(item.nextDue):days===0?'À réaliser aujourd’hui':'Échéance le '+notificationDate(item.nextDue),days});
    });
    if(enabled&&preferences.warranties!==false)equipmentSnap.docs.forEach(snapshot=>{
      const item=snapshot.data(),days=dateDistance(item.warrantyEnd);
      if(days===null||days>leadDays)return;
      alerts.push({kind:'warranty',page:'equipements',id:snapshot.id,level:days<0?'danger':'warning',icon:'⌘',title:item.name||'Équipement',message:days<0?'Garantie expirée le '+notificationDate(item.warrantyEnd):days===0?'Garantie expirant aujourd’hui':'Fin de garantie le '+notificationDate(item.warrantyEnd),days});
    });
    if(enabled&&preferences.documents!==false)documentSnap.docs.forEach(snapshot=>{
      const item=snapshot.data(),days=dateDistance(item.expiryDate);
      if(days===null||days>leadDays)return;
      alerts.push({kind:'document',page:'documents',id:snapshot.id,level:days<0?'danger':'warning',icon:'▧',title:item.title||'Document',message:days<0?'Document expiré le '+notificationDate(item.expiryDate):days===0?'Expire aujourd’hui':'Échéance le '+notificationDate(item.expiryDate),days});
    });
    const categoryLabels={housing:'Logement / crédit',energy:'Énergie / eau',insurance:'Assurances',taxes:'Impôts / taxes',maintenance:'Entretien / réparations',equipment:'Équipements / mobilier',works:'Travaux',subscriptions:'Abonnements',other:'Autres'};
    const limits=budgetSnap.exists()&&budgetSnap.data().limits&&typeof budgetSnap.data().limits==='object'?budgetSnap.data().limits:{};
    const month=localDateString().slice(0,7);
    const expenses=expenseSnap.docs.map(snapshot=>snapshot.data()).filter(item=>(item.date||'').slice(0,7)===month);
    if(enabled&&preferences.budgets!==false)Object.entries(limits).forEach(([category,limit])=>{
      const cap=Number(limit)||0;
      if(cap<=0)return;
      const spent=expenses.filter(item=>(item.category||'other')===category).reduce((sum,item)=>sum+(Number(item.amount)||0),0);
      const ratio=spent/cap;
      if(ratio<.8)return;
      alerts.push({kind:'budget',page:'budget',level:ratio>=1?'danger':'warning',icon:'€',title:categoryLabels[category]||'Budget mensuel',message:Math.round(ratio)+' % du plafond atteint · '+new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(spent)+' / '+new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(cap),days:999});
    });
    const severity={danger:0,warning:1,info:2};
    alerts.sort((a,b)=>severity[a.level]-severity[b.level]||a.days-b.days);
    const count=alerts.length;
    if(badge){badge.textContent=count>99?'99+':String(count);badge.hidden=!enabled||count===0;}
    const button=document.querySelector('#notification-button');
    if(button)button.setAttribute('aria-label',count+' notification(s)');
    panel.innerHTML=!enabled?'<div class="notification-empty"><span>◌</span><strong>Notifications désactivées</strong><p>Un administrateur peut les réactiver dans Paramètres.</p></div>':count?'<div class="notification-panel-heading"><strong>Centre de notifications</strong><span>'+count+' alerte(s) active(s)</span></div>'+alerts.slice(0,20).map(item=>'<button type="button" class="notification-item '+item.level+'" data-notification-result data-page="'+item.page+'" '+(item.id?'data-notification-id="'+escapeHtml(item.id)+'"':'')+'><span class="notification-item-icon">'+item.icon+'</span><span class="notification-item-copy"><b>'+escapeHtml(item.title)+'</b><small>'+escapeHtml(item.message)+'</small></span><span class="notification-item-arrow">›</span></button>').join('')+(count>20?'<p class="notification-footer">20 premières alertes affichées.</p>':''):'<div class="notification-empty"><span>✓</span><strong>Tout est à jour</strong><p>Aucune échéance urgente ni aucun budget proche de sa limite.</p></div>';
  } catch(error) {
    if(requestId!==notificationRequestId)return;
    panel.innerHTML='<p class="notification-error">Notifications indisponibles : '+escapeHtml(error.message)+'</p>';
    if(badge)badge.hidden=true;
  }
}
window.addEventListener('home-manager-notifications-refresh', () => renderNotifications());

function renderGlobalSearchResults(query) {
  const panel=document.querySelector('#global-search-results');
  if(!panel)return;
  const q=normalizeSearch(query).trim();
  if(!q){panel.hidden=true;panel.innerHTML='';return;}
  if(!globalSearchData){panel.hidden=false;panel.innerHTML='<p class="global-search-status">Recherche en cours…</p>';return;}
  const terms=q.split(/\\s+/).filter(Boolean);
  const results=globalSearchData.map(item=>{
    const d=item.data;
    const title=d.title||d.name||'Sans titre';
    const searchable=normalizeSearch(Object.entries(d).filter(([key,value])=>key!=='id'&&typeof value!=='object').map(([,value])=>value).join(' '));
    return {...item,title,searchable};
  }).filter(item=>terms.every(term=>item.searchable.includes(term)))
    .sort((a,b)=>String(b.data.updatedAt?.seconds||b.data.createdAt?.seconds||0).localeCompare(String(a.data.updatedAt?.seconds||a.data.createdAt?.seconds||0)))
    .slice(0,15);
  panel.innerHTML=results.length?'<p class="global-search-caption">'+results.length+' résultat(s)'+(results.length===15?' · 15 maximum':'')+'</p>'+results.map(item=>'<button type="button" class="global-search-result" data-search-result data-search-page="'+item.page+'" data-search-id="'+escapeHtml(item.id)+'"><span class="global-search-result-icon">'+({Dépense:'€',Équipement:'⌘',Tâche:'✓',Document:'▧',Projet:'⚒'}[item.label])+'</span><span><b>'+escapeHtml(item.title)+'</b><small>'+item.label+' · '+escapeHtml(item.data.category||item.data.date||item.data.status||'Ouvrir la fiche')+'</small></span><span class="global-search-arrow">›</span></button>').join(''):'<p class="global-search-status">Aucun résultat. Essayez un autre mot-clé.</p>';
  panel.hidden=false;
}
function setupGlobalSearch() {
  const input=document.querySelector('#global-search');
  const panel=document.querySelector('#global-search-results');
  if(!input||!panel)return;
  input.addEventListener('focus',async()=>{
    if(!input.value.trim())return;
    renderGlobalSearchResults(input.value);
  });
  input.addEventListener('input',async()=>{
    const query=input.value;
    if(!query.trim()){renderGlobalSearchResults('');return;}
    panel.hidden=false;panel.innerHTML='<p class="global-search-status">Recherche en cours…</p>';
    try{await loadGlobalSearchData();renderGlobalSearchResults(query);}
    catch(error){panel.innerHTML='<p class="global-search-status">Recherche indisponible : '+escapeHtml(error.message)+'</p>';panel.hidden=false;}
  });
  if(!globalSearchClickBound){
    document.addEventListener('click',event=>{
      if(!event.target.closest('.global-search-wrap')&&!event.target.closest('#global-search-results')){
        const results=document.querySelector('#global-search-results');
        if(results)results.hidden=true;
      }
    });
    globalSearchClickBound=true;
  }
}
function revealSearchTarget(root) {
  if(!pendingSearchTarget)return;
  const target=root.querySelector('[data-search-id="'+CSS.escape(pendingSearchTarget.id)+'"]');
  if(!target)return;
  target.scrollIntoView({behavior:'smooth',block:'center'});
  target.classList.add('search-result-highlight');
  pendingSearchTarget=null;
}


function getTheme() {
  return localStorage.getItem('hm-theme') || 'system';
}
function applyTheme(theme) {
  const resolved = theme === 'system'
    ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : theme;
  document.documentElement.dataset.theme = resolved;
  localStorage.setItem('hm-theme', theme);
}
function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function navGroup(group, label) {
  return `<div class="nav-group"><p class="nav-caption">${label}</p>${modules.filter(m => m.group === group).map(m =>
    `<button class="nav-link ${active === m.id ? 'active' : ''}" data-page="${m.id}" type="button"><span class="nav-icon">${m.icon}</span><span>${m.label}</span></button>`
  ).join('')}</div>`;
}
function field(label, name, value = '', type = 'text', extra = '') {
  return `<label class="form-field"><span>${label}</span><input name="${name}" type="${type}" value="${escapeHtml(value ?? '')}" ${extra}></label>`;
}
function selectField(label, name, value, options) {
  return `<label class="form-field"><span>${label}</span><select name="${name}">${options.map(([v, t]) => `<option value="${v}" ${value === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
}
function logementForm(data = {}) {
  const d = data;
  return `
    <form id="home-form" class="home-form">
      <section class="panel form-panel">
        <div class="form-section-heading"><div><p class="eyebrow">IDENTITÉ DU BIEN</p><h3>Informations générales</h3></div><span class="soft-tag">Fiche logement</span></div>
        <div class="form-grid">
          ${field('Nom du logement', 'name', d.name || '', 'text', 'maxlength="80" placeholder="Ex. Maison familiale"')}
          ${selectField('Type de logement', 'propertyType', d.propertyType || 'house', [['house','Maison'],['apartment','Appartement'],['other','Autre']])}
          ${selectField('Statut d’occupation', 'occupancy', d.occupancy || 'owner', [['owner','Propriétaire'],['tenant','Locataire'],['hosted','Hébergé'],['other','Autre']])}
          ${field('Adresse', 'address', d.address || '', 'text', 'autocomplete="street-address"')}
          ${field('Complément d’adresse', 'addressExtra', d.addressExtra || '')}
          ${field('Code postal', 'postalCode', d.postalCode || '', 'text', 'inputmode="numeric" autocomplete="postal-code" maxlength="10"')}
          ${field('Ville', 'city', d.city || '', 'text', 'autocomplete="address-level2"')}
          ${field('Pays', 'country', d.country || 'France', 'text', 'autocomplete="country-name"')}
        </div>
      </section>
      <section class="panel form-panel">
        <div class="form-section-heading"><div><p class="eyebrow">DIMENSIONS</p><h3>Caractéristiques du logement</h3></div></div>
        <div class="form-grid">
          ${field('Surface habitable (m²)', 'area', d.area ?? '', 'number', 'min="0" step="0.1" inputmode="decimal"')}
          ${field('Nombre de pièces principales', 'roomCount', d.roomCount ?? '', 'number', 'min="0" step="1"')}
          ${field('Année de construction', 'constructionYear', d.constructionYear ?? '', 'number', 'min="1800" max="2100" step="1"')}
          ${field('Nombre de niveaux', 'floorCount', d.floorCount ?? '', 'number', 'min="0" step="1"')}
          ${field('Date d’entrée dans le logement', 'moveInDate', d.moveInDate || '', 'date')}
        </div>
      </section>
      <section class="panel form-panel">
        <div class="form-section-heading"><div><p class="eyebrow">INFORMATIONS TECHNIQUES</p><h3>Énergie et chauffage</h3></div></div>
        <div class="form-grid">
          ${selectField('Chauffage principal', 'heating', d.heating || '', [['','Non renseigné'],['gas','Gaz'],['electric','Électricité'],['wood','Bois / granulés'],['heat-pump','Pompe à chaleur'],['oil','Fioul'],['network','Réseau de chaleur'],['other','Autre']])}
          ${selectField('Production d’eau chaude', 'hotWater', d.hotWater || '', [['','Non renseigné'],['electric','Électrique'],['gas','Gaz'],['heat-pump','Pompe à chaleur'],['solar','Solaire'],['other','Autre']])}
          ${selectField('Classe énergétique (DPE)', 'energyClass', d.energyClass || '', [['','Non renseignée'],['A','A'],['B','B'],['C','C'],['D','D'],['E','E'],['F','F'],['G','G']])}
        </div>
      </section>
      <section class="panel form-panel">
        <div class="form-section-heading"><div><p class="eyebrow">PATRIMOINE</p><h3>Acquisition et informations complémentaires</h3></div></div>
        <div class="form-grid">
          ${field('Date d’acquisition', 'purchaseDate', d.purchaseDate || '', 'date')}
          ${field('Prix d’achat (€)', 'purchasePrice', d.purchasePrice ?? '', 'number', 'min="0" step="0.01" inputmode="decimal"')}
          ${field('Référence cadastrale (facultatif)', 'cadastralReference', d.cadastralReference || '')}
        </div>
        <label class="form-field full-field"><span>Observations</span><textarea name="notes" rows="4" maxlength="2000" placeholder="Informations utiles sur le logement…">${escapeHtml(d.notes || '')}</textarea></label>
      </section>
      <div class="form-actions"><p id="home-save-message" class="save-message" aria-live="polite">Les modifications ne sont enregistrées qu’après validation.</p><button class="primary-btn save-home-btn" type="submit">Enregistrer le logement</button></div>
    </form>`;
}
async function renderLogement() {
  const host = document.querySelector('#page-body');
  host.innerHTML = '<section class="panel loading-panel">Chargement de la fiche logement…</section>';
  try {
    const householdId = currentSession.householdId;
    if (!householdId) throw new Error('Votre session ne contient pas de foyer actif. Déconnectez-vous puis reconnectez-vous.');
    const ref = doc(db, 'households', householdId, 'profile', 'main');
    const snapshot = await getDoc(ref);
    if (!document.querySelector('#page-body')) return;
    host.innerHTML = logementForm(snapshot.exists() ? snapshot.data() : {});
    const homeForm = host.querySelector('#home-form');
    if (!homeForm) throw new Error('Le formulaire logement n’a pas pu être initialisé.');
    homeForm.addEventListener('submit', saveLogement);
    const message = document.querySelector('#home-save-message');
    if (!snapshot.exists()) message.textContent = 'Complétez les informations puis enregistrez votre fiche.';
    else message.textContent = 'Fiche enregistrée. Vous pouvez la modifier à tout moment.';
  } catch (error) {
    host.innerHTML = `<section class="panel error-panel"><h3>Impossible de charger la fiche logement</h3><p>${escapeHtml(error.message)}</p><p class="muted">Vérifiez votre connexion puis réessayez.</p><button class="secondary-btn" data-action="retry-home">Réessayer</button></section>`;
  }
}

function roomForm(room = {}) {
  const options = [
    ['living','Salon / séjour'], ['kitchen','Cuisine'], ['bedroom','Chambre'],
    ['bathroom','Salle de bains'], ['toilet','WC'], ['office','Bureau'],
    ['laundry','Buanderie'], ['garage','Garage'], ['storage','Rangement'], ['other','Autre']
  ];
  return `
    <form id="room-form" class="room-form">
      <section class="panel form-panel">
        <div class="form-section-heading"><div><p class="eyebrow">${editingRoomId ? 'MODIFICATION' : 'NOUVEL ESPACE'}</p><h3>${editingRoomId ? 'Modifier la pièce' : 'Ajouter une pièce'}</h3></div>${editingRoomId ? '<span class="soft-tag">Édition</span>' : ''}</div>
        <div class="form-grid">
          ${field('Nom de la pièce', 'name', room.name || '', 'text', 'required maxlength="60" placeholder="Ex. Chambre parentale"')}
          ${selectField('Type de pièce', 'type', room.type || 'bedroom', options)}
          ${field('Surface (m²)', 'area', room.area ?? '', 'number', 'min="0" step="0.1" inputmode="decimal"')}
          ${field('Étage / niveau', 'floor', room.floor || '', 'text', 'maxlength="40" placeholder="Ex. Rez-de-chaussée, 1er étage"')}
        </div>
        <label class="form-field full-field"><span>Notes</span><textarea name="notes" rows="3" maxlength="1000" placeholder="Informations complémentaires…">${escapeHtml(room.notes || '')}</textarea></label>
        <div class="room-form-actions"><p id="room-save-message" class="save-message" aria-live="polite">${editingRoomId ? 'Modifiez les informations puis enregistrez.' : 'Ajoutez les pièces de votre logement une par une.'}</p><div><button class="secondary-btn" type="button" data-action="cancel-room-edit">${editingRoomId ? 'Annuler' : 'Effacer'}</button> <button class="primary-btn" type="submit">${editingRoomId ? 'Enregistrer les modifications' : 'Ajouter la pièce'}</button></div></div>
      </section>
    </form>`;
}
function roomTypeLabel(type) {
  return ({living:'Salon / séjour', kitchen:'Cuisine', bedroom:'Chambre', bathroom:'Salle de bains', toilet:'WC', office:'Bureau', laundry:'Buanderie', garage:'Garage', storage:'Rangement', other:'Autre'})[type] || 'Autre';
}
async function renderPieces() {
  const host = document.querySelector('#page-body');
  if (!host) return;
  host.innerHTML = '<section class="panel loading-panel">Chargement des pièces…</section>';
  editingRoomId = null;
  try {
    const householdId = currentSession.householdId;
    if (!householdId) throw new Error('Aucun foyer actif dans votre session. Reconnectez-vous.');
    const snapshot = await getDocs(collection(db, 'households', householdId, 'rooms'));
    if (!document.querySelector('#page-body')) return;
    roomsCache = snapshot.docs.map(item => ({id:item.id, ...item.data()})).sort((a,b) => String(a.name || '').localeCompare(String(b.name || ''), 'fr'));
    host.innerHTML = `
      <section class="rooms-summary"><div><strong>${roomsCache.length}</strong><span>${roomsCache.length > 1 ? 'pièces enregistrées' : 'pièce enregistrée'}</span></div><p class="muted">Les pièces sont partagées avec les membres de votre foyer.</p></section>
      ${roomForm()}
      <section class="rooms-list-section"><div class="panel-heading"><div><p class="eyebrow">VOTRE LOGEMENT</p><h3>Liste des pièces</h3></div><span class="soft-tag">${roomsCache.length} ${roomsCache.length > 1 ? 'espaces' : 'espace'}</span></div>
      ${roomsCache.length ? `<div class="rooms-grid">${roomsCache.map(room => `
        <article class="room-card">
          <div class="room-card-icon">▦</div><div class="room-card-main"><h4>${escapeHtml(room.name || 'Pièce sans nom')}</h4><p>${escapeHtml(roomTypeLabel(room.type))}</p><div class="room-meta">${room.area !== null && room.area !== undefined && room.area !== '' ? `<span>${escapeHtml(room.area)} m²</span>` : ''}${room.floor ? `<span>${escapeHtml(room.floor)}</span>` : ''}</div>${room.notes ? `<details class="mobile-card-details"><summary>Voir les notes</summary><p class="room-notes">${escapeHtml(room.notes)}</p></details>` : ''}</div>
          <div class="room-card-actions"><button class="secondary-btn" type="button" data-action="edit-room" data-room-id="${escapeHtml(room.id)}">Modifier</button><button class="danger-btn" type="button" data-action="delete-room" data-room-id="${escapeHtml(room.id)}">Supprimer</button></div>
        </article>`).join('')}</div>` : '<div class="empty-rooms"><div class="empty-illustration">▦</div><h4>Aucune pièce pour le moment</h4><p>Commencez par ajouter les espaces de votre logement à l’aide du formulaire ci-dessus.</p></div>'}
      </section>`;
    const form = host.querySelector('#room-form');
    form.addEventListener('submit', saveRoom);
  } catch (error) {
    host.innerHTML = `<section class="panel error-panel"><h3>Impossible de charger les pièces</h3><p>${escapeHtml(error.message)}</p><button class="secondary-btn" data-action="retry-rooms">Réessayer</button></section>`;
  }
}
async function saveRoom(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const message = form.querySelector('#room-save-message');
  const raw = Object.fromEntries(new FormData(form).entries());
  raw.name = raw.name.trim();
  raw.floor = raw.floor.trim();
  raw.notes = raw.notes.trim();
  raw.area = raw.area === '' ? null : Number(raw.area);
  if (!raw.name) {
    message.textContent = 'Le nom de la pièce est obligatoire.';
    message.className = 'save-message error';
    form.elements.name.focus();
    return;
  }
  if (raw.area !== null && (!Number.isFinite(raw.area) || raw.area < 0)) {
    message.textContent = 'La surface doit être un nombre positif ou nul.';
    message.className = 'save-message error';
    return;
  }
  button.disabled = true;
  button.textContent = 'Enregistrement…';
  message.textContent = 'Enregistrement dans votre foyer…';
  message.className = 'save-message';
  try {
    const roomsRef = collection(db, 'households', currentSession.householdId, 'rooms');
    const payload = {...raw, updatedAt:serverTimestamp(), updatedBy:currentSession.user?.uid || null};
    if (editingRoomId) {
      await updateDoc(doc(roomsRef, editingRoomId), payload);
    } else {
      await addDoc(roomsRef, {...payload, createdAt:serverTimestamp(), createdBy:currentSession.user?.uid || null});
    }
    editingRoomId = null;
    await renderPieces();
  } catch (error) {
    message.textContent = `Enregistrement impossible : ${error.message}`;
    message.className = 'save-message error';
    button.disabled = false;
    button.textContent = editingRoomId ? 'Enregistrer les modifications' : 'Ajouter la pièce';
  }
}
function editRoom(roomId) {
  const room = roomsCache.find(item => item.id === roomId);
  if (!room) return;
  editingRoomId = roomId;
  const host = document.querySelector('#page-body');
  const formHost = host?.querySelector('#room-form');
  if (!formHost) return;
  formHost.outerHTML = roomForm(room);
  host.querySelector('#room-form').addEventListener('submit', saveRoom);
  host.querySelector('#room-form').scrollIntoView({behavior:'smooth', block:'start'});
}
async function deleteRoom(roomId) {
  const room = roomsCache.find(item => item.id === roomId);
  if (!room || !confirm(`Supprimer la pièce « ${room.name} » ? Cette action est définitive.`)) return;
  try {
    await deleteDoc(doc(db, 'households', currentSession.householdId, 'rooms', roomId));
    await renderPieces();
  } catch (error) {
    alert(`Suppression impossible : ${error.message}`);
  }
}


function equipmentForm(item = {}) {
  const categories = [
    ['appliance','Électroménager'], ['heating','Chauffage / climatisation'],
    ['plumbing','Plomberie'], ['electrical','Électricité'], ['security','Sécurité'],
    ['network','Réseau / informatique'], ['garden','Jardin / extérieur'], ['other','Autre']
  ];
  const roomOptions = [['','Aucune pièce associée'], ...equipmentRooms.map(room => [room.id, room.name])];
  return `
    <form id="equipment-form" class="equipment-form">
      <section class="panel form-panel">
        <div class="form-section-heading"><div><p class="eyebrow">${editingEquipmentId ? 'MODIFICATION' : 'NOUVEL ÉQUIPEMENT'}</p><h3>${editingEquipmentId ? 'Modifier l’équipement' : 'Ajouter un équipement'}</h3></div>${editingEquipmentId ? '<span class="soft-tag">Édition</span>' : ''}</div>
        <div class="form-grid">
          ${field('Nom de l’équipement', 'name', item.name || '', 'text', 'required maxlength="100" placeholder="Ex. Réfrigérateur"')}
          ${selectField('Catégorie', 'category', item.category || 'appliance', categories)}
          ${selectField('Pièce associée', 'roomId', item.roomId || '', roomOptions)}
          ${field('Marque', 'brand', item.brand || '', 'text', 'maxlength="80"')}
          ${field('Modèle', 'model', item.model || '', 'text', 'maxlength="100"')}
          ${field('Numéro de série', 'serialNumber', item.serialNumber || '', 'text', 'maxlength="100"')}
          ${field('Date d’achat', 'purchaseDate', item.purchaseDate || '', 'date')}
          ${field('Fin de garantie', 'warrantyEnd', item.warrantyEnd || '', 'date')}
          ${field('Prix d’achat (€)', 'purchasePrice', item.purchasePrice ?? '', 'number', 'min="0" step="0.01" inputmode="decimal"')}
        </div>
        <label class="form-field full-field"><span>Notes</span><textarea name="notes" rows="3" maxlength="1500" placeholder="Référence, entretien, particularités…">${escapeHtml(item.notes || '')}</textarea></label>
        <div class="equipment-form-actions"><p id="equipment-save-message" class="save-message" aria-live="polite">${editingEquipmentId ? 'Modifiez les informations puis enregistrez.' : 'Conservez ici les informations utiles sur vos appareils et installations.'}</p><div><button class="secondary-btn" type="button" data-action="cancel-equipment-edit">${editingEquipmentId ? 'Annuler' : 'Effacer'}</button> <button class="primary-btn" type="submit">${editingEquipmentId ? 'Enregistrer les modifications' : 'Ajouter l’équipement'}</button></div></div>
      </section>
    </form>`;
}
function equipmentCategoryLabel(category) {
  return ({appliance:'Électroménager',heating:'Chauffage / climatisation',plumbing:'Plomberie',electrical:'Électricité',security:'Sécurité',network:'Réseau / informatique',garden:'Jardin / extérieur',other:'Autre'})[category] || 'Autre';
}
async function renderEquipements() {
  const host = document.querySelector('#page-body');
  if (!host) return;
  host.innerHTML = '<section class="panel loading-panel">Chargement des équipements…</section>';
  editingEquipmentId = null;
  try {
    const householdId = currentSession.householdId;
    if (!householdId) throw new Error('Aucun foyer actif dans votre session. Reconnectez-vous.');
    const [equipmentSnapshot, roomSnapshot, taskSnapshot, documentSnapshot] = await Promise.all([
      getDocs(collection(db, 'households', householdId, 'equipment')),
      getDocs(collection(db, 'households', householdId, 'rooms')),
      getDocs(collection(db, 'households', householdId, 'tasks')),
      getDocs(collection(db, 'households', householdId, 'documents'))
    ]);
    if (!document.querySelector('#page-body')) return;
    equipmentRooms = roomSnapshot.docs.map(item => ({id:item.id, ...item.data()})).sort((x,y) => String(x.name || '').localeCompare(String(y.name || ''), 'fr'));
    equipmentCache = equipmentSnapshot.docs.map(item => ({id:item.id, ...item.data()})).sort((x,y) => String(x.name || '').localeCompare(String(y.name || ''), 'fr'));
    taskCache = taskSnapshot.docs.map(item => ({id:item.id, ...item.data()}));
    const linkedDocuments = documentSnapshot.docs.map(item => ({id:item.id, ...item.data()}));
    const roomName = id => equipmentRooms.find(room => room.id === id)?.name || '';
    host.innerHTML = `
      <section class="equipment-summary"><div><strong>${equipmentCache.length}</strong><span>${equipmentCache.length > 1 ? 'équipements enregistrés' : 'équipement enregistré'}</span></div><p class="muted">L’inventaire est partagé avec les membres de votre foyer.</p></section>
      ${equipmentForm()}
      <section class="equipment-list-section"><div class="panel-heading"><div><p class="eyebrow">INVENTAIRE DU FOYER</p><h3>Vos équipements</h3></div><span class="soft-tag">${equipmentCache.length} ${equipmentCache.length > 1 ? 'éléments' : 'élément'}</span></div>
      ${equipmentCache.length ? `<div class="equipment-grid">${equipmentCache.map(item => `
        <article class="equipment-card" data-search-id="${escapeHtml(item.id)}">
          <div class="equipment-card-icon">⌘</div><div class="equipment-card-main"><h4>${escapeHtml(item.name || 'Équipement sans nom')}</h4><p>${escapeHtml(equipmentCategoryLabel(item.category))}</p>
          <div class="equipment-meta">${roomName(item.roomId) ? `<span>⌂ ${escapeHtml(roomName(item.roomId))}</span>` : ''}${item.brand ? `<span>${escapeHtml(item.brand)}${item.model ? ' · ' + escapeHtml(item.model) : ''}</span>` : item.model ? `<span>${escapeHtml(item.model)}</span>` : ''}${item.purchaseDate ? `<span>Achat : ${escapeHtml(item.purchaseDate)}</span>` : ''}${item.warrantyEnd ? `<span>Garantie : ${escapeHtml(item.warrantyEnd)}</span>` : ''}</div>
          ${item.serialNumber || item.notes ? `<details class="mobile-card-details"><summary>Voir les détails complémentaires</summary>${item.serialNumber ? `<p class="equipment-detail">N° de série : ${escapeHtml(item.serialNumber)}</p>` : ''}${item.notes ? `<p class="equipment-notes">${escapeHtml(item.notes)}</p>` : ''}</details>` : ''}
          ${(() => { const linked=taskCache.filter(task=>task.equipmentId===item.id); return `<details class="task-history equipment-maintenance-history"><summary>Entretien associé (${linked.length})</summary>${linked.length ? `<ul>${linked.map(task=>`<li><button type="button" class="link-button" data-overview-result data-page="entretien" data-overview-id="${escapeHtml(task.id)}">${escapeHtml(task.title||'Tâche sans titre')} · ${task.status==='done'?'Terminée':task.status==='in_progress'?'En cours':'À faire'}${task.nextDue?' · échéance '+escapeHtml(task.nextDue):''}</button></li>`).join('')}</ul>` : '<p class="muted">Aucune tâche d’entretien associée à cet équipement.</p>'}</details>`; })()}${(() => { const linked=linkedDocuments.filter(document=>document.equipmentId===item.id); return '<details class="task-history equipment-maintenance-history"><summary>Documents associés ('+linked.length+')</summary>'+(linked.length?'<ul>'+linked.map(document=>'<li><button type="button" class="link-button" data-overview-result data-page="documents" data-overview-id="'+escapeHtml(document.id)+'">'+escapeHtml(document.title||'Document sans titre')+'</button></li>').join('')+'</ul>':'<p class="muted">Aucun document associé à cet équipement.</p>')+'</details>'; })()}</div>
          <div class="equipment-card-actions"><button class="secondary-btn" type="button" data-action="edit-equipment" data-equipment-id="${escapeHtml(item.id)}">Modifier</button><button class="danger-btn" type="button" data-action="delete-equipment" data-equipment-id="${escapeHtml(item.id)}">Supprimer</button></div>
        </article>`).join('')}</div>` : '<div class="empty-equipment"><div class="empty-illustration">⌘</div><h4>Aucun équipement pour le moment</h4><p>Ajoutez vos appareils et installations à l’aide du formulaire ci-dessus.</p></div>'}
      </section>`;
    host.querySelector('#equipment-form').addEventListener('submit', saveEquipment);
  } catch (error) {
    host.innerHTML = `<section class="panel error-panel"><h3>Impossible de charger les équipements</h3><p>${escapeHtml(error.message)}</p><button class="secondary-btn" data-action="retry-equipment">Réessayer</button></section>`;
  }
}
async function saveEquipment(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const message = form.querySelector('#equipment-save-message');
  const raw = Object.fromEntries(new FormData(form).entries());
  for (const key of ['name','brand','model','serialNumber','notes']) raw[key] = (raw[key] || '').trim();
  raw.purchasePrice = raw.purchasePrice === '' ? null : Number(raw.purchasePrice);
  if (!raw.name) {
    message.textContent = 'Le nom de l’équipement est obligatoire.';
    message.className = 'save-message error';
    form.elements.name.focus();
    return;
  }
  if (raw.purchasePrice !== null && (!Number.isFinite(raw.purchasePrice) || raw.purchasePrice < 0)) {
    message.textContent = 'Le prix doit être un nombre positif ou nul.';
    message.className = 'save-message error';
    form.elements.purchasePrice.focus();
    return;
  }
  button.disabled = true;
  button.textContent = 'Enregistrement…';
  message.textContent = 'Enregistrement dans votre foyer…';
  message.className = 'save-message';
  try {
    const ref = collection(db, 'households', currentSession.householdId, 'equipment');
    const payload = {...raw, updatedAt:serverTimestamp(), updatedBy:currentSession.user?.uid || null};
    if (editingEquipmentId) await updateDoc(doc(ref, editingEquipmentId), payload);
    else await addDoc(ref, {...payload, createdAt:serverTimestamp(), createdBy:currentSession.user?.uid || null});
    editingEquipmentId = null;
    await renderEquipements();
  } catch (error) {
    message.textContent = `Enregistrement impossible : ${error.message}`;
    message.className = 'save-message error';
    button.disabled = false;
    button.textContent = editingEquipmentId ? 'Enregistrer les modifications' : 'Ajouter l’équipement';
  }
}
function editEquipment(id) {
  const item = equipmentCache.find(entry => entry.id === id);
  if (!item) return;
  editingEquipmentId = id;
  const host = document.querySelector('#page-body');
  const formHost = host?.querySelector('#equipment-form');
  if (!formHost) return;
  formHost.outerHTML = equipmentForm(item);
  host.querySelector('#equipment-form').addEventListener('submit', saveEquipment);
  host.querySelector('#equipment-form').scrollIntoView({behavior:'smooth', block:'start'});
}
async function deleteEquipment(id) {
  const item = equipmentCache.find(entry => entry.id === id);
  if (!item) return;
  const linkedTasks=taskCache.filter(task=>task.equipmentId===id);
  const linkedDocumentsSnapshot=await getDocs(collection(db,'households',currentSession.householdId,'documents'));
  const linkedDocuments=linkedDocumentsSnapshot.docs.filter(snapshot=>snapshot.data().equipmentId===id);
  const warningParts=[];
  if(linkedTasks.length)warningParts.push(`${linkedTasks.length} tâche(s) d’entretien`);
  if(linkedDocuments.length)warningParts.push(`${linkedDocuments.length} document(s)`);
  const warning=warningParts.length?` ${warningParts.join(' et ')} seront conservés mais détachés de cet équipement.`:'';
  if (!confirm(`Supprimer l’équipement « ${item.name} » ? Cette action est définitive.${warning}`)) return;
  try {
    const batch=writeBatch(db);
    linkedTasks.forEach(task=>batch.update(doc(db,'households',currentSession.householdId,'tasks',task.id),{equipmentId:'',updatedAt:serverTimestamp()}));
    linkedDocuments.forEach(snapshot=>batch.update(snapshot.ref,{equipmentId:'',updatedAt:serverTimestamp()}));
    batch.delete(doc(db, 'households', currentSession.householdId, 'equipment', id));
    await batch.commit();
    await renderEquipements();
  } catch (error) {
    alert(`Suppression impossible : ${error.message}`);
  }
}


function taskDate(value) {
  if (!value) return 'Non définie';
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('fr-FR').format(date);
}
function taskNextDate(lastDone, frequency) {
  if (!lastDone || frequency === 'once' || frequency === 'after_use') return '';
  const date = new Date(`${lastDone}T12:00:00`);
  const days = {daily:1, weekly:7, monthly:30, quarterly:90, seasonal:90, semiannual:180, bimonthly:60, yearly:365, biennial:730, after_use:1}[frequency];
  if (!days) return '';
  if (['monthly','quarterly','seasonal','semiannual','bimonthly','yearly','biennial'].includes(frequency)) {
    date.setMonth(date.getMonth() + ({monthly:1,bimonthly:2,quarterly:3,seasonal:3,semiannual:6,yearly:12,biennial:24}[frequency]));
  } else date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
const taskFrequencies = [['once','Ponctuelle'],['after_use','Après chaque utilisation'],['weekly','Hebdomadaire'],['monthly','Mensuelle'],['bimonthly','Tous les 2 mois'],['quarterly','Trimestrielle'],['seasonal','Saisonnière'],['semiannual','Tous les 6 mois'],['yearly','Annuelle'],['biennial','Tous les 2 ans']];
const taskCategories = [['cleaning','Nettoyage'],['heating','Chauffage / climatisation'],['plumbing','Plomberie'],['electrical','Électricité'],['garden','Jardin / extérieur'],['safety','Sécurité'],['appliance','Équipements'],['other','Autre']];
function taskFrequencyLabel(value) { return taskFrequencies.find(([key]) => key === value)?.[1] || 'Ponctuelle'; }
function taskCategoryLabel(value) { return taskCategories.find(([key]) => key === value)?.[1] || 'Autre'; }

const taskLibrary = [
  ['clean-windows','Nettoyer les vitres','cleaning','quarterly','Adapter la fréquence à l’exposition et à la météo.'],
  ['clean-frames','Nettoyer les encadrements de fenêtres','cleaning','semiannual',''],
  ['clean-shutters','Nettoyer les volets','cleaning','semiannual',''],
  ['clean-window-tracks','Nettoyer les rails de fenêtres','cleaning','quarterly','Retirer poussières et débris.'],
  ['deep-floors','Nettoyer les sols en profondeur','cleaning','quarterly',''],
  ['clean-skirtings','Nettoyer les plinthes','cleaning','semiannual',''],
  ['dust-lights','Dépoussiérer les luminaires','cleaning','quarterly','Couper l’alimentation avant toute intervention sur un luminaire.'],
  ['clean-vent-grilles','Nettoyer les grilles de ventilation','cleaning','quarterly','Ne pas modifier les réglages de ventilation.'],
  ['wash-curtains','Nettoyer les rideaux et voilages','cleaning','semiannual','Suivre les consignes d’entretien des textiles.'],
  ['clean-rugs','Nettoyer les tapis et moquettes','cleaning','semiannual',''],
  ['clean-tile-grout','Nettoyer les joints de carrelage','cleaning','semiannual',''],
  ['descale-taps','Détartrer les robinets et pommeaux de douche','cleaning','quarterly',''],
  ['clean-vmc-mouths','Nettoyer les bouches de VMC','heating','quarterly','Nettoyage superficiel selon la notice, sans dérégler l’installation.'],
  ['clean-fridge','Nettoyer le réfrigérateur','appliance','monthly',''],
  ['clean-fridge-seals','Nettoyer les joints du réfrigérateur','appliance','quarterly','Vérifier leur état et leur bonne fermeture.'],
  ['clean-freezer','Nettoyer le congélateur','appliance','semiannual',''],
  ['defrost-freezer','Dégivrer le congélateur si nécessaire','appliance','once','À faire lorsque la couche de givre le justifie et selon la notice.'],
  ['clean-oven','Nettoyer le four','appliance','quarterly','Adapter la fréquence à l’utilisation.'],
  ['clean-microwave','Nettoyer le micro-ondes','appliance','monthly',''],
  ['clean-hood-filters','Nettoyer les filtres de la hotte','appliance','monthly','Respecter les consignes du fabricant.'],
  ['degrease-hood','Dégraisser la hotte','appliance','semiannual',''],
  ['dishwasher-filter','Nettoyer le filtre du lave-vaisselle','appliance','monthly',''],
  ['dishwasher-care','Effectuer un cycle d’entretien du lave-vaisselle','appliance','quarterly','Utiliser un produit adapté et suivre la notice.'],
  ['washer-filter','Nettoyer le filtre du lave-linge','appliance','quarterly','Prévoir un récipient pour recueillir l’eau résiduelle.'],
  ['washer-care','Effectuer un cycle d’entretien du lave-linge','appliance','bimonthly','Lancer le programme et le produit préconisés par le fabricant.'],
  ['washer-drawer','Nettoyer le bac à lessive','appliance','quarterly',''],
  ['dryer-filter','Nettoyer le filtre à peluches du sèche-linge','appliance','after_use','Après chaque utilisation, conformément à la notice.'],
  ['dryer-condenser','Nettoyer le condenseur du sèche-linge','appliance','quarterly','Si le modèle possède un condenseur accessible ; suivre la notice.'],
  ['coffee-machine','Détartrer la cafetière','appliance','quarterly','La fréquence dépend de la dureté de l’eau et de l’usage.'],
  ['small-appliances','Nettoyer le petit électroménager','appliance','quarterly','Débrancher avant nettoyage.'],
  ['boiler-service','Faire entretenir la chaudière','heating','yearly','Faire intervenir un professionnel selon les obligations applicables et le type d’appareil.'],
  ['heat-pump-service','Faire contrôler la pompe à chaleur','heating','yearly','Périodicité et obligations selon puissance, fluide et notice ; professionnel qualifié.'],
  ['ac-filters','Nettoyer les filtres de climatisation','heating','quarterly','En période d’utilisation, adapter à la notice et à l’environnement.'],
  ['ac-check','Faire contrôler la climatisation','heating','yearly','Contrôle professionnel selon les caractéristiques de l’installation et la réglementation.'],
  ['bleed-radiators','Purger les radiateurs si nécessaire','heating','once','À effectuer si des signes d’air dans le circuit apparaissent et si la notice le prévoit.'],
  ['heating-pressure','Vérifier la pression du circuit de chauffage','heating','quarterly','Comparer à la plage indiquée par le fabricant ; ne pas intervenir en cas de doute.'],
  ['clean-radiators','Nettoyer les radiateurs','heating','semiannual',''],
  ['ventilation-check','Faire vérifier le système de ventilation','heating','yearly','Contrôle adapté au système installé.'],
  ['ventilation-filters','Nettoyer ou remplacer les filtres de ventilation','heating','quarterly','Suivre la notice et les indicateurs d’encrassement.'],
  ['thermostat-check','Vérifier le thermostat','heating','semiannual','Vérifier les piles et la cohérence des réglages.'],
  ['check-taps-leaks','Vérifier les robinets et rechercher les fuites','plumbing','quarterly',''],
  ['clean-siphons','Nettoyer les siphons des lavabos et éviers','plumbing','semiannual','Prévoir un récipient et remonter correctement les joints après nettoyage.'],
  ['check-hoses','Contrôler visuellement les flexibles d’alimentation','plumbing','semiannual','Rechercher craquelures, corrosion ou suintement.'],
  ['check-sanitary-seals','Contrôler les joints des sanitaires','plumbing','semiannual',''],
  ['descale-aerators','Détartrer les mousseurs de robinets','plumbing','semiannual',''],
  ['water-heater-safety','Vérifier visuellement le groupe de sécurité du chauffe-eau','plumbing','semiannual','Ne pas démonter ; suivre la notice et faire intervenir un professionnel si anomalie.'],
  ['check-moisture','Contrôler les traces d’humidité','plumbing','quarterly','Inspecter les zones sensibles et rechercher l’origine des traces.'],
  ['check-drains','Vérifier le bon écoulement des évacuations','plumbing','semiannual',''],
  ['water-heater-service','Faire contrôler le chauffe-eau','plumbing','yearly','Selon le type d’appareil et les préconisations du fabricant.'],
  ['test-smoke-detector','Tester les détecteurs de fumée','safety','monthly','Utiliser le bouton de test et suivre la notice.'],
  ['smoke-detector-battery','Vérifier les piles et l’état des détecteurs de fumée','safety','semiannual','Remplacer les piles ou l’appareil selon les indications du fabricant.'],
  ['visible-sockets','Vérifier visuellement les prises et interrupteurs','electrical','semiannual','Ne pas démonter ; faire traiter toute anomalie par un professionnel.'],
  ['outdoor-lights','Vérifier les éclairages extérieurs','electrical','quarterly',''],
  ['emergency-lights','Tester les éclairages de secours si présents','safety','semiannual','Selon les consignes du fabricant et le type d’équipement.'],
  ['electrical-panel','Inspecter visuellement le tableau électrique','electrical','semiannual','Ne pas ouvrir ni intervenir à l’intérieur du tableau.'],
  ['co-detector','Tester les détecteurs de monoxyde de carbone si présents','safety','monthly','Suivre strictement la notice du détecteur.'],
  ['extinguisher','Vérifier les extincteurs si présents','safety','semiannual','Contrôler l’indicateur et l’échéance d’entretien selon la notice.'],
  ['alarm-test','Tester les alarmes et systèmes de sécurité','safety','quarterly','Prévenir les personnes concernées avant un test sonore.'],
  ['locks-check','Vérifier les serrures et verrous','safety','semiannual',''],
  ['gutters','Nettoyer les gouttières','garden','semiannual','Intervention en sécurité ; faire appel à un professionnel si accès en hauteur risqué.'],
  ['downpipes','Vérifier les descentes d’eau pluviale','garden','semiannual',''],
  ['terrace-clean','Nettoyer les terrasses','garden','semiannual','Choisir une méthode compatible avec le revêtement.'],
  ['facade-check','Inspecter les façades accessibles','garden','yearly',''],
  ['roof-ground-check','Vérifier visuellement la toiture depuis le sol','garden','semiannual','Ne pas monter sur le toit ; faire appel à un couvreur en cas de doute.'],
  ['fence-gate','Contrôler les clôtures et portails','garden','semiannual',''],
  ['gate-lubrication','Lubrifier les mécanismes du portail','garden','semiannual','Produit et points de graissage selon la notice.'],
  ['lawn','Entretenir la pelouse','garden','seasonal','Adapter aux saisons, à la météo et à la pousse.'],
  ['hedges','Tailler les haies','garden','seasonal','Respecter les périodes de nidification et les règles locales.'],
  ['trees-shrubs','Tailler les arbres et arbustes si nécessaire','garden','seasonal','Respecter les périodes adaptées à chaque essence.'],
  ['garden-tools','Nettoyer et contrôler les outils de jardin','garden','semiannual',''],
  ['irrigation-check','Vérifier le système d’arrosage','garden','seasonal','Au début de la période d’utilisation.'],
  ['irrigation-winterize','Mettre hors gel le système d’arrosage','garden','yearly','À l’automne, avant les périodes de gel.'],
  ['outdoor-drains','Nettoyer les évacuations extérieures','garden','semiannual',''],
  ['mould-check','Rechercher les traces de moisissures','other','quarterly','Surveiller les pièces humides et traiter la cause de toute apparition.'],
  ['walls-ceilings','Inspecter les murs et plafonds','other','semiannual',''],
  ['floors-check','Vérifier l’état des revêtements de sol','other','semiannual',''],
  ['doors-windows','Contrôler le fonctionnement des portes et fenêtres','other','semiannual',''],
  ['exterior-seals','Vérifier les joints d’étanchéité extérieurs','other','semiannual',''],
  ['pests-check','Rechercher les signes de nuisibles','other','quarterly',''],
  ['first-aid-expiry','Vérifier les dates de péremption de la trousse de secours','safety','semiannual',''],
  ['first-aid-stock','Vérifier le contenu de la trousse de secours','safety','semiannual',''],
  ['safety-equipment','Contrôler les équipements de sécurité du logement','safety','semiannual',''],
  ['maintenance-contracts','Vérifier les contrats et échéances d’entretien','other','yearly',''],
  ['electric-meter','Relever le compteur d’électricité','other','monthly','Saisir le relevé dans la rubrique Relevés de compteurs.'],
  ['gas-meter','Relever le compteur de gaz','other','monthly','Saisir le relevé dans la rubrique Relevés de compteurs.'],
  ['water-meter','Relever le compteur d’eau','other','monthly','Saisir le relevé dans la rubrique Relevés de compteurs.'],
  ['energy-bills','Vérifier les factures d’énergie','other','monthly',''],
  ['home-insurance','Vérifier l’échéance de l’assurance habitation','other','yearly',''],
  ['contracts-review','Faire le point sur les contrats d’entretien','other','yearly',''],
  ['maintenance-budget','Faire le point sur le budget entretien','other','quarterly',''],
  ['equipment-inventory','Mettre à jour l’inventaire des équipements','other','yearly',''],
  ['warranties-review','Vérifier les garanties des équipements','other','yearly','']
];
function renderTaskLibrary() {
  const roomOptions = [['','Aucune pièce associée'], ...equipmentRooms.map(room=>[room.id,room.name])];
  const equipmentOptions = [['','Aucun équipement associé'], ...equipmentCache.map(item=>[item.id,item.name||'Équipement sans nom'])];
  return `
    <section class="task-library panel">
      <div class="task-library-heading"><div><p class="eyebrow">BIBLIOTHÈQUE PRÉREMPLIE</p><h3>Choisir des tâches à ajouter</h3><p class="muted">Sélectionnez uniquement les tâches utiles à votre logement. Vous pourrez ensuite les modifier comme vos autres tâches.</p></div><span class="soft-tag">${taskLibrary.length} modèles</span></div>
      <div class="task-library-controls">
        <label class="form-field"><span>Rechercher</span><input type="search" data-library-search placeholder="Ex. VMC, fenêtres, chaudière…"></label>
        <label class="form-field"><span>Catégorie</span><select data-library-category><option value="">Toutes les catégories</option>${taskCategories.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></label>
        <label class="form-field"><span>Première échéance</span><input type="date" data-library-date value="${localDateString()}"></label>
        <label class="form-field"><span>Pièce par défaut</span><select data-library-room>${roomOptions.map(([value,label])=>`<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join('')}</select></label>
        <label class="form-field"><span>Équipement par défaut</span><select data-library-equipment>${equipmentOptions.map(([value,label])=>`<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join('')}</select></label>
      </div>
      <div class="task-library-list" data-library-list>
        ${taskLibrary.map(([id,title,category,frequency,notes])=>`
          <label class="task-library-row" data-library-row data-library-title="${escapeHtml(title.toLocaleLowerCase('fr'))}" data-library-category-value="${category}">
            <input type="checkbox" data-library-id="${id}">
            <span class="task-library-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(taskCategoryLabel(category))}${notes?' · '+escapeHtml(notes):''}</small></span>
            <select aria-label="Périodicité pour ${escapeHtml(title)}" data-library-frequency="${id}">${taskFrequencies.map(([value,label])=>`<option value="${value}" ${value===frequency?'selected':''}>${label}</option>`).join('')}</select>
          </label>`).join('')}
      </div>
      <div class="task-library-footer"><span data-library-count>0 tâche sélectionnée</span><button class="primary-btn" type="button" data-action="add-library-tasks" disabled>Ajouter la sélection</button></div>
      <p class="task-library-note">Les fréquences sont indicatives. Pour les appareils et interventions réglementées, respectez la notice et les obligations applicables. Les relevés de compteurs peuvent aussi être saisis dans leur rubrique dédiée.</p>
      <p class="task-library-message" data-library-message role="status" aria-live="polite"></p>
    </section>`;
}
function setupTaskLibrary() {
  const host=document.querySelector('#page-body');
  const list=host?.querySelector('[data-library-list]');
  if(!list)return;
  const search=host.querySelector('[data-library-search]');
  const category=host.querySelector('[data-library-category]');
  const count=host.querySelector('[data-library-count]');
  const addButton=host.querySelector('[data-action="add-library-tasks"]');
  const update=()=>{
    const query=String(search?.value||'').trim().toLocaleLowerCase('fr');
    const selectedCategory=category?.value||'';
    list.querySelectorAll('[data-library-row]').forEach(row=>{
      const visible=(!query||row.dataset.libraryTitle.includes(query)||row.textContent.toLocaleLowerCase('fr').includes(query))&&(!selectedCategory||row.dataset.libraryCategoryValue===selectedCategory);
      row.hidden=!visible;
    });
    const selected=list.querySelectorAll('[data-library-id]:checked').length;
    if(count)count.textContent=selected+' tâche(s) sélectionnée(s)';
    if(addButton)addButton.disabled=selected===0;
  };
  search?.addEventListener('input',update);
  category?.addEventListener('change',update);
  list.addEventListener('change',event=>{if(event.target.matches('[data-library-id]'))update();});
  update();
}
async function addSelectedLibraryTasks() {
  const host=document.querySelector('#page-body');
  const list=host?.querySelector('[data-library-list]');
  const message=host?.querySelector('[data-library-message]');
  const button=host?.querySelector('[data-action="add-library-tasks"]');
  if(!list||!message||!button)return;
  const selected=[...list.querySelectorAll('[data-library-id]:checked')];
  if(!selected.length)return;
  const startDate=host.querySelector('[data-library-date]')?.value||localDateString();
  if(!startDate){message.textContent='Choisissez une première échéance.';return;}
  const roomId=host.querySelector('[data-library-room]')?.value||'';
  const equipmentId=host.querySelector('[data-library-equipment]')?.value||'';
  const existing=new Set(taskCache.map(task=>String(task.title||'').trim().toLocaleLowerCase('fr')));
  const batch=writeBatch(db);
  const ref=collection(db,'households',currentSession.householdId,'tasks');
  const stamp=serverTimestamp();
  let added=0,duplicates=0;
  selected.forEach(input=>{
    const item=taskLibrary.find(entry=>entry[0]===input.dataset.libraryId);
    if(!item)return;
    const [,title,category,defaultFrequency,notes]=item;
    const normalized=title.trim().toLocaleLowerCase('fr');
    if(existing.has(normalized)){duplicates++;return;}
    existing.add(normalized);
    const frequency=host.querySelector('[data-library-frequency="'+item[0]+'"]')?.value||defaultFrequency;
    const taskRef=doc(ref);
    batch.set(taskRef,{title,category,frequency,lastDone:'',nextDue:startDate,status:'todo',priority:'normal',roomId,equipmentId,notes,history:[],source:'library',libraryId:item[0],createdAt:stamp,updatedAt:stamp,createdBy:currentSession.user?.uid||null,updatedBy:currentSession.user?.uid||null});
    added++;
  });
  if(!added){message.textContent=duplicates?'Toutes les tâches sélectionnées existent déjà dans votre liste.':'Aucune tâche valide sélectionnée.';return;}
  button.disabled=true;button.textContent='Ajout en cours…';message.textContent='Enregistrement des tâches sélectionnées…';
  try {
    await batch.commit();
    await renderEntretien();
    const result=document.querySelector('.task-library-message');
    if(result)result.textContent=added+' tâche(s) ajoutée(s).'+(duplicates?' '+duplicates+' doublon(s) ignoré(s).':'');
  } catch(error) {
    message.textContent='Ajout impossible : '+error.message;
    button.disabled=false;button.textContent='Ajouter la sélection';
  }
}

function taskForm(task = {}) {
  const roomOptions = [['','Aucune pièce associée'], ...equipmentRooms.map(room => [room.id, room.name])];
  return `
    <form id="task-form" class="task-form">
      <section class="panel form-panel">
        <div class="form-section-heading"><div><p class="eyebrow">${editingTaskId ? 'MODIFICATION' : 'NOUVELLE TÂCHE'}</p><h3>${editingTaskId ? 'Modifier la tâche' : 'Planifier une tâche'}</h3></div>${editingTaskId ? '<span class="soft-tag">Édition</span>' : ''}</div>
        <div class="form-grid">
          ${field('Intitulé de la tâche','title',task.title || '','text','required maxlength="120" placeholder="Ex. Nettoyer les filtres de la VMC"')}
          ${selectField('Catégorie','category',task.category || 'cleaning',taskCategories)}
          ${selectField('Pièce associée','roomId',task.roomId || '',roomOptions)}
          ${selectField('Équipement associé','equipmentId',task.equipmentId || '',[['','Aucun équipement associé'],...equipmentCache.map(item=>[item.id,item.name||'Équipement sans nom'])])}
          ${selectField('Fréquence','frequency',task.frequency || 'once',taskFrequencies)}
          ${field('Dernière réalisation','lastDone',task.lastDone || '','date')}
          ${field('Prochaine échéance','nextDue',task.nextDue || '','date')}
          ${selectField('Statut','status',task.status || 'todo',[['todo','À faire'],['in_progress','En cours'],['done','Terminée']])}
          ${selectField('Priorité','priority',task.priority || 'normal',[['low','Basse'],['normal','Normale'],['high','Haute']])}
        </div>
        <label class="form-field full-field"><span>Notes / consignes</span><textarea name="notes" rows="3" maxlength="1500" placeholder="Détails utiles, matériel nécessaire…">${escapeHtml(task.notes || '')}</textarea></label>
        <div class="task-form-actions"><p id="task-save-message" class="save-message" aria-live="polite">${editingTaskId ? 'Modifiez les informations puis enregistrez.' : 'Les tâches récurrentes pourront être reprogrammées après réalisation.'}</p><div><button class="secondary-btn" type="button" data-action="cancel-task-edit">${editingTaskId ? 'Annuler' : 'Effacer'}</button> <button class="primary-btn" type="submit">${editingTaskId ? 'Enregistrer les modifications' : 'Ajouter la tâche'}</button></div></div>
      </section>
    </form>`;
}
async function renderEntretien() {
  const host = document.querySelector('#page-body');
  if (!host) return;
  host.innerHTML = '<section class="panel loading-panel">Chargement des tâches…</section>';
  editingTaskId = null;
  try {
    const householdId = currentSession.householdId;
    if (!householdId) throw new Error('Aucun foyer actif dans votre session. Reconnectez-vous.');
    const [taskSnapshot, roomSnapshot, equipmentSnapshot] = await Promise.all([
      getDocs(collection(db,'households',householdId,'tasks')),
      getDocs(collection(db,'households',householdId,'rooms')),
      getDocs(collection(db,'households',householdId,'equipment'))
    ]);
    if (!document.querySelector('#page-body')) return;
    equipmentRooms = roomSnapshot.docs.map(item => ({id:item.id,...item.data()})).sort((a,b) => String(a.name || '').localeCompare(String(b.name || ''),'fr'));
    taskCache = taskSnapshot.docs.map(item => ({id:item.id,...item.data()})).sort((a,b) => {
      if (!a.nextDue) return 1;
      if (!b.nextDue) return -1;
      return String(a.nextDue).localeCompare(String(b.nextDue));
    });
    equipmentCache = equipmentSnapshot.docs.map(item=>({id:item.id,...item.data()})).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'fr'));
    const roomName = id => equipmentRooms.find(room => room.id === id)?.name || '';
    const equipmentName = id => equipmentCache.find(item=>item.id===id)?.name || '';
    const counts = {todo:taskCache.filter(t=>t.status!=='done').length, late:taskCache.filter(t=>t.status!=='done' && t.nextDue && t.nextDue < new Date().toISOString().slice(0,10)).length};
    host.innerHTML = `
      <section class="task-summary"><div><strong>${taskCache.length}</strong><span>${taskCache.length > 1 ? 'tâches planifiées' : 'tâche planifiée'}</span></div><div><strong>${counts.todo}</strong><span>à réaliser</span></div><div><strong>${counts.late}</strong><span>en retard</span></div></section>
      ${renderTaskLibrary()}
      ${taskForm()}
      <section class="task-list-section"><div class="panel-heading"><div><p class="eyebrow">SUIVI DU LOGEMENT</p><h3>Vos tâches d’entretien</h3></div><span class="soft-tag">${taskCache.length} tâche(s)</span></div>
      ${taskCache.length ? `<div class="task-grid">${taskCache.map(task => `
        <article class="task-card ${task.status === 'done' ? 'is-done' : ''}" data-search-id="${escapeHtml(task.id)}">
          <div class="task-card-main"><div class="task-title-row"><h4>${escapeHtml(task.title || 'Tâche sans titre')}</h4><span class="task-status status-${escapeHtml(task.status || 'todo')}">${task.status === 'done' ? 'Terminée' : task.status === 'in_progress' ? 'En cours' : 'À faire'}</span></div>
          <p>${escapeHtml(taskCategoryLabel(task.category))} · ${escapeHtml(taskFrequencyLabel(task.frequency))}${roomName(task.roomId) ? ' · '+escapeHtml(roomName(task.roomId)) : ''}${equipmentName(task.equipmentId) ? ' · Équipement : '+escapeHtml(equipmentName(task.equipmentId)) : ''}</p>
          <div class="task-meta"><span>Prochaine échéance : ${taskDate(task.nextDue)}</span>${task.lastDone ? `<span>Dernière réalisation : ${taskDate(task.lastDone)}</span>` : ''}<span>Priorité : ${task.priority === 'high' ? 'Haute' : task.priority === 'low' ? 'Basse' : 'Normale'}</span></div>
          ${task.notes ? `<details class="mobile-card-details"><summary>Voir les consignes</summary><p class="task-notes">${escapeHtml(task.notes)}</p></details>` : ''}
          ${Array.isArray(task.history) && task.history.length ? `<details class="task-history"><summary>Historique (${task.history.length})</summary><ul>${task.history.slice().reverse().map(entry=>`<li>${taskDate(entry.date)}${entry.note ? ' — '+escapeHtml(entry.note) : ''}</li>`).join('')}</ul></details>` : ''}
          </div><div class="task-card-actions"><button class="secondary-btn" type="button" data-action="complete-task" data-task-id="${escapeHtml(task.id)}">Marquer réalisée</button><button class="secondary-btn" type="button" data-action="edit-task" data-task-id="${escapeHtml(task.id)}">Modifier</button><button class="danger-btn" type="button" data-action="delete-task" data-task-id="${escapeHtml(task.id)}">Supprimer</button></div>
        </article>`).join('')}</div>` : '<div class="empty-tasks"><div class="empty-illustration">✓</div><h4>Aucune tâche planifiée</h4><p>Ajoutez votre première tâche d’entretien à l’aide du formulaire ci-dessus.</p></div>'}
      </section>`;
    host.querySelector('#task-form').addEventListener('submit',saveTask);
    setupTaskLibrary();
  } catch(error) {
    host.innerHTML = `<section class="panel error-panel"><h3>Impossible de charger les tâches</h3><p>${escapeHtml(error.message)}</p><button class="secondary-btn" data-action="retry-tasks">Réessayer</button></section>`;
  }
}
async function saveTask(event) {
  event.preventDefault();
  const form=event.currentTarget, button=form.querySelector('button[type="submit"]'), message=form.querySelector('#task-save-message');
  const raw=Object.fromEntries(new FormData(form).entries());
  raw.title=(raw.title||'').trim(); raw.notes=(raw.notes||'').trim();
  if(!raw.title){message.textContent='L’intitulé de la tâche est obligatoire.';message.className='save-message error';form.elements.title.focus();return;}
  button.disabled=true;button.textContent='Enregistrement…';message.textContent='Enregistrement dans votre foyer…';message.className='save-message';
  try {
    const ref=collection(db,'households',currentSession.householdId,'tasks');
    const previous=editingTaskId ? taskCache.find(t=>t.id===editingTaskId) : null;
    const payload={...raw,history:Array.isArray(previous?.history)?previous.history:[],updatedAt:serverTimestamp(),updatedBy:currentSession.user?.uid||null};
    if(editingTaskId) await updateDoc(doc(ref,editingTaskId),payload);
    else await addDoc(ref,{...payload,createdAt:serverTimestamp(),createdBy:currentSession.user?.uid||null});
    editingTaskId=null; await renderEntretien();
  } catch(error) {
    message.textContent=`Enregistrement impossible : ${error.message}`;message.className='save-message error';button.disabled=false;button.textContent=editingTaskId?'Enregistrer les modifications':'Ajouter la tâche';
  }
}
function editTask(id) {
  const task=taskCache.find(item=>item.id===id); if(!task)return;
  editingTaskId=id; const host=document.querySelector('#page-body'), formHost=host?.querySelector('#task-form'); if(!formHost)return;
  formHost.outerHTML=taskForm(task);host.querySelector('#task-form').addEventListener('submit',saveTask);
  host.querySelector('#task-form').scrollIntoView({behavior:'smooth',block:'start'});
}
async function completeTask(id) {
  const task=taskCache.find(item=>item.id===id); if(!task)return;
  const today=new Date().toISOString().slice(0,10);
  const history=Array.isArray(task.history)?task.history.slice():[];
  history.push({date:today,note:'Réalisation enregistrée'});
  const nextDue=taskNextDate(today,task.frequency);
  try {
    await updateDoc(doc(db,'households',currentSession.householdId,'tasks',id),{lastDone:today,nextDue,status:task.frequency==='once'?'done':'todo',history,updatedAt:serverTimestamp(),updatedBy:currentSession.user?.uid||null});
    await renderEntretien();
  } catch(error) { alert(`Impossible d’enregistrer la réalisation : ${error.message}`); }
}
async function deleteTask(id) {
  const task=taskCache.find(item=>item.id===id);
  if(!task || !confirm(`Supprimer la tâche « ${task.title} » ? Cette action est définitive.`))return;
  try { await deleteDoc(doc(db,'households',currentSession.householdId,'tasks',id)); await renderEntretien(); }
  catch(error) { alert(`Suppression impossible : ${error.message}`); }
}

async function saveLogement(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const message = document.querySelector('#home-save-message');
  if (!currentSession.householdId) {
    message.textContent = 'Aucun foyer actif dans la session. Reconnectez-vous.';
    message.className = 'save-message error';
    return;
  }
  const raw = Object.fromEntries(new FormData(form).entries());
  const numericFields = ['area', 'roomCount', 'constructionYear', 'floorCount', 'purchasePrice'];
  for (const key of numericFields) raw[key] = raw[key] === '' ? null : Number(raw[key]);
  if (raw.area !== null && (!Number.isFinite(raw.area) || raw.area < 0)) return form.elements.area.reportValidity();
  if (raw.purchasePrice !== null && (!Number.isFinite(raw.purchasePrice) || raw.purchasePrice < 0)) return form.elements.purchasePrice.reportValidity();
  for (const key of ['roomCount', 'floorCount', 'constructionYear']) {
    if (raw[key] !== null && !Number.isInteger(raw[key])) {
      message.textContent = 'Les nombres de pièces, niveaux et l’année doivent être des nombres entiers.';
      message.className = 'save-message error';
      return;
    }
  }
  for (const key of Object.keys(raw)) if (typeof raw[key] === 'string') raw[key] = raw[key].trim();
  button.disabled = true;
  button.textContent = 'Enregistrement…';
  message.textContent = 'Enregistrement de votre fiche dans le cloud…';
  message.className = 'save-message';
  try {
    const ref = doc(db, 'households', currentSession.householdId, 'profile', 'main');
    await setDoc(ref, {...raw, updatedAt: serverTimestamp(), updatedBy: currentSession.user?.uid || null}, {merge: true});
    message.textContent = 'Votre fiche logement a bien été enregistrée.';
    message.className = 'save-message success';
    button.textContent = 'Enregistré ✓';
  } catch (error) {
    message.textContent = `Enregistrement impossible : ${error.message}`;
    message.className = 'save-message error';
    button.textContent = 'Réessayer';
  } finally {
    button.disabled = false;
  }
}
function pageContent() {
  if (active === 'dashboard' || active === 'statistiques' || active === 'historique') return '';
  if (active === 'logement' || active === 'pieces' || active === 'equipements' || active === 'entretien' || active === 'budget' || active === 'compteurs' || active === 'travaux' || active === 'documents' || active === 'journal' || active === 'foyer' || active === 'parametres') return '';
  const [title, description] = titles[active];
  const module = modules.find(m => m.id === active);
  return `<section class="module-intro"><div class="module-symbol">${module.icon}</div><div><p class="eyebrow">MODULE HOME MANAGER</p><h2>${title}</h2><p class="muted">${description}</p></div></section><section class="panel module-placeholder"><div class="empty-illustration">${module.icon}</div><h3>Votre espace ${title.toLowerCase()}</h3><p>Ce module sera développé dans une prochaine étape. Sa structure est déjà intégrée à Home Manager.</p><button class="secondary-btn" data-page="dashboard">Retour au tableau de bord</button></section>`;
}
export function renderApp(session) {
  if (session && Object.keys(session).length) currentSession = session;
  applyTheme(getTheme());
  document.querySelector('#app').innerHTML = `
    <div class="app-shell">
      <aside class="sidebar ${sidebarOpen ? 'open' : ''}" id="sidebar">
        <a class="brand" href="#" data-page="dashboard"><span class="brand-mark">⌂</span><span><b>home<span>manager</span></b><small>LA MAISON BIEN ORGANISÉE</small></span></a>
        <div class="house-switch"><span class="house-avatar">⌂</span><span><b>${escapeHtml(currentSession.householdName || 'Mon logement')}</b><small>${currentSession.role === 'admin' ? 'Administrateur' : 'Espace personnel'}</small></span><span class="chevron">⌄</span></div>
        <nav>${navGroup('home', 'MA MAISON')}${navGroup('suivi', 'GESTION & SUIVI')}${navGroup('organisation', 'ESPACE & OUTILS')}</nav>
        <div class="sidebar-bottom"><div class="sync-state"><span class="status-dot"></span><span><b>Connecté</b><small>Données synchronisées avec Firebase</small></span></div><small class="version">HOME MANAGER · V0.2.0</small></div>
      </aside>
      <div class="sidebar-backdrop ${sidebarOpen ? 'visible' : ''}" data-action="close-menu"></div>
      <main class="main-area">
        <header class="topbar"><div class="topbar-left"><button class="icon-btn menu-btn" data-action="toggle-menu" aria-label="Ouvrir le menu">☰</button><span class="breadcrumb">Mon espace <b>/</b> ${titles[active][0]}</span></div><div class="topbar-actions"><label class="global-search-wrap"><span aria-hidden="true">⌕</span><input id="global-search" type="search" placeholder="Rechercher…" autocomplete="off" aria-label="Rechercher dans Home Manager"><kbd>⌕</kbd></label><span class="connection-label"><span class="status-dot"></span> Espace personnel</span><button class="notification-button" id="notification-button" data-action="toggle-notifications" type="button" aria-label="Ouvrir les notifications"><svg class="notification-bell-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg><span class="notification-count" id="notification-count" hidden></span></button><button class="theme-btn" data-action="theme" aria-label="Changer le thème">◐ <span>Thème</span></button><button class="avatar" data-page="foyer" aria-label="Membres du foyer">HM</button></div></header><div id="global-search-results" class="global-search-results" hidden></div><section id="notification-panel" class="notification-panel" hidden aria-label="Centre de notifications"></section>
        <div class="page-content"><div class="page-heading"><div><h1>${titles[active][0]}</h1><p>${titles[active][1]}</p></div></div><div id="page-body">${pageContent()}</div><footer>Home Manager <span>·</span> Votre maison, simplement organisée.</footer></div>
      </main>
      <nav class="mobile-bottom-nav" aria-label="Navigation rapide">
        <button class="mobile-nav-link ${active === 'dashboard' ? 'active' : ''}" data-page="dashboard" type="button" aria-current="${active === 'dashboard' ? 'page' : 'false'}"><span class="mobile-nav-icon">⌂</span><span>Accueil</span></button>
        <button class="mobile-nav-link ${active === 'entretien' ? 'active' : ''}" data-page="entretien" type="button" aria-current="${active === 'entretien' ? 'page' : 'false'}"><span class="mobile-nav-icon">✓</span><span>Entretien</span></button>
        <button class="mobile-nav-link ${active === 'budget' ? 'active' : ''}" data-page="budget" type="button" aria-current="${active === 'budget' ? 'page' : 'false'}"><span class="mobile-nav-icon">€</span><span>Budget</span></button>
        <button class="mobile-nav-link ${active === 'documents' ? 'active' : ''}" data-page="documents" type="button" aria-current="${active === 'documents' ? 'page' : 'false'}"><span class="mobile-nav-icon">▧</span><span>Documents</span></button>
        <button class="mobile-nav-link mobile-nav-menu" data-action="toggle-menu" type="button" aria-label="Ouvrir toutes les rubriques"><span class="mobile-nav-icon">☰</span><span>Menu</span></button>
      </nav>
    </div>`;
  setupGlobalSearch();
  renderNotifications();
  const today = document.querySelector('#today');
  if (today) today.textContent = new Intl.DateTimeFormat('fr-FR', {weekday:'long', day:'numeric', month:'long', year:'numeric'}).format(new Date());
  if (active === 'dashboard') renderDashboard(currentSession);
  if (active === 'statistiques') renderStatistics(currentSession);
  if (active === 'historique') renderHouseholdHistory(currentSession);
  if (active === 'logement') renderLogement();
  if (active === 'pieces') renderPieces();
  if (active === 'equipements') renderEquipements();
  if (active === 'entretien') renderEntretien();
  if (active === 'budget') renderBudget(currentSession);
  if (active === 'compteurs') renderMeters(currentSession);
  if (active === 'travaux') renderProjects(currentSession);
  if (active === 'documents') renderDocuments(currentSession);
  if (active === 'journal') renderJournal(currentSession);
  if (active === 'foyer') renderHousehold(currentSession);
  if (active === 'parametres') { document.querySelector('#page-body').innerHTML = renderSettings(currentSession); loadNotificationPreferences(currentSession); loadDashboardPreferences(currentSession); }
  observeMobileForms();
}

let mobileFormObserver = null;

function enhanceMobileForms(root) {
  const selectors = '.room-form,.equipment-form,.task-form,.expense-form,.project-form,.document-form,.journal-form,.meter-reading-form';
  root.querySelectorAll(selectors).forEach(form => {
    if (form.querySelector('.mobile-form-details')) return;
    const heading = form.querySelector('.form-section-heading');
    const panel = heading?.closest('.panel');
    if (!heading || !panel) return;
    const details = document.createElement('details');
    details.className = 'mobile-form-details';
    const isEditing = /MODIFICATION|Modifier/i.test(heading.textContent || '');
    details.open = !window.matchMedia('(max-width: 700px)').matches || isEditing;
    panel.insertBefore(details, heading);
    details.appendChild(heading);
    while (details.nextSibling) details.appendChild(details.nextSibling);
  });
}

function observeMobileForms() {
  const host = document.querySelector('#page-body');
  if (!host) return;
  if (mobileFormObserver) mobileFormObserver.disconnect();
  enhanceMobileForms(host);
  mobileFormObserver = new MutationObserver(() => { enhanceMobileForms(host); revealSearchTarget(host); });
  mobileFormObserver.observe(host, { childList: true, subtree: true });
}

document.addEventListener('submit', event => {
  if (event.target?.id === 'notification-preferences-form') {
    event.preventDefault();
    saveNotificationPreferences(event.target, currentSession);
  }
  if (event.target?.id === 'dashboard-preferences-form') {
    event.preventDefault();
    saveDashboardPreferences(event.target, currentSession);
  }
});
document.addEventListener('change', event => {
  if (event.target?.id === 'backup-file') {
    handleSettingsFileChange(event.target.files?.[0], currentSession);
  }
  if (event.target?.id === 'app-theme-select') {
    const theme = ['system', 'light', 'dark'].includes(event.target.value) ? event.target.value : 'system';
    applyTheme(theme);
  }
});

document.addEventListener('change', event => {
  if(event.target.matches('#history-period,#history-type')) updateHouseholdHistoryFilter(event.target);
  if(event.target.matches('#history-search')) updateHouseholdHistorySearch(event.target.value);
});

document.addEventListener('click', event => {
  const dashboardMove = event.target.closest('[data-dashboard-move]');
  if (dashboardMove) { event.preventDefault(); moveDashboardPreference(dashboardMove); return; }
  const page = event.target.closest('[data-page]');
  const action = event.target.closest('[data-action]');
  const searchResult=event.target.closest('[data-search-result]');
  const notificationResult=event.target.closest('[data-notification-result]');
  const overviewResult=event.target.closest('[data-overview-result]');
  if(overviewResult){
    event.preventDefault();
    pendingSearchTarget=overviewResult.dataset.overviewId?{id:overviewResult.dataset.overviewId}:null;
    active=overviewResult.dataset.page;
    sidebarOpen=false;
    window.scrollTo(0,0);
    renderApp();
  }
  if(notificationResult){
    event.preventDefault();
    pendingSearchTarget=notificationResult.dataset.notificationId?{id:notificationResult.dataset.notificationId}:null;
    active=notificationResult.dataset.page;
    sidebarOpen=false;
    notificationsOpen=false;
    const panel=document.querySelector('#notification-panel');
    if(panel)panel.hidden=true;
    window.scrollTo(0,0);
    renderApp();
  }
  if(searchResult){
    event.preventDefault();
    pendingSearchTarget={id:searchResult.dataset.searchId};
    active=searchResult.dataset.searchPage;
    sidebarOpen=false;
    const input=document.querySelector('#global-search');
    if(input)input.value='';
    const panel=document.querySelector('#global-search-results');
    if(panel)panel.hidden=true;
    window.scrollTo(0,0);
    renderApp();
  }
  if (page && !notificationResult && !overviewResult) {
    event.preventDefault();
    active = page.dataset.page;
    sidebarOpen = false;
    window.scrollTo(0, 0);
    renderApp();
  }
  if (action) {
    if (action.dataset.action === 'toggle-menu') sidebarOpen = !sidebarOpen;
    if (action.dataset.action === 'toggle-notifications') { notificationsOpen = !notificationsOpen; const panel=document.querySelector('#notification-panel'); if(panel)panel.hidden=!notificationsOpen; }
    if (action.dataset.action === 'close-menu') sidebarOpen = false;
    if (action.dataset.action === 'theme') {
      const current = getTheme();
      applyTheme(current === 'dark' ? 'light' : current === 'light' ? 'system' : 'dark');
    }
    if (action.dataset.action === 'print-insights') { window.print(); }
    if (action.dataset.action === 'export-history-csv') exportHouseholdHistoryCsv();
    if (action.dataset.action === 'print-household-history') { document.body.classList.add('printing-household-history'); window.print(); setTimeout(() => document.body.classList.remove('printing-household-history'), 1000); }
    if (action.dataset.action === 'export-household-backup') handleSettingsAction(action, currentSession);
    if (action.dataset.action === 'restore-household-backup') handleSettingsAction(action, currentSession);
    if (action.dataset.action === 'retry-household-history') renderHouseholdHistory(currentSession);
    if (action.dataset.action === 'retry-insights') {
      if (active === 'statistiques') renderStatistics(currentSession);
      else renderDashboard(currentSession);
    }
    if (action.dataset.action === 'retry-home') renderLogement();
    if (action.dataset.action === 'retry-rooms') renderPieces();
    if (action.dataset.action === 'retry-equipment') renderEquipements();
    if (['retry-meters','edit-meter-reading','delete-meter-reading','cancel-meter-edit'].includes(action.dataset.action)) handleMeterAction(action,currentSession);
    if (action.dataset.action === 'retry-tasks') renderEntretien();
    if (action.dataset.action === 'add-library-tasks') addSelectedLibraryTasks();
    if (['retry-expenses','edit-expense','delete-expense','cancel-expense','pay-recurring-expense'].includes(action.dataset.action)) handleBudgetAction(action,currentSession);
    if (['retry-projects','edit-project','delete-project','cancel-project'].includes(action.dataset.action)) handleProjectAction(action,currentSession);
    if (['retry-documents','edit-document','delete-document','cancel-document-edit'].includes(action.dataset.action)) handleDocumentAction(action,currentSession);
    if (['retry-journal','edit-journal-entry','delete-journal-entry','cancel-journal-edit'].includes(action.dataset.action)) handleJournalAction(action,currentSession);
    if (['retry-household','save-member-role','remove-member'].includes(action.dataset.action)) handleHouseholdAction(action,currentSession);
    if (action.dataset.action === 'edit-task') editTask(action.dataset.taskId);
    if (action.dataset.action === 'delete-task') deleteTask(action.dataset.taskId);
    if (action.dataset.action === 'complete-task') completeTask(action.dataset.taskId);
    if (action.dataset.action === 'edit-equipment') editEquipment(action.dataset.equipmentId);
    if (action.dataset.action === 'delete-equipment') deleteEquipment(action.dataset.equipmentId);
    if (action.dataset.action === 'cancel-task-edit') {
      editingTaskId = null;
      const host = document.querySelector('#page-body');
      const form = host?.querySelector('#task-form');
      if (form) { form.outerHTML = taskForm(); host.querySelector('#task-form').addEventListener('submit', saveTask); }
    }
    if (action.dataset.action === 'cancel-equipment-edit') {
      editingEquipmentId = null;
      const host = document.querySelector('#page-body');
      const form = host?.querySelector('#equipment-form');
      if (form) {
        form.outerHTML = equipmentForm();
        host.querySelector('#equipment-form').addEventListener('submit', saveEquipment);
      }
    }
    if (action.dataset.action === 'edit-room') editRoom(action.dataset.roomId);
    if (action.dataset.action === 'delete-room') deleteRoom(action.dataset.roomId);
    if (action.dataset.action === 'cancel-room-edit') {
      editingRoomId = null;
      const host = document.querySelector('#page-body');
      const form = host?.querySelector('#room-form');
      if (form) {
        form.outerHTML = roomForm();
        host.querySelector('#room-form').addEventListener('submit', saveRoom);
      }
    }
    if (['toggle-menu','close-menu'].includes(action.dataset.action)) renderApp();
  }
});
