const UI = (() => {
  let state = {
    data: null,
    profilActif: 'gael',
    tab: 'planning',
    coursesMode: 'perso',
    hideChecked: false,
    hidePlacard: true,
    placardSet: new Set(),
    undoStack: [],
    editingRecipeId: null,
    filtres: { saison: 'toutes', flemmeMax: 3, frigo: '', strictFrigo: false, recherche: '' },
    draftIngredients: [],
    status: 'Prêt'
  };

  function loadPlacard() {
    try {
      const raw = JSON.parse(localStorage.getItem(APP_CONFIG.PLACARD_KEY) || '[]');
      state.placardSet = new Set(Array.isArray(raw) ? raw : []);
    } catch (_) {}
  }

  function savePlacard() {
    try {
      localStorage.setItem(APP_CONFIG.PLACARD_KEY, JSON.stringify(Array.from(state.placardSet)));
    } catch (_) {}
  }

  async function init() {
    loadPlacard();
    const cached = SheetsAPI.loadCache();
    if (cached) {
      state.data = cached;
      render();
    }
    setStatus('Synchro Sheet...');
    try {
      state.data = await SheetsAPI.pullAll();
      setStatus('Synchronisé');
    } catch (_) {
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

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pushUndo() {
    state.undoStack.push(JSON.stringify(state.data.planning));
    if (state.undoStack.length > 10) state.undoStack.shift();
  }

  function render() {
    const app = document.getElementById('app');
    if (!app || !state.data) return;

    const pObj = currentProfilObj();
    const slots = Logic.ensurePlanningForProfil(state.data.planning, pObj);

    // Garde state.data.planning à jour pour ce profil afin que Courses voie toujours les plats sélectionnés
    const others = state.data.planning.filter(
      (x) => Logic.normalizeText(x.profil) !== Logic.normalizeText(pObj.profil)
    );
    state.data.planning = others.concat(slots);

    app.innerHTML = `
      <header class="topbar">
        <div>
          <h1>App Recettes</h1>
          <span id="status-badge" class="badge">${escapeHtml(state.status)}</span>
        </div>
        <div class="profil-switch">
          <button type="button" class="btn ${state.profilActif === 'gael' ? 'active' : ''}" data-profil="gael">Gaël</button>
          <button type="button" class="btn ${state.profilActif === 'famille' ? 'active' : ''}" data-profil="famille">Famille</button>
        </div>
      </header>

      <nav class="tabs">
        <button type="button" class="tab ${state.tab === 'planning' ? 'active' : ''}" data-tab="planning">Planning</button>
        <button type="button" class="tab ${state.tab === 'courses' ? 'active' : ''}" data-tab="courses">Courses</button>
        <button type="button" class="tab ${state.tab === 'recettes' ? 'active' : ''}" data-tab="recettes">Recettes</button>
      </nav>

      <main class="container">
        ${state.tab === 'planning' ? renderPlanning(pObj, slots) : ''}
        ${state.tab === 'courses' ? renderCourses() : ''}
        ${state.tab === 'recettes' ? renderRecettes(pObj) : ''}
      </main>
    `;

    bindEvents(pObj, slots);
  }

  function renderPlanning(pObj, slots) {
    const stats = Logic.computeWeekStats(slots, state.data.recettes);
    const filtered = Logic.filterRecipes(state.data.recettes, {
      saison: state.filtres.saison,
      flemmeMax: state.filtres.flemmeMax,
      exclusionsCsv: pObj.exclusions,
      frigoCsv: state.filtres.frigo,
      strictFrigo: state.filtres.strictFrigo
    });

    const cards = APP_CONFIG.JOURS.map((jour, dIdx) => {
      const pair = slots.filter((s) => s.jour === jour);
      return `
        <section class="card day-card">
          <div class="day-header">
            <h3>${jour.charAt(0).toUpperCase() + jour.slice(1)}</h3>
            <span class="pill">${pair.filter((x) => x.actif).length}/2</span>
          </div>
          <div class="day-body">
            ${pair.map((s) => {
              const rec = state.data.recettes.find((r) => r.id === s.recette_id);
              const macros = Logic.scaleMacros(rec, s.nb_personnes);
              const optionsHtml = [
                '<option value="">— Choisir un plat —</option>',
                ...filtered.map(({ recette, frigo }) => {
                  const tag = frigo.count > 0 ? ` (${frigo.count} frigo)` : '';
                  const sel = recette.id === s.recette_id ? 'selected' : '';
                  return `<option value="${escapeHtml(recette.id)}" ${sel}>${escapeHtml(recette.nom)}${tag}</option>`;
                })
              ];
              if (s.recette_id && !filtered.some((x) => x.recette.id === s.recette_id) && rec) {
                optionsHtml.splice(1, 0, `<option value="${escapeHtml(rec.id)}" selected>${escapeHtml(rec.nom)} (hors filtre)</option>`);
              }

              const presets = APP_CONFIG.PRESETS_CONVIVES.map(
                (n) => `<button type="button" class="btn-chip ${Number(s.nb_personnes) === n ? 'active' : ''}" data-preset="${n}" data-jour="${jour}" data-creneau="${s.creneau}">${n}</button>`
              ).join('');

              return `
                <div class="slot ${s.actif ? '' : 'slot-off'}">
                  <div class="slot-head">
                    <label class="toggle">
                      <input type="checkbox" class="slot-actif" data-jour="${jour}" data-creneau="${s.creneau}" ${s.actif ? 'checked' : ''}>
                      <strong>${s.creneau.toUpperCase()}</strong>
                    </label>
                    <div class="people-ctrl">
                      <div class="preset-row">${presets}</div>
                      <input type="number" min="1" max="20" class="slot-pers" data-jour="${jour}" data-creneau="${s.creneau}" value="${s.nb_personnes}">
                    </div>
                  </div>
                  <div class="slot-body">
                    <select class="slot-recette" data-jour="${jour}" data-creneau="${s.creneau}">
                      ${optionsHtml.join('')}
                    </select>
                    <button type="button" class="btn btn-roll" title="Tirer au sort" data-jour="${jour}" data-creneau="${s.creneau}">🎲</button>
                  </div>
                  <div class="slot-meta">
                    <label><input type="checkbox" class="slot-reste" data-jour="${jour}" data-creneau="${s.creneau}" ${s.reste ? 'checked' : ''}> Reste</label>
                    <button type="button" class="btn-link btn-leftover" data-didx="${dIdx}" data-creneau="${s.creneau}">↩ Reporter reste</button>
                  </div>
                  <details class="macros-box">
                    <summary>+ Macros (${s.nb_personnes} pers.)</summary>
                    <p>${macros.kcal} kcal · P ${macros.proteines}g · G ${macros.glucides}g · L ${macros.lipides}g</p>
                  </details>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `;
    }).join('');

    return `
      <section class="kpi-strip">
        <div class="kpi"><div class="label">Repas actifs</div><div class="val">${stats.activeSlots}/14</div></div>
        <div class="kpi"><div class="label">Couverts semaine</div><div class="val">${stats.totalCovers}</div></div>
        <div class="kpi"><div class="label">Moy. kcal / j</div><div class="val">${stats.avgKcalPerDay}</div></div>
        <div class="kpi"><div class="label">Moy. prot / j</div><div class="val">${stats.avgProtPerDay}g</div></div>
      </section>

      <section class="card toolbar">
        <div class="filters">
          <div class="field">
            <label for="f-saison">Saison</label>
            <select id="f-saison">
              <option value="toutes" ${state.filtres.saison === 'toutes' ? 'selected' : ''}>Toutes saisons</option>
              <option value="hiver" ${state.filtres.saison === 'hiver' ? 'selected' : ''}>Hiver</option>
              <option value="ete" ${state.filtres.saison === 'ete' ? 'selected' : ''}>Été</option>
              <option value="annee" ${state.filtres.saison === 'annee' ? 'selected' : ''}>Toute l'année</option>
            </select>
          </div>
          <div class="field">
            <label for="f-flemme">Flemme max</label>
            <select id="f-flemme">
              <option value="1" ${state.filtres.flemmeMax === 1 ? 'selected' : ''}>1 — Express</option>
              <option value="2" ${state.filtres.flemmeMax === 2 ? 'selected' : ''}>2 — Normal</option>
              <option value="3" ${state.filtres.flemmeMax === 3 ? 'selected' : ''}>3 — Tout</option>
            </select>
          </div>
          <div class="field">
            <label for="f-frigo">Dans le frigo</label>
            <input id="f-frigo" type="text" placeholder="ex: poulet, courgette" value="${escapeHtml(state.filtres.frigo)}">
          </div>
          <div class="field">
            <label>&nbsp;</label>
            <label class="field-hint">
              <input id="f-strict-frigo" type="checkbox" ${state.filtres.strictFrigo ? 'checked' : ''}> Exiger frigo
            </label>
          </div>
        </div>
        <div class="actions">
          <button id="btn-fill-week" type="button" class="btn">Remplir 🎲</button>
          ${state.undoStack.length ? '<button id="btn-undo" type="button" class="btn">Annuler</button>' : ''}
          <button id="btn-save-planning" type="button" class="btn primary">Enregistrer ${escapeHtml(pObj.profil)}</button>
          <button id="btn-sync" type="button" class="btn">Actualiser</button>
        </div>
      </section>
      <div class="grid-days">${cards}</div>
    `;
  }

  function renderCourses() {
    const rawList = Logic.buildShoppingList(state.data, state.profilActif, state.coursesMode, state.data.courses);
    const checkedCount = rawList.filter((x) => x.coche).length;

    const list = rawList.filter((it) => {
      const pKey = `${Logic.normalizeText(it.ingredient)}__${Logic.normalizeText(it.unite)}`;
      const isPlacard = state.placardSet.has(pKey);
      if (state.hideChecked && it.coche) return false;
      if (state.hidePlacard && isPlacard && !it.coche) return false;
      return true;
    });

    const groups = new Map();
    list.forEach((it) => {
      const r = it.rayon || 'divers';
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push(it);
    });

    const groupsHtml = Array.from(groups.entries()).map(([rayon, items]) => `
      <div class="rayon-group">
        <div class="rayon-title">${escapeHtml(rayon)}</div>
        <div class="courses-list">
          ${items.map((it) => {
            const pKey = `${Logic.normalizeText(it.ingredient)}__${Logic.normalizeText(it.unite)}`;
            const isPlacard = state.placardSet.has(pKey);
            return `
              <div class="course-item ${it.coche ? 'checked' : ''}">
                <label class="course-left">
                  <input type="checkbox" class="course-check" data-ing="${escapeHtml(it.ingredient)}" data-unit="${escapeHtml(it.unite)}" ${it.coche ? 'checked' : ''}>
                  <span class="course-label"><strong>${escapeHtml(it.ingredient)}</strong> — ${Logic.formatQuantity(it.quantite_totale, it.unite)}</span>
                </label>
                <div class="actions">
                  <button type="button" class="btn-chip ${isPlacard ? 'active' : ''}" data-placard="${escapeHtml(pKey)}">${isPlacard ? 'Placard ✓' : 'Placard'}</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `).join('');

    return `
      <section class="card">
        <div class="courses-modes">
          <button type="button" class="btn ${state.coursesMode === 'perso' ? 'active' : ''}" data-cmode="perso">Mes courses</button>
          <button type="button" class="btn ${state.coursesMode === 'famille' ? 'active' : ''}" data-cmode="famille">Courses famille</button>
          <button type="button" class="btn ${state.coursesMode === 'tout' ? 'active' : ''}" data-cmode="tout">Tout voir</button>
          <span class="pill">${checkedCount}/${rawList.length} cochés</span>
        </div>
        <div class="courses-modes" style="margin-top:8px;">
          <button id="btn-hide-checked" type="button" class="btn ${state.hideChecked ? 'active' : ''}">Masquer cochés</button>
          <button id="btn-hide-placard" type="button" class="btn ${state.hidePlacard ? 'active' : ''}">Masquer placard</button>
          <button id="btn-uncheck-all" type="button" class="btn">Tout décocher</button>
          <button id="btn-share-courses" type="button" class="btn">Partager</button>
          <button id="btn-save-courses" type="button" class="btn primary">Sauver Sheet</button>
        </div>
        ${groupsHtml || '<p class="muted" style="margin-top:12px;">Rien à acheter avec les filtres actuels.</p>'}
      </section>
    `;
  }

  function renderRecettes(pObj) {
    const editing = state.editingRecipeId
      ? state.data.recettes.find((r) => r.id === state.editingRecipeId)
      : null;

    const filtered = Logic.filterRecipes(state.data.recettes, {
      saison: state.filtres.saison,
      flemmeMax: 3,
      exclusionsCsv: '',
      frigoCsv: state.filtres.frigo,
      recherche: state.filtres.recherche,
      strictFrigo: state.filtres.strictFrigo
    });

    const draftPreview = state.draftIngredients
      .map((d) => `${d.nom}:${d.qte}:${d.unite}:${d.rayon}`)
      .join(' | ');

    const rows = filtered.map(({ recette: r, frigo }) => `
      <article class="card recipe-card">
        <h4>${escapeHtml(r.nom)}</h4>
        <div class="recipe-tags">
          <span class="pill">${escapeHtml(r.saison || 'annee')}</span>
          <span class="pill">Flemme ${escapeHtml(r.flemme || 2)}</span>
          <span class="pill">${escapeHtml(r.temps_min || 20)} min · 1 part</span>
          ${frigo.count > 0 ? `<span class="pill match">${frigo.count}/${frigo.total} frigo</span>` : ''}
        </div>
        <p class="muted">${escapeHtml(r.ingredients)}</p>
        <details class="macros-box">
          <summary>+ Macros (1 portion)</summary>
          <p>${r.kcal || 0} kcal · P ${r.proteines || 0}g · G ${r.glucides || 0}g · L ${r.lipides || 0}g</p>
        </details>
        <div class="actions" style="margin-top:8px;">
          <button type="button" class="btn-chip" data-edit="${escapeHtml(r.id)}">Modifier</button>
          <button type="button" class="btn-chip" data-dup="${escapeHtml(r.id)}">Dupliquer</button>
          <button type="button" class="btn-chip" data-del="${escapeHtml(r.id)}">Supprimer</button>
        </div>
      </article>
    `).join('');

    return `
      <section class="card">
        <h3>${editing ? `Modifier : ${escapeHtml(editing.nom)}` : 'Ajouter une recette (base 1 portion)'}</h3>
        <form id="form-recette" class="form-grid">
          <input type="hidden" name="id" value="${escapeHtml(editing ? editing.id : '')}">
          <div class="field span-2">
            <label for="r-nom">Nom du plat</label>
            <input id="r-nom" name="nom" value="${escapeHtml(editing ? editing.nom : '')}" required>
          </div>
          <div class="field">
            <label for="r-saison">Saison</label>
            <select id="r-saison" name="saison">
              <option value="annee" ${(!editing || editing.saison === 'annee') ? 'selected' : ''}>Toute l'année</option>
              <option value="hiver" ${editing && editing.saison === 'hiver' ? 'selected' : ''}>Hiver</option>
              <option value="ete" ${editing && editing.saison === 'ete' ? 'selected' : ''}>Été</option>
            </select>
          </div>
          <div class="field">
            <label for="r-flemme">Flemme</label>
            <select id="r-flemme" name="flemme">
              <option value="1" ${editing && Number(editing.flemme) === 1 ? 'selected' : ''}>1 — Express</option>
              <option value="2" ${(!editing || Number(editing.flemme) === 2) ? 'selected' : ''}>2 — Normal</option>
              <option value="3" ${editing && Number(editing.flemme) === 3 ? 'selected' : ''}>3 — Long</option>
            </select>
          </div>
          <div class="field"><label for="r-temps">Temps (min)</label><input id="r-temps" name="temps_min" type="number" value="${editing ? editing.temps_min : 25}"></div>
          <div class="field"><label for="r-kcal">Kcal / 1 part</label><input id="r-kcal" name="kcal" type="number" value="${editing ? editing.kcal : 500}"></div>
          <div class="field"><label for="r-prot">Protéines (g)</label><input id="r-prot" name="proteines" type="number" value="${editing ? editing.proteines : 35}"></div>
          <div class="field"><label for="r-gluc">Glucides (g)</label><input id="r-gluc" name="glucides" type="number" value="${editing ? editing.glucides : 50}"></div>
          <div class="field"><label for="r-lip">Lipides (g)</label><input id="r-lip" name="lipides" type="number" value="${editing ? editing.lipides : 15}"></div>

          <div class="field span-2">
            <label>Ajouter un ingrédient (1 part)</label>
            <div class="ing-builder">
              <input id="ing-nom" placeholder="ex: poulet">
              <input id="ing-qte" type="number" step="0.1" placeholder="Qté">
              <input id="ing-unite" placeholder="g, ml, piece">
              <select id="ing-rayon">
                <option value="boucherie">Boucherie</option>
                <option value="legumes">Légumes</option>
                <option value="feculents">Féculents</option>
                <option value="frais">Frais</option>
                <option value="epicerie">Épicerie</option>
              </select>
              <button id="btn-add-ing" type="button" class="btn">+ Ajouter</button>
            </div>
          </div>

          <div class="field span-2">
            <label for="r-ing">Ingrédients (format <code>nom:qte:unite:rayon | ...</code>)</label>
            <input id="r-ing" name="ingredients" value="${escapeHtml(draftPreview || (editing ? editing.ingredients : ''))}" required>
          </div>

          <div class="field span-2">
            <label for="r-excl">Exclusions</label>
            <input id="r-excl" name="exclusions" value="${escapeHtml(editing ? editing.exclusions : '')}">
          </div>

          <div class="actions span-2">
            <button type="submit" class="btn primary">${editing ? 'Mettre à jour' : 'Enregistrer dans Sheet'}</button>
            ${editing ? '<button id="btn-cancel-edit" type="button" class="btn">Annuler édition</button>' : ''}
          </div>
        </form>

        <details class="macros-box" style="margin-top:12px;">
          <summary>Import rapide en texte libre (conversion auto 1 portion)</summary>
          <div class="form-grid">
            <textarea id="free-text-ing" class="span-2" rows="3" placeholder="400g poulet&#10;2 poivrons rouges&#10;90g riz basmati"></textarea>
            <input id="free-text-parts" type="number" min="1" value="2" placeholder="Nb parts d'origine">
            <button id="btn-convert-free" type="button" class="btn">Convertir vers le champ ingrédients</button>
          </div>
        </details>
      </section>

      <section class="card toolbar">
        <div class="filters">
          <div class="field"><label for="rec-search">Rechercher</label><input id="rec-search" type="text" value="${escapeHtml(state.filtres.recherche)}"></div>
          <div class="field"><label for="rec-frigo">Frigo</label><input id="rec-frigo" type="text" value="${escapeHtml(state.filtres.frigo)}"></div>
        </div>
        <span class="muted">${filtered.length} recette(s) · Exclusions ${escapeHtml(pObj.profil)} : ${escapeHtml(pObj.exclusions || 'aucune')}</span>
      </section>
      <div class="grid-recipes">${rows || '<p class="muted">Aucune recette.</p>'}</div>
    `;
  }

  function bindEvents(pObj, slots) {
    document.querySelectorAll('[data-profil]').forEach((b) => { b.onclick = () => { state.profilActif = b.dataset.profil; render(); }; });
    document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { state.tab = b.dataset.tab; render(); }; });
    document.querySelectorAll('[data-cmode]').forEach((b) => { b.onclick = () => { state.coursesMode = b.dataset.cmode; render(); }; });

    const fS = document.getElementById('f-saison'); if (fS) fS.onchange = (e) => { state.filtres.saison = e.target.value; render(); };
    const fF = document.getElementById('f-flemme'); if (fF) fF.onchange = (e) => { state.filtres.flemmeMax = Number(e.target.value); render(); };
    const fR = document.getElementById('f-frigo'); if (fR) fR.onchange = (e) => { state.filtres.frigo = e.target.value; render(); };
    const fSt = document.getElementById('f-strict-frigo'); if (fSt) fSt.onchange = (e) => { state.filtres.strictFrigo = e.target.checked; render(); };
    const rS = document.getElementById('rec-search'); if (rS) rS.oninput = (e) => { state.filtres.recherche = e.target.value; render(); };
    const rF = document.getElementById('rec-frigo'); if (rF) rF.oninput = (e) => { state.filtres.frigo = e.target.value; render(); };

    const updateSlot = (jour, creneau, patch) => {
      const idx = state.data.planning.findIndex((x) => x.profil === state.profilActif && x.jour === jour && x.creneau === creneau);
      const base = slots.find((x) => x.jour === jour && x.creneau === creneau);
      const next = { ...(idx >= 0 ? state.data.planning[idx] : base), ...patch };
      if (idx >= 0) state.data.planning[idx] = next;
      else state.data.planning.push(next);
      SheetsAPI.saveCache(state.data);
      render();
    };

    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.onclick = () => updateSlot(btn.dataset.jour, btn.dataset.creneau, { nb_personnes: Number(btn.dataset.preset) });
    });
    document.querySelectorAll('.slot-actif').forEach((el) => { el.onchange = () => updateSlot(el.dataset.jour, el.dataset.creneau, { actif: el.checked }); });
    document.querySelectorAll('.slot-reste').forEach((el) => { el.onchange = () => updateSlot(el.dataset.jour, el.dataset.creneau, { reste: el.checked }); });
    document.querySelectorAll('.slot-pers').forEach((el) => { el.onchange = () => updateSlot(el.dataset.jour, el.dataset.creneau, { nb_personnes: Math.max(1, Number(el.value || 1)) }); });
    document.querySelectorAll('.slot-recette').forEach((el) => { el.onchange = () => updateSlot(el.dataset.jour, el.dataset.creneau, { recette_id: el.value }); });

    document.querySelectorAll('.btn-leftover').forEach((btn) => {
      btn.onclick = () => {
        const dIdx = Number(btn.dataset.didx);
        const creneau = btn.dataset.creneau;
        const src = slots.find((s) => s.jour === APP_CONFIG.JOURS[dIdx] && s.creneau === creneau);
        if (!src || !src.recette_id) return;
        const nextJour = creneau === 'midi' ? APP_CONFIG.JOURS[dIdx] : APP_CONFIG.JOURS[(dIdx + 1) % 7];
        const nextCreneau = creneau === 'midi' ? 'soir' : 'midi';
        pushUndo();
        updateSlot(nextJour, nextCreneau, { recette_id: src.recette_id, reste: true, actif: true });
      };
    });

    document.querySelectorAll('.btn-roll').forEach((btn) => {
      btn.onclick = () => {
        pushUndo();
        const usedIds = slots.map((s) => s.recette_id).filter(Boolean);
        const pick = Logic.pickRandomRecipe(state.data.recettes, {
          saison: state.filtres.saison, flemmeMax: state.filtres.flemmeMax,
          exclusionsCsv: pObj.exclusions, frigoCsv: state.filtres.frigo,
          strictFrigo: state.filtres.strictFrigo, usedIds
        });
        if (pick) updateSlot(btn.dataset.jour, btn.dataset.creneau, { recette_id: pick.id, actif: true, reste: false });
      };
    });

    const btnFill = document.getElementById('btn-fill-week');
    if (btnFill) {
      btnFill.onclick = () => {
        pushUndo();
        const used = [];
        slots.forEach((s) => {
          if (!s.actif) return;
          const pick = Logic.pickRandomRecipe(state.data.recettes, {
            saison: state.filtres.saison, flemmeMax: state.filtres.flemmeMax,
            exclusionsCsv: pObj.exclusions, frigoCsv: state.filtres.frigo,
            strictFrigo: state.filtres.strictFrigo, usedIds: used
          });
          if (!pick) return;
          used.push(pick.id);
          const idx = state.data.planning.findIndex((x) => x.profil === state.profilActif && x.jour === s.jour && x.creneau === s.creneau);
          const next = { ...s, recette_id: pick.id, reste: false };
          if (idx >= 0) state.data.planning[idx] = next;
          else state.data.planning.push(next);
        });
        SheetsAPI.saveCache(state.data);
        render();
      };
    }

    const btnUndo = document.getElementById('btn-undo');
    if (btnUndo) {
      btnUndo.onclick = () => {
        const prev = state.undoStack.pop();
        if (!prev) return;
        state.data.planning = JSON.parse(prev);
        SheetsAPI.saveCache(state.data);
        render();
      };
    }

    const btnSavePlan = document.getElementById('btn-save-planning');
    if (btnSavePlan) {
      btnSavePlan.onclick = async () => {
        setStatus('Sauvegarde...');
        const rows = Logic.ensurePlanningForProfil(state.data.planning, pObj);
        try {
          await SheetsAPI.postAction({ action: 'save_planning_profil', profil: state.profilActif, rows });
          setStatus(`Planning ${state.profilActif} enregistré`);
        } catch (_) {
          setStatus('Erreur sauvegarde');
        }
      };
    }

    const btnSync = document.getElementById('btn-sync');
    if (btnSync) btnSync.onclick = init;

    // Courses
    document.querySelectorAll('.course-check').forEach((el) => {
      el.onchange = () => {
        const list = Logic.buildShoppingList(state.data, state.profilActif, state.coursesMode, state.data.courses);
        const targetIng = Logic.normalizeText(el.dataset.ing);
        const targetUnit = Logic.normalizeText(el.dataset.unit);
        const item = list.find(
          (x) => Logic.normalizeText(x.ingredient) === targetIng && Logic.normalizeText(x.unite) === targetUnit
        );
        if (item) item.coche = el.checked;
        state.data.courses = list;
        SheetsAPI.saveCache(state.data);
        render();
      };
    });

    document.querySelectorAll('[data-placard]').forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.placard;
        if (state.placardSet.has(key)) state.placardSet.delete(key);
        else state.placardSet.add(key);
        savePlacard();
        render();
      };
    });

    const bHC = document.getElementById('btn-hide-checked');
    if (bHC) bHC.onclick = () => { state.hideChecked = !state.hideChecked; render(); };
    const bHP = document.getElementById('btn-hide-placard');
    if (bHP) bHP.onclick = () => { state.hidePlacard = !state.hidePlacard; render(); };
    const bUA = document.getElementById('btn-uncheck-all');
    if (bUA) {
      bUA.onclick = () => {
        state.data.courses = state.data.courses.map((c) => ({ ...c, coche: false }));
        SheetsAPI.saveCache(state.data);
        render();
      };
    }

    const bSh = document.getElementById('btn-share-courses');
    if (bSh) {
      bSh.onclick = async () => {
        const list = Logic.buildShoppingList(state.data, state.profilActif, state.coursesMode, state.data.courses)
          .filter((x) => !x.coche);
        const txt = list.map((x) => `• ${x.ingredient} (${Logic.formatQuantity(x.quantite_totale, x.unite)})`).join('\n');
        if (navigator.share) {
          try { await navigator.share({ title: 'Courses', text: txt }); return; } catch (_) {}
        }
        try { await navigator.clipboard.writeText(txt); setStatus('Liste copiée'); } catch (_) {}
      };
    }

    const bSC = document.getElementById('btn-save-courses');
    if (bSC) {
      bSC.onclick = async () => {
        const list = Logic.buildShoppingList(state.data, state.profilActif, state.coursesMode, state.data.courses);
        state.data.courses = list;
        SheetsAPI.saveCache(state.data);
        setStatus('Sauvegarde courses...');
        try {
          await SheetsAPI.postAction({ action: 'save_courses', rows: list });
          setStatus('Courses enregistrées');
        } catch (_) { setStatus('Erreur sauvegarde'); }
      };
    }

    // Recettes
    const bAddIng = document.getElementById('btn-add-ing');
    if (bAddIng) {
      bAddIng.onclick = () => {
        const nom = document.getElementById('ing-nom').value.trim();
        const qte = document.getElementById('ing-qte').value.trim();
        const unite = document.getElementById('ing-unite').value.trim() || 'g';
        const rayon = document.getElementById('ing-rayon').value;
        if (!nom || !qte) return;
        state.draftIngredients.push({ nom, qte, unite, rayon });
        render();
      };
    }

    const bConv = document.getElementById('btn-convert-free');
    if (bConv) {
      bConv.onclick = () => {
        const raw = document.getElementById('free-text-ing').value;
        const parts = Number(document.getElementById('free-text-parts').value || 1);
        document.getElementById('r-ing').value = Logic.importFreeTextRecipe(raw, parts);
      };
    }

    document.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => { state.editingRecipeId = b.dataset.edit; state.draftIngredients = []; render(); }; });
    const bCE = document.getElementById('btn-cancel-edit');
    if (bCE) bCE.onclick = () => { state.editingRecipeId = null; state.draftIngredients = []; render(); };

    document.querySelectorAll('[data-dup]').forEach((b) => {
      b.onclick = async () => {
        const src = state.data.recettes.find((r) => r.id === b.dataset.dup);
        if (!src) return;
        const copy = { ...src, id: `${src.id}_copie_${Date.now().toString().slice(-3)}`, nom: `${src.nom} (copie)` };
        state.data.recettes.push(copy);
        SheetsAPI.saveCache(state.data);
        render();
        try { await SheetsAPI.postAction({ action: 'ajout_recette', recette: copy }); } catch (_) {}
      };
    });

    document.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.del;
        state.data.recettes = state.data.recettes.filter((r) => r.id !== id);
        if (state.editingRecipeId === id) state.editingRecipeId = null;
        SheetsAPI.saveCache(state.data);
        render();
        try { await SheetsAPI.postAction({ action: 'delete_recette', id }); } catch (_) {}
      };
    });

    const formRec = document.getElementById('form-recette');
    if (formRec) {
      formRec.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(formRec);
        const recette = Object.fromEntries(fd.entries());
        recette.id = recette.id || recette.nom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_');
        const idx = state.data.recettes.findIndex((r) => r.id === recette.id);
        if (idx >= 0) state.data.recettes[idx] = recette;
        else state.data.recettes.push(recette);
        state.editingRecipeId = null;
        state.draftIngredients = [];
        SheetsAPI.saveCache(state.data);
        setStatus('Sauvegarde recette...');
        try {
          await SheetsAPI.postAction({ action: 'ajout_recette', recette });
          setStatus('Recette enregistrée');
        } catch (_) { setStatus('Cache local OK'); }
        render();
      };
    }
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', UI.init);
