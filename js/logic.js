const Logic = (() => {
  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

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
          unite: normalizeUnit(unite || ''),
          rayon: normalizeText(rayon || 'divers') || 'divers'
        };
      });
  }

  function normalizeUnit(u) {
    const x = normalizeText(u);
    if (x === 'gr' || x === 'grammes' || x === 'gramme') return 'g';
    if (x === 'kilogramme' || x === 'kilogrammes' || x === 'kgs') return 'kg';
    if (x === 'litre' || x === 'litres') return 'l';
    if (x === 'c.a.s' || x === 'c. a. s.' || x === 'cuillere a soupe') return 'cs';
    if (x === 'c.a.c' || x === 'c. a. c.' || x === 'cuillere a cafe') return 'cc';
    if (x === 'pieces' || x === 'unite' || x === 'unites') return 'piece';
    return x;
  }

  // Fusionne g/kg et ml/cl/l dans une unité lisible
  function toBaseUnit(qte, unite) {
    if (unite === 'kg') return { val: qte * 1000, group: 'mass', displayUnit: 'g' };
    if (unite === 'g') return { val: qte, group: 'mass', displayUnit: 'g' };
    if (unite === 'l') return { val: qte * 1000, group: 'vol', displayUnit: 'ml' };
    if (unite === 'cl') return { val: qte * 10, group: 'vol', displayUnit: 'ml' };
    if (unite === 'ml') return { val: qte, group: 'vol', displayUnit: 'ml' };
    return { val: qte, group: `u:${unite}`, displayUnit: unite };
  }

  function formatQuantity(val, unit) {
    if (unit === 'g' && val >= 1000) return `${Math.round((val / 1000) * 100) / 100} kg`;
    if (unit === 'ml' && val >= 1000) return `${Math.round((val / 1000) * 100) / 100} L`;
    return `${Math.round(val * 10) / 10} ${unit}`.trim();
  }

  // Import texte libre -> base 1 portion
  function importFreeTextRecipe(rawText, partsOrigine = 1) {
    const div = Math.max(1, Number(partsOrigine || 1));
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsed = [];
    lines.forEach((line) => {
      const clean = line.replace(/^[-*•]\s*/, '');
      const match = clean.match(/^(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l|cs|cc|piece|pieces)?\s+(?:de\s+|d'|du\s+|des\s+)?(.+)$/i);
      if (match) {
        const qte = (Number(match[1].replace(',', '.')) / div);
        const unite = normalizeUnit(match[2] || 'piece');
        const nomRaw = match[3].trim();
        const rayon = guessRayon(nomRaw);
        parsed.push(`${normalizeText(nomRaw).replace(/\s+/g, '_')}:${Math.round(qte * 10) / 10}:${unite}:${rayon}`);
      } else {
        parsed.push(`${normalizeText(clean).replace(/\s+/g, '_')}:1:piece:divers`);
      }
    });
    return parsed.join(' | ');
  }

  function guessRayon(nom) {
    const n = normalizeText(nom);
    if (/poulet|boeuf|porc|jambon|dinde|viande|hache|lomo/.test(n)) return 'boucherie';
    if (/courgette|tomate|oignon|ail|carotte|butternut|aubergine|poivron|salade|roquette|citron/.test(n)) return 'legumes';
    if (/riz|pate|pomme de terre|flocon|avoine|semoule|lentille|haricot/.test(n)) return 'feculents';
    if (/lait|skyr|yaourt|fromage|creme|beurre|mozzarella|emmental|parmesan|boursin|oeuf/.test(n)) return 'frais';
    return 'epicerie';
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

  function computeWeekStats(slots, recettes) {
    const map = new Map(recettes.map((r) => [r.id, r]));
    let activeSlots = 0;
    let totalCovers = 0;
    let totalKcal = 0;
    let totalProt = 0;

    slots.forEach((s) => {
      if (!s.actif) return;
      activeSlots += 1;
      const n = Math.max(1, Number(s.nb_personnes || 1));
      totalCovers += n;
      const rec = map.get(s.recette_id);
      if (rec) {
        const m = scaleMacros(rec, n);
        totalKcal += m.kcal;
        totalProt += m.proteines;
      }
    });

    return {
      activeSlots,
      totalCovers,
      avgKcalPerDay: Math.round(totalKcal / 7),
      avgProtPerDay: Math.round(totalProt / 7)
    };
  }

  function matchesExclusion(recette, exclusionsCsv) {
    const excl = normalizeText(exclusionsCsv).split(',').map((s) => s.trim()).filter(Boolean);
    if (!excl.length) return true;
    const hay = normalizeText(`${recette.nom} ${recette.ingredients} ${recette.exclusions}`);
    return !excl.some((t) => hay.includes(t));
  }

  function frigoMatches(recette, frigoCsv) {
    const terms = normalizeText(frigoCsv).split(',').map((s) => s.trim()).filter(Boolean);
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

  function rayonRank(rayon) {
    const idx = APP_CONFIG.ORDRE_RAYONS.indexOf(normalizeText(rayon));
    return idx === -1 ? 999 : idx;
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
        const base = toBaseUnit(ing.qte * mult, ing.unite);
        const key = `${bucket}__${normalizeText(ing.nom)}__${base.group}`;
        if (!agg.has(key)) {
          const prevKey = `${slot.profil}__${normalizeText(ing.nom)}__${normalizeText(ing.unite)}`;
          agg.set(key, {
            profil: bucket,
            ingredient: ing.nom,
            rayon: ing.rayon,
            quantite_totale: 0,
            unite: base.displayUnit,
            coche: Boolean(etatMap.get(key) ?? etatMap.get(prevKey))
          });
        }
        agg.get(key).quantite_totale += base.val;
      });
    });

    return Array.from(agg.values()).sort(
      (a, b) => rayonRank(a.rayon) - rayonRank(b.rayon) || a.ingredient.localeCompare(b.ingredient)
    );
  }

  return {
    normalizeText,
    parseIngredients,
    formatQuantity,
    importFreeTextRecipe,
    ensurePlanningForProfil,
    scaleMacros,
    computeWeekStats,
    matchesExclusion,
    frigoMatches,
    filterRecipes,
    pickRandomRecipe,
    buildShoppingList
  };
})();
