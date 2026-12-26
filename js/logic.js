const Logic = (() => {
  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function formatIngredientLabel(nom) {
    const clean = normalizeText(nom);
    if (!clean) return 'Ingrédient';
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  }

  function normalizeUnit(u) {
    const x = normalizeText(u);
    if (['gr', 'grammes', 'gramme'].includes(x)) return 'g';
    if (['kilogramme', 'kilogrammes', 'kgs'].includes(x)) return 'kg';
    if (['litre', 'litres'].includes(x)) return 'l';
    if (['c.a.s', 'c. a. s.', 'cuillere a soupe', 'cas'].includes(x)) return 'cs';
    if (['c.a.c', 'c. a. c.', 'cuillere a cafe', 'cac'].includes(x)) return 'cc';
    if (['pieces', 'unite', 'unites', 'pce'].includes(x)) return 'piece';
    return x;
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
          nom: formatIngredientLabel(nom || 'ingredient'),
          qte: Number(String(qte || 0).replace(',', '.')) || 0,
          unite: normalizeUnit(unite || ''),
          rayon: normalizeText(rayon || 'divers') || 'divers'
        };
      });
  }

  // Fusionne g/kg et ml/cl/l dans une unité commune
  function toBaseUnit(qte, unite) {
    const u = normalizeUnit(unite);
    if (u === 'kg') return { val: qte * 1000, group: 'mass', displayUnit: 'g' };
    if (u === 'g') return { val: qte, group: 'mass', displayUnit: 'g' };
    if (u === 'l') return { val: qte * 1000, group: 'vol', displayUnit: 'ml' };
    if (u === 'cl') return { val: qte * 10, group: 'vol', displayUnit: 'ml' };
    if (u === 'ml') return { val: qte, group: 'vol', displayUnit: 'ml' };
    return { val: qte, group: `u:${u}`, displayUnit: u };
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
        const qte = Number(match[1].replace(',', '.')) / div;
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
      .filter((p) => normalizeText(p.profil) === normalizeText(profilObj.profil))
      .forEach((p) => map.set(`${normalizeText(p.jour)}_${normalizeText(p.creneau)}`, p));

    const result = [];
    APP_CONFIG.JOURS.forEach((jour) => {
      APP_CONFIG.CRENEAUX.forEach((creneau) => {
        const key = `${jour}_${creneau}`;
        if (map.has(key)) {
          const cur = map.get(key);
          result.push({
            ...cur,
            profil: profilObj.profil,
            jour,
            creneau,
            actif: cur.actif === '' || cur.actif === undefined ? (creneau === 'midi' ? Boolean(profilObj.midi_defaut) : true) : Boolean(cur.actif),
            nb_personnes: Math.max(1, Number(cur.nb_personnes || profilObj.nb_personnes_defaut || 1)),
            recette_id: String(cur.recette_id || '').trim(),
            reste: Boolean(cur.reste)
          });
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
    const map = new Map(recettes.map((r) => [String(r.id).trim(), r]));
    let activeSlots = 0;
    let totalCovers = 0;
    let totalKcal = 0;
    let totalProt = 0;

    slots.forEach((s) => {
      if (!s.actif) return;
      activeSlots += 1;
      const n = Math.max(1, Number(s.nb_personnes || 1));
      totalCovers += n;
      const rec = map.get(String(s.recette_id || '').trim());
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
    const pool = filtered.length
      ? filtered.map((x) => x.recette)
      : (opts.strictFrigo ? [] : recettes);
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
    const idx = (APP_CONFIG.ORDRE_RAYONS || []).indexOf(normalizeText(rayon));
    return idx === -1 ? 999 : idx;
  }

  function buildShoppingList(data, profilActif, mode, existingEtat = []) {
    const etatMap = new Map();
    existingEtat.forEach((e) => {
      const base = toBaseUnit(1, e.unite || '');
      const k = `${normalizeText(e.profil)}__${normalizeText(e.ingredient)}__${base.group}`;
      etatMap.set(k, Boolean(e.coche));
    });

    const recettesMap = new Map(data.recettes.map((r) => [String(r.id).trim(), r]));
    const targetProfils = mode === 'tout' ? ['gael', 'famille'] : [normalizeText(profilActif)];
    const agg = new Map();

    data.planning.forEach((slot) => {
      const slotProfil = normalizeText(slot.profil);
      if (!slot.actif || slot.reste || !slot.recette_id) return;
      if (!targetProfils.includes(slotProfil)) return;
      const recette = recettesMap.get(String(slot.recette_id).trim());
      if (!recette) return;

      const mult = Math.max(1, Number(slot.nb_personnes || 1));
      parseIngredients(recette.ingredients).forEach((ing) => {
        const bucket = mode === 'tout' ? 'tout' : slotProfil;
        const base = toBaseUnit(ing.qte * mult, ing.unite);
        const key = `${bucket}__${normalizeText(ing.nom)}__${base.group}`;
        if (!agg.has(key)) {
          const fallbackChecked =
            etatMap.get(`${slotProfil}__${normalizeText(ing.nom)}__${base.group}`) ??
            etatMap.get(`tout__${normalizeText(ing.nom)}__${base.group}`) ??
            false;
          agg.set(key, {
            profil: bucket,
            ingredient: ing.nom,
            rayon: ing.rayon,
            quantite_totale: 0,
            unite: base.displayUnit,
            coche: Boolean(etatMap.get(key) ?? fallbackChecked)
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
    formatIngredientLabel,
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
