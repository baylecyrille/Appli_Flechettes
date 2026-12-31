/* Fléchettes — backend Google Apps Script.
   À coller dans Extensions > Apps Script d'un Google Sheets NEUF (pas celui de la caisse).
   1. Remplacez CODE ci-dessous par un code à vous.
   2. Déployer > Nouveau déploiement > Application web ; exécuter en tant que : moi ; accès : tout le monde.
   3. Copiez l'adresse qui finit par /exec dans les Réglages de l'application, avec le même code.
   Après une modification : Gérer les déploiements > Modifier > Nouvelle version (l'adresse ne change pas). */
var CODE = 'CHANGEZ-MOI';
var ONGLET = 'Parties';
var ENTETES = ['ID', 'Date', 'Jeu', 'Joueurs', 'Vainqueur', 'Résultats', 'Terminée', 'Modifiée', 'Supprimée', 'Données (ne pas modifier)'];

function doGet() { return json_({ ok: true, message: 'Script Fléchettes en service' }); }

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var q = JSON.parse(e.postData.contents);
    if (CODE === 'CHANGEZ-MOI') return json_({ ok: false, erreur: 'changez d\'abord la ligne CODE du script' });
    if (String(q.code) !== CODE) return json_({ ok: false, erreur: 'code d\'accès incorrect' });
    if (q.action !== 'sync') return json_({ ok: false, erreur: 'action inconnue' });
    lock.waitLock(20000);
    return json_(sync_(q));
  } catch (err) {
    return json_({ ok: false, erreur: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function sync_(q) {
  var f = feuille_(), n = f.getLastRow() - 1, maintenant = Date.now();
  var L = n > 0 ? f.getRange(2, 1, n, ENTETES.length).getValues() : [], pos = {};
  L.forEach(function (r, i) { pos[r[0]] = i; });

  (q.parties || []).forEach(function (p) {
    if (!p || !p.id || !p.players) return;
    var i = pos[p.id], ligne = ligne_(p, maintenant);
    if (i == null) { pos[p.id] = L.length; L.push(ligne); f.appendRow(ligne); return; }
    if (L[i][8] === 'oui') return; // supprimée ailleurs
    var ancienne = JSON.parse(L[i][9]);
    if ((ancienne.te || 0) > (p.te || 0)) return; // une version plus récente existe
    L[i] = ligne;
    f.getRange(i + 2, 1, 1, ENTETES.length).setValues([ligne]);
  });
  (q.sup || []).forEach(function (id) {
    var i = pos[id];
    if (i == null || L[i][8] === 'oui') return;
    L[i][7] = maintenant; L[i][8] = 'oui';
    f.getRange(i + 2, 8, 1, 2).setValues([[maintenant, 'oui']]);
  });

  var depuis = Number(q.depuis) || 0, parties = [], sup = [];
  L.forEach(function (r) {
    if (Number(r[7]) < depuis) return;
    if (r[8] === 'oui') sup.push(r[0]); else parties.push(JSON.parse(r[9]));
  });
  return { ok: true, maintenant: maintenant, parties: parties, sup: sup };
}

function ligne_(p, maintenant) {
  var noms = p.players.map(function (j) { return j.name; });
  var data = JSON.stringify(p);
  if (data.length > 49000) throw new Error('partie trop longue pour une cellule');
  return [p.id, Utilities.formatDate(new Date(p.ts), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), txt_(jeu_(p)), txt_(noms.join(', ')),
    txt_(p.done && p.win != null ? noms[p.win] : ''), txt_((p.res || []).map(function (r, i) { return noms[i] + ' ' + r; }).join(' · ')),
    p.done ? 'oui' : 'non', maintenant, '', data];
}
function jeu_(p) { return p.game === 'x01' ? String(p.o.start) : ({ cricket: 'Cricket', clock: 'Tour de l\'horloge', shanghai: 'Shanghai', halve: 'Moitié-moitié', killer: 'Killer', countup: 'Plus haut score', baseball: 'Baseball', golf: 'Golf', gotcha: 'Attrape-moi', knock: 'Élimination', bob27: 'Bob\'s 27', ring: 'Tour des doubles/triples', sector: 'Secteur', finish: 'Finitions', c121: 'Défi 121', prec: 'Précision', group: 'Groupement' })[p.game] || p.game; }
/* Un nom qui commence par = + - @ ne doit pas devenir une formule */
function txt_(v) { v = String(v); return /^[=+\-@]/.test(v) ? "'" + v : v; }

function feuille_() {
  var c = SpreadsheetApp.getActiveSpreadsheet(), f = c.getSheetByName(ONGLET);
  if (!f) {
    f = c.insertSheet(ONGLET);
    f.getRange(1, 1, 1, ENTETES.length).setValues([ENTETES]).setFontWeight('bold');
    f.setFrozenRows(1);
    f.getRange('A:G').setNumberFormat('@'); f.getRange('H:H').setNumberFormat('0'); f.getRange('I:J').setNumberFormat('@');
    f.hideColumns(8, 3);
  }
  return f;
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
