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
function iconButton(label, icon, action, extra = '') {
  return `<button class="icon-btn ${extra}" type="button" aria-label="${label}" data-action="${action}">${icon}</button>`;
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
function pageContent() {
  if (active === 'dashboard') return dashboard();
  const [title, description] = titles[active];
  return `<section class="module-intro"><div class="module-symbol">${modules.find(m => m.id === active).icon}</div><div><p class="eyebrow">MODULE HOME MANAGER</p><h2>${title}</h2><p class="muted">${description}</p></div></section><section class="panel module-placeholder"><div class="empty-illustration">${modules.find(m => m.id === active).icon}</div><h3>Votre espace ${title.toLowerCase()}</h3><p>Ce module sera développé dans une prochaine étape. Sa structure est déjà intégrée à Home Manager.</p><button class="secondary-btn" data-page="dashboard">Retour au tableau de bord</button></section>`;
}
export function renderApp(session = {}) {
  applyTheme(getTheme());
  window.homeManagerSession = session;
  document.querySelector('#app').innerHTML = `
    <div class="app-shell">
      <aside class="sidebar ${sidebarOpen ? 'open' : ''}" id="sidebar">
        <a class="brand" href="#" data-page="dashboard"><span class="brand-mark">⌂</span><span><b>home<span>manager</span></b><small>LA MAISON BIEN ORGANISÉE</small></span></a>
        <div class="house-switch"><span class="house-avatar">⌂</span><span><b>Mon logement</b><small>Espace personnel</small></span><span class="chevron">⌄</span></div>
        <nav>${navGroup('home', 'MA MAISON')}${navGroup('suivi', 'GESTION & SUIVI')}${navGroup('organisation', 'ESPACE & OUTILS')}</nav>
        <div class="sidebar-bottom"><div class="sync-state"><span class="status-dot"></span><span><b>Mode local</b><small>Firebase à configurer</small></span></div><small class="version">HOME MANAGER · V0.1.0</small></div>
      </aside>
      <div class="sidebar-backdrop ${sidebarOpen ? 'visible' : ''}" data-action="close-menu"></div>
      <main class="main-area">
        <header class="topbar"><div class="topbar-left"><button class="icon-btn menu-btn" data-action="toggle-menu" aria-label="Ouvrir le menu">☰</button><span class="breadcrumb">Mon espace <b>/</b> ${titles[active][0]}</span></div><div class="topbar-actions"><span class="connection-label"><span class="status-dot"></span> Espace personnel</span><button class="theme-btn" data-action="theme" aria-label="Changer le thème">◐ <span>Thème</span></button><button class="avatar" data-page="foyer" aria-label="Membres du foyer">HM</button></div></header>
        <div class="page-content"><div class="page-heading"><div><h1>${titles[active][0]}</h1><p>${titles[active][1]}</p></div></div><div id="page-body">${pageContent()}</div><footer>Home Manager <span>·</span> Votre maison, simplement organisée.</footer></div>
      </main>
    </div>`;
  const today = document.querySelector('#today');
  if (today) today.textContent = new Intl.DateTimeFormat('fr-FR', {weekday:'long', day:'numeric', month:'long', year:'numeric'}).format(new Date());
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
    if (['toggle-menu','close-menu'].includes(action.dataset.action)) renderApp();
  }
});
