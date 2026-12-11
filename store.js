'use strict';
// Sauvegarde : Supabase si les variables sont définies, sinon un fichier local.
const fs = require('fs');
const path = require('path');

const FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_KEY;
const remote = !!(URL_ && KEY);

const headers = () => ({
  apikey: KEY,
  // Les clés "sb_secret_..." ne sont pas des JWT : pas d'en-tête Authorization.
  ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}),
  'Content-Type': 'application/json',
});

async function load() {
  if (remote) {
    const r = await fetch(`${URL_}/rest/v1/app_state?id=eq.main&select=data`, { headers: headers() });
    // Si la lecture échoue on s'arrête : démarrer à vide écraserait le hall of fame.
    if (!r.ok) throw new Error(`Lecture Supabase impossible (${r.status})`);
    return (await r.json())[0]?.data || null;
  }
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

async function save(data) {
  if (remote) {
    const r = await fetch(`${URL_}/rest/v1/app_state`, {
      method: 'POST',
      headers: { ...headers(), Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ id: 'main', data }),
    });
    if (!r.ok) throw new Error(`Écriture Supabase impossible (${r.status})`);
    return;
  }
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(data));
  fs.renameSync(FILE + '.tmp', FILE);
}

module.exports = { load, save, remote };
