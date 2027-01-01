import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase.js';

const categories = [
  ['invoice', 'Facture'],
  ['warranty', 'Garantie'],
  ['manual', 'Notice'],
  ['contract', 'Contrat'],
  ['quote', 'Devis'],
  ['diagnostic', 'Diagnostic'],
  ['insurance', 'Assurance'],
  ['tax', 'Impôts / taxes'],
  ['other', 'Autre']
];

let documentsCache = [];
let equipmentOptions = [];
let editingDocumentId = null;

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function dateLabel(value) {
  if (!value) return '—';
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('fr-FR').format(date);
}

function categoryLabel(value) {
  return categories.find(([key]) => key === value)?.[1] || 'Autre';
}

function documentForm(item = {}) {
  return `
    <form id="document-form" class="document-form">
      <section class="panel form-panel">
        <div class="form-section-heading">
          <div><p class="eyebrow">${editingDocumentId ? 'MODIFICATION' : 'NOUVEAU DOCUMENT'}</p><h3>${editingDocumentId ? 'Modifier le document' : 'Ajouter un document'}</h3></div>
          ${editingDocumentId ? '<span class="soft-tag">Édition</span>' : ''}
        </div>
        <div class="form-grid">
          <label class="form-field"><span>Nom du document *</span><input name="title" required maxlength="120" value="${escapeHtml(item.title || '')}" placeholder="Ex. Facture chaudière"></label>
          <label class="form-field"><span>Catégorie</span><select name="category">${categories.map(([key,label]) => `<option value="${key}" ${(item.category || 'other') === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
          <label class="form-field"><span>Date du document</span><input name="documentDate" type="date" value="${escapeHtml(item.documentDate || '')}"></label>
          <label class="form-field"><span>Date d’expiration / échéance</span><input name="expiryDate" type="date" value="${escapeHtml(item.expiryDate || '')}"></label>
          <label class="form-field"><span>Équipement associé</span><select name="equipmentId"><option value="">Aucun équipement associé</option>${equipmentOptions.map(equipment=>`<option value="${escapeHtml(equipment.id)}" ${item.equipmentId===equipment.id?'selected':''}>${escapeHtml(equipment.name||'Équipement sans nom')}</option>`).join('')}</select></label>
        </div>
        <label class="form-field full-field"><span>Notes et référence</span><textarea name="notes" rows="3" maxlength="1500" placeholder="Numéro de contrat, organisme, emplacement du document papier…">${escapeHtml(item.notes || '')}</textarea></label>
        <div class="document-form-actions">
          <p id="document-save-message" class="save-message" aria-live="polite">${editingDocumentId ? 'Modifiez les informations puis enregistrez.' : 'Pour cette version, seules les informations du document sont enregistrées, pas le fichier.'}</p>
          <div><button class="secondary-btn" type="button" data-action="cancel-document-edit">${editingDocumentId ? 'Annuler' : 'Effacer'}</button> <button class="primary-btn" type="submit">${editingDocumentId ? 'Enregistrer les modifications' : 'Ajouter le document'}</button></div>
        </div>
      </section>
    </form>`;
}

function documentCard(item) {
  const expired = item.expiryDate && item.expiryDate < new Date().toISOString().slice(0, 10);
  return `
    <article class="document-card" data-search-id="${escapeHtml(item.id)}">
      <div class="document-card-icon">▧</div>
      <div class="document-card-main">
        <div class="document-card-heading"><div><span class="document-category">${escapeHtml(categoryLabel(item.category))}</span><h4>${escapeHtml(item.title || 'Document sans titre')}</h4></div>
          ${item.expiryDate ? `<span class="document-expiry ${expired ? 'is-expired' : ''}">${expired ? 'Expiré' : 'Échéance'} : ${dateLabel(item.expiryDate)}</span>` : ''}
        </div>
        <div class="document-meta"><span>Document : ${dateLabel(item.documentDate)}</span>${item.equipmentId && equipmentOptions.find(equipment=>equipment.id===item.equipmentId) ? `<span>Équipement : ${escapeHtml(equipmentOptions.find(equipment=>equipment.id===item.equipmentId).name)}</span>` : ''}</div>
        ${item.notes ? `<details class="mobile-card-details"><summary>Voir les notes et références</summary><p class="document-notes">${escapeHtml(item.notes)}</p></details>` : ''}
      </div>
      <div class="document-card-actions">
        <button class="secondary-btn" type="button" data-action="edit-document" data-document-id="${escapeHtml(item.id)}">Modifier</button>
        <button class="danger-btn" type="button" data-action="delete-document" data-document-id="${escapeHtml(item.id)}">Supprimer</button>
      </div>
    </article>`;
}

export async function renderDocuments(session) {
  const host = document.querySelector('#page-body');
  if (!host) return;
  host.innerHTML = '<section class="panel loading-panel">Chargement des documents…</section>';
  editingDocumentId = null;
  try {
    if (!session?.householdId) throw new Error('Aucun foyer actif dans votre session. Reconnectez-vous.');
    const [snapshot, equipmentSnapshot] = await Promise.all([
      getDocs(collection(db, 'households', session.householdId, 'documents')),
      getDocs(collection(db, 'households', session.householdId, 'equipment'))
    ]);
    if (!document.querySelector('#page-body')) return;
    equipmentOptions = equipmentSnapshot.docs.map(item => ({id:item.id, ...item.data()}))
      .sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'fr'));
    documentsCache = snapshot.docs.map(item => ({id:item.id, ...item.data()}))
      .sort((a,b) => String(b.documentDate || '').localeCompare(String(a.documentDate || '')) || String(a.title || '').localeCompare(String(b.title || ''), 'fr'));
    const upcoming = documentsCache.filter(item => item.expiryDate && item.expiryDate >= new Date().toISOString().slice(0,10)).length;
    host.innerHTML = `
      <section class="document-summary">
        <div><strong>${documentsCache.length}</strong><span>document${documentsCache.length > 1 ? 's' : ''} enregistré${documentsCache.length > 1 ? 's' : ''}</span></div>
        <div><strong>${upcoming}</strong><span>échéance${upcoming > 1 ? 's' : ''} renseignée${upcoming > 1 ? 's' : ''}</span></div>
      </section>
      ${documentForm()}
      <section class="document-list-section">
        <div class="panel-heading"><div><p class="eyebrow">ARCHIVES DU FOYER</p><h3>Mes documents</h3></div><span class="soft-tag">${documentsCache.length} élément${documentsCache.length > 1 ? 's' : ''}</span></div>
        ${documentsCache.length ? `<div class="document-grid">${documentsCache.map(documentCard).join('')}</div>` : '<div class="empty-documents"><div class="empty-illustration">▧</div><h4>Aucun document enregistré</h4><p>Ajoutez vos factures, garanties, contrats, notices et diagnostics pour les retrouver facilement.</p></div>'}
      </section>`;
    host.querySelector('#document-form')?.addEventListener('submit', event => saveDocument(event, session));
  } catch (error) {
    host.innerHTML = `<section class="panel error-panel"><h3>Impossible de charger les documents</h3><p>${escapeHtml(error.message)}</p><button class="secondary-btn" data-action="retry-documents">Réessayer</button></section>`;
  }
}

async function saveDocument(event, session) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const message = form.querySelector('#document-save-message');
  const raw = Object.fromEntries(new FormData(form).entries());
  raw.title = raw.title.trim();
  raw.notes = raw.notes.trim();
  if (!raw.title) {
    message.textContent = 'Le nom du document est obligatoire.';
    message.className = 'save-message error';
    form.elements.title.focus();
    return;
  }
  if (raw.documentDate && raw.expiryDate && raw.expiryDate < raw.documentDate) {
    message.textContent = 'La date d’échéance ne peut pas précéder la date du document.';
    message.className = 'save-message error';
    return;
  }
  button.disabled = true;
  button.textContent = 'Enregistrement…';
  message.textContent = 'Enregistrement dans votre foyer…';
  message.className = 'save-message';
  try {
    const ref = collection(db, 'households', session.householdId, 'documents');
    const payload = {...raw, updatedAt:serverTimestamp(), updatedBy:session.user?.uid || null};
    if (editingDocumentId) {
      await updateDoc(doc(ref, editingDocumentId), payload);
    } else {
      await addDoc(ref, {...payload, createdAt:serverTimestamp(), createdBy:session.user?.uid || null});
    }
    editingDocumentId = null;
    await renderDocuments(session);
  } catch (error) {
    message.textContent = `Enregistrement impossible : ${error.message}`;
    message.className = 'save-message error';
    button.disabled = false;
    button.textContent = editingDocumentId ? 'Enregistrer les modifications' : 'Ajouter le document';
  }
}

function editDocument(id, session) {
  const item = documentsCache.find(document => document.id === id);
  if (!item) return;
  editingDocumentId = id;
  const host = document.querySelector('#page-body');
  const form = host?.querySelector('#document-form');
  if (!form) return;
  form.outerHTML = documentForm(item);
  host.querySelector('#document-form')?.addEventListener('submit', event => saveDocument(event, session));
  host.querySelector('#document-form')?.scrollIntoView({behavior:'smooth', block:'start'});
}

async function deleteDocument(id, session) {
  const item = documentsCache.find(document => document.id === id);
  if (!item || !confirm(`Supprimer « ${item.title} » du registre ? Cette action est définitive.`)) return;
  try {
    await deleteDoc(doc(db, 'households', session.householdId, 'documents', id));
    await renderDocuments(session);
  } catch (error) {
    alert(`Suppression impossible : ${error.message}`);
  }
}

export function handleDocumentAction(action, session) {
  const type = action?.dataset?.action;
  const id = action?.dataset?.documentId;
  if (type === 'retry-documents') renderDocuments(session);
  if (type === 'edit-document') editDocument(id, session);
  if (type === 'delete-document') deleteDocument(id, session);
  if (type === 'cancel-document-edit') {
    editingDocumentId = null;
    const host = document.querySelector('#page-body');
    const form = host?.querySelector('#document-form');
    if (form) {
      form.outerHTML = documentForm();
      host.querySelector('#document-form')?.addEventListener('submit', event => saveDocument(event, session));
    }
  }
}
