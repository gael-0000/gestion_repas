const SheetsAPI = (() => {
  function loadCache() {
    try {
      const raw = localStorage.getItem(APP_CONFIG.STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function saveCache(state) {
    try {
      localStorage.setItem(APP_CONFIG.STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function toBool(v) {
    if (typeof v === 'boolean') return v;
    const s = String(v ?? '').trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'vrai' || v === 1;
  }

  function emptyData() {
    return {
      recettes: [],
      planning: [],
      courses: [],
      profils: [...APP_CONFIG.PROFILS_DEFAUT]
    };
  }

  function normalizeData(raw = {}) {
    const profilsSource =
      Array.isArray(raw.profils) && raw.profils.length
        ? raw.profils
        : APP_CONFIG.PROFILS_DEFAUT;

    const profils = profilsSource.map((p) => ({
      profil: String(p.profil || '').trim().toLowerCase(),
      nb_personnes_defaut: Math.max(1, Number(p.nb_personnes_defaut || 1)),
      midi_defaut: toBool(p.midi_defaut),
      exclusions: String(p.exclusions || p.exclusion || '')
    }));

    const recettes = (raw.recettes || []).map((r) => ({
      id: String(r.id || '').trim(),
      nom: String(r.nom || '').trim(),
      saison: String(r.saison || 'annee').trim(),
      flemme: Number(r.flemme || 2),
      temps_min: Number(r.temps_min || 20),
      kcal: Number(r.kcal || 0),
      proteines: Number(r.proteines ?? r['protéines'] ?? 0),
      glucides: Number(r.glucides || 0),
      lipides: Number(r.lipides || 0),
      ingredients: String(r.ingredients ?? r['ingrédients'] ?? ''),
      exclusions: String(r.exclusions ?? r['exclusions'] ?? r['exclusion'] ?? '')
    }));

    const planning = (raw.planning || []).map((p) => ({
      profil: String(p.profil || 'gael').trim().toLowerCase(),
      jour: String(p.jour || 'lundi').trim().toLowerCase(),
      creneau: String(p.creneau || 'soir').trim().toLowerCase(),
      actif: toBool(p.actif),
      nb_personnes: Math.max(1, Number(p.nb_personnes || 1)),
      recette_id: String(p.recette_id || '').trim(),
      reste: toBool(p.reste)
    }));

    const courses = (raw.courses || []).map((c) => ({
      profil: String(c.profil || 'gael').trim().toLowerCase(),
      ingredient: String(c.ingredient || '').trim(),
      rayon: String(c.rayon || 'Divers').trim(),
      quantite_totale: Number(c.quantite_totale || 0),
      unite: String(c.unite || '').trim(),
      coche: toBool(c.coche)
    }));

    return { recettes, planning, courses, profils };
  }

  async function pullAll() {
    if (!APP_CONFIG.API_URL) {
      const cached = loadCache();
      return cached ? normalizeData(cached) : emptyData();
    }

    const url = `${APP_CONFIG.API_URL}?action=pull&t=${Date.now()}`;
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const json = await res.json();
    if (json && json.ok === false) {
      throw new Error(json.error || 'Erreur API');
    }

    const payload = json && json.data ? json.data : json;
    const data = normalizeData(payload);

    saveCache(data);
    return data;
  }

  async function postAction(payload) {
    if (!APP_CONFIG.API_URL) return { ok: true, localOnly: true };
    const res = await fetch(APP_CONFIG.API_URL, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json && json.ok === false) {
      throw new Error(json.error || 'Erreur écriture Sheet');
    }
    return json;
  }

  return { loadCache, saveCache, pullAll, postAction, normalizeData, emptyData };
})();
