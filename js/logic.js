const Logic = (() => {
  function parseIngredients(str) {
    if (!str) return [];
    return String(str)
      .split('|')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [nom, qte, unite, rayon] = part.split(':').map((s) => (s || '').trim());
        return {
          nom: nom || 'ingredient',
          qte: Number(String(qte || 0).replace(',', '.')) || 0,
          unite: unite || '',
          rayon: rayon || 'Divers'
        };
      });
  }

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function ensurePlanningForProfil(planning, profilObj) {
    const map = new Map();
    planning
      .filter((p) => p.profil === profilObj.profil)
      .forEach((p) => map.set(`${p.jour}_${p.creneau}`, p));

    const result = [];
    APP_CONFIG.JOURS.forEach((jour) => {
      APP_CONFIG.CRENEAUX.forEach((creneau) => {
        const key = `${jour}_${creneau}`;
        if (map.has(key)) {
          result.push({ ...map.get(key) });
        } else {
          const actifDefaut = creneau === 'midi' ? Boolean(profilObj.midi_defaut) : true;
          result.push({
            profil: profilObj.profil,
            jour,
            creneau,
            actif: actifDefaut,
            nb_personnes: Number(profilObj.nb_personnes_defaut || 1),
            recette_id: '',
            reste: false
          });
        }
      });
    });
    return result;
  }

  function scaleMacros(recette, nbPersonnes) {
    const n = Math.max(1, Number(nbPersonnes || 1));
    if (!recette) return { kcal: 0, proteines: 0, glucides: 0, lipides: 0 };
    return {
      kcal: Math.round((Number(recette.kcal) || 0) * n),
      proteines: Math.round((Number(recette.proteines) || 0) * n),
      glucides: Math.round((Number(recette.glucides) || 0) * n),
      lipides: Math.round((Number(recette.lipides) || 0) * n)
    };
  }

  function matchesExclusion(recette, exclusionsCsv) {
    const excl = normalizeText(exclusionsCsv)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!excl.length) return true;
    const hay = normalizeText(`${recette.nom} ${recette.ingredients} ${recette.exclusions}`);
    return !excl.some((t) => hay.includes(t));
  }

  function frigoMatches(recette, frigoCsv) {
    const terms = normalizeText(frigoCsv)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!terms.length) return { count: 0, total: 0, matched: [] };
    const hay = normalizeText(`${recette.nom} ${recette.ingredients}`);
    const matched = terms.filter((t) => hay.includes(t));
    return { count: matched.length, total: terms.length, matched };
  }

  function filterRecipes(recettes, { saison = 'toutes', flemmeMax = 3, exclusionsCsv = '', frigoCsv = '', recherche = '', strictFrigo = false } = {}) {
    const q = normalizeText(recherche);
    return recettes
      .filter((r) => {
        const s = normalizeText(r.saison || 'annee');
        if (saison && saison !== 'toutes' && s !== 'annee' && s !== normalizeText(saison)) return false;
        if (flemmeMax && Number(r.flemme || 2) > Number(flemmeMax)) return false;
        if (!matchesExclusion(r, exclusionsCsv)) return false;
        if (q && !normalizeText(`${r.nom} ${r.ingredients}`).includes(q)) return false;
        const match = frigoMatches(r, frigoCsv);
        if (strictFrigo && match.total > 0 && match.count === 0) return false;
        return true;
      })
      .map((r) => ({ recette: r, frigo: frigoMatches(r, frigoCsv) }))
      .sort((a, b) => b.frigo.count - a.frigo.count || a.recette.nom.localeCompare(b.recette.nom));
  }

  function pickRandomRecipe(recettes, opts = {}) {
    const filtered = filterRecipes(recettes, { ...opts, strictFrigo: Boolean(opts.strictFrigo) });
    const pool = filtered.length ? filtered.map((x) => x.recette) : recettes;
    if (!pool.length) return null;

    const usedIds = opts.usedIds || [];
    const unused = pool.filter((r) => !usedIds.includes(r.id));
    const candidates = unused.length ? unused : pool;

    if (opts.frigoCsv) {
      const topScore = Math.max(...candidates.map((r) => frigoMatches(r, opts.frigoCsv).count));
      if (topScore > 0) {
        const best = candidates.filter((r) => frigoMatches(r, opts.frigoCsv).count === topScore);
        return best[Math.floor(Math.random() * best.length)];
      }
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function buildShoppingList(data, profilActif, mode, existingEtat = []) {
    const etatMap = new Map();
    existingEtat.forEach((e) => {
      etatMap.set(`${e.profil}__${normalizeText(e.ingredient)}__${normalizeText(e.unite)}`, Boolean(e.coche));
    });

    const recettesMap = new Map(data.recettes.map((r) => [r.id, r]));
    const targetProfils = mode === 'tout' ? ['gael', 'famille'] : [profilActif];
    const agg = new Map();

    data.planning.forEach((slot) => {
      if (!slot.actif || slot.reste || !slot.recette_id) return;
      if (!targetProfils.includes(slot.profil)) return;
      const recette = recettesMap.get(slot.recette_id);
      if (!recette) return;

      const mult = Math.max(1, Number(slot.nb_personnes || 1));
      parseIngredients(recette.ingredients).forEach((ing) => {
        const bucket = mode === 'tout' ? 'tout' : slot.profil;
        const key = `${bucket}__${normalizeText(ing.nom)}__${normalizeText(ing.unite)}`;
        if (!agg.has(key)) {
          const prevKey = `${slot.profil}__${normalizeText(ing.nom)}__${normalizeText(ing.unite)}`;
          agg.set(key, {
            profil: bucket,
            ingredient: ing.nom,
            rayon: ing.rayon,
            quantite_totale: 0,
            unite: ing.unite,
            coche: Boolean(etatMap.get(key) ?? etatMap.get(prevKey))
          });
        }
        agg.get(key).quantite_totale += ing.qte * mult;
      });
    });

    return Array.from(agg.values()).sort((a, b) => a.rayon.localeCompare(b.rayon) || a.ingredient.localeCompare(b.ingredient));
  }

  return {
    parseIngredients,
    ensurePlanningForProfil,
    scaleMacros,
    matchesExclusion,
    frigoMatches,
    filterRecipes,
    pickRandomRecipe,
    buildShoppingList
  };
})();
