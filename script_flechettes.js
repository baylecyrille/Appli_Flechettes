/* Fléchettes — backend Google Apps Script.
   À coller dans Extensions > Apps Script d'un Google Sheets NEUF (pas celui de la caisse).
   1. Remplacez CODE ci-dessous par un code à vous.
   2. Déployer > Nouveau déploiement > Application web ; exécuter en tant que : moi ; accès : tout le monde.
   3. Copiez l'adresse qui finit par /exec dans les Réglages de l'application, avec le même code.
   4. Dans l'application, créez votre compte administrateur : le code ne sert plus ensuite qu'en dépannage.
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
    lock.waitLock(20000);
    if (q.action === 'login') return json_(login_(q));
    var moi = qui_(q);
    if (moi.erreur) return json_({ ok: false, erreur: moi.erreur, deco: !!moi.deco });
    var admin = moi.role === 'admin';
    if (q.action === 'sync') { if (!admin) q.sup = []; return json_(sync_(q)); } // seul un administrateur supprime des parties
    if (q.action === 'pin') return json_(changerPin_(moi, q));
    if (q.action === 'logout') { oublier_(function (r) { return r[0] === moi.jeton; }); return json_({ ok: true }); }
    if (!admin) return json_({ ok: false, erreur: 'réservé aux administrateurs' });
    if (q.action === 'users') return json_({ ok: true, users: lire_(U).map(public_) });
    if (q.action === 'user') return json_(enregistrer_(q));
    if (q.action === 'userSup') return json_(supprimer_(q));
    return json_({ ok: false, erreur: 'action inconnue' });
  } catch (err) {
    return json_({ ok: false, erreur: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- comptes : identifiant + code PIN à 6 chiffres ----------
   Le PIN n'est jamais enregistré : seule une empreinte l'est, calculée avec un secret gardé hors de la feuille.
   Après 5 erreurs, le compte est bloqué 15 minutes. */
var U = { nom: 'Utilisateurs', tetes: ['Identifiant', 'Nom', 'Rôle', 'Actif', 'Sel', 'Empreinte', 'Erreurs', 'Bloqué jusqu\'à', 'PIN à changer'] };
var SE = { nom: 'Sessions', tetes: ['Jeton', 'Identifiant', 'Expire'] };
var ESSAIS = 5, BLOCAGE = 15 * 60000, DUREE = 90 * 86400000;

function onglet_(d) {
  var c = SpreadsheetApp.getActiveSpreadsheet(), f = c.getSheetByName(d.nom);
  if (!f) { f = c.insertSheet(d.nom); f.getRange(1, 1, 1, d.tetes.length).setValues([d.tetes]).setFontWeight('bold'); f.setFrozenRows(1); f.getRange('A:I').setNumberFormat('@'); if (d === SE) f.hideSheet(); }
  return f;
}
function lire_(d) { var f = onglet_(d), n = f.getLastRow() - 1; return n > 0 ? f.getRange(2, 1, n, d.tetes.length).getValues().map(function (r) { return r.map(String); }) : []; }
function ecrire_(d, i, r) { onglet_(d).getRange(i + 2, 1, 1, d.tetes.length).setValues([r]); }
function secret_() { var p = PropertiesService.getScriptProperties(), s = p.getProperty('SECRET'); if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('SECRET', s); } return s; }
function hmac_(t) { return Utilities.base64Encode(Utilities.computeHmacSha256Signature(t, secret_())); }
function empreinte_(pin, sel) { var k = secret_(), h = sel + ':' + pin; for (var i = 0; i < 200; i++) h = Utilities.base64Encode(Utilities.computeHmacSha256Signature(h, k)); return h; }
function public_(r) { return { id: r[0], nom: r[1].replace(/^'/, ''), role: r[2], actif: r[3] === 'oui', bloque: Number(r[7]) > Date.now(), chg: r[8] === 'oui' }; }
function trouver_(L, id) { id = String(id || '').trim().toLowerCase(); for (var i = 0; i < L.length; i++) if (L[i][0] === id) return i; return -1; }
function pinFaible_(p) { return !/^\d{6}$/.test(p) ? 'le code PIN doit avoir 6 chiffres' : /^(\d)\1+$/.test(p) || '01234567890'.indexOf(p) >= 0 || '09876543210'.indexOf(p) >= 0 ? 'ce code PIN est trop facile à deviner' : ''; }
function oublier_(test) { var f = onglet_(SE), L = lire_(SE); for (var i = L.length - 1; i >= 0; i--) if (test(L[i])) f.deleteRow(i + 2); }

/* Vérifie un PIN en comptant les erreurs. Renvoie '' si tout va bien, sinon le message */
function verifier_(L, i, pin) {
  var r = L[i], t = Date.now();
  if (Number(r[7]) > t) return 'trop d\'essais : réessayez dans ' + Math.ceil((Number(r[7]) - t) / 60000) + ' min';
  if (empreinte_(String(pin || ''), r[4]) === r[5]) { if (r[6] !== '0') { r[6] = '0'; r[7] = '0'; ecrire_(U, i, r); } return ''; }
  r[6] = String(Number(r[6]) + 1);
  if (Number(r[6]) >= ESSAIS) { r[6] = '0'; r[7] = String(t + BLOCAGE); }
  ecrire_(U, i, r);
  return 'identifiant ou code PIN incorrect';
}
function login_(q) {
  var L = lire_(U), i = trouver_(L, q.id);
  if (i < 0) { empreinte_('000000', 'x'); return { ok: false, erreur: 'identifiant ou code PIN incorrect' }; }
  var e = verifier_(L, i, q.pin);
  if (e) return { ok: false, erreur: e };
  if (L[i][3] !== 'oui') return { ok: false, erreur: 'ce compte est désactivé' };
  var t = Date.now(), jeton = Utilities.getUuid() + Utilities.getUuid();
  oublier_(function (r) { return Number(r[2]) < t; });
  onglet_(SE).appendRow([hmac_(jeton), L[i][0], String(t + DUREE)]);
  return { ok: true, jeton: jeton, user: public_(L[i]) };
}
/* Qui appelle : un compte connecté (jeton), ou le propriétaire avec le code du script */
function qui_(q) {
  if (q.jeton) {
    var h = hmac_(String(q.jeton)), s = lire_(SE).filter(function (r) { return r[0] === h && Number(r[2]) > Date.now(); })[0];
    var L = s ? lire_(U) : [], i = s ? trouver_(L, s[1]) : -1;
    if (i < 0 || L[i][3] !== 'oui') return { erreur: 'session terminée, reconnectez-vous', deco: true };
    return { id: L[i][0], role: L[i][2], jeton: h };
  }
  var p = PropertiesService.getScriptProperties(), x = (p.getProperty('CODE_ERREURS') || '0:0').split(':').map(Number), t = Date.now();
  if (x[1] < t) x = [0, t + BLOCAGE];
  if (x[0] >= 20) return { erreur: 'trop d\'essais avec le code du script : réessayez dans 15 min' };
  if (!q.code || String(q.code) !== CODE) { p.setProperty('CODE_ERREURS', (x[0] + 1) + ':' + x[1]); return { erreur: 'code d\'accès incorrect' }; }
  return { id: '', role: 'admin', maitre: true };
}
function changerPin_(moi, q) {
  var L = lire_(U), i = trouver_(L, moi.id);
  if (i < 0) return { ok: false, erreur: 'connectez-vous avec un compte' };
  var e = verifier_(L, i, q.ancien) || pinFaible_(String(q.nouveau));
  if (e) return { ok: false, erreur: e };
  L[i][4] = Utilities.getUuid(); L[i][5] = empreinte_(String(q.nouveau), L[i][4]); L[i][8] = 'non';
  ecrire_(U, i, L[i]);
  oublier_(function (r) { return r[1] === moi.id && r[0] !== moi.jeton; }); // les autres appareils devront se reconnecter
  return { ok: true, user: public_(L[i]) };
}
function autreAdmin_(L, i) { return L.some(function (r, k) { return k !== i && r[2] === 'admin' && r[3] === 'oui'; }); }
/* Crée ou modifie un compte ; avec un PIN, le remplace */
function enregistrer_(q) {
  var u = q.user || {}, id = String(u.id || '').trim().toLowerCase(), nom = String(u.nom || '').trim().slice(0, 18), L = lire_(U), i = trouver_(L, id), neuf = i < 0;
  if (!/^[a-z0-9][a-z0-9._-]{2,19}$/.test(id)) return { ok: false, erreur: 'identifiant : 3 à 20 lettres sans accent, chiffres, point ou tiret' };
  if (!nom) return { ok: false, erreur: 'indiquez un nom' };
  if (q.neuf && !neuf) return { ok: false, erreur: 'cet identifiant existe déjà' };
  if (!q.neuf && neuf) return { ok: false, erreur: 'compte introuvable' };
  var e = neuf || q.pin ? pinFaible_(String(q.pin || '')) : ''; if (e) return { ok: false, erreur: e };
  var role = u.role === 'admin' ? 'admin' : 'joueur', actif = u.actif === false ? 'non' : 'oui';
  var r = neuf ? [id, '', '', '', '', '', '0', '0', 'non'] : L[i];
  if (!neuf && (role !== 'admin' || actif !== 'oui') && r[2] === 'admin' && r[3] === 'oui' && !autreAdmin_(L, i)) return { ok: false, erreur: 'il faut garder au moins un administrateur actif' };
  r[1] = txt_(nom); r[2] = role; r[3] = actif;
  if (q.pin) { r[4] = Utilities.getUuid(); r[5] = empreinte_(String(q.pin), r[4]); r[6] = '0'; r[7] = '0'; r[8] = q.garderPin ? 'non' : 'oui'; }
  if (neuf) onglet_(U).appendRow(r); else ecrire_(U, i, r);
  if (!neuf && (q.pin || actif !== 'oui')) oublier_(function (s) { return s[1] === id; });
  return { ok: true, users: lire_(U).map(public_) };
}
function supprimer_(q) {
  var L = lire_(U), i = trouver_(L, q.id);
  if (i < 0) return { ok: false, erreur: 'compte introuvable' };
  if (L[i][2] === 'admin' && L[i][3] === 'oui' && !autreAdmin_(L, i)) return { ok: false, erreur: 'il faut garder au moins un administrateur actif' };
  var id = L[i][0]; onglet_(U).deleteRow(i + 2); oublier_(function (s) { return s[1] === id; });
  return { ok: true, users: lire_(U).map(public_) };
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
