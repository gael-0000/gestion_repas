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
