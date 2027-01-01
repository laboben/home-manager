import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase.js';

let projects = [];
let editingId = null;
const categories = [['renovation','Rénovation'],['interior','Aménagement / décoration'],['energy','Énergie'],['exterior','Extérieur / jardin'],['equipment','Équipement'],['other','Autre']];
const statuses = [['planned','À préparer'],['in_progress','En cours'],['paused','En pause'],['completed','Terminé'],['cancelled','Abandonné']];
const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const euro = value => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(Number(value)||0);
const dateLabel = value => value ? new Intl.DateTimeFormat('fr-FR').format(new Date(value+'T12:00:00')) : 'Non définie';
const options = (list, selected) => list.map(([v,t]) => '<option value="'+v+'" '+(selected===v?'selected':'')+'>'+t+'</option>').join('');
const statusLabel = value => (statuses.find(x=>x[0]===value)||statuses[0])[1];

function projectForm(item = {}) {
  return '<form id="project-form" class="project-form"><section class="panel form-panel"><div class="form-section-heading"><div><p class="eyebrow">'+(editingId?'MODIFICATION':'NOUVEAU PROJET')+'</p><h3>'+(editingId?'Modifier le projet':'Préparer un projet')+'</h3></div></div><div class="form-grid">'+
    '<label class="form-field"><span>Nom du projet</span><input name="title" required maxlength="120" value="'+esc(item.title)+'" placeholder="Ex. Rénover la salle de bains"></label>'+
    '<label class="form-field"><span>Catégorie</span><select name="category">'+options(categories,item.category||'renovation')+'</select></label>'+
    '<label class="form-field"><span>Statut</span><select name="status">'+options(statuses,item.status||'planned')+'</select></label>'+
    '<label class="form-field"><span>Priorité</span><select name="priority">'+options([['low','Basse'],['normal','Normale'],['high','Haute']],item.priority||'normal')+'</select></label>'+
    '<label class="form-field"><span>Date de début prévue</span><input name="startDate" type="date" value="'+esc(item.startDate)+'"></label>'+
    '<label class="form-field"><span>Date de fin prévue</span><input name="endDate" type="date" value="'+esc(item.endDate)+'"></label>'+
    '<label class="form-field"><span>Budget prévisionnel (€)</span><input name="budget" type="number" min="0" step="0.01" inputmode="decimal" value="'+esc(item.budget)+'" placeholder="0,00"></label>'+
    '<label class="form-field"><span>Dépenses engagées (€)</span><input name="spent" type="number" min="0" step="0.01" inputmode="decimal" value="'+esc(item.spent ?? 0)+'"></label>'+
    '</div><label class="form-field full-field"><span>Description / notes</span><textarea name="notes" rows="3" maxlength="2000" placeholder="Objectifs, artisans, matériaux, points à prévoir…">'+esc(item.notes)+'</textarea></label>'+
    '<div class="project-form-actions"><p id="project-message" class="save-message" aria-live="polite">Les projets sont partagés avec les membres du foyer.</p><div><button class="secondary-btn" type="button" data-action="cancel-project">Annuler</button> <button class="primary-btn" type="submit">'+(editingId?'Enregistrer les modifications':'Ajouter le projet')+'</button></div></div></section></form>';
}
function projectCard(item) {
  const budget=Number(item.budget)||0, spent=Number(item.spent)||0;
  const percent=budget>0?Math.min(100,Math.round(spent/budget*100)):0;
  const remaining=budget-spent;
  return '<article class="project-card" data-search-id="'+esc(item.id)+'"><div class="project-card-top"><div><span class="project-category">'+esc((categories.find(x=>x[0]===item.category)||categories[5])[1])+'</span><h4>'+esc(item.title||'Projet sans nom')+'</h4></div><span class="project-status status-'+esc(item.status||'planned')+'">'+esc(statusLabel(item.status))+'</span></div>'+
    '<div class="project-dates"><span>Début : '+dateLabel(item.startDate)+'</span><span>Fin : '+dateLabel(item.endDate)+'</span></div>'+
    '<div class="project-budget"><div><span>Budget prévu</span><strong>'+euro(budget)+'</strong></div><div><span>Dépensé</span><strong>'+euro(spent)+'</strong></div><div><span>'+(remaining>=0?'Restant':'Dépassement')+'</span><strong class="'+(remaining<0?'over-budget':'')+'">'+euro(Math.abs(remaining))+'</strong></div></div>'+
    (budget>0?'<div class="project-progress"><div><span>Consommation du budget</span><b>'+percent+' %</b></div><div class="progress-track"><span style="width:'+percent+'%"></span></div></div>':'')+
    (item.notes?'<details class="mobile-card-details"><summary>Voir les notes du projet</summary><p class="project-notes">'+esc(item.notes)+'</p></details>':'')+
    '<div class="project-card-actions"><button class="secondary-btn" type="button" data-action="edit-project" data-id="'+esc(item.id)+'">Modifier</button><button class="danger-btn" type="button" data-action="delete-project" data-id="'+esc(item.id)+'">Supprimer</button></div></article>';
}
export async function renderProjects(session) {
  const host=document.querySelector('#page-body'); if(!host)return;
  host.innerHTML='<section class="panel loading-panel">Chargement des projets…</section>'; editingId=null;
  try {
    if(!session?.householdId)throw new Error('Aucun foyer actif. Reconnectez-vous.');
    const snap=await getDocs(collection(db,'households',session.householdId,'projects'));
    if(!document.querySelector('#page-body'))return;
    projects=snap.docs.map(x=>({id:x.id,...x.data()})).sort((a,b)=>String(b.updatedAt?.seconds||0).localeCompare(String(a.updatedAt?.seconds||0)));
    const active=projects.filter(x=>!['completed','cancelled'].includes(x.status));
    const totalBudget=active.reduce((s,x)=>s+(Number(x.budget)||0),0), totalSpent=active.reduce((s,x)=>s+(Number(x.spent)||0),0);
    host.innerHTML='<section class="project-summary"><div><strong>'+projects.length+'</strong><span>Projets enregistrés</span></div><div><strong>'+active.length+'</strong><span>Projets actifs</span></div><div><strong>'+euro(totalSpent)+'</strong><span>Dépenses engagées</span></div><div><strong>'+euro(totalBudget)+'</strong><span>Budget prévu actif</span></div></section>'+
      projectForm({})+'<section class="project-list-section"><div class="panel-heading"><div><p class="eyebrow">SUIVI DES TRAVAUX</p><h3>Vos projets</h3></div><span class="soft-tag">'+projects.length+' projet(s)</span></div>'+
      (projects.length?'<div class="project-grid">'+projects.map(projectCard).join('')+'</div>':'<div class="empty-projects"><div class="empty-illustration">⚒</div><h4>Aucun projet pour le moment</h4><p>Créez un projet pour préparer vos prochains travaux ou aménagements.</p></div>')+'</section>';
    host.querySelector('#project-form').addEventListener('submit',e=>saveProject(e,session));
  } catch(error) {
    host.innerHTML='<section class="panel error-panel"><h3>Impossible de charger les projets</h3><p>'+esc(error.message)+'</p><button class="secondary-btn" data-action="retry-projects">Réessayer</button></section>';
  }
}
async function saveProject(event,session) {
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('[type="submit"]'),message=form.querySelector('#project-message');
  const raw=Object.fromEntries(new FormData(form).entries());
  raw.title=(raw.title||'').trim();raw.notes=(raw.notes||'').trim();
  raw.budget=raw.budget===''?0:Number(raw.budget);raw.spent=raw.spent===''?0:Number(raw.spent);
  if(!raw.title||!Number.isFinite(raw.budget)||raw.budget<0||!Number.isFinite(raw.spent)||raw.spent<0){message.textContent='Renseignez un nom et des montants valides (positifs ou nuls).';message.className='save-message error';return;}
  if(raw.startDate&&raw.endDate&&raw.endDate<raw.startDate){message.textContent='La date de fin doit être postérieure à la date de début.';message.className='save-message error';return;}
  button.disabled=true;button.textContent='Enregistrement…';
  try {
    const ref=collection(db,'households',session.householdId,'projects');
    const data={...raw,updatedAt:serverTimestamp(),updatedBy:session.user?.uid||null};
    if(editingId)await updateDoc(doc(ref,editingId),data);
    else await addDoc(ref,{...data,createdAt:serverTimestamp(),createdBy:session.user?.uid||null});
    editingId=null;await renderProjects(session);
  } catch(error){message.textContent='Enregistrement impossible : '+error.message;message.className='save-message error';button.disabled=false;button.textContent=editingId?'Enregistrer les modifications':'Ajouter le projet';}
}
export async function handleProjectAction(action,session) {
  const kind=action.dataset.action,id=action.dataset.id;
  if(kind==='retry-projects')return renderProjects(session);
  if(kind==='cancel-project'){editingId=null;const host=document.querySelector('#page-body'),old=host?.querySelector('#project-form');if(old){old.outerHTML=projectForm({});host.querySelector('#project-form').addEventListener('submit',e=>saveProject(e,session));}return;}
  if(kind==='edit-project'){const item=projects.find(x=>x.id===id);if(!item)return;editingId=id;const host=document.querySelector('#page-body'),old=host?.querySelector('#project-form');if(old){old.outerHTML=projectForm(item);host.querySelector('#project-form').addEventListener('submit',e=>saveProject(e,session));host.querySelector('#project-form').scrollIntoView({behavior:'smooth',block:'start'});}return;}
  if(kind==='delete-project'){const item=projects.find(x=>x.id===id);if(!item||!confirm('Supprimer le projet « '+item.title+' » ? Cette action est définitive.'))return;try{await deleteDoc(doc(db,'households',session.householdId,'projects',id));await renderProjects(session);}catch(error){alert('Suppression impossible : '+error.message);}}
}
