const UI = (() => {
  let state = {
    data: null,
    profilActif: 'gael',
    tab: 'planning',
    coursesMode: 'perso',
    filtres: { saison: 'toutes', flemmeMax: 3, frigo: '' },
    status: 'Prêt'
  };

  async function init() {
    const cached = SheetsAPI.loadCache();
    if (cached) {
      state.data = cached;
      render();
    }
    setStatus('Synchro Sheet...');
    try {
      state.data = await SheetsAPI.pullAll();
      setStatus('Synchronisé');
    } catch (err) {
      state.data = cached || { recettes: [], planning: [], courses: [], profils: [...APP_CONFIG.PROFILS_DEFAUT] };
      setStatus('Hors ligne (cache)');
    }
    render();
  }

  function setStatus(msg) {
    state.status = msg;
    const el = document.getElementById('status-badge');
    if (el) el.textContent = msg;
  }

  function currentProfilObj() {
    return (
      state.data.profils.find((p) => p.profil === state.profilActif) ||
      APP_CONFIG.PROFILS_DEFAUT[0]
    );
  }

  function render() {
    const app = document.getElementById('app');
    if (!app || !state.data) return;

    const pObj = currentProfilObj();
    const slots = Logic.ensurePlanningForProfil(state.data.planning, pObj);

    app.innerHTML = `
      <header class="topbar">
        <div>
          <h1>App Recettes</h1>
          <span id="status-badge" class="badge">${state.status}</span>
        </div>
        <div class="profil-switch">
          <button class="btn ${state.profilActif === 'gael' ? 'active' : ''}" data-profil="gael">Gaël</button>
          <button class="btn ${state.profilActif === 'famille' ? 'active' : ''}" data-profil="famille">Famille</button>
        </div>
      </header>

      <nav class="tabs">
        <button class="tab ${state.tab === 'planning' ? 'active' : ''}" data-tab="planning">Planning</button>
        <button class="tab ${state.tab === 'courses' ? 'active' : ''}" data-tab="courses">Courses</button>
        <button class="tab ${state.tab === 'recettes' ? 'active' : ''}" data-tab="recettes">Recettes</button>
      </nav>

      <main class="container">
        ${state.tab === 'planning' ? renderPlanning(pObj, slots) : ''}
        ${state.tab === 'courses' ? renderCourses() : ''}
        ${state.tab === 'recettes' ? renderRecettes() : ''}
      </main>
    `;

    bindEvents(pObj, slots);
  }

  function renderPlanning(pObj, slots) {
    const optionsRecettes = ['<option value="">— Choisir —</option>'].concat(
      state.data.recettes.map((r) => `<option value="${r.id}">${r.nom}</option>`)
    );

    const cards = APP_CONFIG.JOURS.map((jour) => {
      const pair = slots.filter((s) => s.jour === jour);
      return `
        <section class="card day-card">
          <h3>${jour.charAt(0).toUpperCase() + jour.slice(1)}</h3>
          ${pair.map((s) => {
            const rec = state.data.recettes.find((r) => r.id === s.recette_id);
            const macros = Logic.scaleMacros(rec, s.nb_personnes);
            return `
              <div class="slot ${s.actif ? '' : 'slot-off'}">
                <div class="slot-head">
                  <label class="toggle">
                    <input type="checkbox" class="slot-actif" data-jour="${jour}" data-creneau="${s.creneau}" ${s.actif ? 'checked' : ''}>
                    <strong>${s.creneau.toUpperCase()}</strong>
                  </label>
                  <div class="people-ctrl">
                    <span>Pers.</span>
                    <input type="number" min="1" max="20" class="slot-pers" data-jour="${jour}" data-creneau="${s.creneau}" value="${s.nb_personnes}">
                  </div>
                </div>
                <div class="slot-body">
                  <select class="slot-recette" data-jour="${jour}" data-creneau="${s.creneau}">
                    ${optionsRecettes.map((opt) => opt.replace(`value="${s.recette_id}"`, `value="${s.recette_id}" selected`)).join('')}
                  </select>
                  <button class="btn btn-sm btn-roll" data-jour="${jour}" data-creneau="${s.creneau}">🎲</button>
                </div>
                <details class="macros-box">
                  <summary>+ Macros</summary>
                  <p>${macros.kcal} kcal · P ${macros.proteines}g · G ${macros.glucides}g · L ${macros.lipides}g</p>
                </details>
              </div>
            `;
          }).join('')}
        </section>
      `;
    }).join('');

    return `
      <section class="card toolbar">
        <div class="filters">
          <select id="f-saison">
            <option value="toutes" ${state.filtres.saison === 'toutes' ? 'selected' : ''}>Toutes saisons</option>
            <option value="hiver" ${state.filtres.saison === 'hiver' ? 'selected' : ''}>Hiver</option>
            <option value="ete" ${state.filtres.saison === 'ete' ? 'selected' : ''}>Été</option>
          </select>
          <select id="f-flemme">
            <option value="1" ${state.filtres.flemmeMax === 1 ? 'selected' : ''}>Flemme 1 (express)</option>
            <option value="2" ${state.filtres.flemmeMax === 2 ? 'selected' : ''}>Flemme 2 (normal)</option>
            <option value="3" ${state.filtres.flemmeMax === 3 ? 'selected' : ''}>Flemme 3 (tout)</option>
          </select>
          <input id="f-frigo" type="text" placeholder="Frigo (ex: poulet, courgette)" value="${state.filtres.frigo}">
        </div>
        <div class="actions">
          <button id="btn-save-planning" class="btn primary">Enregistrer dans Sheet</button>
          <button id="btn-sync" class="btn">Actualiser</button>
        </div>
      </section>
      <div class="grid-days">${cards}</div>
    `;
  }

  function renderCourses() {
    const list = Logic.buildShoppingList(state.data, state.profilActif, state.coursesMode, state.data.courses);
    const itemsHtml = list.length
      ? list.map((it, idx) => `
          <label class="course-item ${it.coche ? 'checked' : ''}">
            <input type="checkbox" class="course-check" data-idx="${idx}" ${it.coche ? 'checked' : ''}>
            <span><strong>${it.ingredient}</strong> — ${Math.round(it.quantite_totale * 10) / 10} ${it.unite}</span>
            <small>${it.rayon}</small>
          </label>
        `).join('')
      : '<p class="muted">Aucune course générée pour ce mode.</p>';

    return `
      <section class="card">
        <div class="courses-modes">
          <button class="btn ${state.coursesMode === 'perso' ? 'active' : ''}" data-cmode="perso">Mes courses</button>
          <button class="btn ${state.coursesMode === 'famille' ? 'active' : ''}" data-cmode="famille">Courses famille</button>
          <button class="btn ${state.coursesMode === 'tout' ? 'active' : ''}" data-cmode="tout">Tout voir</button>
          <button id="btn-save-courses" class="btn primary">Sauver cases</button>
        </div>
        <div class="courses-list">${itemsHtml}</div>
      </section>
    `;
  }

  function renderRecettes() {
    const rows = state.data.recettes.map((r) => `
      <article class="card recipe-card">
        <h4>${r.nom}</h4>
        <small>${r.saison} · flemme ${r.flemme} · ${r.temps_min} min (1 portion)</small>
        <p class="muted">${r.ingredients}</p>
        <details class="macros-box">
          <summary>+ Macros</summary>
          <p>${r.kcal} kcal · P ${r.proteines}g · G ${r.glucides}g · L ${r.lipides}g</p>
        </details>
      </article>
    `).join('');

    return `
      <section class="card">
        <h3>Ajouter une recette (base 1 portion)</h3>
        <form id="form-recette" class="form-grid">
          <input name="nom" placeholder="Nom de la recette" required>
          <select name="saison">
            <option value="annee">Toute l'année</option>
            <option value="hiver">Hiver</option>
            <option value="ete">Été</option>
          </select>
          <input name="flemme" type="number" min="1" max="3" value="2" placeholder="Flemme 1-3">
          <input name="temps_min" type="number" min="1" value="20" placeholder="Temps (min)">
          <input name="kcal" type="number" value="500" placeholder="Kcal">
          <input name="proteines" type="number" value="35" placeholder="Protéines (g)">
          <input name="glucides" type="number" value="50" placeholder="Glucides (g)">
          <input name="lipides" type="number" value="15" placeholder="Lipides (g)">
          <input name="ingredients" class="span-2" placeholder="poulet:180:g:boucherie | riz:70:g:feculents" required>
          <input name="exclusions" class="span-2" placeholder="Exclusions (ex: poisson,poires)">
          <button type="submit" class="btn primary span-2">Ajouter dans Sheet</button>
        </form>
      </section>
      <div class="grid-recipes">${rows || '<p class="muted">Aucune recette pour le moment.</p>'}</div>
    `;
  }

  function bindEvents(pObj, slots) {
    document.querySelectorAll('[data-profil]').forEach((btn) => {
      btn.onclick = () => {
        state.profilActif = btn.dataset.profil;
        render();
      };
    });

    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.onclick = () => {
        state.tab = btn.dataset.tab;
        render();
      };
    });

    document.querySelectorAll('[data-cmode]').forEach((btn) => {
      btn.onclick = () => {
        state.coursesMode = btn.dataset.cmode;
        render();
      };
    });

    const fSaison = document.getElementById('f-saison');
    if (fSaison) fSaison.onchange = (e) => { state.filtres.saison = e.target.value; };
    const fFlemme = document.getElementById('f-flemme');
    if (fFlemme) fFlemme.onchange = (e) => { state.filtres.flemmeMax = Number(e.target.value); };
    const fFrigo = document.getElementById('f-frigo');
    if (fFrigo) fFrigo.oninput = (e) => { state.filtres.frigo = e.target.value; };

    const updateSlot = (jour, creneau, patch) => {
      const idx = state.data.planning.findIndex(
        (x) => x.profil === state.profilActif && x.jour === jour && x.creneau === creneau
      );
      const base = slots.find((x) => x.jour === jour && x.creneau === creneau);
      const next = { ...(idx >= 0 ? state.data.planning[idx] : base), ...patch };
      if (idx >= 0) state.data.planning[idx] = next;
      else state.data.planning.push(next);
      SheetsAPI.saveCache(state.data);
      render();
    };

    document.querySelectorAll('.slot-actif').forEach((el) => {
      el.onchange = () => updateSlot(el.dataset.jour, el.dataset.creneau, { actif: el.checked });
    });
    document.querySelectorAll('.slot-pers').forEach((el) => {
      el.onchange = () => updateSlot(el.dataset.jour, el.dataset.creneau, { nb_personnes: Math.max(1, Number(el.value || 1)) });
    });
    document.querySelectorAll('.slot-recette').forEach((el) => {
      el.onchange = () => updateSlot(el.dataset.jour, el.dataset.creneau, { recette_id: el.value });
    });

    document.querySelectorAll('.btn-roll').forEach((btn) => {
      btn.onclick = () => {
        const usedIds = slots.map((s) => s.recette_id).filter(Boolean);
        const pick = Logic.pickRandomRecipe(state.data.recettes, {
          saison: state.filtres.saison,
          flemmeMax: state.filtres.flemmeMax,
          exclusionsCsv: pObj.exclusions,
          frigoCsv: state.filtres.frigo,
          usedIds
        });
        if (pick) updateSlot(btn.dataset.jour, btn.dataset.creneau, { recette_id: pick.id, actif: true });
      };
    });

    const btnSavePlan = document.getElementById('btn-save-planning');
    if (btnSavePlan) {
      btnSavePlan.onclick = async () => {
        setStatus('Sauvegarde...');
        try {
          await SheetsAPI.postAction({ action: 'save_planning', rows: state.data.planning });
          setStatus('Planning enregistré');
        } catch (err) {
          setStatus('Erreur sauvegarde');
        }
      };
    }

    const btnSync = document.getElementById('btn-sync');
    if (btnSync) btnSync.onclick = init;

    const btnSaveCourses = document.getElementById('btn-save-courses');
    if (btnSaveCourses) {
      btnSaveCourses.onclick = async () => {
        const list = Logic.buildShoppingList(state.data, state.profilActif, state.coursesMode, state.data.courses);
        state.data.courses = list;
        SheetsAPI.saveCache(state.data);
        setStatus('Sauvegarde courses...');
        try {
          await SheetsAPI.postAction({ action: 'save_courses', rows: list });
          setStatus('Courses enregistrées');
        } catch (_) {
          setStatus('Erreur sauvegarde');
        }
      };
    }

    const formRec = document.getElementById('form-recette');
    if (formRec) {
      formRec.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(formRec);
        const recette = Object.fromEntries(fd.entries());
        recette.id = recette.nom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_');
        state.data.recettes.push(recette);
        SheetsAPI.saveCache(state.data);
        setStatus('Ajout recette...');
        try {
          await SheetsAPI.postAction({ action: 'ajout_recette', recette });
          setStatus('Recette ajoutée');
        } catch (_) {
          setStatus('Cache local OK');
        }
        render();
      };
    }
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', UI.init);
