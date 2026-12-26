window.APP_CONFIG = {
  // Colle ici l'URL /exec de ton déploiement Apps Script
  API_URL: 'https://script.google.com/macros/s/AKfycbzoWtoc7sr2lcsqTtkmj_Ht8JRQRduXAsKCzc8vAKqEIxZNnkRVoDvWKVjxejt37J2K/exec',
  STORAGE_KEY: 'gestion_repas_cache_v1',
  JOURS: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'],
  CRENEAUX: ['midi', 'soir'],
  PROFILS_DEFAUT: [
    { profil: 'gael', nb_personnes_defaut: 1, midi_defaut: true, exclusions: 'poisson,chou,chou-fleur,oeufs_nature,poires' },
    { profil: 'famille', nb_personnes_defaut: 4, midi_defaut: false, exclusions: '' }
  ]
};
