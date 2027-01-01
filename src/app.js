import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase.js';

const modules = [
  { id: 'dashboard', label: 'Vue d’ensemble', icon: '⌂', group: 'home' },
  { id: 'logement', label: 'Mon logement', icon: '▦', group: 'home' },
  { id: 'pieces', label: 'Pièces', icon: '▤', group: 'home' },
  { id: 'equipements', label: 'Équipements', icon: '⌘', group: 'home' },
  { id: 'entretien', label: 'Entretien & tâches', icon: '✓', group: 'suivi' },
  { id: 'budget', label: 'Budget & dépenses', icon: '€', group: 'suivi' },
  { id: 'travaux', label: 'Travaux & projets', icon: '⚒', group: 'suivi' },
  { id: 'documents', label: 'Documents', icon: '▧', group: 'suivi' },
  { id: 'journal', label: 'Journal de la maison', icon: '☷', group: 'suivi' },
  { id: 'foyer', label: 'Membres du foyer', icon: '♙', group: 'organisation' },
  { id: 'statistiques', label: 'Statistiques', icon: '▥', group: 'organisation' },
  { id: 'parametres', label: 'Paramètres', icon: '⚙', group: 'organisation' }
];

const titles = {
  dashboard: ['Vue d’ensemble', 'Retrouvez les informations essentielles de votre maison.'],
  logement: ['Mon logement', 'Les informations générales de votre habitation.'],
  pieces: ['Pièces', 'Organisez les espaces de votre logement.'],
  equipements: ['Équipements', 'Inventaire, garanties et suivi de vos équipements.'],
  entretien: ['Entretien & tâches', 'Planifiez et suivez les tâches de la maison.'],
  budget: ['Budget & dépenses', 'Centralisez les dépenses liées au logement.'],
  travaux: ['Travaux & projets', 'Préparez et suivez vos projets.'],
  documents: ['Documents', 'Retrouvez vos documents importants au même endroit.'],
  journal: ['Journal de la maison', 'Gardez une trace de la vie de votre logement.'],
  foyer: ['Membres du foyer', 'Gérez les personnes et leurs accès.'],
  statistiques: ['Statistiques', 'Suivez les indicateurs de votre logement.'],
  parametres: ['Paramètres', 'Personnalisez votre application.']
};

let active = 'dashboard';
let sidebarOpen = false;
let currentSession = {};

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
function dashboard() {
  return `
    <section class="welcome-row">
      <div><p class="eyebrow">VOTRE ESPACE MAISON</p><h2>Bienvenue chez vous <span>✦</span></h2><p class="muted">Tout ce qui concerne votre logement, au même endroit.</p></div>
      <div class="date-chip" id="today"></div>
    </section>
    <section class="stats-grid">
      <article class="stat-card"><div class="stat-top"><span>Pièces</span><span class="stat-icon">▦</span></div><strong>—</strong><small>À renseigner</small></article>
      <article class="stat-card"><div class="stat-top"><span>Équipements</span><span class="stat-icon">⌘</span></div><strong>—</strong><small>À inventorier</small></article>
      <article class="stat-card"><div class="stat-top"><span>Tâches à venir</span><span class="stat-icon">✓</span></div><strong>—</strong><small>À planifier</small></article>
      <article class="stat-card"><div class="stat-top"><span>Dépenses du mois</span><span class="stat-icon">€</span></div><strong>—</strong><small>À suivre</small></article>
    </section>
    <section class="dashboard-grid">
      <article class="panel overview-panel"><div class="panel-heading"><div><p class="eyebrow">VOTRE LOGEMENT</p><h3>Ma maison</h3></div><span class="soft-tag">À configurer</span></div><div class="empty-state"><div class="empty-illustration">⌂</div><h4>Commençons par votre logement</h4><p>Ajoutez les informations principales pour construire votre espace maison.</p><button class="primary-btn" data-page="logement">Configurer mon logement <span>→</span></button></div></article>
      <article class="panel quick-panel"><div class="panel-heading"><div><p class="eyebrow">ACCÈS RAPIDE</p><h3>Raccourcis</h3></div></div><div class="quick-links">
        <button data-page="entretien"><span class="quick-icon">✓</span><span><b>Ajouter une tâche</b><small>Entretien et rappels</small></span><i>→</i></button>
        <button data-page="equipements"><span class="quick-icon">⌘</span><span><b>Ajouter un équipement</b><small>Inventaire de la maison</small></span><i>→</i></button>
        <button data-page="budget"><span class="quick-icon">€</span><span><b>Enregistrer une dépense</b><small>Suivi du budget</small></span><i>→</i></button>
        <button data-page="documents"><span class="quick-icon">▧</span><span><b>Ajouter un document</b><small>Factures et justificatifs</small></span><i>→</i></button>
      </div></article>
    </section>
    <section class="panel next-panel"><div class="panel-heading"><div><p class="eyebrow">ORGANISATION</p><h3>Votre espace est prêt à être configuré</h3></div></div><p class="muted">Les modules sont en place. Les formulaires, les données et les synchronisations Firebase seront ajoutés progressivement.</p></section>`;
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
  if (active === 'dashboard') return dashboard();
  if (active === 'logement') return '';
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
        <header class="topbar"><div class="topbar-left"><button class="icon-btn menu-btn" data-action="toggle-menu" aria-label="Ouvrir le menu">☰</button><span class="breadcrumb">Mon espace <b>/</b> ${titles[active][0]}</span></div><div class="topbar-actions"><span class="connection-label"><span class="status-dot"></span> Espace personnel</span><button class="theme-btn" data-action="theme" aria-label="Changer le thème">◐ <span>Thème</span></button><button class="avatar" data-page="foyer" aria-label="Membres du foyer">HM</button></div></header>
        <div class="page-content"><div class="page-heading"><div><h1>${titles[active][0]}</h1><p>${titles[active][1]}</p></div></div><div id="page-body">${pageContent()}</div><footer>Home Manager <span>·</span> Votre maison, simplement organisée.</footer></div>
      </main>
    </div>`;
  const today = document.querySelector('#today');
  if (today) today.textContent = new Intl.DateTimeFormat('fr-FR', {weekday:'long', day:'numeric', month:'long', year:'numeric'}).format(new Date());
  if (active === 'logement') renderLogement();
}
document.addEventListener('click', event => {
  const page = event.target.closest('[data-page]');
  const action = event.target.closest('[data-action]');
  if (page) {
    event.preventDefault();
    active = page.dataset.page;
    sidebarOpen = false;
    renderApp();
  }
  if (action) {
    if (action.dataset.action === 'toggle-menu') sidebarOpen = !sidebarOpen;
    if (action.dataset.action === 'close-menu') sidebarOpen = false;
    if (action.dataset.action === 'theme') {
      const current = getTheme();
      applyTheme(current === 'dark' ? 'light' : current === 'light' ? 'system' : 'dark');
    }
    if (action.dataset.action === 'retry-home') renderLogement();
    if (['toggle-menu','close-menu'].includes(action.dataset.action)) renderApp();
  }
});
