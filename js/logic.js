const Logic = (() => {
  // Format attendu dans la colonne ingredients : "poulet:180:g:boucherie | riz:70:g:feculents"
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
          qte: Number(qte || 0),
          unite: unite || '',
          rayon: rayon || 'Divers'
        };
      });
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
      kcal: Math.round(recette.kcal * n),
      proteines: Math.round(recette.proteines * n),
      glucides: Math.round(recette.glucides * n),
      lipides: Math.round(recette.lipides * n)
    };
  }

  function matchesExclusion(recette, exclusionsCsv) {
    const excl = String(exclusionsCsv || '')
      .toLowerCase()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!excl.length) return true;
    const tags = String(recette.exclusions || '')
      .toLowerCase()
      .split(',')
      .map((s) => s.trim());
    return !tags.some((t) => excl.includes(t));
  }

  function pickRandomRecipe(recettes, { saison, flemmeMax, exclusionsCsv, frigoCsv, usedIds = [] }) {
    const frigo = String(frigoCsv || '')
      .toLowerCase()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    let pool = recettes.filter((r) => {
      if (saison && saison !== 'toutes' && r.saison !== 'annee' && r.saison !== saison) return false;
      if (flemmeMax && Number(r.flemme) > Number(flemmeMax)) return false;
      if (!matchesExclusion(r, exclusionsCsv)) return false;
      return true;
    });

    if (!pool.length) pool = recettes;
    if (!pool.length) return null;

    const unused = pool.filter((r) => !usedIds.includes(r.id));
    const candidates = unused.length ? unused : pool;

    if (frigo.length) {
      candidates.sort((a, b) => scoreFrigo(b, frigo) - scoreFrigo(a, frigo));
      const top = candidates.slice(0, Math.min(3, candidates.length));
      return top[Math.floor(Math.random() * top.length)];
    }

    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function scoreFrigo(recette, frigo) {
    const ingText = String(recette.ingredients || '').toLowerCase();
    return frigo.reduce((acc, item) => acc + (ingText.includes(item) ? 1 : 0), 0);
  }

  // mode: 'perso' | 'famille' | 'tout'
  function buildShoppingList(data, profilActif, mode, existingEtat = []) {
    const etatMap = new Map();
    existingEtat.forEach((e) => {
      etatMap.set(`${e.profil}__${e.ingredient.toLowerCase()}__${e.unite.toLowerCase()}`, e.coche);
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
        const key = `${mode === 'tout' ? 'tout' : slot.profil}__${ing.nom.toLowerCase()}__${ing.unite.toLowerCase()}`;
        if (!agg.has(key)) {
          agg.set(key, {
            profil: mode === 'tout' ? 'tout' : slot.profil,
            ingredient: ing.nom,
            rayon: ing.rayon,
            quantite_totale: 0,
            unite: ing.unite,
            coche: Boolean(etatMap.get(`${slot.profil}__${ing.nom.toLowerCase()}__${ing.unite.toLowerCase()}`))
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
    pickRandomRecipe,
    buildShoppingList
  };
})();
