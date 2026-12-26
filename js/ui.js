const UI = (() => {
  let state = {
    data: null,
    profilActif: 'gael',
    tab: 'planning',
    coursesMode: 'perso',
    filtres: { saison: 'toutes', flemmeMax: 3, frigo: '', strictFrigo: false, recherche: '' },
    draftIngredients: [],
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

  function render() {
    const app = document.getElementById('app');
    if (!app || !state.data) return;

    const pObj = currentProfilObj();
    const slots = Logic.ensurePlanningForProfil(state.data.planning, pObj);

    app.innerHTML = `
      <header class="topbar">
        <div>
          <h1>App Recettes</h1>
          <span id="status-badge" class="badge">${escapeHtml(state.status)}</span>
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
        ${state.tab === 'recettes' ? renderRecettes(pObj) : ''}
      </main>
    `;

    bindEvents(pObj, slots);
  }

  function renderPlanning(pObj, slots) {
    const filtered = Logic.filterRecipes(state.data.recettes, {
      saison: state.filtres.saison,
      flemmeMax: state.filtres.flemmeMax,
      exclusionsCsv: pObj.exclusions,
      frigoCsv: state.filtres.frigo,
      strictFrigo: state.filtres.strictFrigo
    });

    const cards = APP_CONFIG.JOURS.map((jour) => {
      const pair = slots.filter((s) => s.jour === jour);
      return `
        <section class="card day-card">
          <h3>${jour.charAt(0).toUpperCase() + jour.slice(1)}</h3>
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

            return `
              <div class="slot ${s.actif ? '' : 'slot-off'}">
                <div class="slot-head">
                  <label class="toggle">
                    <input type="checkbox" class="slot-actif" data-jour="${jour}" data-creneau="${s.creneau}" ${s.actif ? 'checked' : ''}>
                    <strong>${s.creneau.toUpperCase()}</strong>
                  </label>
                  <div class="people-ctrl">
                    <label class="field-hint" for="pers-${jour}-${s.creneau}">Pers.</label>
                    <input id="pers-${jour}-${s.creneau}" type="number" min="1" max="20" class="slot-pers" data-jour="${jour}" data-creneau="${s.creneau}" value="${s.nb_personnes}">
                  </div>
                </div>
                <div class="slot-body">
                  <select class="slot-recette" data-jour="${jour}" data-creneau="${s.creneau}">
                    ${optionsHtml.join('')}
                  </select>
                  <button type="button" class="btn btn-roll" title="Tirer au sort" data-jour="${jour}" data-creneau="${s.creneau}">🎲</button>
                </div>
                <div class="slot-meta">
                  <label><input type="checkbox" class="slot-reste" data-jour="${jour}" data-creneau="${s.creneau}" ${s.reste ? 'checked' : ''}> Reste (sans courses)</label>
                  <span>${rec ? `${rec.temps_min || 20} min` : ''}</span>
                </div>
                <details class="macros-box">
                  <summary>+ Macros (${s.nb_personnes} pers.)</summary>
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
              <input id="f-strict-frigo" type="checkbox" ${state.filtres.strictFrigo ? 'checked' : ''}> Exiger au moins 1 ingrédient du frigo
            </label>
          </div>
        </div>
        <div class="actions">
          <button id="btn-fill-week" type="button" class="btn">Remplir semaine 🎲</button>
          <button id="btn-save-planning" type="button" class="btn primary">Enregistrer Sheet</button>
          <button id="btn-sync" type="button" class="btn">Actualiser</button>
        </div>
      </section>
      <p class="muted">${filtered.length} recette(s) correspondent aux filtres actifs (profil ${escapeHtml(pObj.profil)}).</p>
      <div class="grid-days">${cards}</div>
    `;
  }

  function renderCourses() {
    const list = Logic.buildShoppingList(state.data, state.profilActif, state.coursesMode, state.data.courses);
    const itemsHtml = list.length
      ? list.map((it, idx) => `
          <label class="course-item ${it.coche ? 'checked' : ''}">
            <div class="course-left">
              <input type="checkbox" class="course-check" data-idx="${idx}" ${it.coche ? 'checked' : ''}>
              <span class="course-label"><strong>${escapeHtml(it.ingredient)}</strong> — ${Math.round(it.quantite_totale * 10) / 10} ${escapeHtml(it.unite)}</span>
            </div>
            <span class="pill">${escapeHtml(it.rayon)}</span>
          </label>
        `).join('')
      : '<p class="muted">Aucune course générée pour ce mode (vérifie qu\'au moins un repas est actif et sans "Reste").</p>';

    return `
      <section class="card">
        <div class="courses-modes">
          <button type="button" class="btn ${state.coursesMode === 'perso' ? 'active' : ''}" data-cmode="perso">Mes courses</button>
          <button type="button" class="btn ${state.coursesMode === 'famille' ? 'active' : ''}" data-cmode="famille">Courses famille</button>
          <button type="button" class="btn ${state.coursesMode === 'tout' ? 'active' : ''}" data-cmode="tout">Tout voir</button>
          <button id="btn-copy-courses" type="button" class="btn">Copier texte</button>
          <button id="btn-save-courses" type="button" class="btn primary">Sauver cases</button>
        </div>
        <div class="courses-list">${itemsHtml}</div>
      </section>
    `;
  }

  function renderRecettes(pObj) {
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
      </article>
    `).join('');

    return `
      <section class="card">
        <h3>Ajouter une recette (base 1 portion)</h3>
        <form id="form-recette" class="form-grid">
          <div class="field span-2">
            <label for="r-nom">Nom du plat</label>
            <input id="r-nom" name="nom" placeholder="ex: Poulet curry & riz" required>
          </div>
          <div class="field">
            <label for="r-saison">Saison</label>
            <select id="r-saison" name="saison">
              <option value="annee">Toute l'année</option>
              <option value="hiver">Hiver</option>
              <option value="ete">Été</option>
            </select>
          </div>
          <div class="field">
            <label for="r-flemme">Niveau de flemme (1 = express, 3 = long)</label>
            <select id="r-flemme" name="flemme">
              <option value="1">1 — Express</option>
              <option value="2" selected>2 — Normal</option>
              <option value="3">3 — Plat mijoté</option>
            </select>
          </div>
          <div class="field">
            <label for="r-temps">Temps de préparation (min)</label>
            <input id="r-temps" name="temps_min" type="number" min="1" value="25">
          </div>
          <div class="field">
            <label for="r-kcal">Calories (kcal / 1 part)</label>
            <input id="r-kcal" name="kcal" type="number" value="500">
          </div>
          <div class="field">
            <label for="r-prot">Protéines (g / 1 part)</label>
            <input id="r-prot" name="proteines" type="number" value="35">
          </div>
          <div class="field">
            <label for="r-gluc">Glucides (g / 1 part)</label>
            <input id="r-gluc" name="glucides" type="number" value="50">
          </div>
          <div class="field">
            <label for="r-lip">Lipides (g / 1 part)</label>
            <input id="r-lip" name="lipides" type="number" value="15">
          </div>

          <div class="field span-2">
            <label>Ajouter un ingrédient (1 part)</label>
            <div class="ing-builder">
              <input id="ing-nom" placeholder="Ingrédient (ex: poulet)">
              <input id="ing-qte" type="number" step="0.1" placeholder="Qté">
              <input id="ing-unite" placeholder="Unité (g, ml, piece)">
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
            <label for="r-ing">Ingrédients (format auto ou collé)</label>
            <input id="r-ing" name="ingredients" value="${escapeHtml(draftPreview)}" placeholder="poulet:180:g:boucherie | riz:70:g:feculents" required>
            <span class="field-hint">Sépare les ingrédients par <code>|</code> avec <code>nom:qte:unite:rayon</code>.</span>
          </div>

          <div class="field span-2">
            <label for="r-excl">Exclusions / allergènes (optionnel)</label>
            <input id="r-excl" name="exclusions" placeholder="ex: poisson, poires">
          </div>

          <button type="submit" class="btn primary span-2">Enregistrer la recette dans le Sheet</button>
        </form>
      </section>

      <section class="card toolbar">
        <div class="filters">
          <div class="field">
            <label for="rec-search">Rechercher</label>
            <input id="rec-search" type="text" placeholder="Nom ou ingrédient..." value="${escapeHtml(state.filtres.recherche)}">
          </div>
          <div class="field">
            <label for="rec-frigo">Filtre frigo</label>
            <input id="rec-frigo" type="text" placeholder="ex: courgette, boeuf" value="${escapeHtml(state.filtres.frigo)}">
          </div>
        </div>
        <span class="muted">${filtered.length} recette(s) · Exclusions ${escapeHtml(pObj.profil)} : ${escapeHtml(pObj.exclusions || 'aucune')}</span>
      </section>

      <div class="grid-recipes">${rows || '<p class="muted">Aucune recette ne correspond.</p>'}</div>
    `;
  }

  function bindEvents(pObj, slots) {
    document.querySelectorAll('[data-profil]').forEach((btn) => {
      btn.onclick = () => { state.profilActif = btn.dataset.profil; render(); };
    });

    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.onclick = () => { state.tab = btn.dataset.tab; render(); };
    });

    document.querySelectorAll('[data-cmode]').forEach((btn) => {
      btn.onclick = () => { state.coursesMode = btn.dataset.cmode; render(); };
    });

    const fSaison = document.getElementById('f-saison');
    if (fSaison) fSaison.onchange = (e) => { state.filtres.saison = e.target.value; render(); };

    const fFlemme = document.getElementById('f-flemme');
    if (fFlemme) fFlemme.onchange = (e) => { state.filtres.flemmeMax = Number(e.target.value); render(); };

    const fFrigo = document.getElementById('f-frigo');
    if (fFrigo) {
      fFrigo.onchange = (e) => { state.filtres.frigo = e.target.value; render(); };
      fFrigo.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); state.filtres.frigo = e.target.value; render(); }
      };
    }

    const fStrict = document.getElementById('f-strict-frigo');
    if (fStrict) fStrict.onchange = (e) => { state.filtres.strictFrigo = e.target.checked; render(); };

    const recSearch = document.getElementById('rec-search');
    if (recSearch) recSearch.oninput = (e) => { state.filtres.recherche = e.target.value; render(); };

    const recFrigo = document.getElementById('rec-frigo');
    if (recFrigo) recFrigo.oninput = (e) => { state.filtres.frigo = e.target.value; render(); };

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
    document.querySelectorAll('.slot-reste').forEach((el) => {
      el.onchange = () => updateSlot(el.dataset.jour, el.dataset.creneau, { reste: el.checked });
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
          strictFrigo: state.filtres.strictFrigo,
          usedIds
        });
        if (pick) updateSlot(btn.dataset.jour, btn.dataset.creneau, { recette_id: pick.id, actif: true });
      };
    });

    const btnFillWeek = document.getElementById('btn-fill-week');
    if (btnFillWeek) {
      btnFillWeek.onclick = () => {
        const used = [];
        slots.forEach((s) => {
          if (!s.actif) return;
          const pick = Logic.pickRandomRecipe(state.data.recettes, {
            saison: state.filtres.saison,
            flemmeMax: state.filtres.flemmeMax,
            exclusionsCsv: pObj.exclusions,
            frigoCsv: state.filtres.frigo,
            strictFrigo: state.filtres.strictFrigo,
            usedIds: used
          });
          if (!pick) return;
          used.push(pick.id);
          const idx = state.data.planning.findIndex(
            (x) => x.profil === state.profilActif && x.jour === s.jour && x.creneau === s.creneau
          );
          const next = { ...s, recette_id: pick.id, reste: false };
          if (idx >= 0) state.data.planning[idx] = next;
          else state.data.planning.push(next);
        });
        SheetsAPI.saveCache(state.data);
        render();
      };
    }

    const btnSavePlan = document.getElementById('btn-save-planning');
    if (btnSavePlan) {
      btnSavePlan.onclick = async () => {
        setStatus('Sauvegarde...');
        try {
          await SheetsAPI.postAction({ action: 'save_planning', rows: state.data.planning });
          setStatus('Planning enregistré');
        } catch (_) {
          setStatus('Erreur sauvegarde');
        }
      };
    }

    const btnSync = document.getElementById('btn-sync');
    if (btnSync) btnSync.onclick = init;

    const btnCopy = document.getElementById('btn-copy-courses');
    if (btnCopy) {
      btnCopy.onclick = async () => {
        const list = Logic.buildShoppingList(state.data, state.profilActif, state.coursesMode, state.data.courses);
        const text = list.map((i) => `- [${i.coche ? 'x' : ' '}] ${i.ingredient} (${Math.round(i.quantite_totale * 10) / 10} ${i.unite})`).join('\n');
        try {
          await navigator.clipboard.writeText(text);
          setStatus('Liste copiée');
        } catch (_) {
          setStatus('Copie impossible');
        }
      };
    }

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

    const btnAddIng = document.getElementById('btn-add-ing');
    if (btnAddIng) {
      btnAddIng.onclick = () => {
        const nom = document.getElementById('ing-nom').value.trim();
        const qte = document.getElementById('ing-qte').value.trim();
        const unite = document.getElementById('ing-unite').value.trim() || 'g';
        const rayon = document.getElementById('ing-rayon').value;
        if (!nom || !qte) return;
        state.draftIngredients.push({ nom, qte, unite, rayon });
        render();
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
        state.draftIngredients = [];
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
