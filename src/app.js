import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, setDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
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
let roomsCache = [];
let editingRoomId = null;
let equipmentCache = [];
let equipmentRooms = [];
let editingEquipmentId = null;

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
          <div class="room-card-icon">▦</div><div class="room-card-main"><h4>${escapeHtml(room.name || 'Pièce sans nom')}</h4><p>${escapeHtml(roomTypeLabel(room.type))}</p><div class="room-meta">${room.area !== null && room.area !== undefined && room.area !== '' ? `<span>${escapeHtml(room.area)} m²</span>` : ''}${room.floor ? `<span>${escapeHtml(room.floor)}</span>` : ''}</div>${room.notes ? `<p class="room-notes">${escapeHtml(room.notes)}</p>` : ''}</div>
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
          ${field('Nom de l’équipement', 'name', item.name || '', 'text', 'required maxlength="100" placeholder="Ex. Réfrigérateur") }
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
    const [equipmentSnapshot, roomSnapshot] = await Promise.all([
      getDocs(collection(db, 'households', householdId, 'equipment')),
      getDocs(collection(db, 'households', householdId, 'rooms'))
    ]);
    if (!document.querySelector('#page-body')) return;
    equipmentRooms = roomSnapshot.docs.map(item => ({id:item.id, ...item.data()})).sort((x,y) => String(x.name || '').localeCompare(String(y.name || ''), 'fr'));
    equipmentCache = equipmentSnapshot.docs.map(item => ({id:item.id, ...item.data()})).sort((x,y) => String(x.name || '').localeCompare(String(y.name || ''), 'fr'));
    const roomName = id => equipmentRooms.find(room => room.id === id)?.name || '';
    host.innerHTML = `
      <section class="equipment-summary"><div><strong>${equipmentCache.length}</strong><span>${equipmentCache.length > 1 ? 'équipements enregistrés' : 'équipement enregistré'}</span></div><p class="muted">L’inventaire est partagé avec les membres de votre foyer.</p></section>
      ${equipmentForm()}
      <section class="equipment-list-section"><div class="panel-heading"><div><p class="eyebrow">INVENTAIRE DU FOYER</p><h3>Vos équipements</h3></div><span class="soft-tag">${equipmentCache.length} ${equipmentCache.length > 1 ? 'éléments' : 'élément'}</span></div>
      ${equipmentCache.length ? `<div class="equipment-grid">${equipmentCache.map(item => `
        <article class="equipment-card">
          <div class="equipment-card-icon">⌘</div><div class="equipment-card-main"><h4>${escapeHtml(item.name || 'Équipement sans nom')}</h4><p>${escapeHtml(equipmentCategoryLabel(item.category))}</p>
          <div class="equipment-meta">${roomName(item.roomId) ? `<span>⌂ ${escapeHtml(roomName(item.roomId))}</span>` : ''}${item.brand ? `<span>${escapeHtml(item.brand)}${item.model ? ' · ' + escapeHtml(item.model) : ''}</span>` : item.model ? `<span>${escapeHtml(item.model)}</span>` : ''}${item.purchaseDate ? `<span>Achat : ${escapeHtml(item.purchaseDate)}</span>` : ''}${item.warrantyEnd ? `<span>Garantie : ${escapeHtml(item.warrantyEnd)}</span>` : ''}</div>
          ${item.serialNumber ? `<p class="equipment-detail">N° de série : ${escapeHtml(item.serialNumber)}</p>` : ''}${item.notes ? `<p class="equipment-notes">${escapeHtml(item.notes)}</p>` : ''}</div>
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
  if (!item || !confirm(`Supprimer l’équipement « ${item.name} » ? Cette action est définitive.`)) return;
  try {
    await deleteDoc(doc(db, 'households', currentSession.householdId, 'equipment', id));
    await renderEquipements();
  } catch (error) {
    alert(`Suppression impossible : ${error.message}`);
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
  if (active === 'logement' || active === 'pieces' || active === 'equipements') return '';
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
  if (active === 'pieces') renderPieces();
  if (active === 'equipements') renderEquipements();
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
    if (action.dataset.action === 'retry-rooms') renderPieces();
    if (action.dataset.action === 'retry-equipment') renderEquipements();
    if (action.dataset.action === 'edit-equipment') editEquipment(action.dataset.equipmentId);
    if (action.dataset.action === 'delete-equipment') deleteEquipment(action.dataset.equipmentId);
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
