import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase.js';

let readings = [];
let editingId = null;
let meterFilter = 'all';

const types = [
  ['electricity', 'Électricité', 'kWh'],
  ['gas', 'Gaz', 'm³'],
  ['water', 'Eau', 'm³']
];
const typeLabel = type => types.find(item => item[0] === type)?.[1] || 'Compteur';
const unitFor = type => types.find(item => item[0] === type)?.[2] || '';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const dateLabel = value => {
  if (!value) return '—';
  const date = new Date(value + 'T12:00:00');
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('fr-FR').format(date);
};
const numberLabel = value => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(Number(value) || 0);
const todayKey = () => {
  const date = new Date();
  return date.getFullYear() + '-' + String(date.getMonth()+1).padStart(2,'0') + '-' + String(date.getDate()).padStart(2,'0');
};
function meterKey(item) {
  return [item.type || '', String(item.meterName || '').trim().toLocaleLowerCase('fr')].join('|');
}
function groupedReadings(items = readings) {
  const groups = new Map();
  items.forEach(item => {
    const key = meterKey(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });
  return [...groups.entries()].map(([key, entries]) => ({
    key,
    type: entries[0].type,
    name: entries[0].meterName,
    entries: entries.sort((a,b) => String(a.date).localeCompare(String(b.date)))
  })).sort((a,b) => typeLabel(a.type).localeCompare(typeLabel(b.type),'fr') || a.name.localeCompare(b.name,'fr'));
}
function readingForm(item = {}) {
  const selectedType = item.type || 'electricity';
  return `
    <form id="meter-reading-form" class="meter-reading-form">
      <section class="panel form-panel">
        <div class="form-section-heading"><div><p class="eyebrow">${editingId ? 'MODIFICATION' : 'NOUVEAU RELEVÉ'}</p><h3>${editingId ? 'Modifier le relevé' : 'Enregistrer un relevé'}</h3></div>${editingId ? '<span class="soft-tag">Édition</span>' : ''}</div>
        <div class="form-grid">
          <label class="form-field"><span>Type de compteur</span><select name="type">${types.map(([value,label]) => `<option value="${value}" ${selectedType===value?'selected':''}>${label}</option>`).join('')}</select></label>
          <label class="form-field"><span>Nom du compteur</span><input name="meterName" type="text" required maxlength="60" value="${esc(item.meterName || 'Compteur principal')}" placeholder="Ex. Compteur principal"></label>
          <label class="form-field"><span>Date du relevé</span><input name="date" type="date" required max="${todayKey()}" value="${esc(item.date || todayKey())}"></label>
          <label class="form-field"><span>Index relevé (<span data-meter-unit>${unitFor(selectedType)}</span>)</span><input name="index" type="number" required min="0" step="0.001" inputmode="decimal" value="${item.index ?? ''}" placeholder="Ex. 12540"></label>
        </div>
        <p class="meter-form-hint">Saisissez l’index affiché sur le compteur, et non la consommation de la période.</p>
        <div class="meter-form-actions"><p id="meter-save-message" class="save-message" aria-live="polite">${editingId ? 'Modifiez les informations puis enregistrez.' : 'La consommation sera calculée à partir du relevé précédent du même compteur.'}</p><div><button class="secondary-btn" type="button" data-action="cancel-meter-edit">${editingId ? 'Annuler' : 'Effacer'}</button> <button class="primary-btn" type="submit">${editingId ? 'Enregistrer les modifications' : 'Ajouter le relevé'}</button></div></div>
      </section>
    </form>`;
}
function periodConsumption(entries) {
  return entries.slice(1).map((item,index) => ({
    ...item,
    previous: entries[index],
    consumption: Number(item.index) - Number(entries[index].index)
  }));
}
function chartMarkup(group) {
  const deltas = periodConsumption(group.entries).slice(-12);
  if (!deltas.length) return '<p class="chart-empty">Ajoutez un second relevé pour afficher la consommation.</p>';
  const max = Math.max(1,...deltas.map(item => Math.max(0,item.consumption)));
  return '<div class="meter-chart">' + deltas.map(item => {
    const height = Math.max(3, Math.max(0,item.consumption) / max * 100);
    return `<div class="meter-chart-column" title="${esc(dateLabel(item.date))} : ${numberLabel(item.consumption)} ${unitFor(group.type)}"><div class="meter-chart-value">${numberLabel(item.consumption)}</div><div class="meter-chart-track"><i style="height:${height}%"></i></div><small>${esc(dateLabel(item.date).slice(0,5))}</small></div>`;
  }).join('') + '</div>';
}
function groupCard(group) {
  const entries = group.entries;
  const latest = entries[entries.length-1];
  const previous = entries.length > 1 ? entries[entries.length-2] : null;
  const latestUse = previous ? Number(latest.index)-Number(previous.index) : null;
  const deltas = periodConsumption(entries);
  const average = deltas.length ? deltas.reduce((sum,item)=>sum+item.consumption,0)/deltas.length : null;
  return `
    <article class="meter-card">
      <div class="meter-card-heading"><div><span class="meter-type-tag">${esc(typeLabel(group.type))}</span><h4>${esc(group.name)}</h4></div><span class="meter-reading-count">${entries.length} relevé(s)</span></div>
      <div class="meter-kpis">
        <div><span>Dernier index</span><strong>${numberLabel(latest.index)} <small>${unitFor(group.type)}</small></strong><small>Le ${dateLabel(latest.date)}</small></div>
        <div><span>Consommation récente</span><strong>${latestUse===null?'—':numberLabel(latestUse)} <small>${unitFor(group.type)}</small></strong><small>${previous?'Depuis le '+dateLabel(previous.date):'En attente d’un relevé'}</small></div>
        <div><span>Moyenne par période</span><strong>${average===null?'—':numberLabel(average)} <small>${unitFor(group.type)}</small></strong><small>Sur ${deltas.length} intervalle(s)</small></div>
      </div>
      <div class="meter-chart-wrap"><div class="meter-chart-heading"><b>Consommation entre les relevés</b><span>12 dernières périodes</span></div>${chartMarkup(group)}</div>
      <details class="meter-history"><summary>Historique des relevés (${entries.length})</summary>
        <div class="meter-table-wrap"><table class="meter-table"><thead><tr><th>Date</th><th>Index</th><th>Consommation</th><th>Actions</th></tr></thead><tbody>
        ${entries.slice().reverse().map(item => {
          const index = entries.findIndex(entry=>entry.id===item.id);
          const delta = index>0 ? Number(item.index)-Number(entries[index-1].index) : null;
          return `<tr><td>${dateLabel(item.date)}</td><td>${numberLabel(item.index)} ${unitFor(group.type)}</td><td>${delta===null?'—':numberLabel(delta)+' '+unitFor(group.type)}</td><td><div class="meter-row-actions"><button class="text-link" type="button" data-action="edit-meter-reading" data-reading-id="${esc(item.id)}">Modifier</button><button class="danger-btn" type="button" data-action="delete-meter-reading" data-reading-id="${esc(item.id)}">Supprimer</button></div></td></tr>`;
        }).join('')}
        </tbody></table></div>
      </details>
    </article>`;
}
export async function renderMeters(session) {
  const host = document.querySelector('#page-body');
  if (!host) return;
  host.innerHTML = '<section class="panel loading-panel">Chargement des relevés…</section>';
  editingId = null;
  try {
    const householdId = session.householdId;
    if (!householdId) throw new Error('Aucun foyer actif dans votre session. Reconnectez-vous.');
    const snapshot = await getDocs(collection(db,'households',householdId,'meterReadings'));
    if (!document.querySelector('#page-body')) return;
    readings = snapshot.docs.map(item=>({id:item.id,...item.data()})).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
    const groups = groupedReadings();
    const visible = meterFilter==='all' ? groups : groups.filter(group=>group.type===meterFilter);
    const total = readings.length;
    const activeMeters = groups.length;
    const currentMonth = todayKey().slice(0,7);
    const monthUse = groups.reduce((sum,group)=>{
      const entries=group.entries.filter(item=>String(item.date).slice(0,7)<=currentMonth);
      const deltas=periodConsumption(entries);
      return sum+deltas.filter(item=>String(item.date).slice(0,7)===currentMonth).reduce((s,item)=>s+Math.max(0,item.consumption),0);
    },0);
    host.innerHTML = `
      <section class="meter-summary-grid">
        <div><span>Compteurs suivis</span><strong>${activeMeters}</strong></div>
        <div><span>Relevés enregistrés</span><strong>${total}</strong></div>
        <div><span>Consommation relevée ce mois*</span><strong>${numberLabel(monthUse)}</strong><small>*Somme des index différenciés, unités non cumulables entre compteurs.</small></div>
      </section>
      ${readingForm()}
      <section class="meter-list-section">
        <div class="meter-list-heading"><div><p class="eyebrow">SUIVI DES CONSOMMATIONS</p><h3>Mes compteurs</h3></div><label class="meter-filter"><span>Afficher</span><select id="meter-filter"><option value="all" ${meterFilter==='all'?'selected':''}>Tous</option>${types.map(([value,label])=>`<option value="${value}" ${meterFilter===value?'selected':''}>${label}</option>`).join('')}</select></label></div>
        ${visible.length ? '<div class="meter-grid">'+visible.map(groupCard).join('')+'</div>' : '<div class="empty-meters"><div class="empty-illustration">⌁</div><h4>Aucun relevé pour ce filtre</h4><p>Enregistrez un index pour commencer le suivi de vos compteurs.</p></div>'}
      </section>
      <p class="meter-disclaimer">Les consommations sont calculées par différence entre deux index successifs d’un même compteur. Pour les compteurs d’eau et de gaz, les volumes sont exprimés en m³ ; l’électricité est exprimée en kWh.</p>`;
    host.querySelector('#meter-reading-form')?.addEventListener('submit',event=>saveReading(event,session));
    host.querySelector('#meter-filter')?.addEventListener('change',event=>{meterFilter=event.target.value;renderMeters(session);});
    host.querySelector('#meter-reading-form select[name="type"]')?.addEventListener('change',event=>{
      const unit=host.querySelector('[data-meter-unit]');
      if(unit)unit.textContent=unitFor(event.target.value);
    });
  } catch(error) {
    host.innerHTML = `<section class="panel error-panel"><h3>Impossible de charger les relevés</h3><p>${esc(error.message)}</p><button class="secondary-btn" data-action="retry-meters">Réessayer</button></section>`;
  }
}
async function saveReading(event,session) {
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),message=form.querySelector('#meter-save-message');
  const raw=Object.fromEntries(new FormData(form).entries());
  raw.meterName=(raw.meterName||'').trim();
  raw.index=raw.index===''?NaN:Number(raw.index);
  if(!raw.meterName){message.textContent='Le nom du compteur est obligatoire.';message.className='save-message error';form.elements.meterName.focus();return;}
  if(!Number.isFinite(raw.index)||raw.index<0){message.textContent='L’index doit être un nombre positif ou nul.';message.className='save-message error';form.elements.index.focus();return;}
  if(!raw.date||raw.date>todayKey()){message.textContent='Choisissez une date de relevé valide.';message.className='save-message error';form.elements.date.focus();return;}
  const key=meterKey(raw);
  const sequence=readings.filter(item=>meterKey(item)===key&&item.id!==editingId).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const before=sequence.filter(item=>item.date<=raw.date).at(-1);
  const after=sequence.find(item=>item.date>raw.date);
  if(before&&raw.index<Number(before.index)||after&&raw.index>Number(after.index)){
    message.textContent='Cet index est incohérent avec les relevés précédents ou suivants de ce compteur. Vérifiez la date et la valeur.';
    message.className='save-message error';form.elements.index.focus();return;
  }
  button.disabled=true;button.textContent='Enregistrement…';message.textContent='Enregistrement dans votre foyer…';message.className='save-message';
  try {
    const ref=collection(db,'households',session.householdId,'meterReadings');
    const payload={...raw,updatedAt:serverTimestamp(),updatedBy:session.user?.uid||null};
    if(editingId)await updateDoc(doc(ref,editingId),payload);
    else await addDoc(ref,{...payload,createdAt:serverTimestamp(),createdBy:session.user?.uid||null});
    editingId=null;await renderMeters(session);
  } catch(error) {
    message.textContent='Enregistrement impossible : '+error.message;message.className='save-message error';button.disabled=false;button.textContent=editingId?'Enregistrer les modifications':'Ajouter le relevé';
  }
}
export async function handleMeterAction(action,session) {
  const id=action.dataset.readingId;
  if(action.dataset.action==='retry-meters')return renderMeters(session);
  if(action.dataset.action==='cancel-meter-edit'){
    editingId=null;
    const host=document.querySelector('#page-body');
    const form=host?.querySelector('#meter-reading-form');
    if(form){form.outerHTML=readingForm();host.querySelector('#meter-reading-form')?.addEventListener('submit',event=>saveReading(event,session));}
    return;
  }
  if(action.dataset.action==='edit-meter-reading'){
    const item=readings.find(entry=>entry.id===id);if(!item)return;
    editingId=id;
    const host=document.querySelector('#page-body'),form=host?.querySelector('#meter-reading-form');if(!form)return;
    form.outerHTML=readingForm(item);
    host.querySelector('#meter-reading-form')?.addEventListener('submit',event=>saveReading(event,session));
    host.querySelector('#meter-reading-form')?.scrollIntoView({behavior:'smooth',block:'start'});
    return;
  }
  if(action.dataset.action==='delete-meter-reading'){
    const item=readings.find(entry=>entry.id===id);if(!item)return;
    if(!confirm('Supprimer ce relevé du '+dateLabel(item.date)+' ? Les consommations des périodes voisines seront recalculées.'))return;
    try{await deleteDoc(doc(db,'households',session.householdId,'meterReadings',id));await renderMeters(session);}
    catch(error){alert('Suppression impossible : '+error.message);}
  }
}
