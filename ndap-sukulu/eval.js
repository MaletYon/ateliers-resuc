/* NDAP SUKULU autonome : moteur d'évaluation de l'apprenant (mode « evaluation »).
   La version apprenant ne contient aucun corrigé : l'étudiant répond, sa copie est remise
   puis exportée dans un fichier de synthèse que seul l'enseignant peut ouvrir et corriger.

   Cycle d'une session (une tentative d'une fiche ou d'un lab) :
     en_cours   minuterie en temps réel depuis le début (échéance = début + durée), réponses
                enregistrées au fil de l'eau sur l'appareil ;
     « Enregistrer et terminer » : statut remise, la copie est verrouillée (lecture et export seuls) ;
     temps écoulé pendant la session : remise automatique (motif « temps ») ;
     « Quitter sans enregistrer » : rien n'est remis ; l'étudiant peut se reconnecter et reprendre
                tant que l'échéance n'est pas passée ; après, la session est abandonnee (motif
                « délai ») et ne peut plus être ni reprise ni remise. Elle compte comme une tentative.
   L'état est chiffré sur l'appareil avec la clé de l'étudiant (AES-GCM) : un autre étudiant qui
   utilise le même ordinateur ne peut pas lire ses réponses. */
(function () {
  "use strict";
  var D = window.NS_DATA, U = window.NS_UTILISATEUR, I = window.NS_IDENT, K = window.NS_CRYPTO;
  if (!U) return;
  var C = D.cours, CFG = D.config;
  var DEMO = !!U.demo;   // compte de démonstration : tentatives libres, aucune remise
  var TEL = C.edition === "telephone";
  // Contenu effectif = base + ajouts.js de l'enseignant (après vérification de sa signature).
  var EVALS = [], QUESTIONS = [], ALERTE_AJOUTS = null;
  var CLE = "ndap-sukulu-eval:" + C.code + ":" + U.id;
  var main = document.getElementById("app");
  var S = null, CLES = null, ACTIVE = null, CHRONO = null, SAUVE = null;
  // Serveur de l'entité (ns_serveur.js, 27/12/2026) : tirage, chronomètre, décompte des tentatives et correction faits par le
  // serveur ; la progression (chiffrée par les clés du compte) y est gardée et rechargée depuis n'importe quel navigateur.
  var SRV = window.NS_SERVEUR && window.NS_SRV && !DEMO ? window.NS_SRV : null;
  var DECALAGE = 0;          // horloge du serveur moins horloge de l'appareil (ms)
  var CORR_SRV = {};         // corrections renvoyées par le serveur après remise : id de question -> { r, e }
  function horloge() { return Date.now() + DECALAGE; }
  // Badges de chapitre (badges.js) et mode d'emploi (aide.js). « badges: false » dans cours.yaml les coupe.
  var B = window.NS_BADGES, AIDE = window.NS_AIDE;
  var BADGES_ACTIFS = !!B && CFG.badges !== false;
  var ATT = window.NS_ATTESTATION;
  // Formation continue (cours.yaml « formation_continue ») : tentatives illimitées, score calculé sur l'appareil,
  // chaque tentative historisée dans « Ma progression ». periode « trimestre » : la meilleure tentative du trimestre
  // est retenue ; alerte_seuil : fenêtre qui annonce que le module a atteint le seuil pour la période.
  // Cours académique (cours.yaml « academique ») : reprend la notation sur l'appareil des formations continues,
  // avec 3 tentatives, clôture des chapitres, examens de partie, correction unique et relevé semestriel.
  var ACAD = CFG.academique || null;
  var FC = CFG.formation_continue || (ACAD ? { seuil: ACAD.seuil || CFG.seuil || 60, periode: "tout", releve: true, labs: false } : null);
  var SEUIL_FC = FC ? (FC.seuil || CFG.seuil || 70) : 70;
  // formation_continue.tentatives (ex. 2, Cyber-RCI) : nombre de tentatives limité ; sans cette clé, illimitées.
  var FC_LIM = !!FC && !ACAD && +FC.tentatives > 0;
  var TXT_TENT_FC = FC_LIM ? "Chaque évaluation se passe " + FC.tentatives + " fois au plus et chaque tentative est enregistrée dans « Ma progression », avec son score. " : "Les tentatives sont illimitées : chacune est enregistrée dans « Ma progression », avec son score. ";
  // formation_continue.releve: false (RESUC, OPJ-APJ) : pas de relevé annuel, seulement « Ma progression » détaillée.
  var RELEVE_FC = !!FC && FC.releve !== false;
  // Labs des formations continues : remis au formateur (fichier de synthèse), corrigés sur son poste,
  // note rendue par le fichier de correction signé qu'importe l'apprenant (ou resultats.js publié).
  function labsFC() { return !!FC && EVALS.some(function (e) { return e.type === "lab"; }); }
  function evalFormateur(evId) {
    var R = S && S.resultats && S.resultats.contenu;
    return R && R.evaluations ? R.evaluations.filter(function (x) { return x.id === evId; })[0] || null : null;
  }
  function noteFormateur(evId, n) {   // note sur 20 : retenue (n absent) ou d'une tentative
    var e = evalFormateur(evId); if (!e) return null;
    if (n == null) return e.note == null ? null : e.note;
    var t = (e.tentatives || []).filter(function (x) { return x.n === n; })[0];
    return t && t.note != null ? t.note : null;
  }
  function sur20(n) { return String(Number(n).toFixed(2)).replace(".", ",") + " / 20"; }

  // ------------------------------------------------------------ outils
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function $(id) { return document.getElementById(id); }
  function dateFr(t) { var d = new Date(t); return d.toLocaleDateString("fr-FR") + " à " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); }
  function heure(t) { return new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); }
  function reste(s) { s = Math.max(0, Math.round(s)); var m = Math.floor(s / 60); return (m >= 60 ? Math.floor(m / 60) + " h " + ("0" + (m % 60)).slice(-2) : m) + " min " + ("0" + (s % 60)).slice(-2) + " s"; }
  function maintenant() { return new Date().toISOString(); }
  var qParId = {}, labParId = {}, evParId = {};
  var chapParId = {}; D.chapitres.forEach(function (c) { chapParId[c.id] = c; });
  async function indexer() {
    var A = null, o = window.NS_AJOUTS;
    if (o) {
      try {
        if (o.format !== "ndap-sukulu-ajouts" || o.cours !== C.code) throw new Error("fichier d'un autre cours");
        if (!I || !I.cle_signature) throw new Error("clé de l'enseignant absente de cette version");
        var sansSig = {}; Object.keys(o).forEach(function (k) { if (k !== "sig") sansSig[k] = o[k]; });
        if (!(await K.verifierEnseignant(I.cle_signature, JSON.stringify(sansSig), o.sig))) throw new Error("signature de l'enseignant invalide");
        A = o;
      } catch (e) { ALERTE_AJOUTS = "Les ajouts de l'enseignant (ajouts.js) sont ignorés : " + e.message + ". Le contenu de base reste disponible."; }
    }
    var F = NS_CONTENUS.fusionner(D, A, TEL);
    EVALS = F.evaluations; QUESTIONS = F.questions;
    qParId = {}; F.questions.forEach(function (q) { qParId[q.id] = q; });
    labParId = {}; F.labs.forEach(function (l) { labParId[l.id] = l; });
    evParId = {}; F.toutes.forEach(function (e) { evParId[e.id] = e; });
    if (ACAD) construireParties();
    // indicateur en lecture seule (tests et diagnostic) : aucune donnée personnelle
    window.NS_EVAL_INFO = { questions: F.questions.length, evaluations: EVALS.length, labs: F.labs.length, ajouts: !!A };
  }

  // Générateur pseudo-aléatoire à graine (mulberry32) : même étudiant, même tentative, même tirage.
  function rng(hex) {
    var a = parseInt(hex.slice(0, 8), 16) >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function melanger(a, r) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  // ------------------------------------------------------------ état chiffré
  async function charger() {
    CLES = await K.importerCles(U.aes, U.mac);
    var brut = null; try { brut = JSON.parse(localStorage.getItem(CLE)); } catch (e) {}
    var local = null;
    if (brut) { try { local = await K.dechiffrer(CLES.aes, brut); } catch (e) { if (!SRV) throw e; } }
    S = local || { version: 1, sessions: [], exports: [] };
    if (SRV) {
      // progression gardée sur le serveur : la plus récente des deux est reprise telle quelle
      try {
        var e = await SRV.lireEtat();
        if (e && e.boite) {
          var distant = await K.dechiffrer(CLES.aes, e.boite);
          if (!local || (distant.maj || "") >= (local.maj || "")) S = distant;
        }
      } catch (x) { /* serveur injoignable : la copie de cet appareil sert */ }
      await reconcilier();
    }
  }
  async function sauver(tout_de_suite) {
    S.maj = new Date(horloge()).toISOString();
    var boite = await K.chiffrer(CLES.aes, S);
    try { localStorage.setItem(CLE, JSON.stringify(boite)); } catch (e) { if (!SRV) alert("Enregistrement impossible sur cet appareil : " + e.message); }
    if (SRV) SRV.ecrireEtat(boite, tout_de_suite === true);
  }
  // Tentatives tenues par le serveur : elles remplacent celles de l'appareil (aucune ne peut naître ni disparaître ici).
  function depuisServeur(t) {
    var s = S.sessions.filter(function (x) { return x.srv === t.tid; })[0];
    if (!s) {
      s = { sid: "srv" + t.tid.replace(/[^A-Za-z0-9]/g, ""), srv: t.tid, reponses: {}, journal: [] };
      S.sessions.push(s);
    }
    s.eval = t.eval; s.type = t.type; s.ch = t.ch; s.tentative = t.n; s.duree = t.duree; s.debut = t.debut; s.echeance = t.echeance;
    s.questions = t.questions; s.statut = t.statut; s.motif = t.motif; s.fin = t.fin;
    if (t.statut !== "en_cours") { s.reponses = t.reponses || {}; s.score = t.score; s.periode = periode(t.fin || t.debut); }
    if (t.rapide) s.rapide = true;
    if (typeof t.sorties === "number") s.sorties = t.sorties;
    if (t.corrige) Object.keys(t.corrige).forEach(function (k) { CORR_SRV[k] = t.corrige[k]; });
    return s;
  }
  async function reconcilier() {
    var r = await SRV.etat().catch(function () { return null; });
    if (!r) return;
    if (r.maintenant) DECALAGE = Date.parse(r.maintenant) - Date.now();
    var ids = {};
    r.tentatives.forEach(function (t) { ids[t.tid] = 1; depuisServeur(t); });
    // tentatives notées faites sur l'appareil avant la correction par le serveur : rangées, sans être comptées
    var garder = [];
    S.sessions.forEach(function (x) {
      if ((x.type === "fiche" || x.type === "examen") && !(x.srv && ids[x.srv])) (S.avant_serveur = S.avant_serveur || []).push(x);
      else garder.push(x);
    });
    S.sessions = garder;
  }
  function sauverBientot() { clearTimeout(SAUVE); SAUVE = setTimeout(sauver, 400); }
  function journal(s, evt) { (s.journal = s.journal || []).push({ t: maintenant(), e: evt }); }

  function sessionsDe(evId) { return S.sessions.filter(function (s) { return s.eval === evId; }); }
  function enCours() { return S.sessions.filter(function (s) { return s.statut === "en_cours"; })[0] || null; }

  // Sessions dont l'échéance est passée hors de l'application : abandonnées, non remises.
  function verifierEcheances() {
    var t = horloge(), change = false;
    S.sessions.forEach(function (s) {
      if (s.statut === "en_cours" && Date.parse(s.echeance) <= t && s !== ACTIVE) {
        s.statut = "abandonnee"; s.motif = "delai"; s.fin = s.echeance; journal(s, "close : délai échu hors session"); change = true;
      }
    });
    return change;
  }

  // ------------------------------------------------------------ tirage d'une fiche
  async function tirer(ev, tentative) {
    var r = rng(await K.sha256hex(U.id + "|" + ev.id + "|" + tentative + (ACAD ? "|acad" : "")));   // tirage neuf, distinct des anciennes tentatives
    var pool = QUESTIONS.filter(function (q) { return ev.chs ? ev.chs.indexOf(q.ch) >= 0 : q.ch === ev.ch; });
    var choisis = [], plan = ev.tirage || {};
    Object.keys(plan).forEach(function (t) {
      melanger(pool.filter(function (q) { return q.type === t; }), r).slice(0, plan[t]).forEach(function (q) { choisis.push(q.id); });
    });
    if (choisis.length < ev.questions) {
      melanger(pool.filter(function (q) { return choisis.indexOf(q.id) < 0; }), r).slice(0, ev.questions - choisis.length)
        .forEach(function (q) { choisis.push(q.id); });
    }
    return melanger(choisis, r).slice(0, ev.questions);
  }

  // ------------------------------------------------------------ formation continue : notation sur l'appareil
  function norm(x) {
    return String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[’']/g, "'").replace(/[«»"]/g, "").replace(/\s+/g, " ").trim();
  }
  function estJuste(q, rep, r) {
    if (r === undefined) r = q.r;
    if (rep == null || String(rep).trim() === "" || r == null) return false;
    if (q.type === "qcm") return Number(rep) === r;
    if (q.type === "vf") return rep === (r ? "vrai" : "faux");
    var n = norm(rep);
    return (Array.isArray(r) ? r : [r]).some(function (a) {
      var b = norm(a);
      return n === b || n.replace(/s$/, "") === b.replace(/s$/, "") || n.replace(/^(l'|le |la |les |un |une |des )/, "") === b;
    });
  }
  async function hashControle(l, c, brut) {
    var v = String(brut || "").trim();
    if (!v || !c.h) return "";
    if (c.type === "numerique") {
      var x = parseFloat(v.replace(/\s/g, "").replace(",", "."));
      if (isNaN(x)) return "";
      v = (Math.round(x / c.pas) * c.pas).toFixed(c.decimales);
    } else if (c.type === "liste") {
      v = v.split(/[,;\n]+/).map(norm).filter(Boolean).sort().join(",");
    } else {
      v = norm(v).replace(/\s*([:\/.-])\s*/g, "$1");
    }
    return K.sha256hex(l.id + "|" + c.id + "|" + v);
  }
  async function noter(s) {
    if (s.type !== "fiche" && s.type !== "examen" && !FC.labs) return null;   // labs : correction en ligne à venir
    if (s.questions) {
      var ok = 0;
      for (var n = 0; n < s.questions.length; n++) {
        var q = qParId[s.questions[n]]; if (!q) continue;
        var c = await corrige(q); if (c && estJuste(q, s.reponses[s.questions[n]], c.r)) ok++;
      }
      return s.questions.length ? Math.round(100 * ok / s.questions.length) : 0;
    }
    var l = labParId[s.eval]; if (!l) return 0;
    var tot = 0, gagne = 0;
    for (var i = 0; i < l.controles.length; i++) {
      var c = l.controles[i], p = c.points || 10; tot += p;
      var h = await hashControle(l, c, s.reponses[c.id]);
      if (h && (c.h || []).indexOf(h) >= 0) gagne += p;
    }
    return tot ? Math.round(100 * gagne / tot) : 0;
  }
  function periode(t) {
    if (!FC || FC.periode !== "trimestre") return "tout";
    var d = t ? new Date(t) : new Date();
    return d.getFullYear() + "-T" + (Math.floor(d.getMonth() / 3) + 1);
  }
  function libPeriode(p) { return p === "tout" ? "depuis le début" : p.replace(/^(\d+)-T(\d)$/, function (m, a, t) { return ["", "1er trimestre ", "2e trimestre ", "3e trimestre ", "4e trimestre "][+t] + a; }); }   // libellés entiers, traduisibles
  function meilleur(evId, per) {
    var m = null;
    S.sessions.forEach(function (x) {
      if (x.eval === evId && x.statut === "remise" && x.score != null && (per === "tout" || x.periode === per)) m = m == null ? x.score : Math.max(m, x.score);
    });
    return m;
  }
  function bonneReponse(q, r) {
    if (r === undefined) r = q.r;
    if (q.type === "qcm") return q.options[r];
    if (q.type === "vf") return r ? "Vrai" : "Faux";
    return (Array.isArray(r) ? r : [r]).join(" ou ");
  }
  function nomModule(ch) { var c = chapParId[ch]; return c ? (c.court ? c.court + " · " : "") + c.titre : ch; }
  // Un module = les évaluations actives d'un chapitre ; moyenne des meilleures notes de la période, toutes requises.
  function moduleEtat(ch, per) {
    var evs = EVALS.filter(function (e) { return e.ch === ch && (e.type === "fiche" || FC.labs); });
    var notes = evs.map(function (e) { return meilleur(e.id, per); });
    var faites = notes.filter(function (n) { return n != null; });
    var moy = faites.length ? Math.round(faites.reduce(function (a, b) { return a + b; }, 0) / faites.length) : null;
    return { evs: evs, notes: notes, moyenne: moy, complet: evs.length > 0 && faites.length === evs.length, valide: evs.length > 0 && faites.length === evs.length && moy >= SEUIL_FC };
  }
  function fenetre(titre, html) {
    var f = document.createElement("div");
    f.setAttribute("role", "dialog");
    f.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px";
    f.innerHTML = '<div class="carte" style="max-width:560px;width:100%;border-left:6px solid var(--ok);box-shadow:0 10px 40px rgba(0,0,0,.3)"><h2 style="margin-top:0">' + esc(titre) + "</h2>" + html +
      '<div class="actions"><button class="btn" type="button">J\'ai compris</button></div></div>';
    document.body.appendChild(f);
    f.querySelector("button").onclick = function () { f.remove(); };
  }
  function courbe(points) {
    var larg = 640, haut = 200, g = 34, n = points.length;
    var x = function (i) { return g + (n === 1 ? (larg - 2 * g) / 2 : i * (larg - 2 * g) / (n - 1)); };
    var y = function (v) { return haut - 24 - v * (haut - 40) / 100; };
    var s = '<svg viewBox="0 0 ' + larg + " " + haut + '" width="100%" role="img" aria-label="Évolution des scores" style="font-size:11px">';
    [0, 50, 100].forEach(function (v) { s += '<line x1="' + g + '" x2="' + (larg - 10) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--bord)"/><text x="4" y="' + (y(v) + 4) + '" fill="currentColor">' + v + " %</text>"; });
    s += '<line x1="' + g + '" x2="' + (larg - 10) + '" y1="' + y(SEUIL_FC) + '" y2="' + y(SEUIL_FC) + '" stroke="var(--ok)" stroke-dasharray="5 4"/>';
    if (n > 1) s += '<polyline fill="none" stroke="var(--accent)" stroke-width="2" points="' + points.map(function (p, i) { return x(i) + "," + y(p); }).join(" ") + '"/>';
    points.forEach(function (p, i) { s += '<circle r="3.5" fill="var(--accent)" cx="' + x(i) + '" cy="' + y(p) + '"><title>' + p + " %</title></circle>"; });
    return s + "</svg>";
  }
  function celluleLab(id) {
    var n = noteFormateur(id), ss = S.sessions.filter(function (x) { return x.eval === id && x.statut === "remise"; });
    if (n != null) return "<strong>" + sur20(n) + "</strong>";
    if (!ss.length) return "–";
    return ss.some(function (x) { return x.exporte; }) ? '<span class="doux petit">remis, en attente de correction</span>' : '<a class="petit" href="#/remises">à exporter</a>';
  }
  function jaugeFC(v) { return '<div class="jauge ' + (v == null ? "" : v >= SEUIL_FC ? "ok" : v >= 50 ? "moyen" : "faible") + '"><span style="width:' + (v || 0) + '%"></span></div>'; }
  function vueProgression() {
    if (!FC) return vueAccueil();
    var per = periode(), fin = S.sessions.filter(function (x) { return x.statut !== "en_cours"; });
    var notees = fin.filter(function (x) { return x.score != null; });
    var chs = []; EVALS.forEach(function (e) { if (chs.indexOf(e.ch) < 0) chs.push(e.ch); });
    var etats = chs.map(function (ch) { return { ch: ch, e: moduleEtat(ch, per) }; });
    var valides = etats.filter(function (x) { return x.e.valide; }).length;
    var moys = etats.filter(function (x) { return x.e.moyenne != null; });
    var moyG = moys.length ? Math.round(moys.reduce(function (a, x) { return a + x.e.moyenne; }, 0) / moys.length) : null;
    var tuile = function (v, l) { return '<div class="carte" style="flex:1 1 150px;margin:0;text-align:center"><div style="font-size:28px;font-weight:700">' + v + '</div><div class="petit doux">' + l + "</div></div>"; };
    var h = "<h1>Ma progression</h1><p class=\"doux\">" + esc(U.prenom + " " + U.nom) + " · période retenue : " + esc(libPeriode(per)) + " · seuil " + SEUIL_FC + " %</p>" +
      '<div style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0">' +
      tuile(valides + " / " + chs.length, "modules atteints " + (per === "tout" ? "" : "ce trimestre")) + tuile(moyG == null ? "–" : moyG + " %", "moyenne des modules commencés") +
      tuile(notees.length, "tentatives notées") + tuile(fin.length - notees.length, labsFC() ? "tentatives sans score (abandons et labs)" : "tentatives non remises") + "</div>";
    if (notees.length) h += '<h2>Évolution des scores</h2><div class="carte">' + courbe(notees.slice(-40).map(function (x) { return x.score; })) +
      '<p class="petit doux">Vos ' + Math.min(40, notees.length) + " dernières tentatives notées. La ligne pointillée marque le seuil de " + SEUIL_FC + " %.</p></div>";
    h += '<h2>Par module</h2><div class="carte" style="overflow-x:auto"><table class="tab"><tr><th>Module</th><th>Fiche</th>' + (FC.labs ? "<th>Lab</th>" : labsFC() ? "<th>Lab (note du formateur)</th>" : "") + '<th>Moyenne retenue</th><th>Tentatives</th><th>État</th></tr>' +
      etats.map(function (x) {
        var f = x.e.evs.filter(function (e) { return e.type === "fiche"; })[0], l = EVALS.filter(function (e) { return e.type === "lab" && e.ch === x.ch; })[0];
        var nb = fin.filter(function (y) { return y.ch === x.ch; }).length;
        var mf = f ? meilleur(f.id, per) : null, ml = l ? meilleur(l.id, per) : null;
        var etat = x.e.valide ? '<span class="etiquette ok">atteint</span>' : nb ? '<span class="etiquette avert">en cours</span>' : '<span class="doux petit">non commencé</span>';
        return "<tr><td>" + esc(nomModule(x.ch)) + "</td><td>" + (f ? (mf == null ? "–" : mf + " %") : "") + "</td>" + (FC.labs ? "<td>" + (l ? (ml == null ? "–" : ml + " %") : "") + "</td>" : labsFC() ? "<td>" + (l ? celluleLab(l.id) : "") + "</td>" : "") + "<td" +
           ' style="min-width:120px">' + jaugeFC(x.e.moyenne) + '<span class="petit">' + (x.e.moyenne == null ? "–" : x.e.moyenne + " %") + "</span></td><td>" + nb + "</td><td>" + etat + "</td></tr>";
      }).join("") + '</table><p class="petit doux">Pour chaque évaluation, la meilleure tentative ' + (per === "tout" ? "" : "du trimestre ") + "est retenue. Un module est atteint quand " + (FC.labs ? "toutes ses évaluations sont faites et que leur moyenne atteint " : "sa fiche atteint ") + SEUIL_FC + " %." +
      (labsFC() && !FC.labs ? " Les labs sont notés sur 20 par le formateur et ne comptent pas encore pour atteindre le module." : "") + "</p></div>";
    h += '<h2>Historique de toutes les tentatives</h2><div class="carte" style="overflow-x:auto"><table class="tab"><tr><th>Date</th><th>Évaluation</th><th>Tentative</th><th>Durée</th><th>Score</th><th>État</th>' + (FC.periode === "trimestre" ? "<th>Trimestre</th>" : "") + "</tr>" +
      (fin.length ? fin.slice().reverse().map(function (x) {
        var ev = evParId[x.eval] || { titre: x.eval };
        var min = x.fin ? Math.max(1, Math.round((Date.parse(x.fin) - Date.parse(x.debut)) / 60000)) : null;
        return "<tr><td>" + dateFr(x.fin || x.debut) + "</td><td>" + esc(ev.titre) + "</td><td>" + x.tentative + "</td><td>" + (min ? min + " min" : "–") + "</td><td>" +
          (x.score != null ? "<strong>" + x.score + " %</strong>" : x.type === "lab" && noteFormateur(x.eval, x.tentative) != null ? "<strong>" + sur20(noteFormateur(x.eval, x.tentative)) + "</strong> <span class=\"petit doux\">formateur</span>" : "–") + "</td><td>" + etiquetteStatut(x) + "</td>" + (FC.periode === "trimestre" ? "<td>" + esc(libPeriode(x.periode || periode(x.fin || x.debut))) + "</td>" : "") + "</tr>";
      }).join("") : '<tr><td colspan="7" class="doux">Aucune tentative pour l\'instant.</td></tr>') + "</table></div>";
    cadre("progression", h);
  }

  // ------------------------------------------------------------ formation continue : relevé de notes annuel (bulletin)
  // Un relevé par année civile : les modules sont les matières, une colonne par trimestre (meilleure note du trimestre),
  // puis le détail daté de chaque tentative. Espaces de signature (cours.yaml formation_continue.releve.signataires,
  // « qualité|nom ») et QR code portant le résumé et son empreinte SHA-256. Téléchargement : impression en PDF.
  var STYLE_REL = "@page{size:A4 portrait;margin:12mm}" +
    "body.mode-rel header.barre,body.mode-rel footer.pied,body.mode-rel nav.menu,body.mode-rel .message{display:none !important}body.mode-rel,body.mode-rel main{background:#fff !important}body.mode-rel main{max-width:none;padding:0}" +
    ".rel{max-width:186mm;margin:0 auto 16px;background:#fff;color:#1e1e1e;padding:8mm;font-family:'Times New Roman',Times,serif;font-size:10.5pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}" +
    ".rel-haut{display:flex;align-items:center;gap:6mm;border-bottom:2px solid #012F6B;padding-bottom:3mm}.rel-haut img{height:18mm}.rel-haut img.rel-my{height:11mm}.rel-haut div{flex:1;text-align:center}" +
    ".rel-haut p{margin:0;font-weight:700;font-size:11pt}.rel-haut h1{margin:1mm 0 0;font-size:16pt;color:#012F6B;letter-spacing:.5px}.rel-haut h2{margin:1mm 0 0;font-size:11pt;font-weight:400}" +
    ".rel table{width:100%;border-collapse:collapse;margin:3mm 0}.rel th,.rel td{border:1px solid #A6A6A6;padding:1.2mm 1.6mm;text-align:left;vertical-align:top}" +
    ".rel th{background:#D9D9D9}.rel tr:nth-child(even) td{background:#F2F2F2}.rel td.n{text-align:center;white-space:nowrap}.rel td,.rel th{line-height:1.25}.rel h3{margin:4mm 0 1mm;font-size:11.5pt;color:#012F6B}" +
    ".rel-id{display:flex;justify-content:space-between;margin:3mm 0;gap:4mm}.rel-sig{display:flex;gap:4mm;margin-top:6mm}.rel-sig div{flex:1;text-align:center;border-top:1px solid #A6A6A6;padding-top:2mm;min-height:28mm}" +
    ".rel-sig span{display:block;font-size:9pt;color:#555}.rel-bas{display:flex;gap:4mm;align-items:center;margin-top:4mm;border-top:1px solid #D9D9D9;padding-top:2mm;font-size:8.5pt;color:#555}" +
    ".rel-bas svg{width:24mm;height:24mm;flex:none}.rel-outils{display:flex;gap:10px;justify-content:center;align-items:center;margin:8px 0 14px}" +
    "@media print{.rel-outils{display:none}.rel{padding:0;margin:0;max-width:none}}";
  function trimestreDe(t) { var d = new Date(t); return Math.floor(d.getMonth() / 3) + 1; }
  async function vueReleveFC(annee) {
    var fin = S.sessions.filter(function (x) { return x.statut !== "en_cours"; });
    var annees = []; fin.forEach(function (x) { var a = new Date(x.fin || x.debut).getFullYear(); if (annees.indexOf(a) < 0) annees.push(a); });
    var cour = new Date().getFullYear(); if (annees.indexOf(cour) < 0) annees.push(cour); annees.sort();
    var an = Number(annee) || cour;
    var de = fin.filter(function (x) { return new Date(x.fin || x.debut).getFullYear() === an; });
    var chs = []; EVALS.forEach(function (e) { if (chs.indexOf(e.ch) < 0) chs.push(e.ch); });
    var noteeDe = function (ch, tri) {
      var m = null;
      de.forEach(function (x) { if (x.ch === ch && x.score != null && (!tri || trimestreDe(x.fin || x.debut) === tri)) m = m == null ? x.score : Math.max(m, x.score); });
      return m;
    };
    var lignes = chs.map(function (ch) {
      var t = [1, 2, 3, 4].map(function (k) { return noteeDe(ch, k); });
      var meil = noteeDe(ch, 0);
      return { ch: ch, t: t, meil: meil, nb: de.filter(function (x) { return x.ch === ch; }).length, atteints: t.filter(function (v) { return v != null && v >= SEUIL_FC; }).length };
    });
    var commences = lignes.filter(function (l) { return l.meil != null; });
    var moy = commences.length ? Math.round(commences.reduce(function (a, l) { return a + l.meil; }, 0) / commences.length) : null;
    var sigs = (FC.attestation && FC.attestation.signataires) || [{ qualite: "Le formateur" }];
    var resume = { cours: C.code, annee: an, matricule: U.matricule, nom: U.prenom + " " + U.nom, moyenne: moy, modules: lignes.map(function (l) { return [l.ch, l.t, l.meil]; }), tentatives: de.length };
    var emp = (await K.sha256hex(JSON.stringify(resume))).slice(0, 16).toUpperCase();
    var qrTxt = "NDAP SUKULU " + C.sigle + " · relevé " + an + " · " + U.matricule + " · moyenne " + (moy == null ? "-" : moy + " %") + " · " +
      lignes.filter(function (l) { return l.meil != null && l.meil >= SEUIL_FC; }).length + "/" + chs.length + " modules à " + SEUIL_FC + " % · empreinte " + emp;
    var qr = window.qrcode ? (function () { var q = window.qrcode(0, "M"); q.addData(qrTxt, "Byte"); q.make(); return q.createSvgTag({ cellSize: 3, margin: 0, scalable: true }); })() : "";
    var dt = function (t) { return new Date(t).toLocaleDateString("fr-FR"); };
    var h = '<style id="style-rel">' + STYLE_REL + "</style>" +
      '<div class="rel-outils"><label>Année <select id="rel-an">' + annees.map(function (a) { return "<option" + (a === an ? " selected" : "") + ">" + a + "</option>"; }).join("") + "</select></label>" +
      '<button class="btn" id="rel-pdf" type="button">Télécharger en PDF</button><a class="btn second" href="#/progression">Ma progression</a></div>' +
      // filigrane du relevé annuel : celui des attestations (cours.yaml formation_continue.attestation.filigrane)
      '<div class="rel" style="position:relative;isolation:isolate">' + (FC && FC.attestation && FC.attestation.filigrane ? '<img src="img/' + esc(FC.attestation.filigrane) +
        '" alt="" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:62%;max-height:80%;object-fit:contain;opacity:.08;z-index:-1;pointer-events:none">' : "") +
      '<div class="rel-haut">' + (C.logo_pied ? '<img src="img/' + esc(C.logo_pied) + '" alt="">' : "") +
      "<div><p>" + esc((C.pied || "").split(" · ")[0]) + "</p><h1>RELEVÉ DE NOTES ANNUEL</h1><h2>" + esc(C.titre) + " · année " + an + "</h2></div>" +
      '<img class="rel-my" src="img/logo-maletyon.png" alt=""></div>' +
      '<div class="rel-id"><div><b>' + esc(U.prenom + " " + U.nom) + "</b><br>Identifiant " + esc(U.matricule) + "</div><div style=\"text-align:right\">Édité le " + dt(Date.now()) +
      "<br>Seuil de validation d'un module : " + SEUIL_FC + " %</div></div>" +
      "<h3>Résultats par module et par trimestre</h3><table><tr><th>Module</th><th>T1</th><th>T2</th><th>T3</th><th>T4</th><th>Meilleure note de l'année</th><th>Tentatives</th><th>Trimestres atteints</th></tr>" +
      lignes.map(function (l) {
        return "<tr><td>" + esc(nomModule(l.ch)) + "</td>" + l.t.map(function (v) { return '<td class="n">' + (v == null ? "–" : v + " %") + "</td>"; }).join("") +
          '<td class="n"><b>' + (l.meil == null ? "–" : l.meil + " %") + '</b></td><td class="n">' + l.nb + '</td><td class="n">' + l.atteints + " / 4</td></tr>";
      }).join("") + '<tr><td><b>Moyenne annuelle des modules suivis</b></td><td colspan="4"></td><td class="n"><b>' + (moy == null ? "–" : moy + " %") + '</b></td><td class="n">' + de.length + '</td><td></td></tr></table>' +
      '<p style="font-size:9pt;margin:0">Pour chaque trimestre, la meilleure tentative est retenue. Un module est atteint pour un trimestre quand sa note atteint ' + SEUIL_FC + " %. Les labs sont notés sur 20 par le formateur et ne comptent pas encore pour atteindre un module.</p>";
    [1, 2, 3, 4].forEach(function (k) {
      var ts = de.filter(function (x) { return trimestreDe(x.fin || x.debut) === k; });
      if (!ts.length) return;
      h += "<h3>" + (k === 1 ? "1er" : k + "e") + " trimestre " + an + "</h3><table><tr><th>Jour</th><th>Évaluation</th><th>Tentative</th><th>État</th><th>Note</th></tr>" +
        ts.map(function (x) {
          var ev = evParId[x.eval] || { titre: x.eval };
          return "<tr><td>" + dt(x.fin || x.debut) + "</td><td>" + esc(ev.titre) + '</td><td class="n">' + x.tentative + "</td><td>" + (x.statut === "remise" ? "achevée" : "abandonnée") +
            '</td><td class="n">' + (x.score != null ? x.score + " %" : x.type === "lab" && noteFormateur(x.eval, x.tentative) != null ? sur20(noteFormateur(x.eval, x.tentative)) : "–") + "</td></tr>";
        }).join("") + "</table>";
    });
    if (!de.length) h += '<p style="margin:4mm 0">Aucune tentative enregistrée pour ' + an + ".</p>";
    h += '<div class="rel-sig">' + sigs.map(function (g) { return "<div><b>" + esc(g.qualite) + "</b>" + (g.image ? '<img src="' + esc(g.image) + '" alt="" style="height:18mm;display:block;margin:1mm auto">' : '<div style="height:18mm"></div>') + "<span>" + esc(g.nom || "") + "</span></div>"; }).join("") + "</div>" +
      '<div class="rel-bas">' + qr + "<div>Relevé édité par la salle de classe NDAP SUKULU à partir des tentatives enregistrées sur l'appareil du titulaire. " +
      "Le QR code reprend l'identifiant, l'année, la moyenne et une empreinte du relevé (" + emp + "). Il vaut avec les signatures apposées.</div></div></div>";
    cadre("resultats", h);
    document.body.classList.add("mode-rel");
    $("rel-an").onchange = function () { location.hash = "#/resultats/" + this.value; };
    $("rel-pdf").onclick = function () { window.print(); };
  }

  // ------------------------------------------------------------ cours académiques (cours.yaml « academique »)
  // Règles validées par l'auteur le 30/11/2026 (COURS\Formations Continues\REPRISE_20261130.md) :
  //  - 3 tentatives par évaluation, toutes historisées ; la meilleure est retenue ; une tentative abandonnée vaut 0 ;
  //  - un chapitre est clos après la 3e tentative ou par « Clore le chapitre » (définitif) ; l'examen d'une partie
  //    s'ouvre quand tous ses chapitres sont clos ; pendant les tentatives, seule la note s'affiche ;
  //  - la correction se consulte une seule fois, chapitre (ou examen) clos, jamais pendant un examen de partie ;
  //  - partie = examen 40 % + moyenne des chapitres 60 % (prologue : sa fiche vaut 100 %) ;
  //  - ateliers questions-réponses = moyenne des parties pondérée par leur nombre de chapitres ;
  //  - semestre = labs 20 % + ateliers 40 % + examen final en salle 40 % ; tout en pourcentage, conversion sur 20
  //    au seul calcul du relevé : note = (pourcentage - 20) / 4, bornée entre 0 et 20 (60 % = 10/20).
  var PARTIES = [], CORR_OUVERTE = null;
  var SEUIL_ACAD = ACAD ? (ACAD.seuil || CFG.seuil || 60) : 60;
  function construireParties() {
    PARTIES = []; var cur = null, n = 0;
    D.chapitres.forEach(function (c) {
      var f = EVALS.filter(function (e) { return e.type === "fiche" && e.ch === c.id; })[0];
      if (!f) return;   // chapitre sans fiche : hors notes
      var prologue = !/^C\d+/.test(c.id);
      if (prologue || !cur || cur.prologue || cur.titre !== c.partie) {
        cur = { prologue: prologue, num: prologue ? 0 : ++n, titre: prologue ? (c.court || "Prologue") + " · " + c.titre : c.partie, chs: [], fiches: [] };
        cur.id = prologue ? "PRO-" + c.id : "P" + cur.num;
        PARTIES.push(cur);
      }
      cur.chs.push(c.id); cur.fiches.push(f);
    });
    var X = ACAD.examen || CFG.examen || {};
    PARTIES.forEach(function (p) {
      if (p.prologue) return;
      var ev = { id: "EXAM-" + p.id, type: "examen", ch: "EXAM-" + p.id, partie: p.id, chs: p.chs.slice(), titre: "Examen de la partie " + p.num + " · " + p.titre,
                 questions: X.questions || 20, tirage: X.tirage || CFG.tirage, duree: X.duree || 30 };
      p.examen = ev; EVALS.push(ev); evParId[ev.id] = ev;
    });
    EVALS.forEach(function (e) { e.tentatives = ACAD.tentatives || 3; });
  }
  function partieDe(e) { return PARTIES.filter(function (p) { return p.id === e.partie || p.chs.indexOf(e.ch) >= 0; })[0] || null; }
  function finies(evId) { return sessionsDe(evId).filter(function (x) { return x.statut !== "en_cours"; }); }
  function estClose(ev) { return !!(S.clos || {})[ev.id] || finies(ev.id).length >= ev.tentatives; }
  function noteRetenue(evId) {   // meilleure tentative terminée, abandon = 0 ; null si aucune
    var m = null;
    finies(evId).forEach(function (x) { var v = x.statut === "remise" && x.score != null ? x.score : 0; m = m == null ? v : Math.max(m, v); });
    return m;
  }
  function examOuvert(p) { return p.fiches.every(estClose); }
  function partieClose(p) { return p.prologue ? estClose(p.fiches[0]) : estClose(p.examen); }
  function examenEnCours() { var s = enCours(); return !!(s && s.type === "examen"); }
  function bilanPartie(p) {
    var chap = p.fiches.map(function (f) { return { ch: f.ch, ev: f, note: noteRetenue(f.id), close: estClose(f) }; });
    var moyChap = chap.reduce(function (a, c) { return a + (c.note || 0); }, 0) / chap.length;
    var ex = p.examen ? noteRetenue(p.examen.id) : null;
    return { p: p, chap: chap, moyChap: moyChap, examen: ex, nb: chap.length, close: partieClose(p),
             note: p.prologue ? (chap[0].note || 0) : 0.4 * (ex || 0) + 0.6 * moyChap };
  }
  function bilanAteliers() {
    var B = PARTIES.map(bilanPartie), n = B.reduce(function (a, b) { return a + b.nb; }, 0);
    return { parties: B, nb: n, pct: n ? B.reduce(function (a, b) { return a + b.note * b.nb; }, 0) / n : null, complet: B.every(function (b) { return b.close; }) };
  }
  function vers20(p) { return p == null ? null : Math.min(20, Math.max(0, (p - 20) / 4)); }
  function pc(v) { return v == null ? "–" : String(Math.round(v * 100) / 100).replace(".", ",") + " %"; }
  function n20(v) { return v == null ? "–" : String(Number(v).toFixed(2)).replace(".", ",") + " / 20"; }
  function bilanSemestre() {
    var A = bilanAteliers(), labs = EVALS.filter(function (e) { return e.type === "lab"; });
    // note de lab : rendue par l'enseignant sur 20 (pourcentage / 5), ramenée en pourcentage puis convertie comme le reste
    var pl = labs.map(function (l) { var x = noteFormateur(l.id); return x == null ? null : x * 5; });
    var recus = pl.filter(function (v) { return v != null; }).length;
    var labsPct = labs.length ? pl.reduce(function (a, v) { return a + (v || 0); }, 0) / labs.length : null;
    var R = S.resultats && S.resultats.contenu, salle = R && R.examen_salle != null && R.examen_salle !== "" ? Number(R.examen_salle) : null;   // sur 20, saisi par l'enseignant
    var pL = labs.length ? 0.2 : 0, pA = labs.length ? 0.4 : 0.6, pS = 0.4;   // cours sans lab : ateliers 60 %
    var l20 = labs.length ? vers20(labsPct) : null, a20 = vers20(A.pct);
    var sem = pL * (l20 || 0) + pA * (a20 || 0) + pS * (salle || 0);
    return { A: A, labs: labs, labsPct: labsPct, recus: recus, l20: l20, a20: a20, salle: salle, poids: [pL, pA, pS], sem: sem,
             provisoire: !A.complet || recus < labs.length || salle == null };
  }
  function niveauAcad(p) { return p == null ? null : p >= 95 ? "Excellence" : p >= 85 ? "Maîtrise" : p >= 70 ? "Validé" : p >= SEUIL_ACAD ? "Acquis" : null; }

  // Accueil : une table par partie (fiches des chapitres, labs, examen de la partie)
  function ligneAcad(e, p, ec) {
    var ss = sessionsDe(e.id), fin = finies(e.id), cours = ss.filter(function (s) { return s.statut === "en_cours"; })[0];
    var lab = e.type === "lab", close = !lab && estClose(e), verrou = e.type === "examen" && !examOuvert(p), b = [];
    if (C.revision && C.revision[e.ch] && e.type === "fiche") b.push('<a class="btn petit second" href="' + esc(C.revision[e.ch]) + '" target="_blank" rel="noopener" title="Ouvrir le livre du cours à la page du chapitre">Réviser</a>');
    if (cours) b.push('<a class="btn petit" href="#/session/' + esc(cours.sid) + '">Reprendre</a>');
    else if (verrou) b.push('<span class="doux petit">s\'ouvre quand tous les chapitres de la partie sont clos</span>');
    else if (close || ss.length >= e.tentatives) b.push("");
    else if (ec) b.push('<span class="doux petit">une autre session est en cours</span>');
    else if (!corrigeDisponible(e)) b.push('<span class="doux petit">réservé aux étudiants inscrits</span>');
    else b.push('<a class="btn petit" href="#/commencer/' + esc(e.id) + '">Commencer</a>');
    if (!lab && !close && !cours && fin.length) b.push('<button class="btn petit second" type="button" data-clore="' + esc(e.id) + '">' + (e.type === "examen" ? "Clore l'examen" : "Clore le chapitre") + "</button>");
    if (close) b.push((S.corrections || {})[e.id] ? '<span class="doux petit">correction consultée</span>' : '<a class="btn petit" href="#/correction/' + esc(e.id) + '">Regarder la correction</a>');
    var etat = lab ? (ss.length ? etiquetteStatut(ss[ss.length - 1]) : '<span class="doux">non commencé</span>') :
      close ? '<span class="etiquette ok">clos</span>' : verrou ? '<span class="doux petit">verrouillé</span>' :
      cours ? '<span class="etiquette avert">en cours</span>' : fin.length ? '<span class="etiquette avert">ouvert</span>' : '<span class="doux">non commencé</span>';
    return "<tr><td>" + esc(e.titre) + "</td><td>" + e.duree + " min</td><td>" + ss.length + " / " + e.tentatives + "</td><td>" + (lab ? celluleLab(e.id) : pc(noteRetenue(e.id))) +
      "</td><td>" + etat + '</td><td style="white-space:nowrap">' + b.join(" ") + "</td></tr>";
  }
  function tableauAcad(ec) {
    return PARTIES.map(function (p) {
      var bp = bilanPartie(p), lignes = p.fiches.slice();
      EVALS.forEach(function (e) { if (e.type === "lab" && p.chs.indexOf(e.ch) >= 0) lignes.push(e); });
      if (p.examen) lignes.push(p.examen);
      return "<h2>" + (p.prologue ? esc(p.titre) : "Partie " + p.num + " · " + esc(p.titre)) + '</h2><div style="overflow-x:auto"><table class="tab"><thead><tr><th>Évaluation</th><th>Durée</th><th>Tentatives</th><th>Note retenue</th><th>État</th><th></th></tr></thead><tbody>' +
        lignes.map(function (e) { return ligneAcad(e, p, ec); }).join("") + '</tbody></table></div><p class="petit doux">' +
        (p.prologue ? "Le prologue est à lui seul sa partie : sa fiche vaut 100 % de la note." : "Note de la partie = examen 40 % + moyenne des chapitres 60 %. L'examen s'ouvre quand tous les chapitres de la partie sont clos.") +
        " Note de la partie : <strong>" + pc(bp.note) + "</strong>" + (bp.close ? " (partie close)" : " (provisoire)") + ".</p>";
    }).join("");
  }
  function brancherClore() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-clore]"), function (bt) {
      bt.onclick = async function () {
        var ev = evParId[bt.getAttribute("data-clore")]; if (!ev) return;
        var ex = ev.type === "examen";
        if (!confirm((ex ? "Clore l'examen de la partie ?" : "Clore ce chapitre ?") + "\n\n" + ev.titre + "\nNote retenue : " + pc(noteRetenue(ev.id)) + ".\n\n" +
          "Ce choix est définitif : vous ne pourrez plus faire de tentative. " + (ex ? "La partie sera close et son attestation calculée." : "La correction deviendra consultable une fois.") + "\n\nClore ?")) return;
        S.clos = S.clos || {}; S.clos[ev.id] = maintenant(); await sauver(); vueAccueil();
      };
    });
  }

  // Copie d'une fiche ou d'un examen : la note seule, jamais la correction pendant les tentatives
  function vueCopieAcad(s) {
    var ev = evParId[s.eval] || { titre: s.eval }, close = evParId[s.eval] && estClose(ev), reste_ = ev.tentatives - sessionsDe(s.eval).length;
    var h = '<p class="doux">' + esc(ev.titre) + " · tentative " + s.tentative + " sur " + (ev.tentatives || 3) + "</p><h1>Ma copie</h1>" +
      '<div class="carte"><p>' + etiquetteStatut(s) + " Commencée le " + dateFr(s.debut) + (s.fin ? ", close le " + dateFr(s.fin) : "") + ". " + nbReponses(s) + " / " + nbAttendues(s) + " réponses.</p>" +
      (s.statut === "remise" ? "<p>Note de cette tentative : <strong>" + pc(s.score) + "</strong>. Note retenue : <strong>" + pc(noteRetenue(s.eval)) + "</strong>.</p>" :
        "<p>Le délai est échu sans que la tentative soit terminée. Elle compte pour 0 et figure dans votre historique.</p>") +
      "<p>" + (close ? "Cette évaluation est close. Sa correction se consulte une seule fois depuis « Mes évaluations »." :
        "Pendant les tentatives, seule la note s'affiche. Il vous reste " + Math.max(0, reste_) + " tentative" + (reste_ > 1 ? "s" : "") +
        ". La correction deviendra consultable une fois " + (s.type === "examen" ? "l'examen clos." : "le chapitre clos.")) + "</p>" +
      '<div class="actions"><a class="btn" href="#/accueil">Mes évaluations</a><a class="btn second" href="#/progression">Ma progression</a></div></div>';
    cadre("accueil", h);
  }

  // Correction : une seule consultation, évaluation close, jamais pendant un examen de partie
  async function vueCorrection(evId) {
    var ev = evParId[evId];
    if (!ACAD || !ev || ev.type === "lab") return vueAccueil();
    var deja = (S.corrections || {})[evId];
    var motif = !estClose(ev) ? "La correction n'est visible qu'une fois " + (ev.type === "examen" ? "l'examen clos." : "le chapitre clos.") :
      examenEnCours() ? "La correction ne peut pas s'ouvrir pendant un examen de partie. Terminez d'abord votre examen." :
      deja && CORR_OUVERTE !== evId ? "Vous avez consulté cette correction le " + dateFr(deja) + ". Elle ne se consulte qu'une fois." : null;
    if (motif) return cadre("accueil", '<h1>Correction</h1><p class="message avert">' + esc(motif) + '</p><div class="actions"><a class="btn" href="#/accueil">Retour</a></div>');
    if (!deja) {
      if (!confirm("Regarder la correction de « " + ev.titre + " » ?\n\nElle ne se consulte qu'une seule fois : une fois cette page quittée ou fermée, vous ne pourrez plus y revenir.\n\nOuvrir ?")) return (location.hash = "#/accueil");
      S.corrections = S.corrections || {}; S.corrections[evId] = maintenant(); CORR_OUVERTE = evId; await sauver();
    }
    var h = '<p class="doux">' + esc(ev.titre) + '</p><h1>Correction</h1><p class="message avert">Consultation unique : en quittant cette page, vous ne pourrez plus la rouvrir. Prenez vos notes maintenant.</p>';
    var fin = finies(evId);
    for (var t = 0; t < fin.length; t++) {
      var s = fin[t];
      h += "<h2>Tentative " + s.tentative + " · " + (s.statut === "remise" ? pc(s.score) : "abandonnée (0 %)") + "</h2>";
      if (!s.questions) continue;
      for (var j = 0; j < s.questions.length; j++) {
        var qq = qParId[s.questions[j]], rr = s.reponses[s.questions[j]];
        if (!qq) continue;
        var cc = (await corrige(qq)) || {}, juste = estJuste(qq, rr, cc.r);
        h += blocQuestion(s.questions[j], j, rr, true, qq.type === "qcm" ? await ordreOptions(s, qq.id, qq.options.length) : null)
          .replace(/<\/div>$/, '<p style="margin:8px 0 0"><span class="etiquette ' + (juste ? "ok" : "ko") + '">' + (juste ? "juste" : "à revoir") + "</span> " +
            (juste || cc.r == null ? "" : "Réponse attendue : <strong>" + esc(bonneReponse(qq, cc.r)) + "</strong>. ") + (cc.e ? esc(cc.e) : "") + "</p></div>");
      }
    }
    if (!fin.length) h += '<p class="doux">Aucune tentative terminée.</p>';
    h += '<div class="actions"><a class="btn" href="#/accueil">J\'ai terminé, revenir à mes évaluations</a></div>';
    cadre("accueil", h);
  }

  // Explication du calcul (Ma progression, relevé et mode d'emploi)
  function explicationCalcul() {
    var p = bilanSemestre().poids;
    return '<div class="carte"><h3 style="margin-top:0">Comment votre note est calculée</h3><ol style="margin:0 0 0 18px;padding:0">' +
      "<li>Chaque fiche de chapitre et chaque examen de partie se passe " + (ACAD.tentatives || 3) + " fois au plus. La meilleure tentative est retenue. Une tentative abandonnée vaut 0.</li>" +
      "<li>Note d'une partie = 40 % de l'examen de la partie + 60 % de la moyenne de ses chapitres. Le prologue n'a pas d'examen et sa fiche vaut toute sa partie.</li>" +
      "<li>Note des ateliers questions-réponses = moyenne des parties, chacune pondérée par son nombre de chapitres.</li>" +
      "<li>Note du semestre = " + (p[0] ? "labs " + Math.round(p[0] * 100) + " % + " : "") + "ateliers " + Math.round(p[1] * 100) + " % + examen final en salle " + Math.round(p[2] * 100) + " %. " +
      (p[0] ? "Les labs et l'examen en salle sont notés par votre enseignant." : "L'examen en salle est noté par votre enseignant.") + "</li>" +
      "<li>Tout se calcule en pourcentage. La conversion sur 20 n'intervient que sur le relevé de notes, avec 60 % = 10/20 et 100 % = 20/20, soit note sur 20 = (pourcentage − 20) / 4. En dessous de 20 %, la note est ramenée à 0.</li>" +
      "</ol></div>";
  }
  function introAcad() {
    return '<p class="petit doux">Chaque évaluation est minutée et se passe ' + (ACAD.tentatives || 3) + " fois au plus. La meilleure tentative est retenue et une tentative abandonnée vaut 0. " +
      "Pendant les tentatives, seule la note s'affiche. Un chapitre se clôt après sa dernière tentative ou par le bouton « Clore le chapitre » ; sa correction se consulte alors une seule fois. " +
      "L'examen d'une partie s'ouvre quand tous ses chapitres sont clos." + (labsFC() ? " Les labs se remettent à votre enseignant depuis « Mes labs à remettre »." : "") +
      ' Le détail du calcul figure dans <a href="#/progression">Ma progression</a>.</p>';
  }
  function carteAttAcad() {
    return '<div class="carte"><p style="margin:0">Une attestation est remise pour chaque partie, à sa clôture (examen de la partie clos, ou fiche du prologue close), si la note de la partie atteint <strong>' + SEUIL_ACAD +
      " %</strong>. Son niveau suit celui des badges : Acquis (" + SEUIL_ACAD + " à 70 %), Validé (70 à 85 %), Maîtrise (85 à 95 %), Excellence (95 à 100 %). Elle est signée par l'enseignant et porte un QR code.</p></div>";
  }
  function enseignantPourFormateur(h) {
    return h.replace(/du formateur/g, "de l'enseignant").replace(/au formateur/g, "à l'enseignant").replace(/le formateur/g, "l'enseignant").replace(/Le formateur/g, "L'enseignant").replace(/formateur/g, "enseignant");
  }
  // Corrigé chiffré (cours académiques) : chaque question porte x = { g, iv, ct }, réponse et explication chiffrées
  // (AES-GCM) avec la clé du groupe g (« p » prologue, « c » chapitres). Les clés ne sont pas dans le paquet publié :
  // chaque compte inscrit les reçoit dans identifiants.js (champ kc), chiffrées avec la clé tirée de son mot de passe.
  // Le compte de démonstration ne reçoit que la clé du prologue. Rien n'est gardé en clair : chaque question est
  // déchiffrée au moment de la noter ou de montrer sa correction, puis oubliée.
  var CLES_CORR = null;
  async function clesCorrige() {
    if (CLES_CORR) return CLES_CORR;
    CLES_CORR = {};
    var cpt = I && I.comptes && I.comptes[U.id];
    if (!cpt || !cpt.kc) return CLES_CORR;
    try {
      var o = await K.dechiffrer(CLES.aes, cpt.kc);
      for (var g in o) {
        var b = atob(o[g]), u8 = new Uint8Array(b.length);
        for (var i = 0; i < b.length; i++) u8[i] = b.charCodeAt(i);
        CLES_CORR[g] = await crypto.subtle.importKey("raw", u8, "AES-GCM", false, ["decrypt"]);
      }
    } catch (e) { CLES_CORR = {}; }
    return CLES_CORR;
  }
  async function corrige(q) {
    if (CORR_SRV[q.id]) return CORR_SRV[q.id];
    if (q.r != null) return { r: q.r, e: q.expl };
    if (!q.x || !q.x.g) return null;
    var k = (await clesCorrige())[q.x.g]; if (!k) return null;
    try { var o = await K.dechiffrer(k, q.x); return { r: o.r, e: o.e }; } catch (e) { return null; }
  }
  function corrigeDisponible(ev) {   // le compte de démonstration n'a la clé que du prologue
    return !DEMO || ev.type === "lab" || (ev.type === "fiche" && !/^C\d+/.test(ev.ch));
  }

  // Ma progression (cours académiques)
  function vueProgressionAcad() {
    var Sm = bilanSemestre(), A = Sm.A, fin = S.sessions.filter(function (x) { return x.statut !== "en_cours"; });
    var notees = fin.filter(function (x) { return x.score != null; });
    var closes = A.parties.filter(function (b) { return b.close; }).length;
    var chClos = 0, chTot = 0; A.parties.forEach(function (b) { b.chap.forEach(function (c) { chTot++; if (c.close) chClos++; }); });
    var tuile = function (v, l) { return '<div class="carte" style="flex:1 1 150px;margin:0;text-align:center"><div style="font-size:26px;font-weight:700">' + v + '</div><div class="petit doux">' + l + "</div></div>"; };
    var h = "<h1>Ma progression</h1><p class=\"doux\">" + esc(U.prenom + " " + U.nom) + (I && I.periode ? " · " + esc(I.periode.annee + " · " + I.periode.semestre) : "") + " · seuil de réussite " + SEUIL_ACAD + " %</p>" +
      '<div style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0">' + tuile(chClos + " / " + chTot, "chapitres clos") + tuile(closes + " / " + A.parties.length, "parties closes") +
      tuile(pc(A.pct), "ateliers questions-réponses") + tuile(n20(vers20(A.pct)), "ateliers sur 20") + "</div>";
    if (notees.length) h += '<h2>Évolution des scores</h2><div class="carte">' + courbe(notees.slice(-40).map(function (x) { return x.score; })) +
      '<p class="petit doux">Vos ' + Math.min(40, notees.length) + " dernières tentatives notées. La ligne pointillée marque le seuil de " + SEUIL_ACAD + " %.</p></div>";
    h += '<h2>Par partie</h2><div class="carte" style="overflow-x:auto"><table class="tab"><tr><th>Partie et chapitres</th><th>Note retenue</th><th>Tentatives</th><th>État</th></tr>' +
      A.parties.map(function (b) {
        var p = b.p, calc = p.prologue ? "fiche 100 %" : "0,4 × " + pc(b.examen || 0) + " + 0,6 × " + pc(b.moyChap);
        var t = '<tr><td colspan="4" style="background:var(--fond2,#eef2f7)"><strong>' + (p.prologue ? esc(p.titre) : "Partie " + p.num + " · " + esc(p.titre)) + "</strong> · note de la partie <strong>" + pc(b.note) +
          '</strong> <span class="petit doux">(' + calc + ", coefficient " + b.nb + ")" + (b.close ? "" : ", provisoire") + "</span></td></tr>";
        b.chap.forEach(function (c) {
          t += "<tr><td>" + esc(nomModule(c.ch)) + "</td><td>" + pc(c.note) + "</td><td>" + sessionsDe(c.ev.id).length + " / " + c.ev.tentatives + "</td><td>" +
            (c.close ? '<span class="etiquette ok">clos</span>' : c.note != null ? '<span class="etiquette avert">ouvert</span>' : '<span class="doux petit">non commencé</span>') + "</td></tr>";
        });
        if (p.examen) t += "<tr><td><em>" + esc(p.examen.titre) + "</em></td><td>" + pc(b.examen) + "</td><td>" + sessionsDe(p.examen.id).length + " / " + p.examen.tentatives + "</td><td>" +
          (estClose(p.examen) ? '<span class="etiquette ok">clos</span>' : examOuvert(p) ? '<span class="etiquette avert">ouvert</span>' : '<span class="doux petit">verrouillé</span>') + "</td></tr>";
        return t;
      }).join("") + "</table></div>";
    h += '<h2>Note du semestre</h2><div class="carte" style="overflow-x:auto"><table class="tab"><tr><th>Composante</th><th>Poids</th><th>Pourcentage</th><th>Sur 20</th></tr>' +
      (Sm.labs.length ? "<tr><td>Labs (notés par l'enseignant, " + Sm.recus + " / " + Sm.labs.length + " reçus)</td><td>" + Math.round(Sm.poids[0] * 100) + " %</td><td>" + pc(Sm.labsPct) + "</td><td>" + n20(Sm.l20) + "</td></tr>" : "") +
      "<tr><td>Ateliers questions-réponses</td><td>" + Math.round(Sm.poids[1] * 100) + " %</td><td>" + pc(A.pct) + "</td><td>" + n20(Sm.a20) + "</td></tr>" +
      "<tr><td>Examen final en salle</td><td>" + Math.round(Sm.poids[2] * 100) + " %</td><td></td><td>" + (Sm.salle == null ? '<span class="doux petit">en attente</span>' : n20(Sm.salle)) + "</td></tr>" +
      "<tr><td><strong>Note du semestre</strong></td><td>100 %</td><td></td><td><strong>" + n20(Sm.sem) + "</strong>" + (Sm.provisoire ? ' <span class="etiquette avert">provisoire</span>' : "") + "</td></tr></table>" +
      '<p class="petit doux">Le relevé reste provisoire tant que toutes les parties ne sont pas closes, que les notes de labs et celle de l\'examen en salle ne sont pas arrivées. Elles arrivent avec le fichier de correction de votre enseignant (« Mes labs à remettre »).</p></div>';
    h += explicationCalcul();
    h += '<h2>Historique de toutes les tentatives</h2><div class="carte" style="overflow-x:auto"><table class="tab"><tr><th>Date</th><th>Évaluation</th><th>Tentative</th><th>Durée</th><th>Note</th><th>État</th></tr>' +
      (fin.length ? fin.slice().reverse().map(function (x) {
        var ev = evParId[x.eval] || { titre: x.eval }, min = x.fin ? Math.max(1, Math.round((Date.parse(x.fin) - Date.parse(x.debut)) / 60000)) : null;
        return "<tr><td>" + dateFr(x.fin || x.debut) + "</td><td>" + esc(ev.titre) + "</td><td>" + x.tentative + "</td><td>" + (min ? min + " min" : "–") + "</td><td>" +
          (x.score != null ? "<strong>" + x.score + " %</strong>" : x.type === "lab" && noteFormateur(x.eval, x.tentative) != null ? "<strong>" + sur20(noteFormateur(x.eval, x.tentative)) + "</strong>" : x.statut === "abandonnee" && x.type !== "lab" ? "0 %" : "–") +
          "</td><td>" + etiquetteStatut(x) + "</td></tr>";
      }).join("") : '<tr><td colspan="6" class="doux">Aucune tentative pour l\'instant.</td></tr>') + "</table></div>";
    cadre("progression", h);
  }

  // Relevé de notes semestriel (une matière par semestre), téléchargeable en PDF
  async function vueReleveAcad() {
    var Sm = bilanSemestre(), A = Sm.A, per = I && I.periode ? I.periode.annee + " · " + I.periode.semestre : String(new Date().getFullYear());
    var resume = { cours: C.code, periode: per, matricule: U.matricule, nom: U.prenom + " " + U.nom, ateliers: A.pct, labs: Sm.labsPct, salle: Sm.salle, semestre: Sm.sem, provisoire: Sm.provisoire,
                   parties: A.parties.map(function (b) { return [b.p.id, b.note]; }) };
    var emp = (await K.sha256hex(JSON.stringify(resume))).slice(0, 16).toUpperCase();
    var qrTxt = "NDAP SUKULU " + C.sigle + " · relevé " + per + " · " + U.matricule + " · semestre " + n20(Sm.sem) + (Sm.provisoire ? " (provisoire)" : "") + " · empreinte " + emp;
    var qr = window.qrcode ? (function () { var q = window.qrcode(0, "M"); q.addData(qrTxt, "Byte"); q.make(); return q.createSvgTag({ cellSize: 3, margin: 0, scalable: true }); })() : "";
    var dt = function (t) { return new Date(t).toLocaleDateString("fr-FR"); };
    var h = '<style id="style-rel">' + STYLE_REL + "</style>" +
      '<div class="rel-outils"><button class="btn" id="rel-pdf" type="button">' + (DEMO ? "Télécharger en PDF" : "Télécharger le PDF et le fichier des fiches et examens") + '</button><a class="btn second" href="#/progression">Ma progression</a></div>' +
      '<div class="rel"><div class="rel-haut">' + (C.logo_pied ? '<img src="img/' + esc(C.logo_pied) + '" alt="">' : "") +
      "<div><p>" + esc((C.pied || "").split(" · ").slice(2, 4).join(" · ")) + "</p><h1>RELEVÉ DE NOTES SEMESTRIEL" + (Sm.provisoire ? " (PROVISOIRE)" : "") + "</h1><h2>" + esc(C.titre) + " · UE " + esc(C.code) + " · " + esc(per) + "</h2></div>" +
      '<img class="rel-my" src="img/logo-maletyon.png" alt=""></div>' +
      '<div class="rel-id"><div><b>' + esc(U.prenom + " " + U.nom) + "</b><br>Matricule " + esc(U.matricule) + '</div><div style="text-align:right">Édité le ' + dt(Date.now()) +
      "<br>Seuil de réussite : " + SEUIL_ACAD + " % (10/20)</div></div>" +
      "<h3>Ateliers questions-réponses</h3><table><tr><th>Partie</th><th>Moyenne des chapitres</th><th>Examen de la partie</th><th>Note de la partie</th><th>Coefficient</th><th>Sur 20</th></tr>" +
      A.parties.map(function (b) {
        return "<tr><td>" + esc(b.p.prologue ? b.p.titre : "Partie " + b.p.num + " · " + b.p.titre) + (b.close ? "" : " <i>(en cours)</i>") + '</td><td class="n">' + pc(b.moyChap) + '</td><td class="n">' +
          (b.p.prologue ? "sans examen" : pc(b.examen)) + '</td><td class="n"><b>' + pc(b.note) + '</b></td><td class="n">' + b.nb + '</td><td class="n">' + n20(vers20(b.note)) + "</td></tr>";
      }).join("") + '<tr><td><b>Ateliers (moyenne pondérée)</b></td><td colspan="2"></td><td class="n"><b>' + pc(A.pct) + '</b></td><td class="n">' + A.nb + '</td><td class="n"><b>' + n20(Sm.a20) + "</b></td></tr></table>" +
      "<h3>Note du semestre</h3><table><tr><th>Composante</th><th>Poids</th><th>Sur 20</th></tr>" +
      (Sm.labs.length ? "<tr><td>Labs (" + Sm.recus + " / " + Sm.labs.length + " notés)</td><td class=\"n\">" + Math.round(Sm.poids[0] * 100) + ' %</td><td class="n">' + n20(Sm.l20) + "</td></tr>" : "") +
      '<tr><td>Ateliers questions-réponses</td><td class="n">' + Math.round(Sm.poids[1] * 100) + ' %</td><td class="n">' + n20(Sm.a20) + "</td></tr>" +
      '<tr><td>Examen final en salle</td><td class="n">' + Math.round(Sm.poids[2] * 100) + ' %</td><td class="n">' + (Sm.salle == null ? "en attente" : n20(Sm.salle)) + "</td></tr>" +
      '<tr><td><b>Note du semestre</b></td><td class="n">100 %</td><td class="n"><b>' + n20(Sm.sem) + "</b></td></tr></table>" +
      '<p style="font-size:9pt;margin:0">Meilleure de ' + (ACAD.tentatives || 3) + " tentatives retenue, abandon compté 0. Partie = examen 40 % + chapitres 60 %. Ateliers = parties pondérées par leur nombre de chapitres. " +
      "Calculs en pourcentage, conversion sur 20 au seul relevé : (pourcentage − 20) / 4, bornée entre 0 et 20." + (Sm.provisoire ? " Relevé provisoire : des parties restent ouvertes ou des notes de l'enseignant ne sont pas encore arrivées." : "") + "</p>" +
      "<h3>Détail par chapitre</h3><table><tr><th>Chapitre</th><th>Tentatives</th><th>Note retenue</th></tr>" +
      A.parties.map(function (b) { return b.chap.map(function (c) { return "<tr><td>" + esc(nomModule(c.ch)) + '</td><td class="n">' + sessionsDe(c.ev.id).length + " / " + c.ev.tentatives + '</td><td class="n">' + pc(c.note) + "</td></tr>"; }).join(""); }).join("") + "</table>" +
      '<div class="rel-sig"><div><b>L\'enseignant</b>' + (ACAD.signature ? '<img src="' + esc(ACAD.signature) + '" alt="" style="height:18mm;display:block;margin:1mm auto">' : '<div style="height:18mm"></div>') +
      "<span>" + esc(ACAD.enseignant || "") + "</span></div></div>" +
      '<div class="rel-bas">' + qr + "<div>Relevé édité par la salle de classe NDAP SUKULU à partir des tentatives enregistrées sur l'appareil du titulaire et des notes transmises par l'enseignant. " +
      "Le QR code reprend le matricule, la période, la note du semestre et une empreinte du relevé (" + emp + ").</div></div></div>";
    cadre("resultats", h);
    document.body.classList.add("mode-rel");
    $("rel-pdf").onclick = async function () {
      var fin = S.sessions.filter(function (s) { return s.statut !== "en_cours" && s.type !== "lab"; }), bouton = this;
      if (!DEMO && fin.length) {
        bouton.disabled = true;
        try { await exporter(fin, "_fiches_examens"); }
        catch (e) { alert("Le fichier pour l'enseignant n'a pas pu être créé : " + e.message); }
        bouton.disabled = false;
      }
      window.print();
    };
  }

  // Attestations : une par partie, remise à la clôture de la partie (fin des essais), niveaux alignés sur les badges
  function modulesAcad() {
    var an = I && I.periode ? I.periode.annee : String(new Date().getFullYear());
    return PARTIES.map(function (p) {
      var b = bilanPartie(p), num = p.num, m = { num: num, cle: p.id, titre: p.titre, prologue: p.prologue, total: p.fiches.length + (p.examen ? 1 : 0),
        remis: b.chap.filter(function (c) { return c.note != null; }).length + (b.examen != null ? 1 : 0), complet: b.close, pct: Math.round(b.note * 100) / 100, acad: true };
      var niv = niveauAcad(b.note);
      if (b.close && niv) {
        var date = null; [p.examen || p.fiches[0]].concat(p.fiches).forEach(function (e) { finies(e.id).forEach(function (x) { if (!date || x.fin > date) date = x.fin; }); var c = (S.clos || {})[e.id]; if (c && (!date || c > date)) date = c; });
        var numero = C.sigle + "/" + p.id + "/" + String(an).replace(/\D/g, "").slice(0, 8) + "/" + String(U.matricule).toUpperCase();
        var txt = "NDAP SUKULU " + C.sigle + " · attestation " + numero + " · " + (U.prenom + " " + U.nom).trim() + " · " + (p.prologue ? p.titre : "partie " + num + " « " + p.titre + " »") + " · " + pc(b.note) + " · " + niv;
        m.attestation = { module: num, partie: true, prologue: p.prologue, titre: p.titre, nom: U.nom, prenom: U.prenom, note: String(Math.round(b.note * 100) / 100).replace(".", ","), niveau: niv,
          fiches: p.fiches.length, labs: 0, date: (date || maintenant()).slice(0, 10), numero: numero, annee: I && I.periode ? I.periode.annee + " · " + I.periode.semestre : an,
          chapitres: p.chs.map(function (ch) { return (chapParId[ch] || {}).titre || ch; }),
          contexte: { titre: C.titre, sigle: C.sigle, pied: C.pied, seuil: SEUIL_ACAD, lien: txt, qualite: "L'enseignant",
            signataires: [{ qualite: "L'enseignant", nom: ACAD.enseignant || "", image: ACAD.signature || null }],
            texte_bas: "Elle est calculée par la salle de classe à la clôture de la partie, à partir des tentatives enregistrées : meilleure de " + (ACAD.tentatives || 3) +
              " tentatives, partie = examen 40 % + chapitres 60 %. Elle atteste un résultat de contrôle continu et n'est pas un relevé de notes officiel. Le code ci-contre reprend son contenu." } };
      }
      return m;
    });
  }

  // ------------------------------------------------------------ gabarit
  function cadre(actif, html) {
    var liens = [["accueil", "Mes évaluations"]].concat(FC ? [["progression", "Ma progression"]] : []).concat(FC ? (RELEVE_FC ? [["resultats", "Mon relevé de notes"]] : []).concat(labsFC() ? [["remises", "Mes labs à remettre"]] : []) : [["remises", "Mes remises"], ["resultats", "Mon relevé de notes"]])
      .concat(BADGES_ACTIFS ? [["badges", "Mes badges"]] : []).concat(attestationsVisibles() ? [["attestations", "Mes attestations"]] : []).concat(C.ressources && C.ressources.length ? [["ressources", "Ressources du cours"]] : []).concat(AIDE ? [["aide", "Mode d'emploi"]] : []).concat([["parametres", "Paramètres"]]);
    $("menu").innerHTML = liens.map(function (l) {
      return '<a href="#/' + l[0] + '"' + (l[0] === actif ? ' class="actif"' : "") + ">" + l[1] + "</a>";
    }).join("") + '<a href="#/deconnexion" title="' + esc(U.prenom + " " + U.nom + " · " + U.matricule) + '">Se déconnecter</a>';
    if (ATT) ATT.quitter();
    document.body.classList.remove("mode-rel");
    main.innerHTML = (DEMO ? bandeauDemo() : "") + (ACAD ? enseignantPourFormateur(html) : html);
    window.scrollTo(0, 0);
  }
  function bandeauDemo() {
    return '<p class="message avert">Compte de démonstration : vos sessions restent sur cet appareil et ne sont jamais transmises à l’enseignant. ' +
      '<a href="' + esc(K.lienInscription(C)) + '">Demander mon inscription dans la salle de classe</a></p>';
  }
  function carteInscription() {
    return '<div class="carte"><h3 style="margin-top:0">Rejoindre la salle de classe</h3><p>Le compte de démonstration ne remet aucun fichier. ' +
      "Pour être évalué, demandez votre inscription : le bouton ouvre votre messagerie avec un courriel prérempli, à compléter " +
      "par votre nom, votre établissement et votre matricule.</p>" +
      '<div class="actions"><a class="btn" href="' + esc(K.lienInscription(C)) + '">Demander mon inscription</a></div></div>';
  }
  function epuise(e, ss) { if (ACAD) return ss.length >= e.tentatives || (e.type !== "lab" && estClose(e)); return !DEMO && (!FC || FC_LIM) && ss.length >= e.tentatives; }
  function etiquetteStatut(s) {
    if (s.statut === "remise") return '<span class="etiquette ok">remise' + (s.motif === "temps" ? " (temps écoulé)" : "") + "</span>";
    if (s.statut === "abandonnee") return '<span class="etiquette ko">abandonnée, non remise</span>';
    return '<span class="etiquette avert">en cours</span>';
  }

  // ------------------------------------------------------------ accueil : catalogue
  function vueAccueil() {
    if (verifierEcheances()) sauver();
    var ec = enCours();
    var h = "<h1>" + esc(C.titre) + '</h1><p class="doux">' + esc(U.prenom + " " + U.nom) + " · " + esc(U.matricule) +
      (I && I.periode ? " · " + esc(I.periode.annee + " · " + I.periode.semestre) : "") + "</p>" +
      (ALERTE_AJOUTS ? '<p class="message ko">' + esc(ALERTE_AJOUTS) + "</p>" : "");
    if (ec) {
      var ev = evParId[ec.eval];
      h += '<div class="carte" style="border-left:4px solid var(--avert)"><h3 style="margin-top:0">Session en cours : ' + esc(ev ? ev.titre : ec.eval) + "</h3>" +
        "<p>Tentative " + ec.tentative + ", commencée le " + dateFr(ec.debut) + ". Il vous reste <strong>" + reste((Date.parse(ec.echeance) - horloge()) / 1000) +
        "</strong> (échéance à " + heure(ec.echeance) + "). Passé ce délai, la session sera close sans être remise.</p>" +
        '<div class="actions"><a class="btn" href="#/session/' + esc(ec.sid) + '">Reprendre</a></div></div>';
    }
    if (BADGES_ACTIFS && (!DEMO || FC)) h += B.barre({ code: C.code, liste: listeBadges(), acceptes: S.badges || {} });
    var attAAccepter = attestationsVisibles() ? modulesResultats().filter(function (m) { return m.attestation && !(S.attestations || {})["M" + m.num + (FC ? "-" + periode() : "")]; }).length : 0;
    if (attAAccepter) h += '<p class="message avert" id="att-a-accepter">' + attAAccepter + " attestation" + (attAAccepter > 1 ? "s" : "") + ' de module à accepter. <a href="#/attestations">Mes attestations</a>.</p>';
    var aExporter = S.sessions.filter(function (s) { return s.statut !== "en_cours" && !s.exporte && (!FC || s.type === "lab"); }).length;
    if (aExporter && !DEMO && FC) h += '<p class="message avert">' + aExporter + ' lab(s) terminé(s) pas encore exporté(s). <a href="#/remises">Exporter le fichier à remettre au formateur</a>.</p>';
    if (aExporter && !DEMO && !FC) h += '<p class="message avert">' + aExporter + ' session(s) terminée(s) pas encore exportée(s). <a href="#/remises">Exporter mon fichier de synthèse</a>.</p>';
    h += ACAD ? introAcad() : FC ? '<p class="petit doux">Chaque évaluation est minutée. ' + TXT_TENT_FC +
      (FC.periode === "trimestre" ? "Pour chaque trimestre, votre meilleure tentative est retenue. " : "Votre meilleure tentative est retenue. ") +
      "La correction s'affiche dès la fin de chaque fiche et votre tableau de bord se met à jour aussitôt. Rien n'est à remettre. " +
      "Un module est atteint quand la moyenne de ses fiches atteint " + SEUIL_FC + " %." + (labsFC() ? " Les labs se remettent au formateur depuis « Mes labs à remettre » : sa note s'affiche dans « Ma progression » dès que vous importez sa correction." : "") + "</p>" : DEMO ? '<p class="petit doux">Chaque évaluation est minutée ; le compte de démonstration a des tentatives illimitées. ' +
      "La note ne s'affiche pas : les corrigés restent chez l'enseignant, qui ne corrige que les étudiants inscrits.</p>" :
      '<p class="petit doux">Chaque évaluation est minutée et compte un nombre limité de tentatives. ' +
      "Votre note ne s'affiche pas ici : votre enseignant corrige les fichiers de synthèse. Dès que sa correction arrive, vos notes apparaissent dans « Mon relevé de notes », avec vos badges et vos attestations.</p>";
    if (ACAD) h += tableauAcad(ec); else ["fiche", "lab"].forEach(function (type) {
      var liste = EVALS.filter(function (e) { return e.type === type; });
      if (!liste.length) return;
      h += "<h2>" + (type === "fiche" ? "Fiches de questions" : "Labs") + '</h2><div style="overflow-x:auto"><table class="tab"><thead><tr><th>Évaluation</th><th>Durée</th><th>Tentatives</th><th>Dernier état</th><th></th></tr></thead><tbody>' +
        liste.map(function (e) {
          var ss = sessionsDe(e.id), der = ss[ss.length - 1], cours = ss.filter(function (s) { return s.statut === "en_cours"; })[0];
          var bouton = cours ? '<a class="btn petit" href="#/session/' + esc(cours.sid) + '">Reprendre</a>' :
            epuise(e, ss) ? '<span class="doux petit">tentatives épuisées</span>' :
            ec ? '<span class="doux petit">une autre session est en cours</span>' :
            '<a class="btn petit" href="#/commencer/' + esc(e.id) + '">Commencer</a>';
          if (C.revision && C.revision[e.ch] && e.type === "fiche") bouton = '<a class="btn petit second" href="' + esc(C.revision[e.ch]) + '" target="_blank" rel="noopener" title="' + (C.revision_type === "livre" ? "Ouvrir le guide à la page du chapitre" : "Ouvrir les diapositives du module") + '">Réviser</a> ' + bouton;
          return "<tr><td>" + esc(e.titre) + "</td><td>" + e.duree + " min</td><td>" + ss.length + (DEMO || (FC && !FC_LIM) ? "" : " / " + e.tentatives) + "</td><td>" +
            (der ? etiquetteStatut(der) + (FC && meilleur(e.id, periode()) != null ? ' <span class="petit">meilleur ' + meilleur(e.id, periode()) + " %</span>" : "") : '<span class="doux">non commencée</span>') + '</td><td style="white-space:nowrap">' + bouton + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    });
    if (C.ressources && C.ressources.length) {
      // les documents et les présentations sont dans le menu « Ressources du cours »
    } else if (C.documents && C.documents.length) {   // cours.yaml « documents » : un bouton par document, chacun une seule fois
      h += '<h2>Le cours</h2><div class="carte"><div class="actions" style="margin-top:0">' + C.documents.map(function (d, i) {
        return '<a class="btn' + (i ? " second" : "") + '" href="' + esc(d.chemin) + '" download>Télécharger ' + esc(d.libelle) + ' (PDF)</a>'; }).join("") + '</div></div>';
    } else if (C.pdf) { var lib = C.libelle_pdf || "le livre du cours";
      h += '<h2>Le cours</h2><div class="carte"><div class="actions" style="margin-top:0"><a class="btn" href="' + esc(C.pdf) + '" target="_blank">Ouvrir ' + esc(lib) + ' (PDF)</a>' +
        '<a class="btn second" href="' + esc(C.pdf) + '" download>Télécharger ' + esc(lib) + ' (PDF)</a></div></div>'; }
    cadre("accueil", h);
    if (ACAD) brancherClore();
  }

  // ------------------------------------------------------------ démarrer une tentative
  async function commencer(evId) {
    var ev = evParId[evId];
    if (!ev) return (location.hash = "#/accueil");
    verifierEcheances();
    var ec = enCours();
    if (ec) return (location.hash = "#/session/" + ec.sid);
    var ss = sessionsDe(evId);
    if (epuise(ev, ss)) { alert("Vous avez utilisé vos " + ev.tentatives + " tentatives pour cette évaluation."); return (location.hash = "#/accueil"); }
    if (ACAD && !corrigeDisponible(ev)) { alert("Compte de démonstration : seul le prologue est noté. Les chapitres et les examens sont réservés aux étudiants inscrits."); return (location.hash = "#/accueil"); }
    if (ACAD && ev.type === "examen" && !examOuvert(partieDe(ev))) { alert("L'examen de la partie s'ouvre quand tous ses chapitres sont clos."); return (location.hash = "#/accueil"); }
    var n = ss.length + 1;
    if (!confirm(ev.titre + "\n\nTentative " + n + (ACAD || FC_LIM || !(DEMO || FC) ? " sur " + ev.tentatives : "") + ", durée " + ev.duree + " minutes.\n\n" +
      "La minuterie démarre maintenant et ne s'arrête pas, même si vous quittez l'application. " +
      (ACAD ? "La meilleure de vos tentatives est retenue. Une tentative commencée puis abandonnée compte pour 0." : FC ? (FC_LIM ? "Vous avez droit à " + ev.tentatives + " tentatives et chacune est enregistrée dans Ma progression." : "Les tentatives sont illimitées et chacune est enregistrée dans Ma progression.") : "Cette tentative sera décomptée même si vous quittez sans enregistrer.") + "\n\nCommencer ?")) return (location.hash = "#/accueil");
    if (SRV && (ev.type === "fiche" || ev.type === "examen")) {
      var t;
      try { t = await SRV.demarrer(ev.id); }
      catch (e) { alert(e.message); return (location.hash = "#/accueil"); }
      if (t.maintenant) DECALAGE = Date.parse(t.maintenant) - Date.now();
      var s2 = depuisServeur(t);
      journal(s2, "début");
      await sauver(true);
      location.hash = "#/session/" + s2.sid;
      return;
    }
    var debut = new Date();
    var s = { sid: K.b64(crypto.getRandomValues(new Uint8Array(9))).replace(/[+/=]/g, ""), eval: ev.id, type: ev.type, ch: ev.ch,
              tentative: n, duree: ev.duree, debut: debut.toISOString(), echeance: new Date(debut.getTime() + ev.duree * 60000).toISOString(),
              fin: null, statut: "en_cours", motif: null, reponses: {}, journal: [] };
    if (ACAD) s.acad = true;
    if (ev.type === "fiche" || ev.type === "examen") s.questions = await tirer(ev, n);
    journal(s, "début");
    S.sessions.push(s);
    await sauver();
    location.hash = "#/session/" + s.sid;
  }

  // ------------------------------------------------------------ session
  function blocQuestion(qid, i, rep, lecture, ordre) {
    var q = qParId[qid];
    if (!q) return '<div class="carte question">Question ' + esc(qid) + " introuvable dans cette version.</div>";
    var dis = lecture ? " disabled" : "", h = '<div class="carte question"><span class="sect etiquette">' + esc(q.section) + '</span><span class="num">' + (i + 1) + ".</span>";
    if (q.type === "qcm") {
      h += esc(q.q) + '<div class="options">' + ordre.map(function (k) {
        return '<label><input type="radio" name="' + esc(qid) + '" value="' + k + '"' + (String(rep) === String(k) ? " checked" : "") + dis + ">" + esc(q.options[k]) + "</label>";
      }).join("") + "</div>";
    } else if (q.type === "vf") {
      h += '<span class="etiquette">Vrai ou faux</span> ' + esc(q.q) + '<div class="options">' + ["vrai", "faux"].map(function (v) {
        return '<label><input type="radio" name="' + esc(qid) + '" value="' + v + '"' + (rep === v ? " checked" : "") + dis + ">" + (v === "vrai" ? "Vrai" : "Faux") + "</label>";
      }).join("") + "</div>";
    } else if (q.type === "oral") {
      h += esc(q.q) + '<div style="margin-top:8px"><textarea name="' + esc(qid) + '" rows="4"' + dis + ' style="width:100%;padding:7px 10px;border:1px solid var(--bord);border-radius:8px;background:var(--fond);color:var(--texte)">' + esc(rep || "") + "</textarea></div>";
    } else {
      h += '<span class="etiquette">Complétez</span> ' + esc(q.q) +
        '<div style="margin-top:8px"><input type="text" name="' + esc(qid) + '" value="' + esc(rep || "") + '" autocomplete="off" placeholder="Votre réponse"' + dis + "></div>";
    }
    return h + "</div>";
  }
  function blocControle(l, k, i, rep, lecture) {
    return '<div class="carte question"><span class="sect etiquette">Partie ' + esc(k.partie) + " · " + k.points + ' pts</span><span class="num">' + (i + 1) + ".</span>" +
      esc(k.question) + (k.unite ? ' <span class="doux">(' + esc(k.unite) + ")</span>" : "") +
      '<div style="margin-top:8px"><input type="text" name="' + esc(k.id) + '" value="' + esc(rep || "") + '" autocomplete="off" placeholder="' + (k.type === "liste" ? "Valeurs séparées par des virgules" : k.type === "numerique" ? "Un nombre" : "Votre constat") + '"' + (lecture ? " disabled" : "") + "></div>" +
      (k.indice && !lecture ? '<details class="petit doux" style="margin-top:6px"><summary>Indice</summary>' + esc(k.indice) + "</details>" : "") + "</div>";
  }
  async function ordreOptions(s, qid, n) {
    var r = rng(await K.sha256hex(s.sid + "|" + qid)), a = [];
    for (var i = 0; i < n; i++) a.push(i);
    return melanger(a, r);
  }
  function nbReponses(s) {
    return Object.keys(s.reponses).filter(function (k) { return String(s.reponses[k]).trim() !== ""; }).length;
  }
  function nbAttendues(s) { return s.questions ? s.questions.length : (labParId[s.eval] ? labParId[s.eval].controles.length : 0); }

  // Règle du 27/12/2026 : pas de remise avant la moitié du temps prévu (fiche, test, devoir, lab).
  // Avant ce temps minimal, une fenêtre invite à relire la copie et indique le temps qui reste à attendre.
  // Le serveur refuse de son côté toute remise anticipée et la consigne dans le journal.
  function tempsMini(s) { return s.duree ? s.duree * 60 / 2 : 0; }
  function mmss(x) { x = Math.max(0, Math.ceil(x)); return Math.floor(x / 60) + " min " + ("0" + (x % 60)).slice(-2) + " s"; }
  function alerteAttente(s, manque) {
    var f = document.createElement("div");
    f.setAttribute("style", "position:fixed;inset:0;background:rgba(10,25,45,.6);display:flex;align-items:center;justify-content:center;z-index:9999;padding:1em");
    f.innerHTML = '<div class="carte" role="alertdialog" aria-modal="true" style="max-width:560px;width:100%;margin:0">' +
      '<h2 style="margin-top:0">' + esc("Il est trop tôt pour remettre") + "</h2>" +
      "<p>" + esc("L'évaluation prévoit ") + "<strong>" + s.duree + " min</strong>" + esc(". La remise s'ouvre quand la moitié de ce temps est écoulée, soit après ") +
      "<strong>" + mmss(tempsMini(s)) + "</strong>.</p>" +
      "<p>" + esc("Remise possible dans ") + '<strong id="aa-reste"></strong>.</p>' +
      "<p>" + esc("Profitez de ce temps pour relire votre copie. Reprenez chaque question jusqu'au bout et vérifiez chaque réponse par vous-même.") + "</p>" +
      "<p>" + esc("Ne vous fiez ni à l'écran ni à la feuille d'un voisin : les questions et l'ordre des réponses changent d'un participant à l'autre et d'une tentative à l'autre.") + "</p>" +
      (manque > 0 ? "<p><strong>" + manque + "</strong> " + esc("question(s) restent sans réponse.") + "</p>" : "") +
      '<div class="actions"><button class="btn" type="button" id="aa-relire">' + esc("Relire ma copie") + "</button></div></div>";
    document.body.appendChild(f);
    journal(s, "remise demandée avant le temps minimal : relecture proposée");
    function maj() {
      var r = tempsMini(s) - (horloge() - Date.parse(s.debut)) / 1000, e = document.getElementById("aa-reste");
      if (e) e.textContent = mmss(r);
    }
    maj(); var tm = setInterval(maj, 1000);
    f.querySelector("#aa-relire").focus();
    f.querySelector("#aa-relire").onclick = function () {
      clearInterval(tm); f.remove(); sauverBientot();
      var q = document.querySelector("#copie .question, #copie .carte"); if (q) q.scrollIntoView({ behavior: "smooth", block: "start" });
    };
  }

  // ------------------------------------------------------------ verrou d'évaluation (règles du 27/12/2026)
  // Fiches notées et examens (sessions à questions) : plein écran obligatoire, copier, coller, sélection, clic droit
  // et impression bloqués, chaque sortie de la page comptée. Avertissement à la 1re et à la 2e sortie,
  // copie remise d'office à la 3e. Le serveur compte les sorties de son côté et fait foi. Le mode Réviser reste libre.
  // Les labs (travail sur des pièces hors de la page) ne sont pas verrouillés.
  var VERROU = null, SORTIES_MAX = 3;
  function aVerrouiller(s) { return !!(s && s.questions && s.statut === "en_cours"); }
  function pleinEcranPossible() { return !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen); }
  function estPleinEcran() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function demanderPleinEcran() {
    var d = document.documentElement, f = d.requestFullscreen || d.webkitRequestFullscreen;
    if (!f) return Promise.resolve();
    try { return Promise.resolve(f.call(d)).catch(function () {}); } catch (e) { return Promise.resolve(); }
  }
  function quitterPleinEcran() {
    try { if (estPleinEcran()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) {}
  }
  // Fenêtres du navigateur ouvertes par l'application elle-même (confirm, alert) : elles ne comptent pas comme une sortie.
  function sansSortie(fn) {
    if (VERROU) VERROU.pause = true;
    try { return fn(); } finally { setTimeout(function () { if (VERROU) VERROU.pause = false; }, 400); }
  }
  function cacheVerrou(html, bouton, action) {
    var v = document.getElementById("ns-voile");
    if (!v) {
      v = document.createElement("div"); v.id = "ns-voile";
      v.setAttribute("style", "position:fixed;inset:0;background:#0d2238;display:flex;align-items:center;justify-content:center;z-index:9998;padding:1em");
      document.body.appendChild(v);
    }
    v.innerHTML = '<div class="carte" role="alertdialog" aria-modal="true" style="max-width:600px;width:100%;margin:0">' + html +
      '<div class="actions"><button class="btn" type="button" id="ns-voile-ok">' + esc(bouton) + "</button></div></div>";
    v.querySelector("#ns-voile-ok").onclick = action;
    v.querySelector("#ns-voile-ok").focus();
  }
  function oterVoile() { var v = document.getElementById("ns-voile"); if (v) v.remove(); }
  function reglesVerrou() {
    return "<ul><li>" + esc("L'évaluation se passe en plein écran.") + "</li><li>" +
      esc("Copier, coller, sélectionner le texte, le clic droit et l'impression sont désactivés.") + "</li><li>" +
      esc("Chaque sortie de la page est comptée : autre onglet, autre fenêtre ou application, sortie du plein écran, « Quitter sans enregistrer ».") + "</li><li>" +
      esc("Un avertissement s'affiche à la 1re et à la 2e sortie. À la 3e sortie, votre copie est remise d'office dans l'état où elle se trouve et signalée au formateur.") + "</li></ul>";
  }
  function entrerPleinEcran(s) {
    oterVoile();
    return demanderPleinEcran().then(function () {
      setTimeout(function () { if (VERROU && pleinEcranPossible() && !estPleinEcran()) voileEcran(s); }, 600);
    });
  }
  function voileEcran(s) {
    cacheVerrou('<h2 style="margin-top:0">' + esc("Évaluation en plein écran") + "</h2>" + reglesVerrou() +
      (VERROU && VERROU.sorties ? "<p>" + esc("Sorties déjà comptées : ") + "<strong>" + VERROU.sorties + " / " + SORTIES_MAX + "</strong>.</p>" : ""),
      "Passer en plein écran et continuer", function () { entrerPleinEcran(s); });
  }
  function poserVerrou(s) {
    if (!aVerrouiller(s)) return;
    VERROU = { s: s, sorties: s.sorties || 0, hors: null, pause: false, envoi: false };
    document.body.classList.add("ns-verrou");
    if (pleinEcranPossible() && !estPleinEcran()) voileEcran(s);
  }
  function leverVerrou() {
    if (!VERROU) return;
    VERROU = null; oterVoile();
    document.body.classList.remove("ns-verrou");
    quitterPleinEcran();
  }
  async function depart(genre) {
    var V = VERROU;
    if (!V || V.pause || V.hors || V.s.statut !== "en_cours") return;
    V.hors = { t: Date.now(), genre: genre };
    var s = V.s, n = (V.sorties || 0) + 1;
    journal(s, "sortie de page (" + genre + ")");
    if (s.srv && SRV && SRV.sortie) {
      try { var r = await SRV.sortie(s.srv, genre); if (r && typeof r.sorties === "number") n = r.sorties; } catch (e) {}
    }
    V.sorties = n; s.sorties = n; sauverBientot();
    if (n >= SORTIES_MAX && VERROU === V && s.statut === "en_cours") {
      V.pause = true;
      await terminer(s, "remise", "sorties");
    }
  }
  function retour() {
    var V = VERROU;
    if (!V || !V.hors) return;
    var duree = Math.round((Date.now() - V.hors.t) / 1000), s = V.s;
    V.hors = null;
    if (s.srv && SRV && SRV.retour) SRV.retour(s.srv, duree).catch(function () {});
    journal(s, "retour sur la page après " + duree + " s");
    var n = V.sorties || 0;
    var titre = n >= SORTIES_MAX - 1 ? "Dernier avertissement" : "Vous avez quitté la page de l'évaluation";
    var texte = "<p>" + esc("Sortie n° ") + "<strong>" + n + "</strong>" + esc(" sur ") + SORTIES_MAX + esc(" (") + duree + esc(" s hors de la page).") + "</p>" +
      (n >= SORTIES_MAX - 1 ? "<p><strong>" + esc("À la prochaine sortie, votre copie sera remise d'office dans l'état où elle se trouve et signalée au formateur.") + "</strong></p>" :
        "<p>" + esc("À la 3e sortie, votre copie sera remise d'office dans l'état où elle se trouve et signalée au formateur.") + "</p>") +
      "<p>" + esc("Restez sur cette page jusqu'à la remise. Toute sortie est enregistrée avec son heure et sa durée.") + "</p>";
    cacheVerrou('<h2 style="margin-top:0">' + esc(titre) + "</h2>" + texte,
      pleinEcranPossible() ? "Revenir en plein écran et continuer" : "Continuer", function () { entrerPleinEcran(s); });
  }
  document.addEventListener("visibilitychange", function () {
    if (!VERROU) return;
    if (document.visibilityState === "hidden") depart("onglet"); else retour();
  });
  window.addEventListener("blur", function () { if (VERROU) setTimeout(function () { if (VERROU && !document.hasFocus()) depart("fenetre"); }, 150); });
  window.addEventListener("focus", function () { if (VERROU && document.visibilityState === "visible") retour(); });
  function surPleinEcran() {
    if (!VERROU || estPleinEcran()) return;
    if (VERROU.pause) { voileEcran(VERROU.s); return; }
    depart("plein_ecran").then(function () { if (VERROU && !VERROU.hors) return; if (VERROU) retour(); });
  }
  document.addEventListener("fullscreenchange", surPleinEcran);
  document.addEventListener("webkitfullscreenchange", surPleinEcran);
  function bloquer(ev) {
    if (!VERROU) return;
    var t = ev.target, champ = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA");
    if (ev.type === "selectstart" && champ) return;
    ev.preventDefault(); ev.stopPropagation();
    if (ev.type !== "selectstart" && ev.type !== "dragstart") avisVerrou();
  }
  ["copy", "cut", "paste", "contextmenu", "selectstart", "dragstart", "drop"].forEach(function (t) { document.addEventListener(t, bloquer, true); });
  document.addEventListener("keydown", function (ev) {
    if (!VERROU) return;
    var k = (ev.key || "").toLowerCase(), mod = ev.ctrlKey || ev.metaKey;
    if (k === "f12" || (mod && "cvxapsu".indexOf(k) >= 0 && k.length === 1) || (mod && ev.shiftKey && "ijc".indexOf(k) >= 0 && k.length === 1)) {
      ev.preventDefault(); ev.stopPropagation(); avisVerrou();
    }
  }, true);
  var AVIS = null;
  function avisVerrou() {
    var a = document.getElementById("ns-avis");
    if (!a) {
      a = document.createElement("div"); a.id = "ns-avis";
      a.setAttribute("style", "position:fixed;left:50%;bottom:1.5em;transform:translateX(-50%);background:#1d2433;color:#fff;padding:.6em 1em;border-radius:8px;z-index:9999;font-size:.95em");
      document.body.appendChild(a);
    }
    a.textContent = "Copier, coller, sélectionner, le clic droit et l'impression sont désactivés pendant l'évaluation.";
    clearTimeout(AVIS); AVIS = setTimeout(function () { a.remove(); }, 2600);
  }
  (function () {
    var st = document.createElement("style");
    st.textContent = "body.ns-verrou #copie{-webkit-user-select:none;user-select:none}" +
      "body.ns-verrou #copie input,body.ns-verrou #copie textarea{-webkit-user-select:text;user-select:text}" +
      "@media print{body.ns-verrou *{display:none!important}}";
    document.head.appendChild(st);
  })();

  async function vueSession(sid) {
    var s = S.sessions.filter(function (x) { return x.sid === sid; })[0];
    if (!s) return (location.hash = "#/accueil");
    if (verifierEcheances()) await sauver();
    if (s.statut !== "en_cours") return vueCopie(s);
    var ev = evParId[s.eval] || { titre: s.eval };
    ACTIVE = s; journal(s, "ouverture"); sauverBientot();
    var lecture = false, h = '<div class="bandeau-fiche"><span><strong>' + esc(ev.titre) + "</strong> · tentative " + s.tentative +
      '</span><span>Temps restant : <span class="chrono" id="chrono"></span></span><span id="compte"></span></div>';
    h += '<form id="copie">';
    if (s.questions) {
      for (var i = 0; i < s.questions.length; i++) {
        var q = qParId[s.questions[i]];
        h += blocQuestion(s.questions[i], i, s.reponses[s.questions[i]], lecture, q && q.type === "qcm" ? await ordreOptions(s, q.id, q.options.length) : null);
      }
    } else {
      var l = labParId[s.eval];
      h += '<div class="carte"><h3 style="margin-top:0">Briefing</h3><div style="white-space:pre-line">' + esc(l.briefing) + "</div></div>";
      h += '<h2>Pièces</h2><div class="carte"><table class="tab"><tr><th>Fichier</th><th>Taille</th></tr>' + l.pieces.map(function (p) {
        // pièce d'un lab ajouté par l'enseignant : embarquée (data URL), téléchargée à la demande
        var lien = p.data ? '<a href="' + esc(p.data) + '" download="' + esc(p.nom) + '">' : '<a href="' + esc(p.chemin) + '" target="_blank">';
        return "<tr><td>" + lien + esc(p.nom) + "</a></td><td>" + p.taille + "</td></tr>";
      }).join("") + "</table><p class=\"petit doux\">" + (l.dossier ? "Les pièces sont aussi dans le dossier <code>" + esc(l.dossier) + "</code> de l'application. " :
        "Cliquez sur une pièce pour l'enregistrer sur votre ordinateur. ") + "Travaillez sur une copie.</p></div>";
      if (l.rappel && l.rappel.length) h += '<h2>Rappels de méthode</h2><div class="encadre">' + l.rappel.map(function (r) {
        return "<b>" + esc(r.titre) + "</b><ul>" + r.points.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>"; }).join("") + "</div>";
      h += "<h2>Vos constats</h2>" + l.controles.map(function (k, i) { return blocControle(l, k, i, s.reponses[k.id], false); }).join("");
    }
    h += "</form>";
    h += '<div class="carte"><p class="petit">' + (SRV ? "Vos réponses sont enregistrées sur cet appareil et sur le serveur de votre organisation à chaque saisie." : "Vos réponses sont enregistrées sur cet appareil à chaque saisie.") + '</p><div class="actions">' +
      '<button class="btn" id="remettre">Enregistrer et terminer</button>' +
      '<button class="btn second" id="quitter">Quitter sans enregistrer</button></div>' +
      (s.duree ? '<p class="petit doux" id="mini"></p>' : "") + "</div>";
    cadre("accueil", h);
    var f = $("copie");
    f.onsubmit = function (ev3) { ev3.preventDefault(); return false; };   // Entrée dans un champ ne recharge pas la page (pas de script en ligne : CSP)
    function lire(ev2) {
      var el = ev2.target; if (!el.name) return;
      if (String(el.value).trim() === "") delete s.reponses[el.name]; else s.reponses[el.name] = el.value;
      $("compte").textContent = nbReponses(s) + " / " + nbAttendues(s) + " répondues";
      sauverBientot();
    }
    f.addEventListener("change", lire); f.addEventListener("input", lire);
    $("compte").textContent = nbReponses(s) + " / " + nbAttendues(s) + " répondues";
    $("remettre").onclick = async function () {
      var manque = nbAttendues(s) - nbReponses(s);
      var ecoule = Math.max(0, (horloge() - Date.parse(s.debut)) / 1000);
      if (s.duree && ecoule < tempsMini(s)) return alerteAttente(s, manque);
      if (!sansSortie(function () { return confirm((manque > 0 ? manque + " question(s) sans réponse.\n\n" : "") + "Enregistrer et terminer ? Votre copie sera verrouillée : vous ne pourrez plus la modifier, seulement l'exporter."); })) return;
      await terminer(s, "remise", "eleve");
    };
    $("quitter").onclick = async function () {
      var verr = VERROU && VERROU.s === s, n1 = verr ? (VERROU.sorties || 0) + 1 : 0;
      if (!sansSortie(function () { return confirm("Quitter sans enregistrer ?\n\nRien n'est remis. Vos réponses restent sur cet appareil et vous pourrez reprendre jusqu'à " +
        heure(s.echeance) + ". Passé ce délai, la session sera close sans être remise ; elle compte comme une tentative." +
        (verr ? "\n\nQuitter compte comme une sortie de page (" + n1 + " sur " + SORTIES_MAX + ")." + (n1 >= SORTIES_MAX ? " C'est la 3e : votre copie sera remise d'office." : "") : "")); })) return;
      if (verr) {
        await depart("quitter");
        if (s.statut !== "en_cours") return;
        if (VERROU) VERROU.hors = null;
      }
      journal(s, "quitter sans enregistrer"); leverVerrou(); ACTIVE = null; clearInterval(CHRONO); await sauver(); location.hash = "#/accueil";
    };
    clearInterval(CHRONO);
    function tic() {
      var r = (Date.parse(s.echeance) - horloge()) / 1000;
      var c = $("chrono"); if (c) c.textContent = reste(r);
      var mi = $("mini"), bt = $("remettre");
      if (mi && bt) {
        var att = tempsMini(s) - (horloge() - Date.parse(s.debut)) / 1000;
        if (att > 0) { bt.classList.add("second"); mi.textContent = "La remise s'ouvre à la moitié du temps prévu : encore " + mmss(att) + ". Relisez votre copie en attendant."; }
        else { bt.classList.remove("second"); mi.textContent = "La moitié du temps prévu est écoulée : vous pouvez remettre votre copie."; }
      }
      if (r <= 0) { clearInterval(CHRONO); terminer(s, "remise", "temps"); }
    }
    tic(); CHRONO = setInterval(tic, 1000);
    if (!VERROU || VERROU.s !== s) poserVerrou(s);
  }

  async function terminer(s, statut, motif) {
    if (s.statut !== "en_cours") return;
    if (VERROU && VERROU.s === s) leverVerrou();
    clearInterval(CHRONO); clearTimeout(SAUVE);
    var f = $("copie");
    if (f) Array.prototype.forEach.call(f.elements, function (el) {
      if (!el.name) return;
      if (el.type === "radio") { if (el.checked) s.reponses[el.name] = el.value; }
      else if (String(el.value).trim() !== "") s.reponses[el.name] = el.value;
      else delete s.reponses[el.name];
    });
    var avant = FC ? moduleEtat(s.ch, periode()).valide : false;
    if (s.srv && statut === "remise") {
      // le serveur corrige : la copie n'est verrouillée qu'une fois sa réponse reçue
      var t;
      try { t = await SRV.soumettre(s.srv, s.reponses, motif === "sorties" || motif === "temps" ? motif : "eleve"); }
      catch (e) {
        if (/^Il est trop tôt pour remettre/.test(e.message || "")) {   // temps minimal non écoulé selon le serveur : la copie reste ouverte
          journal(s, "remise refusée par le serveur avant le temps minimal"); await sauver();
          alert(e.message); vueSession(s.sid); return;
        }
        if (e.statut === 400 || e.statut === 409) {          // tentative close côté serveur (délai) : on reprend son état
          await reconcilier(); await sauver(true);
          alert(e.message); location.hash = "#/accueil"; return;
        }
        journal(s, "remise refusée : " + e.message); await sauver();
        alert("La copie n'a pas pu être remise : le serveur ne répond pas. Vos réponses restent sur cet appareil. Vérifiez la connexion puis cliquez de nouveau sur « Enregistrer et terminer » avant la fin du temps.");
        if (motif === "temps") setTimeout(function () { terminer(s, statut, motif); }, 10000);
        else vueSession(s.sid);
        return;
      }
      if (t.maintenant) DECALAGE = Date.parse(t.maintenant) - Date.now();
      depuisServeur(t);
      s.motif = motif;
    } else {
      s.statut = statut; s.motif = motif; s.fin = maintenant();
    }
    if (FC && statut === "remise" && !s.srv) { s.score = await noter(s); s.periode = periode(s.fin); }
    journal(s, statut === "remise" ? (motif === "temps" ? "remise automatique : temps écoulé" : motif === "sorties" ? "remise d'office : " + SORTIES_MAX + " sorties de page" : "remise par l'étudiant") : statut);
    ACTIVE = null;
    await sauver(true);
    // Serveur NDAP SUKULU (si présent) : la tentative terminée est annoncée pour remonter au tableau de bord.
    if (!SRV) try {
      var etat = FC ? moduleEtat(s.ch, periode()) : null;
      window.dispatchEvent(new CustomEvent("ns:tentative", { detail: { eval: s.eval, ch: s.ch, type: s.type, statut: s.statut, tentative: s.tentative || null,
        motif: s.motif || "", score: s.score == null ? null : s.score, debut: s.debut || s.ouvert || null, fin: s.fin,
        valide: etat ? !!etat.valide : null, moyenne: etat ? etat.moyenne : null, devient_valide: etat ? (!avant && !!etat.valide) : false } }));
    } catch (e) { /* aucun serveur : rien à faire */ }
    if (motif === "temps") alert("Temps écoulé : votre copie a été enregistrée et remise automatiquement.");
    if (motif === "sorties") fenetre("Copie remise d'office", "<p>Vous avez quitté la page de l'évaluation " + SORTIES_MAX + " fois. " +
      "Comme annoncé, votre copie a été remise d'office dans l'état où elle se trouvait. Elle est signalée au formateur, avec l'heure et la durée de chaque sortie.</p>");
    if (ACAD && s.questions && evParId[s.eval] && finies(s.eval).length >= evParId[s.eval].tentatives)
      fenetre(s.type === "examen" ? "Examen clos" : "Chapitre clos", "<p>Vous avez utilisé votre dernière tentative. " + (s.type === "examen" ? "L'examen et sa partie sont clos." : "Le chapitre est clos.") +
        " Note retenue : <strong>" + pc(noteRetenue(s.eval)) + "</strong>.</p><p>La correction se consulte une seule fois depuis « Mes évaluations », bouton « Regarder la correction ».</p>");
    if (FC && statut === "remise" && FC.alerte_seuil && s.score != null) {
      var me = moduleEtat(s.ch, periode());
      if (me.valide && !avant) fenetre("Note minimale atteinte",
        "<p>Félicitations. Avec " + s.score + " % à cette tentative, la moyenne retenue du module <strong>" + esc(nomModule(s.ch)) + "</strong> atteint <strong>" + me.moyenne + " %</strong>" +
        (FC.periode === "trimestre" ? " pour le trimestre en cours (" + esc(libPeriode(periode())) + ")" : "") + ".</p><p>Vous avez atteint la note minimale de " + SEUIL_FC +
        " %. Vous pouvez vous arrêter là pour ce module" + (FC.periode === "trimestre" ? " et pour ce trimestre" : "") + " si vous le souhaitez.</p>" +
        "<p>Vous pouvez aussi continuer à vous entraîner : chaque tentative reste enregistrée et votre meilleure note est retenue.</p>");
    }
    // même adresse que la session : hashchange ne se déclenche pas, on affiche la copie directement
    if (location.hash === "#/session/" + s.sid) vueCopie(s); else location.hash = "#/session/" + s.sid;
  }

  // ------------------------------------------------------------ copie verrouillée (lecture et export)
  async function vueCopie(s) {
    if (ACAD && s.questions) return vueCopieAcad(s);
    var ev = evParId[s.eval] || { titre: s.eval };
    var h = '<p class="doux">' + esc(ev.titre) + " · tentative " + s.tentative + "</p><h1>Ma copie</h1>";
    h += '<div class="carte"><p>' + etiquetteStatut(s) + " Commencée le " + dateFr(s.debut) + (s.fin ? ", close le " + dateFr(s.fin) : "") + ". " +
      nbReponses(s) + " / " + nbAttendues(s) + " réponses.</p>" +
      (s.statut === "remise" && FC && s.score != null ? "<p>Score de cette tentative : <strong>" + s.score + " %</strong>. Elle est enregistrée dans <a href=\"#/progression\">Ma progression</a>. La correction figure ci-dessous.</p>" :
       s.statut === "remise" && FC ? "<p>Votre lab est enregistré. Exportez-le depuis <a href=\"#/remises\">Mes labs à remettre</a> et transmettez le fichier à votre formateur. " +
         (noteFormateur(s.eval, s.tentative) != null ? "Note du formateur pour cette tentative : <strong>" + sur20(noteFormateur(s.eval, s.tentative)) + "</strong>.</p>" : "Sa note s'affichera dans Ma progression dès que vous aurez importé sa correction.</p>") :
       FC ? "<p>Le délai est échu sans que la tentative soit terminée. Elle figure dans votre historique sans score.</p>" :
       s.statut === "remise" ? "<p>Copie verrouillée, en attente de correction par l'enseignant. Exportez votre fichier de synthèse et remettez-le à votre enseignant.</p>" :
        "<p>Le délai est échu sans que la copie soit remise : elle n'est pas transmise pour correction, mais figure dans votre fichier de synthèse comme tentative abandonnée.</p>") +
      (FC && s.type === "lab" && s.statut === "remise" ? '<div class="actions"><a class="btn" href="#/remises">Exporter pour le formateur</a><a class="btn second" href="#/progression">Ma progression</a></div></div>' :
       FC ? '<div class="actions"><a class="btn" href="#/progression">Ma progression</a><a class="btn second" href="#/accueil">Retour</a></div></div>' :
      '<div class="actions"><a class="btn" href="#/remises">Exporter mon fichier de synthèse</a><a class="btn second" href="#/accueil">Retour</a></div></div>');
    if (s.statut === "remise" && FC && s.type === "fiche") {
      h += "<h2>Correction</h2>";
      for (var j = 0; j < s.questions.length; j++) {
        var qq = qParId[s.questions[j]], rr = s.reponses[s.questions[j]];
        if (!qq) continue;
        var cc = (await corrige(qq)) || {}, juste = estJuste(qq, rr, cc.r);
        h += blocQuestion(s.questions[j], j, rr, true, qq.type === "qcm" ? await ordreOptions(s, qq.id, qq.options.length) : null)
          .replace(/<\/div>$/, '<p style="margin:8px 0 0"><span class="etiquette ' + (juste ? "ok" : "ko") + '">' + (juste ? "juste" : "à revoir") + "</span> " +
            (juste || cc.r == null ? "" : "Réponse attendue : <strong>" + esc(bonneReponse(qq, cc.r)) + "</strong>. ") + (cc.e ? esc(cc.e) : "") + "</p></div>");
      }
    } else if (s.statut === "remise") {
      h += "<h2>Mes réponses</h2>";
      if (s.type === "fiche") {
        for (var i = 0; i < s.questions.length; i++) {
          var q = qParId[s.questions[i]];
          h += blocQuestion(s.questions[i], i, s.reponses[s.questions[i]], true, q && q.type === "qcm" ? await ordreOptions(s, q.id, q.options.length) : null);
        }
      } else {
        var l = labParId[s.eval];
        if (l) h += l.controles.map(function (k, i) { return blocControle(l, k, i, s.reponses[k.id], true); }).join("");
      }
    }
    cadre(FC ? "progression" : "remises", h);
  }

  // ------------------------------------------------------------ remises et fichier de synthèse
  function vueRemises(info) {
    if (verifierEcheances()) sauver();
    var fin = S.sessions.filter(function (s) { return s.statut !== "en_cours" && (!FC || s.type === "lab"); });
    var h = FC ? "<h1>Mes labs à remettre</h1>" + (info ? '<p class="message ' + info[1] + '">' + esc(info[0]) + "</p>" : "") +
      '<p class="doux">Les fiches de questions se corrigent sur votre appareil. Les labs sont corrigés par votre formateur : exportez le fichier, transmettez-le-lui, puis importez la correction qu\'il vous renvoie.</p>' : "<h1>Mes remises</h1>";
    if (FC && DEMO) h += '<p class="message avert">Le compte de démonstration ne peut pas remettre de lab : il ne contient pas la clé du formateur.</p>';
    if (DEMO) h += FC ? "" : carteInscription(); else h += '<div class="carte"><h3 style="margin-top:0">' + (FC ? "1. Exporter mes labs" : "Fichier de synthèse") + "</h3><p>" + (FC ? "Il regroupe tous vos labs terminés (remis et abandonnés). " : "Il regroupe toutes vos sessions terminées (remises et abandonnées). ") +
      "Il est chiffré pour votre " + (FC ? "formateur" : "enseignant") + " et scellé avec votre clé : personne d'autre ne peut le lire, et toute modification le rend invalide. " +
      "Remettez-le à votre " + (FC ? "formateur" : "enseignant") + " (courriel, clé USB…). Vous pouvez l'exporter autant de fois que nécessaire : il est toujours complet.</p>" +
      '<div class="actions"><button class="btn" id="exporter"' + (fin.length ? "" : " disabled") + ">" + (FC ? "Exporter mes labs (" + fin.length + " tentative(s))" : "Exporter mon fichier de synthèse (" + fin.length + " session(s))") + "</button></div>" +
      '<p id="msg-exp"></p>' + (S.exports.length ? '<p class="petit doux">Dernier export : ' + dateFr(S.exports[S.exports.length - 1].t) + ".</p>" : "") + "</div>";
    if (fin.length) {
      h += '<div style="overflow-x:auto"><table class="tab"><thead><tr><th>Évaluation</th><th>Tentative</th><th>État</th><th>Close le</th><th>Réponses</th><th>Exportée</th>' + (FC ? "<th>Note du formateur</th>" : "") + '<th></th></tr></thead><tbody>' +
        fin.map(function (s) {
          var ev = evParId[s.eval] || { titre: s.eval }, nf = FC ? noteFormateur(s.eval, s.tentative) : null;
          return "<tr><td>" + esc(ev.titre) + "</td><td>" + s.tentative + "</td><td>" + etiquetteStatut(s) + "</td><td>" + (s.fin ? dateFr(s.fin) : "") +
            "</td><td>" + nbReponses(s) + " / " + nbAttendues(s) + "</td><td>" + (s.exporte ? "oui" : '<span class="etiquette avert">non</span>') +
            (FC ? "</td><td>" + (nf != null ? "<strong>" + sur20(nf) + "</strong>" : s.statut === "remise" ? '<span class="doux petit">en attente</span>' : "–") : "") +
            '</td><td><a class="btn petit second" href="#/session/' + esc(s.sid) + '">Voir</a></td></tr>';
        }).join("") + "</tbody></table></div>";
    } else h += '<p class="doux">' + (FC ? "Aucun lab terminé pour l\'instant." : "Aucune session terminée pour l\'instant.") + '</p>';
    if (FC && !DEMO) h += '<div class="carte"><h3 style="margin-top:0">2. Importer la correction du formateur</h3><p class="petit doux">Fichier de correction (<code>.json</code> ou <code>resultats.js</code>) renvoyé par votre formateur. ' +
      "Seule votre part est lisible avec votre compte. Un fichier modifié ou non signé par le formateur est refusé.</p>" +
      (S.resultats ? '<p class="petit">Correction en place : publiée le ' + dateFr(S.resultats.genere) + ".</p>" : "") +
      '<label class="btn second">Choisir le fichier de correction<input type="file" id="imp-cor" accept=".js,.json" hidden></label></div>';
    cadre("remises", h);
    if ($("imp-cor")) $("imp-cor").onchange = async function (ev) {
      var f = ev.target.files[0]; if (!f) return;
      try {
        var t = await f.text(), deb = t.indexOf("{"), fin2 = t.lastIndexOf("}");
        var r = await lireResultats(JSON.parse(t.slice(deb, fin2 + 1)));
        var nouveau = await enregistrerResultats(r);
        vueRemises([nouveau ? "Correction importée : vos notes de labs s'affichent ci-dessous et dans Ma progression." : "Cette correction est déjà en place (ou plus ancienne que celle en place).", "ok"]);
      } catch (e) { vueRemises(["Fichier refusé : " + e.message, "ko"]); }
    };
    if ($("exporter")) $("exporter").onclick = async function () {
      this.disabled = true;
      try {
        var nom = await exporter(fin);
        message("msg-exp", "Fichier « " + nom + " » téléchargé. Remettez-le à votre " + (FC ? "formateur" : "enseignant") + ".", "ok");
        vueRemisesApres();
      } catch (e) { message("msg-exp", "Export impossible : " + e.message, "ko"); this.disabled = false; }
    };
  }
  function vueRemisesApres() { setTimeout(vueRemises, 1500); }
  function message(id, t, c) { var e = $(id); if (e) { e.className = "message " + (c || ""); e.textContent = t; } }

  async function exporter(sessions, suffixe) {
    if (DEMO) throw new Error("le compte de démonstration ne remet aucun fichier");
    if (!I || !I.cle_publique) throw new Error(FC ? "clé du formateur absente de cette version : il doit générer les identifiants de la classe depuis son poste" : "clé de l'enseignant absente de cette version");
    var cree = maintenant();
    var contenu = {
      matricule: U.matricule, nom: U.nom, prenom: U.prenom, cours: C.code, periode: I.periode || null,
      consentement: S.consentement || null,   // preuve du consentement aux données personnelles, avec sa version
      exporte: cree, version_app: D.version, generee: D.genere, edition: C.edition, appareil: navigator.userAgent,
      sessions: sessions.map(function (s) {
        return { sid: s.sid, eval: s.eval, type: s.type, ch: s.ch, tentative: s.tentative, duree: s.duree, debut: s.debut,
                 echeance: s.echeance, fin: s.fin, statut: s.statut, motif: s.motif, questions: s.questions || null,
                 reponses: s.reponses, journal: s.journal };
      })
    };
    var f = { format: "ndap-sukulu-synthese", version: 1, cours: C.code, compte: U.id, periode: I.periode || null, cree: cree,
              empreinte_cle: I.empreinte_cle, enc: await K.chiffrerPourEnseignant(I.cle_publique, contenu) };
    f.sig = await K.signer(CLES.mac, K.texteASigner(f));
    var d = new Date(), deux = function (x) { return ("0" + x).slice(-2); };
    var horodatage = d.getFullYear() + deux(d.getMonth() + 1) + deux(d.getDate()) + "_" + deux(d.getHours()) + deux(d.getMinutes());
    var nom = "NDAP_SUKULU_" + C.code + "_" + U.matricule.replace(/\W+/g, "") + (suffixe || "") + "_" + horodatage + ".json";
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(f)], { type: "application/json" }));
    a.download = nom; document.body.appendChild(a); a.click(); a.remove();
    sessions.forEach(function (s) { s.exporte = cree; });
    S.exports.push({ t: cree, n: sessions.length, nom: nom });
    await sauver();
    window.NS_DERNIER_EXPORT = f;            // pour les tests automatisés
    return nom;
  }

  // ------------------------------------------------------------ mes résultats
  // Fichier de résultats publié par l'enseignant (resultats.js à côté de la page, ou importé) :
  // signature ECDSA de l'enseignant vérifiée, puis seule la part de l'étudiant est déchiffrée.
  async function lireResultats(o) {
    if (!o || o.format !== "ndap-sukulu-resultats") throw new Error("ce n'est pas un fichier de résultats NDAP SUKULU");
    if (o.cours !== C.code) throw new Error("résultats du cours " + o.cours + ", pas " + C.code);
    if (!I || !I.cle_signature) throw new Error("cette version de l'application ne contient pas la clé de votre enseignant : demandez-lui de republier la version apprenant");
    var sansSig = {}; Object.keys(o).forEach(function (k) { if (k !== "sig") sansSig[k] = o[k]; });
    if (!(await K.verifierEnseignant(I.cle_signature, JSON.stringify(sansSig), o.sig)))
      throw new Error("signature de l'enseignant invalide : fichier modifié ou ne provenant pas de votre enseignant");
    var part = o.parts && o.parts[U.id];
    if (!part) throw new Error("ce fichier ne contient pas de résultats pour votre compte");
    var c = await K.dechiffrer(CLES.aes, part);
    return { genere: o.genere, periode: o.periode, contenu: c };
  }
  async function enregistrerResultats(r) {
    if (S.resultats && Date.parse(S.resultats.genere) >= Date.parse(r.genere)) return false;   // déjà ce fichier, ou plus récent
    S.resultats = r; await sauver(); return true;
  }
  async function resultatsAuto() {
    if (!window.NS_RESULTATS || DEMO) return null;
    try { var r = await lireResultats(window.NS_RESULTATS); await enregistrerResultats(r); return null; }
    catch (e) { return e.message; }
  }
  function txtNote(n) { return n == null ? "—" : String(Number(n).toFixed(2)).replace(".", ","); }
  async function vueResultats(info) {
    var erreurAuto = await resultatsAuto();
    var R = S.resultats, h = "<h1>Mon relevé de notes</h1>";
    if (info) h += '<p class="message ' + info[1] + '">' + esc(info[0]) + "</p>";
    if (erreurAuto) h += '<p class="message ko">Fichier de résultats présent mais refusé : ' + esc(erreurAuto) + "</p>";
    if (!R) {
      h += '<div class="carte"><p>Aucun résultat pour l’instant. Votre enseignant publie les résultats après avoir corrigé les fichiers de synthèse : ' +
        "ils apparaîtront ici à votre prochaine connexion, ou importez le fichier <code>resultats.js</code> qu'il vous a transmis.</p></div>";
    } else {
      var c = R.contenu;
      h += '<div class="carte"><p class="doux">Résultats publiés par votre enseignant le ' + dateFr(R.genere) + (R.periode ? " · classe " + esc(R.periode.annee + " · " + R.periode.semestre) : "") +
        ". Note retenue en cas de plusieurs tentatives : " + esc(c.regle) + ".</p>" +
        (c.message ? '<div class="encadre">' + esc(c.message) + "</div>" : "") + "</div>";
      var tuiles = c.cc ? [["Note des fiches", txtNote(c.cc.fiches) + " / " + c.cc.sur_fiches]].concat(c.cc.sans_lab ? [] : [["Note des labs", txtNote(c.cc.labs) + " / " + c.cc.sur_labs]])
          .concat([["Note de contrôle continu", txtNote(c.cc.cc) + " / 20"]]) :
        [["Moyenne générale", txtNote(c.moyenne_globale) + " / 20"], ["Moyenne des évaluations remises", txtNote(c.moyenne_remises)]];
      h += '<div class="chiffres" id="releve-chiffres">' + tuiles.concat([["Évaluations remises", c.remises + " / " + c.total]]).concat(c.rang ? [["Rang", c.rang + " / " + c.effectif]] : []).map(function (x) {
          return '<div class="carte chiffre"><div class="val">' + x[1] + '</div><div class="lib">' + x[0] + "</div></div>"; }).join("") + "</div>";
      h += '<p class="petit doux">' + (c.cc ? (c.cc.sans_lab ? "La note de contrôle continu repose sur les fiches. " : "Contrôle continu : fiches 60 %, labs 40 %. ") : "") +
        "Une évaluation non remise compte 0. Le tableau donne toutes vos tentatives et la note retenue pour chaque évaluation.</p>";
      h += '<div style="overflow-x:auto"><table class="tab"><thead><tr><th>Évaluation</th><th>Note retenue</th><th>Tentatives</th></tr></thead><tbody>' +
        c.evaluations.map(function (e) {
          return "<tr><td>" + esc(e.titre) + "</td><td><strong>" + (e.note != null ? txtNote(e.note) + " / 20" : e.etat === "abandon" ? '<span class="doux">abandon</span>' : '<span class="doux">non remise</span>') +
            "</strong></td><td>" + (e.tentatives.length ? e.tentatives.map(function (t) {
              return "n° " + t.n + " : " + (t.statut === "remise" ? txtNote(t.note) + (t.motif === "temps" ? " (temps écoulé)" : "") : "abandonnée");
            }).join("<br>") : "") + "</td></tr>";
        }).join("") + "</tbody></table></div>";
      var avecDetail = [];
      c.evaluations.forEach(function (e) { e.tentatives.forEach(function (t) { if (t.detail) avecDetail.push({ e: e, t: t }); }); });
      if (avecDetail.length) {
        h += "<h2>Détail par question</h2>" + avecDetail.map(function (x) {
          return '<details class="carte"><summary><strong>' + esc(x.e.titre) + "</strong>, tentative " + x.t.n + " : " + txtNote(x.t.note) + " / 20</summary>" +
            x.t.detail.map(function (d, i) {
              return '<div class="question ' + (d.ok ? "juste" : "faux") + '" style="margin-top:8px"><span class="num">' + (i + 1) + ".</span>" + esc(d.enonce) +
                '<div class="correction ' + (d.ok ? "ok" : "ko") + '">Votre réponse : ' + (d.reponse ? esc(d.reponse) : "<em>sans réponse</em>") + " · " + (d.ok ? "juste" : "fausse") + "</div></div>";
            }).join("") + "</details>";
        }).join("");
      }
    }
    h += '<div class="carte"><h3 style="margin-top:0">Importer un fichier de résultats</h3><p class="petit doux">Fichier <code>resultats.js</code> transmis par votre enseignant. ' +
      "Seule votre part est lisible avec votre compte ; un fichier modifié ou non signé par votre enseignant est refusé.</p>" +
      '<label class="btn second">Choisir le fichier<input type="file" id="imp-res" accept=".js,.json" hidden></label></div>';
    cadre("resultats", h);
    $("imp-res").onchange = async function (ev) {
      var f = ev.target.files[0]; if (!f) return;
      try {
        var t = await f.text(), deb = t.indexOf("{"), fin = t.lastIndexOf("}");
        var o = JSON.parse(t.slice(deb, fin + 1));
        var r = await lireResultats(o);
        var nouveau = await enregistrerResultats(r);
        vueResultats([nouveau ? "Résultats importés." : "Ces résultats sont déjà affichés (ou plus anciens que ceux affichés).", "ok"]);
      } catch (e) { vueResultats(["Fichier refusé : " + e.message, "ko"]); }
    };
  }

  // ------------------------------------------------------------ badges de chapitre
  // L'étudiant n'a ni corrigé ni note : ses badges se calculent sur les résultats publiés et signés
  // par l'enseignant. Meilleur essai de chaque évaluation, moyenne par chapitre, tout le chapitre remis.
  function meilleurEssai(e) {
    var m = null;
    (e.tentatives || []).forEach(function (t) { if (t.statut === "remise" && t.note != null) m = m == null ? t.note : Math.max(m, t.note); });
    return m == null ? null : m * 5;   // note sur 20 -> pourcentage
  }
  function listeBadges() {
    if (FC) {   // formation continue : meilleure note de chaque fiche depuis le tableau de bord
      var pc = {};
      EVALS.forEach(function (e) { if (e.ch && chapParId[e.ch] && (e.type === "fiche" || FC.labs)) (pc[e.ch] = pc[e.ch] || []).push({ titre: e.titre, meilleur: meilleur(e.id, "tout") }); });
      return B.calculer(D.chapitres.map(function (c) { return { id: c.id, court: c.court, titre: c.titre, evals: pc[c.id] || [] }; }));
    }
    var R = S.resultats && S.resultats.contenu, parEval = {}, source = EVALS, parCh = {};
    if (R) {
      R.evaluations.forEach(function (e) { parEval[e.id] = e; });
      source = R.evaluations.map(function (e) { return evParId[e.id] || { id: e.id, titre: e.titre }; });
    }
    source.forEach(function (e) {
      if (!e.ch || !chapParId[e.ch]) return;
      (parCh[e.ch] = parCh[e.ch] || []).push({ titre: e.titre, meilleur: parEval[e.id] ? meilleurEssai(parEval[e.id]) : null });
    });
    // cours à parcours : seuls les chapitres du parcours de l'apprenant comptent pour ses badges
    var LP = R && R.parcours_chapitres;
    return B.calculer(D.chapitres.filter(function (c) { return !LP || LP.indexOf(c.id) >= 0; }).map(function (c) { return { id: c.id, court: c.court, titre: c.titre, evals: parCh[c.id] || [] }; }));
  }
  async function vueBadges() {
    if (!BADGES_ACTIFS) return vueAccueil();
    S.badges = S.badges || {};
    var o = { code: C.code, liste: listeBadges(), acceptes: S.badges, titulaire: U.nom + " " + U.prenom,
      signes: (S.resultats && S.resultats.contenu.badges) || {}, qr: ATT ? function (lien) { return ATT.qr(lien, "#012F6B"); } : null,
      attente: FC ? "" : DEMO ? "Le compte de démonstration ne reçoit aucun résultat : il ne peut pas gagner de badge." :
        !S.resultats ? "Vos badges se calculent à partir des résultats publiés par votre enseignant. Aucun résultat n'est encore arrivé." : "" };
    cadre("badges", B.page(o));
    B.brancher(o, async function (c, a) { S.badges[c.id] = a; await sauver(); vueBadges(); });
  }

  // ------------------------------------------------------------ attestations de module
  // Délivrées et signées par l'enseignant à la publication des résultats. L'étudiant les reçoit avec
  // ses résultats, les accepte, puis les affiche et les imprime. Rien n'est calculé ni signé ici.
  function modulesResultats() { if (ACAD) return modulesAcad(); if (FC) return modulesFC(periode()); var R = S.resultats && S.resultats.contenu; return (R && R.modules) || []; }
  // Formation continue : attestation calculée sur l'appareil, module atteint pour la période (cours.yaml formation_continue.attestation).
  function modulesFC(per) {
    var A = FC.attestation || {}, chs = [];
    EVALS.forEach(function (e) { if (chs.indexOf(e.ch) < 0) chs.push(e.ch); });
    return chs.map(function (ch, i) {
      var me = moduleEtat(ch, per), c = chapParId[ch] || { titre: ch }, num = c.num || (i + 1);
      var m = { num: num, titre: c.titre, total: me.evs.length, remis: me.notes.filter(function (n) { return n != null; }).length, complet: me.complet, pct: me.moyenne };
      if (me.valide) {
        var date = null;
        S.sessions.forEach(function (x) { if (x.ch === ch && x.score != null && x.periode === per && x.score >= SEUIL_FC && (!date || x.fin < date)) date = x.fin; });
        var tri = per !== "tout", an = (date || maintenant()).slice(0, 4);
        var numero = C.sigle + "/M" + num + "/" + (tri ? per.replace("-", "") : an) + "/" + String(U.matricule).toUpperCase();
        var txt = "NDAP SUKULU " + C.sigle + " · attestation " + numero + " · " + (U.prenom + " " + U.nom).trim() + " · module " + num + " « " + c.titre + " » · " + me.moyenne + " %" + (tri ? " · " + libPeriode(per) : "");
        m.attestation = { module: num, titre: c.titre, nom: U.nom, prenom: U.prenom, note: me.moyenne, fiches: 1, labs: 0, date: (date || maintenant()).slice(0, 10), numero: numero,
          annee: tri ? libPeriode(per) : an, periode: tri ? libPeriode(per).replace(/ trimestre /, " trim. ") : null, continue_: true, chapitres: [c.titre],
          contexte: { titre: C.titre, sigle: C.sigle, pied: C.pied, seuil: SEUIL_FC, lien: txt, titre_document: A.titre_document, sous_titre: c.titre,
            bandeau: A.bandeau, logo_gauche: A.logo_gauche ? "img/" + A.logo_gauche : null, logo_droite: A.logo_droite ? "img/" + A.logo_droite : null, logos_bandeau: (A.logos_bandeau || []).map(function (f) { return "img/" + f; }), filigrane: A.filigrane ? "img/" + A.filigrane : null, ligne_bas: A.ligne_bas || null, entete: A.entete ? { haut: A.entete.haut, bas: A.entete.bas, logos: (A.entete.logos || []).map(function (f) { return "img/" + f; }) } : null, qualite: "Le formateur",
            texte_bas: "Elle est calculée par la salle de classe à partir des tentatives enregistrées, la meilleure " + (tri ? "du trimestre " : "") + "étant retenue. Elle vaut avec les signatures apposées. Le code ci-contre reprend son contenu." } };
      }
      return m;
    });
  }
  function attestationsVisibles() {
    if (ACAD) return !!(ATT && S);
    if (FC) return !!(ATT && FC.attestation && S);
    if (!ATT || DEMO || !S) return false;
    var R = S.resultats && S.resultats.contenu;
    return R ? !!R.modules : C.code !== "OPJ-APJ";
  }
  function vueAttestations(imprimer) {
    if (!attestationsVisibles()) return vueAccueil();
    S.attestations = S.attestations || {};
    var mods = modulesResultats(), R = S.resultats && S.resultats.contenu, seuil = ACAD ? SEUIL_ACAD : (R && R.seuil_attestation) || 70;
    if (imprimer) {
      var m = mods.filter(function (x) { return "M" + x.num + (FC ? "-" + periode() : "") === imprimer && x.attestation && S.attestations[imprimer]; })[0];
      if (!m) return (location.hash = "#/attestations");
      var x = m.attestation.contexte;
      cadre("attestations", '<div class="att-outils"><a class="btn second" href="#/attestations">Retour</a><button class="btn" id="att-imprimer" type="button">Imprimer ou enregistrer en PDF</button>' +
        "<span>A4 paysage, marges « aucune », arrière-plans activés</span></div>" +
        ATT.html(m.attestation, Object.assign({}, x, { logo: "img/logo-maletyon.png" }, ACAD ? { signataires: x.signataires } : FC ? { signataires: (FC.attestation || {}).signataires || [] } : { signature: R.signature_enseignant || null })));
      ATT.entrer();
      $("att-imprimer").onclick = function () { window.print(); };
      return;
    }
    var acceptees = mods.filter(function (m) { return m.attestation && S.attestations["M" + m.num + (FC ? "-" + periode() : "")]; }).length;
    var PARC = R && R.type_attestation === "parcours";
    var h = (PARC ? "<h1>Mon certificat de parcours</h1>" : "<h1>Mes attestations</h1>") + '<p class="doux">' + esc(U.nom + " " + U.prenom) + " · " + acceptees + " attestation" + (acceptees > 1 ? "s" : "") + " sur " + mods.length + (ACAD ? " parties" : " modules") + "</p>";
    if (ACAD) h += carteAttAcad();
    else if (FC) h += '<div class="carte"><p style="margin:0">Une attestation de module est acquise dès que la meilleure note du module ' + (FC.periode === "trimestre" ? "pour le trimestre en cours (" + esc(libPeriode(periode())) + ") " : "") +
      "atteint <strong>" + SEUIL_FC + " %</strong>. Elle est calculée à partir de votre tableau de bord et porte un QR code et les signatures prévues : " +
      esc(((FC.attestation || {}).signataires || []).map(function (g) { return g.qualite.charAt(0).toLowerCase() + g.qualite.slice(1); }).join(", ")) + "." + (FC.periode === "trimestre" ? " Chaque trimestre ouvre une nouvelle attestation." : "") + "</p></div>";
    else if (!R) h += '<p class="message avert">Vos attestations arrivent avec les résultats publiés par votre enseignant. Aucun résultat n\'est encore arrivé.</p>';
    h += PARC ? '<div class="carte"><p style="margin:0">Votre parcours regroupe les chapitres de votre atelier. Toute la formation reste ouverte, mais seuls ces chapitres comptent. Le certificat est acquis quand chacun d\'eux est validé et que la moyenne atteint <strong>' + seuil + ' %</strong>, en retenant votre meilleur essai. Il est signé par votre formateur et se vérifie par son QR code.</p></div>' : "";
    if (!PARC && !FC) h += '<div class="carte"><p style="margin:0">Un module est une partie du livre. L\'attestation est acquise quand toutes les évaluations du module sont remises, fiches et labs, ' +
      "avec une moyenne d'au moins <strong>" + seuil + " %</strong>, en retenant votre meilleur essai. Elle est signée par votre enseignant et se vérifie par son QR code.</p></div>";
    h += mods.map(function (m) {
      var a = m.attestation, cle = "M" + m.num + (FC ? "-" + periode() : ""), acc = a && S.attestations[cle];
      var etat = acc ? "accepte" : a ? "obtenu" : "verrou";
      var c = '<div class="carte att-module" data-module="' + cle + '" data-etat="' + etat + '"><h3 style="margin-top:0">' + (PARC || (m.acad && m.prologue) ? "" : (m.acad ? "Partie " : "Module ") + m.num + " · ") + esc(m.titre) + "</h3>";
      if (acc) c += '<p><span class="etiquette ok">attestation acceptée</span> N° <strong>' + esc(a.numero) + "</strong> · " + (m.acad ? "niveau " + a.niveau + " · note de la partie " : "note du module ") + a.note + " % · délivrée le " + esc(ATT.dateLongue(a.date)) + "</p>" +
        '<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div class="att-qr-mini" data-lien="' + esc(a.contexte.lien) + '" style="width:96px">' + ATT.qr(a.contexte.lien) + "</div>" +
        '<div class="actions" style="margin:0"><a class="btn petit" href="#/attestations/imprimer/' + cle + '">Afficher et imprimer</a>' + (FC ? "" : '<a class="btn petit second" href="' + esc(a.contexte.lien) + '" target="_blank" rel="noopener">Vérifier en ligne</a>') + "</div></div>";
      else if (a) c += '<p><span class="etiquette avert">obtenue, à accepter</span> ' + (m.acad ? "niveau " + a.niveau + " · note de la partie " : "note du module ") + a.note + " %</p>" +
        '<div class="actions"><button class="btn petit" data-att-accepter="' + cle + '">Accepter cette attestation</button></div>';
      else c += '<p class="doux" style="margin-bottom:0">' + (m.acad ? (m.complet ? "Partie close avec " + pc(m.pct) + ", sous le seuil de " + seuil + " %." : "Partie en cours, note actuelle " + pc(m.pct) + ". L'attestation est remise à la clôture de la partie.") : !m.total ? "Ce module n'a pas d'évaluation." : m.complet ? "Moyenne de " + m.pct + " %, sous le seuil de " + seuil + " %." :
        m.remis + " évaluation" + (m.remis > 1 ? "s" : "") + (m.remis > 1 ? " remises" : " remise") + " sur " + m.total + ".") + "</p>";
      return c + "</div>";
    }).join("");
    cadre("attestations", h);
    Array.prototype.forEach.call(document.querySelectorAll("[data-att-accepter]"), function (bt) {
      bt.onclick = async function () {
        var cle = bt.getAttribute("data-att-accepter"), m = mods.filter(function (x) { return "M" + x.num + (FC ? "-" + periode() : "") === cle; })[0];
        if (!m || !m.attestation) return;
        if (!confirm("Accepter l'attestation " + (m.acad ? "de la partie " : "du module ") + m.num + " ?\n\nElle est établie au nom de : " + (m.attestation.nom + " " + (m.attestation.prenom || "")).trim() + ".")) return;
        S.attestations[cle] = { date: new Date().toISOString(), numero: m.attestation.numero };
        await sauver(); vueAttestations();
      };
    });
  }

  // ------------------------------------------------------------ ressources du cours
  // cours.yaml « ressources » : le livre du cours, les documents et les présentations en PDF,
  // chacun à lire en ligne (nouvel onglet) ou à télécharger. Les fichiers scellés sont déchiffrés à la volée.
  function vueRessources() {
    // une ressource marquée « ateliers » n'apparaît qu'aux participants de ces ateliers ; un compte sans atelier (test, formateur) voit tout
    var R = (C.ressources || []).filter(function (r) { return !r.ateliers || !U.atelier || r.ateliers.indexOf(U.atelier) >= 0; }), groupes = [];
    R.forEach(function (r) { if (groupes.indexOf(r.groupe) < 0) groupes.push(r.groupe); });
    var h = "<h1>Ressources du cours</h1><p class=\"doux\">Chaque ressource s'ouvre dans un nouvel onglet avec <strong>Lire en ligne</strong>. " +
      "<strong>Télécharger</strong> l'enregistre sur votre appareil, pour la consulter hors connexion.</p>";
    groupes.forEach(function (g) {
      h += "<h2>" + esc(g) + '</h2><div style="overflow-x:auto"><table class="tab" style="table-layout:fixed;min-width:36rem"><colgroup><col><col style="width:8rem"><col style="width:14.5rem"></colgroup>' +
        "<thead><tr><th>Ressource</th><th>Format</th><th></th></tr></thead><tbody>" +
        R.filter(function (r) { return r.groupe === g; }).map(function (r) {
          return "<tr><td>" + esc(r.libelle) + '</td><td>PDF' + (r.taille ? " · " + esc(r.taille) : "") + '</td><td style="white-space:nowrap">' +
            '<a class="btn petit" href="' + esc(r.chemin) + '" target="_blank" rel="noopener">Lire en ligne</a> ' +
            '<a class="btn petit second" href="' + esc(r.chemin) + '" download="' + esc(r.nom || "") + '">Télécharger</a></td></tr>';
        }).join("") + "</tbody></table></div>";
    });
    cadre("ressources", h);
  }

  // ------------------------------------------------------------ mode d'emploi
  function vueAide() {
    if (!AIDE) return vueAccueil();
    var sections = AIDE.apprenant("evaluation", C.sigle, FC ? Object.assign({}, FC, { academique: !!ACAD, tentatives: ACAD ? ACAD.tentatives || 3 : null, seuil: FC.seuil, reviser: C.revision_type || "diapos", livre: C.libelle_pdf || "le guide du participant", labs_formateur: labsFC() && !FC.labs, releve: RELEVE_FC, ressources: !!(C.ressources && C.ressources.length) }) : FC).filter(function (s) {
      return (BADGES_ACTIFS || s.id !== "badges") && (!FC || s.id !== "attestations" || attestationsVisibles()) && (!FC || s.id !== "reviser" || !!C.revision) && (s.id !== "ressources" || !!(C.ressources && C.ressources.length));
    });
    cadre("aide", AIDE.page("Mode d'emploi", "Tout ce qu'il faut savoir pour utiliser NDAP SUKULU, sans quitter l'application.", [{ cle: "apprenant", titre: "Apprenant", sections: sections }]));
    AIDE.brancher();
  }

  // ------------------------------------------------------------ contexte de session (changement de navigateur)
  // Tout l'état de l'étudiant (sessions, résultats reçus, badges et attestations acceptés), chiffré avec sa clé.
  // L'import fusionne : il ajoute ce qui manque et ne retire jamais une session, pour ne pas remettre un compteur à zéro.
  async function exporterContexte() {
    await sauver();
    var o = { format: "ndap-sukulu-contexte", version: 1, cours: C.code, compte: U.id, cree: maintenant(), boite: await K.chiffrer(CLES.aes, S) };
    var d = new Date(), deux = function (x) { return ("0" + x).slice(-2); };
    var nom = "NDAP_SUKULU_" + C.code + "_" + U.matricule.replace(/\W+/g, "") + "_contexte_" + d.getFullYear() + deux(d.getMonth() + 1) + deux(d.getDate()) + "_" + deux(d.getHours()) + deux(d.getMinutes()) + ".json";
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(o)], { type: "application/json" }));
    a.download = nom; document.body.appendChild(a); a.click(); a.remove();
    return nom;
  }
  async function importerContexte(o) {
    if (!o || o.format !== "ndap-sukulu-contexte") throw new Error("ce n'est pas un contexte de session NDAP SUKULU");
    if (o.cours !== C.code) throw new Error("contexte du cours " + o.cours + ", pas " + C.code);
    if (o.compte !== U.id) throw new Error("ce contexte appartient à un autre compte");
    var X;
    try { X = await K.dechiffrer(CLES.aes, o.boite); } catch (e) { throw new Error("fichier illisible avec votre compte : il a été modifié, ou votre mot de passe a changé depuis l'export"); }
    if (!X || !Array.isArray(X.sessions)) throw new Error("contenu inattendu");
    var r = { sessions: 0, maj: 0, resultats: false, badges: 0, attestations: 0 }, parSid = {};
    S.sessions.forEach(function (s) { parSid[s.sid] = s; });
    X.sessions.forEach(function (s) {
      var local = parSid[s.sid];
      if (!local) { S.sessions.push(s); parSid[s.sid] = s; r.sessions++; return; }
      // même session des deux côtés : la version terminée l'emporte sur la version en cours
      if (local.statut === "en_cours" && s.statut !== "en_cours") { S.sessions[S.sessions.indexOf(local)] = s; parSid[s.sid] = s; r.maj++; }
    });
    S.sessions.sort(function (a, b) { return Date.parse(a.debut) - Date.parse(b.debut); });
    (X.exports || []).forEach(function (e) { if (!(S.exports || []).some(function (y) { return y.t === e.t; })) (S.exports = S.exports || []).push(e); });
    if (X.resultats && (!S.resultats || Date.parse(X.resultats.genere) > Date.parse(S.resultats.genere))) { S.resultats = X.resultats; r.resultats = true; }
    S.badges = S.badges || {};
    Object.keys(X.badges || {}).forEach(function (k) { if (!S.badges[k] || X.badges[k].niveau > S.badges[k].niveau) { S.badges[k] = X.badges[k]; r.badges++; } });
    S.attestations = S.attestations || {};
    Object.keys(X.attestations || {}).forEach(function (k) { if (!S.attestations[k]) { S.attestations[k] = X.attestations[k]; r.attestations++; } });
    verifierEcheances();
    await sauver();
    return r;
  }

  // ------------------------------------------------------------ paramètres
  function vueParametres() {
    var h = "<h1>Paramètres</h1>";
    h += '<div class="carte"><h3 style="margin-top:0">Mon compte</h3><p>' + esc(U.prenom + " " + U.nom) + " · matricule " + esc(U.matricule) +
      (I && I.periode ? "<br>Classe " + esc(I.periode.annee + " · " + I.periode.semestre) : "") +
      '</p><p class="petit doux">Connecté le ' + dateFr(U.ouvert) + ". Fermer l'onglet vous déconnecte.</p>" +
      '<div class="actions"><a class="btn petit second" href="#/deconnexion">Se déconnecter</a></div></div>';
    if (DEMO) h += carteInscription();
    if (!DEMO && window.NS_CHANGER_MDP) h += '<h2>Changer mon mot de passe</h2><div class="carte">' +
      (window.NS_SERVEUR
        ? '<p class="message">Le nouveau mot de passe est enregistré sur le serveur de votre entité. Il remplace l\'ancien sur tous les appareils et dans tous les navigateurs, dès votre prochaine connexion.</p>'
        : '<p class="message avert"><strong>À savoir avant de changer.</strong> Le nouveau mot de passe ne vaut que sur l\'appareil et dans le navigateur où vous l\'avez changé. Sur un autre appareil ou dans un autre navigateur, c\'est toujours le mot de passe remis par votre formateur qui ouvre votre compte. Si vous videz ce navigateur, le nouveau mot de passe est perdu.</p>' +
          (window.NS_MDP_LOCAL && window.NS_MDP_LOCAL() ? '<p class="petit">Vous avez déjà changé votre mot de passe sur cet appareil.</p>' : "")) +
      '<form id="f-mdp" autocomplete="off">' +
      '<label class="champ">Mot de passe actuel<input type="password" id="mdp-ancien" autocomplete="current-password" required></label>' +
      '<label class="champ">Nouveau mot de passe (' + (window.NS_SERVEUR ? "10 caractères au moins, avec une lettre et un chiffre" : "8 caractères au moins") + ')<input type="password" id="mdp-nouveau" autocomplete="new-password" minlength="' + (window.NS_SERVEUR ? 10 : 8) + '" required></label>' +
      '<label class="champ">Confirmer le nouveau mot de passe<input type="password" id="mdp-confirme" autocomplete="new-password" minlength="' + (window.NS_SERVEUR ? 10 : 8) + '" required></label>' +
      '<div class="actions"><button class="btn" type="submit">Changer le mot de passe</button></div></form><p id="msg-mdp"></p>' +
      '<p class="petit doux">Vos résultats restent lisibles après le changement. Le mode d\'emploi, rubrique « Changer son mot de passe », reprend ces explications.</p></div>';
    if (CFG.protection_donnees && (!DEMO || CFG.protection_donnees.demo)) h += '<h2>Vos données personnelles</h2><div class="carte"><p>' + (S.consentement && S.consentement.accord ? "Consentement donné le " + dateFr(S.consentement.date) + " (note version " + esc(S.consentement.version) + ")." : "Aucun consentement enregistré.") +
      (C.protection_donnees_lien ? ' <a href="' + esc(C.protection_donnees_lien) + '" target="_blank" rel="noopener">Lire la note d\'information</a>' : "") + '</p>' + (CFG.protection_donnees.avertissement_retrait ? '<p class="message avert">' + esc(CFG.protection_donnees.avertissement_retrait) + '</p>' : "") + '<p class="petit doux">Vous pouvez retirer votre consentement à tout moment, sans vous justifier. La plateforme vous sera alors fermée ; écrivez à ' + esc(CFG.protection_donnees.contact || "votre formateur") + " pour demander la suppression de votre compte.</p>" +
      '<div class="actions"><button class="btn petit second" id="cd-retirer" type="button">Retirer mon consentement</button></div></div>';
    if (!DEMO) h += '<h2>Changer de navigateur ou d\'appareil</h2><div class="carte"><p>Vos sessions, vos résultats, vos badges et vos attestations acceptés sont enregistrés dans ce navigateur, sur cet appareil. ' +
      "Pour continuer ailleurs, exportez votre contexte de session ici, puis importez-le dans l'autre navigateur après vous y être connecté.</p>" +
      '<p class="petit doux">Le fichier est chiffré avec votre clé personnelle : lui seul, sans votre mot de passe, ne révèle rien. L\'import complète ce qui existe déjà, il n\'efface rien. ' +
      "Ce fichier n'est pas une remise : pour être corrigé, exportez toujours votre fichier de synthèse dans « Mes remises ».</p>" +
      '<div class="actions"><button class="btn" id="ctx-exporter">Exporter mon contexte de session</button>' +
      '<label class="btn second">Importer un contexte<input type="file" id="ctx-importer" accept=".json" hidden></label></div><p id="msg-ctx"></p></div>';
    h += '<h2>Affichage</h2><div class="carte"><div class="actions" style="margin-top:0">' +
      '<button class="btn petit second" data-theme="">Automatique</button><button class="btn petit second" data-theme="clair">Clair</button>' +
      '<button class="btn petit second" data-theme="sombre">Sombre</button></div></div>';
    if ((window.NS_LANGUES || []).length > 1) h += '<h2>Langue</h2><div class="carte"><div class="actions" style="margin-top:0">' +
      window.NS_LANGUES.map(function (l) { return '<button class="btn petit' + (l === (window.NS_LANGUE || "fr") ? "" : " second") + '" data-langue="' + l + '">' + ({ fr: "Français", en: "English" })[l] + "</button>"; }).join("") +
      '</div><p class="petit doux">L\'interface et les contenus déjà traduits passent dans la langue choisie. Ce qui n\'est pas encore traduit reste en français, qui fait foi. Le choix est retenu sur cet appareil.</p>' +
      (C.note_traduction ? '<p class="petit doux">' + esc(C.note_traduction) + "</p>" : "") + "</div>";
    h += '<h2>À propos</h2><div class="carte petit">NDAP SUKULU autonome, mode évaluation, édition ' + (TEL ? "téléphone" : "ordinateur") +
      ", version " + esc(D.version) + " du " + esc(D.genere) + ". " + EVALS.length + " évaluations. Vos sessions sont chiffrées sur cet appareil avec votre clé personnelle." +
      "<br>" + esc(C.pied) + "</div>";
    cadre("parametres", h);
    if ($("f-mdp")) $("f-mdp").onsubmit = async function (ev) {
      ev.preventDefault();
      var n = $("mdp-nouveau").value;
      if (n !== $("mdp-confirme").value) { message("msg-mdp", "Les deux saisies du nouveau mot de passe diffèrent.", "ko"); return; }
      try { await window.NS_CHANGER_MDP($("mdp-ancien").value, n); $("f-mdp").reset(); message("msg-mdp", window.NS_SERVEUR ? "Mot de passe changé. Utilisez-le à votre prochaine connexion, sur n'importe quel appareil." : "Mot de passe changé. Utilisez-le à votre prochaine connexion sur cet appareil. Ailleurs, le mot de passe remis par votre formateur reste valable.", "ok"); }
      catch (e) { message("msg-mdp", "Changement refusé : " + e.message + ".", "ko"); }
    };
    if ($("cd-retirer")) $("cd-retirer").onclick = async function () {
      if (!confirm("Retirer votre consentement ?\n\n" + (CFG.protection_donnees.avertissement_retrait ? CFG.protection_donnees.avertissement_retrait + "\n\n" : "") + "La plateforme vous sera fermée et vous serez déconnecté.")) return;
      S.consentement = { accord: false, version: CFG.protection_donnees.version, date: maintenant() }; (S.consentements = S.consentements || []).push(S.consentement);
      await sauver(); window.NS_DECONNEXION();
    };
    if ($("ctx-exporter")) {
      $("ctx-exporter").onclick = async function () {
        try { message("msg-ctx", "Fichier téléchargé : " + (await exporterContexte()) + ". Rangez-le dans votre dossier Exports.", "ok"); }
        catch (e) { message("msg-ctx", "Export impossible : " + e.message, "ko"); }
      };
      $("ctx-importer").onchange = async function (ev) {
        var f = ev.target.files[0]; if (!f) return;
        try {
          var r = await importerContexte(JSON.parse(await f.text()));
          message("msg-ctx", "Contexte importé : " + r.sessions + " session" + (r.sessions > 1 ? "s" : "") + " ajoutée" + (r.sessions > 1 ? "s" : "") + ", " + r.maj + " mise" + (r.maj > 1 ? "s" : "") + " à jour" +
            (r.resultats ? ", résultats repris" : "") + (r.badges ? ", " + r.badges + " badge" + (r.badges > 1 ? "s" : "") + " repris" : "") +
            (r.attestations ? ", " + r.attestations + " attestation" + (r.attestations > 1 ? "s" : "") + " reprise" + (r.attestations > 1 ? "s" : "") : "") + ".", "ok");
        } catch (e) { message("msg-ctx", "Fichier refusé : " + e.message, "ko"); }
        ev.target.value = "";
      };
    }
    document.querySelectorAll("[data-langue]").forEach(function (b) {
      b.onclick = function () { if (window.NS_CHOISIR_LANGUE) window.NS_CHOISIR_LANGUE(b.getAttribute("data-langue")); };
    });
    document.querySelectorAll("[data-theme]").forEach(function (b) {
      b.onclick = function () {
        var t = b.getAttribute("data-theme");
        try { localStorage.setItem("ndap-sukulu:theme", t); } catch (e) {}
        if (t) document.documentElement.setAttribute("data-theme", t); else document.documentElement.removeAttribute("data-theme");
      };
    });
  }

  // ------------------------------------------------------------ routage
  function router() {
    if (ACTIVE && ACTIVE.statut === "en_cours") {
      var cible = location.hash;
      if (cible !== "#/session/" + ACTIVE.sid && VERROU && VERROU.s === ACTIVE) {
        history.replaceState(null, "", "#/session/" + ACTIVE.sid);
        sansSortie(function () { alert("Pendant l'évaluation, vous ne pouvez pas changer de page. Remettez votre copie, ou utilisez « Quitter sans enregistrer » en bas de page (cela compte comme une sortie)."); });
        return;
      }
      if (cible !== "#/session/" + ACTIVE.sid) {
        if (!confirm("Quitter la session en cours ? Rien n'est remis ; vous pourrez la reprendre jusqu'à " + heure(ACTIVE.echeance) + ".")) {
          history.replaceState(null, "", "#/session/" + ACTIVE.sid); return;
        }
        journal(ACTIVE, "quitter sans enregistrer"); sauver(); ACTIVE = null; clearInterval(CHRONO);
      }
    }
    var p = (location.hash.replace(/^#\/?/, "") || "accueil").split("/").map(decodeURIComponent);
    if (p[0] !== "correction") CORR_OUVERTE = null;
    switch (p[0]) {
      case "commencer": return commencer(p[1]);
      case "session": return vueSession(p[1]);
      case "progression": return ACAD ? vueProgressionAcad() : vueProgression();
      case "correction": return vueCorrection(p[1]);
      case "remises": return vueRemises();
      case "resultats": return ACAD ? vueReleveAcad() : FC ? (RELEVE_FC ? vueReleveFC(p[1]) : vueProgression()) : vueResultats();
      case "badges": return vueBadges();
      case "attestations": return vueAttestations(p[1] === "imprimer" ? p[2] : null);
      case "ressources": return vueRessources();
      case "aide": return vueAide();
      case "parametres": return vueParametres();
      case "deconnexion": return window.NS_DECONNEXION();
      default: return vueAccueil();
    }
  }
  window.addEventListener("hashchange", router);
  window.addEventListener("beforeunload", function (e) {
    if (ACTIVE && ACTIVE.statut === "en_cours") { clearTimeout(SAUVE); sauver(); e.preventDefault(); e.returnValue = ""; }
  });
  // les résultats publiés sont lus dès la connexion : les badges à accepter s'affichent à l'accueil
  // Passage au mode académique en cours de semestre (décision de l'auteur, 30/11/2026) : les comptes sont conservés,
  // mais tout reprend de zéro. Les tentatives faites avec l'ancien moteur sortent du décompte et de l'affichage ;
  // elles sont rangées, sans être effacées, dans S.avant_academique. Les nouvelles portent la marque « acad ».
  async function migrerAcad() {
    if (!ACAD || S.acad_depuis) return;
    var anciennes = S.sessions.filter(function (s) { return !s.acad; });
    if (anciennes.length) S.avant_academique = (S.avant_academique || []).concat(anciennes);
    S.sessions = S.sessions.filter(function (s) { return s.acad; });
    S.acad_depuis = maintenant(); S.clos = {}; S.corrections = {};
    await sauver();
  }
  // Protection des données personnelles (standard des formations continues, 02/12/2026) : à la première connexion,
  // fenêtre bloquante qui résume la note d'information (page publique protection-donnees.html, lisible avant connexion),
  // case de consentement obligatoire, « J'accepte » ou « Je refuse ». L'accord est enregistré avec sa date et la version
  // de la note ; une nouvelle version fait réapparaître la fenêtre. Retrait possible dans Paramètres.
  function consentementDonnees() {
    var P = CFG.protection_donnees;
    if (!P || (DEMO && !P.demo)) return Promise.resolve();   // P.demo : la fenêtre s'impose aussi au compte de démonstration
    // P.demande « nouveaux » (cours déjà engagés) : seul un compte sans aucune activité sur ce navigateur voit la fenêtre
    if (P.demande === "nouveaux" && !S.consentement && ((S.sessions || []).length || (S.avant_academique || []).length)) return Promise.resolve();
    var c = S.consentement;
    if (c && c.accord && c.version === P.version) return Promise.resolve();
    return new Promise(function (ok) {
      var f = document.createElement("div");
      f.setAttribute("role", "dialog"); f.setAttribute("aria-modal", "true"); f.id = "consentement-donnees";
      f.style.cssText = "position:fixed;inset:0;z-index:10001;background:rgba(1,20,45,.82);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto";
      f.innerHTML = '<div class="carte" style="max-width:720px;width:100%;max-height:92vh;overflow:auto;margin:0">' +
        '<h2 style="margin-top:0">Protection de vos données personnelles</h2>' +
        '<p class="petit doux">Note d\'information, version ' + esc(P.version) + ". Loi n° 2024/017 du 23 décembre 2024 relative à la protection des données à caractère personnel au Cameroun.</p>" +
        "<ul>" + (P.resume || []).map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul>" +
        (C.protection_donnees_lien ? '<p><a href="' + esc(C.protection_donnees_lien) + '" target="_blank" rel="noopener">Lire la note complète</a></p>' : "") +
        '<label style="display:flex;gap:10px;align-items:flex-start;margin:12px 0;font-weight:600"><input type="checkbox" id="cd-case" style="margin-top:4px">' +
        "<span>" + esc(P.consentement) + "</span></label>" +
        '<div class="actions"><button class="btn" id="cd-oui" type="button" disabled>J\'accepte</button><button class="btn second" id="cd-non" type="button">Je refuse</button></div>' +
        '<p id="cd-msg" class="message" style="display:none"></p></div>';
      document.body.appendChild(f);
      var cas = f.querySelector("#cd-case"), oui = f.querySelector("#cd-oui");
      cas.onchange = function () { oui.disabled = !cas.checked; };
      oui.onclick = async function () {
        if (!cas.checked) return;
        S.consentement = { accord: true, version: P.version, date: maintenant() };
        (S.consentements = S.consentements || []).push(S.consentement);
        await sauver(); f.remove(); ok();
      };
      f.querySelector("#cd-non").onclick = function () {
        var m = f.querySelector("#cd-msg");
        m.style.display = "block"; m.className = "message avert";
        m.innerHTML = "Vous avez refusé : la plateforme ne vous sera pas ouverte. " + (P.refus ? esc(P.refus) + " " : "") + "Pour demander la suppression de votre compte ou poser une question, écrivez à " +
          esc(P.contact || "votre formateur") + '. <br><button class="btn petit" type="button" id="cd-sortir" style="margin-top:8px">Se déconnecter</button>';
        f.querySelector("#cd-sortir").onclick = function () { window.NS_DECONNEXION(); };
      };
    });
  }
  // Annonce de l'enseignant (cours.yaml academique.annonce : {id, texte}) : plein écran, texte rouge en majuscules
  // sur fond bleu, dès la connexion ; l'étudiant doit cliquer sur COMPRIS pour continuer. Une fois par compte et par annonce.
  function annonce() {
    var A = ACAD && ACAD.annonce;
    if (!A || !A.texte) return;
    var cle = A.id || "annonce";
    S.annonces = S.annonces || {};
    if (S.annonces[cle]) return;
    var f = document.createElement("div");
    f.setAttribute("role", "alertdialog"); f.setAttribute("aria-modal", "true"); f.id = "annonce-enseignant";
    f.style.cssText = "position:fixed;inset:0;z-index:10000;background:#0B3D91;display:flex;align-items:center;justify-content:center;padding:20px;overflow:auto";
    f.innerHTML = '<div style="max-width:780px;color:#FF4D4D;text-transform:uppercase;font-weight:800;line-height:1.45;font-size:18px">' +
      String(A.texte).split("\n").filter(function (l) { return l.trim(); }).map(function (l, i) { return '<p style="margin:0 0 12px' + (i ? "" : ";font-size:24px;text-align:center") + '">' + esc(l) + "</p>"; }).join("") +
      '<div style="text-align:center;margin-top:22px"><button type="button" style="background:#FF4D4D;color:#fff;border:0;border-radius:8px;padding:14px 44px;font-size:22px;font-weight:800;cursor:pointer">COMPRIS</button></div></div>';
    document.body.appendChild(f);
    f.querySelector("button").focus();
    f.querySelector("button").onclick = async function () { S.annonces[cle] = maintenant(); await sauver(); f.remove(); };
  }
  if (C.vocabulaire && window.NS_ATTESTATION && window.NS_ATTESTATION.vocabulaire) window.NS_ATTESTATION.vocabulaire(C.vocabulaire);   // « lab » -> « cas pratique » (formations continues)
  indexer().then(charger).then(migrerAcad).then(function () { return resultatsAuto(); }).then(router).then(consentementDonnees).then(annonce).catch(function (e) {
    main.innerHTML = '<div class="carte"><h1>Données illisibles</h1><p>Les sessions enregistrées sur cet appareil ne peuvent pas être déchiffrées avec ce compte (' + esc(e.message) + ").</p></div>";
  });
})();
