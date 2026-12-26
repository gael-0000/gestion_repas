window.APP_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbzoWtoc7sr2lcsqTtkmj_Ht8JRQRduXAsKCzc8vAKqEIxZNnkRVoDvWKVjxejt37J2K/exec',
  STORAGE_KEY: 'gestion_repas_cache_v2',
  PLACARD_KEY: 'gestion_repas_placard_v1',
  JOURS: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'],
  CRENEAUX: ['midi', 'soir'],
  PRESETS_CONVIVES: [1, 2, 4, 6],
  ORDRE_RAYONS: ['legumes', 'boucherie', 'charcuterie', 'frais', 'feculents', 'epicerie', 'divers'],
  PROFILS_DEFAUT: [
    { profil: 'gael', nb_personnes_defaut: 1, midi_defaut: true, exclusions: 'poisson,chou,chou-fleur,oeufs_nature,poires' },
    { profil: 'famille', nb_personnes_defaut: 4, midi_defaut: false, exclusions: '' }
  ]
};
