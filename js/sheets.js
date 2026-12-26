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

  async function pullAll() {
  const url = `${APP_CONFIG.API_URL}?action=pull&t=${Date.now()}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const json = await res.json();
  if (json && json.ok === false) {
    throw new Error(json.error || 'Erreur API');
  }

  const payload = json && json.data ? json.data : json;

  const data = {
    recettes: (payload.recettes || []).map((r) => ({
      ...r,
      proteines: r.proteines ?? r['protéines'] ?? 0,
      ingredients: r.ingredients ?? r['ingrédients'] ?? '',
      exclusions: r.exclusions ?? r['exclusions'] ?? r['exclusion'] ?? ''
    })),
    planning: payload.planning || [],
    courses: payload.courses || [],
    profils: (payload.profils && payload.profils.length)
      ? payload.profils
      : [...APP_CONFIG.PROFILS_DEFAUT]
  };

  saveCache(data);
  return data;
}

  async function postAction(payload) {
    if (!APP_CONFIG.API_URL) return { ok: true, localOnly: true };
    const res = await fetch(APP_CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || 'Erreur écriture Sheet');
    return json;
  }

  function emptyData() {
    return {
      recettes: [],
      planning: [],
      courses: [],
      profils: [...APP_CONFIG.PROFILS_DEFAUT]
    };
  }

  function toBool(v) {
    if (typeof v === 'boolean') return v;
    return String(v).toLowerCase() === 'true' || v === 1;
  }

  function normalizeData(raw = {}) {
    const profils = (raw.profils && raw.profils.length ? raw.profils : APP_CONFIG.PROFILS_DEFAUT).map((p) => ({
      profil: String(p.profil || '').trim(),
      nb_personnes_defaut: Number(p.nb_personnes_defaut || 1),
      midi_defaut: toBool(p.midi_defaut),
      exclusions: String(p.exclusions || '')
    }));

    return {
      recettes: (raw.recettes || []).map((r) => ({
        id: String(r.id || '').trim(),
        nom: String(r.nom || '').trim(),
        saison: String(r.saison || 'annee').trim(),
        flemme: Number(r.flemme || 2),
        temps_min: Number(r.temps_min || 20),
        kcal: Number(r.kcal || 0),
        proteines: Number(r.proteines || 0),
        glucides: Number(r.glucides || 0),
        lipides: Number(r.lipides || 0),
        ingredients: String(r.ingredients || ''),
        exclusions: String(r.exclusions || '')
      })),
      planning: (raw.planning || []).map((p) => ({
        profil: String(p.profil || 'gael').trim(),
        jour: String(p.jour || 'lundi').trim(),
        creneau: String(p.creneau || 'soir').trim(),
        actif: toBool(p.actif),
        nb_personnes: Math.max(1, Number(p.nb_personnes || 1)),
        recette_id: String(p.recette_id || '').trim(),
        reste: toBool(p.reste)
      })),
      courses: (raw.courses || []).map((c) => ({
        profil: String(c.profil || 'gael').trim(),
        ingredient: String(c.ingredient || '').trim(),
        rayon: String(c.rayon || 'Divers').trim(),
        quantite_totale: Number(c.quantite_totale || 0),
        unite: String(c.unite || '').trim(),
        coche: toBool(c.coche)
      })),
      profils
    };
  }

  return { loadCache, saveCache, pullAll, postAction };
})();
