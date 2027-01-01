import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase.js';

const categories = [
  ['work', 'Travaux'],
  ['repair', 'Réparation'],
  ['maintenance', 'Entretien'],
  ['purchase', 'Achat'],
  ['incident', 'Incident'],
  ['improvement', 'Amélioration'],
  ['other', 'Autre']
];

let entriesCache = [];
let editingEntryId = null;

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function dateLabel(value) {
  if (!value) return 'Date non renseignée';
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'long', year:'numeric'}).format(date);
}

function categoryLabel(value) {
  return categories.find(([key]) => key === value)?.[1] || 'Autre';
}

function formatAmount(value) {
  return new Intl.NumberFormat('fr-FR', {style:'currency', currency:'EUR'}).format(Number(value) || 0);
}

function entryForm(item = {}) {
  const today = new Date().toISOString().slice(0, 10);
  return `
    <form id="journal-form" class="journal-form">
      <section class="panel form-panel">
        <div class="form-section-heading">
          <div><p class="eyebrow">${editingEntryId ? 'MODIFICATION' : 'NOUVELLE ENTRÉE'}</p><h3>${editingEntryId ? 'Modifier l’événement' : 'Ajouter au journal'}</h3></div>
          ${editingEntryId ? '<span class="soft-tag">Édition</span>' : ''}
        </div>
        <div class="form-grid">
          <label class="form-field"><span>Événement *</span><input name="title" required maxlength="120" value="${escapeHtml(item.title || '')}" placeholder="Ex. Remplacement du chauffe-eau"></label>
          <label class="form-field"><span>Catégorie</span><select name="category">${categories.map(([key,label]) => `<option value="${key}" ${(item.category || 'maintenance') === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
          <label class="form-field"><span>Date *</span><input name="date" type="date" required value="${escapeHtml(item.date || today)}"></label>
          <label class="form-field"><span>Coût (€) — facultatif</span><input name="cost" type="number" min="0" step="0.01" inputmode="decimal" value="${escapeHtml(item.cost ?? '')}" placeholder="0,00"></label>
        </div>
        <label class="form-field full-field"><span>Description / notes</span><textarea name="description" rows="3" maxlength="2000" placeholder="Détails, intervenant, référence, résultat…">${escapeHtml(item.description || '')}</textarea></label>
        <div class="journal-form-actions">
          <p id="journal-save-message" class="save-message" aria-live="polite">${editingEntryId ? 'Modifiez les informations puis enregistrez.' : 'Conservez une trace des événements importants de votre logement.'}</p>
          <div><button class="secondary-btn" type="button" data-action="cancel-journal-edit">${editingEntryId ? 'Annuler' : 'Effacer'}</button> <button class="primary-btn" type="submit">${editingEntryId ? 'Enregistrer les modifications' : 'Ajouter au journal'}</button></div>
        </div>
      </section>
    </form>`;
}

function entryCard(item) {
  return `
    <article class="journal-card">
      <div class="journal-date"><strong>${escapeHtml(new Date(`${item.date}T12:00:00`).getDate())}</strong><span>${escapeHtml(new Intl.DateTimeFormat('fr-FR', {month:'short'}).format(new Date(`${item.date}T12:00:00`)))}</span><small>${escapeHtml(new Date(`${item.date}T12:00:00`).getFullYear())}</small></div>
      <div class="journal-card-main">
        <div class="journal-card-heading"><div><span class="journal-category">${escapeHtml(categoryLabel(item.category))}</span><h4>${escapeHtml(item.title || 'Événement sans titre')}</h4></div>${item.cost !== null && item.cost !== undefined && item.cost !== '' ? `<strong class="journal-cost">${formatAmount(item.cost)}</strong>` : ''}</div>
        ${item.description ? `<details class="mobile-card-details"><summary>Voir le descriptif</summary><p class="journal-description">${escapeHtml(item.description)}</p></details>` : ''}
        <div class="journal-card-actions"><button class="secondary-btn" type="button" data-action="edit-journal-entry" data-entry-id="${escapeHtml(item.id)}">Modifier</button><button class="danger-btn" type="button" data-action="delete-journal-entry" data-entry-id="${escapeHtml(item.id)}">Supprimer</button></div>
      </div>
    </article>`;
}

export async function renderJournal(session) {
  const host = document.querySelector('#page-body');
  if (!host) return;
  host.innerHTML = '<section class="panel loading-panel">Chargement du journal…</section>';
  editingEntryId = null;
  try {
    if (!session?.householdId) throw new Error('Aucun foyer actif dans votre session. Reconnectez-vous.');
    const snapshot = await getDocs(collection(db, 'households', session.householdId, 'journal'));
    if (!document.querySelector('#page-body') || !document.querySelector('#journal-form') && !document.querySelector('#page-body')) return;
    entriesCache = snapshot.docs.map(item => ({id:item.id, ...item.data()}))
      .sort((a,b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt?.seconds || '').localeCompare(String(a.createdAt?.seconds || '')));
    const totalCost = entriesCache.reduce((sum, item) => sum + (Number(item.cost) || 0), 0);
    host.innerHTML = `
      <section class="journal-summary">
        <div><strong>${entriesCache.length}</strong><span>événement${entriesCache.length > 1 ? 's' : ''} enregistré${entriesCache.length > 1 ? 's' : ''}</span></div>
        <div><strong>${formatAmount(totalCost)}</strong><span>coûts renseignés au total</span></div>
      </section>
      ${entryForm()}
      <section class="journal-list-section">
        <div class="panel-heading"><div><p class="eyebrow">HISTORIQUE DU LOGEMENT</p><h3>Les événements</h3></div><span class="soft-tag">${entriesCache.length} entrée${entriesCache.length > 1 ? 's' : ''}</span></div>
        ${entriesCache.length ? `<div class="journal-timeline">${entriesCache.map(entryCard).join('')}</div>` : '<div class="empty-journal"><div class="empty-illustration">☷</div><h4>Le journal est encore vide</h4><p>Ajoutez votre premier événement pour commencer à construire l’historique de votre logement.</p></div>'}
      </section>`;
    host.querySelector('#journal-form')?.addEventListener('submit', event => saveEntry(event, session));
  } catch (error) {
    host.innerHTML = `<section class="panel error-panel"><h3>Impossible de charger le journal</h3><p>${escapeHtml(error.message)}</p><button class="secondary-btn" data-action="retry-journal">Réessayer</button></section>`;
  }
}

async function saveEntry(event, session) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const message = form.querySelector('#journal-save-message');
  const raw = Object.fromEntries(new FormData(form).entries());
  raw.title = raw.title.trim();
  raw.description = raw.description.trim();
  raw.cost = raw.cost === '' ? null : Number(raw.cost);
  if (!raw.title || !raw.date) {
    message.textContent = 'Le titre et la date sont obligatoires.';
    message.className = 'save-message error';
    return;
  }
  if (raw.cost !== null && (!Number.isFinite(raw.cost) || raw.cost < 0)) {
    message.textContent = 'Le coût doit être un nombre positif ou nul.';
    message.className = 'save-message error';
    return;
  }
  button.disabled = true;
  button.textContent = 'Enregistrement…';
  message.textContent = 'Enregistrement dans votre foyer…';
  message.className = 'save-message';
  try {
    const ref = collection(db, 'households', session.householdId, 'journal');
    const payload = {...raw, updatedAt:serverTimestamp(), updatedBy:session.user?.uid || null};
    if (editingEntryId) {
      await updateDoc(doc(ref, editingEntryId), payload);
    } else {
      await addDoc(ref, {...payload, createdAt:serverTimestamp(), createdBy:session.user?.uid || null});
    }
    editingEntryId = null;
    await renderJournal(session);
  } catch (error) {
    message.textContent = `Enregistrement impossible : ${error.message}`;
    message.className = 'save-message error';
    button.disabled = false;
    button.textContent = editingEntryId ? 'Enregistrer les modifications' : 'Ajouter au journal';
  }
}

function editEntry(id, session) {
  const item = entriesCache.find(entry => entry.id === id);
  if (!item) return;
  editingEntryId = id;
  const host = document.querySelector('#page-body');
  const form = host?.querySelector('#journal-form');
  if (!form) return;
  form.outerHTML = entryForm(item);
  host.querySelector('#journal-form')?.addEventListener('submit', event => saveEntry(event, session));
  host.querySelector('#journal-form')?.scrollIntoView({behavior:'smooth', block:'start'});
}

async function deleteEntry(id, session) {
  const item = entriesCache.find(entry => entry.id === id);
  if (!item || !confirm(`Supprimer « ${item.title} » du journal ? Cette action est définitive.`)) return;
  try {
    await deleteDoc(doc(db, 'households', session.householdId, 'journal', id));
    await renderJournal(session);
  } catch (error) {
    alert(`Suppression impossible : ${error.message}`);
  }
}

export function handleJournalAction(action, session) {
  const type = action?.dataset?.action;
  const id = action?.dataset?.entryId;
  if (type === 'retry-journal') renderJournal(session);
  if (type === 'edit-journal-entry') editEntry(id, session);
  if (type === 'delete-journal-entry') deleteEntry(id, session);
  if (type === 'cancel-journal-edit') {
    editingEntryId = null;
    const host = document.querySelector('#page-body');
    const form = host?.querySelector('#journal-form');
    if (form) {
      form.outerHTML = entryForm();
      host.querySelector('#journal-form')?.addEventListener('submit', event => saveEntry(event, session));
    }
  }
}
