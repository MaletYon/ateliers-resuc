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
  var TXT_TENT_FC = FC_LIM ? "Each assessment can be taken " + FC.tentatives + " times at most and each attempt is recorded in “My progress”, with its score. " : "Attempts are unlimited: each one is recorded in “My progress”, with its score. ";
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
  function dateFr(t) { var d = new Date(t); return d.toLocaleDateString("en-GB") + " at " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); }
  function heure(t) { return new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); }
  function reste(s) { s = Math.max(0, Math.round(s)); var m = Math.floor(s / 60); return (m >= 60 ? Math.floor(m / 60) + " h " + ("0" + (m % 60)).slice(-2) : m) + " min " + ("0" + (s % 60)).slice(-2) + " s"; }
  function maintenant() { return new Date().toISOString(); }
  var qParId = {}, labParId = {}, evParId = {};
  var chapParId = {}; D.chapitres.forEach(function (c) { chapParId[c.id] = c; });
  async function indexer() {
    var A = null, o = window.NS_AJOUTS;
    if (o) {
      try {
        if (o.format !== "ndap-sukulu-ajouts" || o.cours !== C.code) throw new Error("file from another course");
        if (!I || !I.cle_signature) throw new Error("teacher key missing from this version");
        var sansSig = {}; Object.keys(o).forEach(function (k) { if (k !== "sig") sansSig[k] = o[k]; });
        if (!(await K.verifierEnseignant(I.cle_signature, JSON.stringify(sansSig), o.sig))) throw new Error("invalid teacher signature");
        A = o;
      } catch (e) { ALERTE_AJOUTS = "The teacher's additions (ajouts.js) are ignored: " + e.message + ". The base content remains available."; }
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
    try { localStorage.setItem(CLE, JSON.stringify(boite)); } catch (e) { if (!SRV) alert("Cannot save on this device: " + e.message); }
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
        s.statut = "abandonnee"; s.motif = "delai"; s.fin = s.echeance; journal(s, "closed: time limit expired outside the session"); change = true;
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
  function libPeriode(p) { return p === "tout" ? "from the beginning" : p.replace(/^(\d+)-T(\d)$/, function (m, a, t) { return ["", "Term 1, ", "Term 2, ", "Term 3, ", "Term 4, "][+t] + a; }); }   // libellés entiers, traduisibles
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
    if (q.type === "vf") return r ? "True" : "False";
    return (Array.isArray(r) ? r : [r]).join(" or ");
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
      '<div class="actions"><button class="btn" type="button">I understand</button></div></div>';
    document.body.appendChild(f);
    f.querySelector("button").onclick = function () { f.remove(); };
  }
  function courbe(points) {
    var larg = 640, haut = 200, g = 34, n = points.length;
    var x = function (i) { return g + (n === 1 ? (larg - 2 * g) / 2 : i * (larg - 2 * g) / (n - 1)); };
    var y = function (v) { return haut - 24 - v * (haut - 40) / 100; };
    var s = '<svg viewBox="0 0 ' + larg + " " + haut + '" width="100%" role="img" aria-label="Score trend" style="font-size:11px">';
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
    return ss.some(function (x) { return x.exporte; }) ? '<span class="doux petit">submitted, awaiting marking</span>' : '<a class="petit" href="#/remises">to export</a>';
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
    var h = "<h1>My progress</h1><p class=\"doux\">" + esc(U.prenom + " " + U.nom) + " · period counted: " + esc(libPeriode(per)) + " · threshold " + SEUIL_FC + " %</p>" +
      '<div style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0">' +
      tuile(valides + " / " + chs.length, "modules achieved " + (per === "tout" ? "" : "this term")) + tuile(moyG == null ? "–" : moyG + " %", "average of modules started") +
      tuile(notees.length, "marked attempts") + tuile(fin.length - notees.length, labsFC() ? "attempts without a score (abandoned and labs)" : "attempts not submitted") + "</div>";
    if (notees.length) h += '<h2>Score trend</h2><div class="carte">' + courbe(notees.slice(-40).map(function (x) { return x.score; })) +
      '<p class="petit doux">Your ' + Math.min(40, notees.length) + " most recent marked attempts. The dotted line shows the threshold of " + SEUIL_FC + " %.</p></div>";
    h += '<h2>By module</h2><div class="carte" style="overflow-x:auto"><table class="tab"><tr><th>Module</th><th>Question sheet</th>' + (FC.labs ? "<th>Lab</th>" : labsFC() ? "<th>Lab (trainer's mark)</th>" : "") + '<th>Best average</th><th>Attempts</th><th>Status</th></tr>' +
      etats.map(function (x) {
        var f = x.e.evs.filter(function (e) { return e.type === "fiche"; })[0], l = EVALS.filter(function (e) { return e.type === "lab" && e.ch === x.ch; })[0];
        var nb = fin.filter(function (y) { return y.ch === x.ch; }).length;
        var mf = f ? meilleur(f.id, per) : null, ml = l ? meilleur(l.id, per) : null;
        var etat = x.e.valide ? '<span class="etiquette ok">atteint</span>' : nb ? '<span class="etiquette avert">in progress</span>' : '<span class="doux petit">not started</span>';
        return "<tr><td>" + esc(nomModule(x.ch)) + "</td><td>" + (f ? (mf == null ? "–" : mf + " %") : "") + "</td>" + (FC.labs ? "<td>" + (l ? (ml == null ? "–" : ml + " %") : "") + "</td>" : labsFC() ? "<td>" + (l ? celluleLab(l.id) : "") + "</td>" : "") + "<td" +
           ' style="min-width:120px">' + jaugeFC(x.e.moyenne) + '<span class="petit">' + (x.e.moyenne == null ? "–" : x.e.moyenne + " %") + "</span></td><td>" + nb + "</td><td>" + etat + "</td></tr>";
      }).join("") + '</table><p class="petit doux">For each assessment, the best attempt ' + (per === "tout" ? "" : "of the term ") + "is counted. A module is achieved when " + (FC.labs ? "all its assessments are done and their average reaches " : "its question sheet reaches ") + SEUIL_FC + " %." +
      (labsFC() && !FC.labs ? " Labs are marked out of 20 by the trainer and do not yet count towards achieving the module." : "") + "</p></div>";
    h += '<h2>History of all attempts</h2><div class="carte" style="overflow-x:auto"><table class="tab"><tr><th>Date</th><th>Assessment</th><th>Attempt</th><th>Duration</th><th>Score</th><th>Status</th>' + (FC.periode === "trimestre" ? "<th>Term</th>" : "") + "</tr>" +
      (fin.length ? fin.slice().reverse().map(function (x) {
        var ev = evParId[x.eval] || { titre: x.eval };
        var min = x.fin ? Math.max(1, Math.round((Date.parse(x.fin) - Date.parse(x.debut)) / 60000)) : null;
        return "<tr><td>" + dateFr(x.fin || x.debut) + "</td><td>" + esc(ev.titre) + "</td><td>" + x.tentative + "</td><td>" + (min ? min + " min" : "–") + "</td><td>" +
          (x.score != null ? "<strong>" + x.score + " %</strong>" : x.type === "lab" && noteFormateur(x.eval, x.tentative) != null ? "<strong>" + sur20(noteFormateur(x.eval, x.tentative)) + "</strong> <span class=\"petit doux\">formateur</span>" : "–") + "</td><td>" + etiquetteStatut(x) + "</td>" + (FC.periode === "trimestre" ? "<td>" + esc(libPeriode(x.periode || periode(x.fin || x.debut))) + "</td>" : "") + "</tr>";
      }).join("") : '<tr><td colspan="7" class="doux">No attempts yet.</td></tr>') + "</table></div>";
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
    var sigs = (FC.attestation && FC.attestation.signataires) || [{ qualite: "The trainer" }];
    var resume = { cours: C.code, annee: an, matricule: U.matricule, nom: U.prenom + " " + U.nom, moyenne: moy, modules: lignes.map(function (l) { return [l.ch, l.t, l.meil]; }), tentatives: de.length };
    var emp = (await K.sha256hex(JSON.stringify(resume))).slice(0, 16).toUpperCase();
    var qrTxt = "NDAP SUKULU " + C.sigle + " · transcript " + an + " · " + U.matricule + " · average " + (moy == null ? "-" : moy + " %") + " · " +
      lignes.filter(function (l) { return l.meil != null && l.meil >= SEUIL_FC; }).length + "/" + chs.length + " modules at " + SEUIL_FC + " % · fingerprint " + emp;
    var qr = window.qrcode ? (function () { var q = window.qrcode(0, "M"); q.addData(qrTxt, "Byte"); q.make(); return q.createSvgTag({ cellSize: 3, margin: 0, scalable: true }); })() : "";
    var dt = function (t) { return new Date(t).toLocaleDateString("en-GB"); };
    var h = '<style id="style-rel">' + STYLE_REL + "</style>" +
      '<div class="rel-outils"><label>Year <select id="rel-an">' + annees.map(function (a) { return "<option" + (a === an ? " selected" : "") + ">" + a + "</option>"; }).join("") + "</select></label>" +
      '<button class="btn" id="rel-pdf" type="button">Download as PDF</button><a class="btn second" href="#/progression">My progress</a></div>' +
      // filigrane du relevé annuel : celui des attestations (cours.yaml formation_continue.attestation.filigrane)
      '<div class="rel" style="position:relative;isolation:isolate">' + (FC && FC.attestation && FC.attestation.filigrane ? '<img src="img/' + esc(FC.attestation.filigrane) +
        '" alt="" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:62%;max-height:80%;object-fit:contain;opacity:.08;z-index:-1;pointer-events:none">' : "") +
      '<div class="rel-haut">' + (C.logo_pied ? '<img src="img/' + esc(C.logo_pied) + '" alt="">' : "") +
      "<div><p>" + esc((C.pied || "").split(" · ")[0]) + "</p><h1>ANNUAL TRANSCRIPT</h1><h2>" + esc(C.titre) + " · year " + an + "</h2></div>" +
      '<img class="rel-my" src="img/logo-maletyon.png" alt=""></div>' +
      '<div class="rel-id"><div><b>' + esc(U.prenom + " " + U.nom) + "</b><br>Identifier " + esc(U.matricule) + "</div><div style=\"text-align:right\">Issued on " + dt(Date.now()) +
      "<br>Module pass threshold: " + SEUIL_FC + " %</div></div>" +
      "<h3>Results by module and by term</h3><table><tr><th>Module</th><th>T1</th><th>T2</th><th>T3</th><th>T4</th><th>Best mark of the year</th><th>Attempts</th><th>Terms achieved</th></tr>" +
      lignes.map(function (l) {
        return "<tr><td>" + esc(nomModule(l.ch)) + "</td>" + l.t.map(function (v) { return '<td class="n">' + (v == null ? "–" : v + " %") + "</td>"; }).join("") +
          '<td class="n"><b>' + (l.meil == null ? "–" : l.meil + " %") + '</b></td><td class="n">' + l.nb + '</td><td class="n">' + l.atteints + " / 4</td></tr>";
      }).join("") + '<tr><td><b>Annual average of modules taken</b></td><td colspan="4"></td><td class="n"><b>' + (moy == null ? "–" : moy + " %") + '</b></td><td class="n">' + de.length + '</td><td></td></tr></table>' +
      '<p style="font-size:9pt;margin:0">For each term, the best attempt is counted. A module is achieved for a term when its mark reaches ' + SEUIL_FC + " %. Labs are marked out of 20 by the trainer and do not yet count towards achieving a module.</p>";
    [1, 2, 3, 4].forEach(function (k) {
      var ts = de.filter(function (x) { return trimestreDe(x.fin || x.debut) === k; });
      if (!ts.length) return;
      h += "<h3>" + (k === 1 ? "1" : k + "e") + " term " + an + "</h3><table><tr><th>Day</th><th>Assessment</th><th>Attempt</th><th>Status</th><th>Mark</th></tr>" +
        ts.map(function (x) {
          var ev = evParId[x.eval] || { titre: x.eval };
          return "<tr><td>" + dt(x.fin || x.debut) + "</td><td>" + esc(ev.titre) + '</td><td class="n">' + x.tentative + "</td><td>" + (x.statut === "remise" ? "completed" : "abandoned") +
            '</td><td class="n">' + (x.score != null ? x.score + " %" : x.type === "lab" && noteFormateur(x.eval, x.tentative) != null ? sur20(noteFormateur(x.eval, x.tentative)) : "–") + "</td></tr>";
        }).join("") + "</table>";
    });
    if (!de.length) h += '<p style="margin:4mm 0">No attempts recorded for ' + an + ".</p>";
    h += '<div class="rel-sig">' + sigs.map(function (g) { return "<div><b>" + esc(g.qualite) + "</b>" + (g.image ? '<img src="' + esc(g.image) + '" alt="" style="height:18mm;display:block;margin:1mm auto">' : '<div style="height:18mm"></div>') + "<span>" + esc(g.nom || "") + "</span></div>"; }).join("") + "</div>" +
      '<div class="rel-bas">' + qr + "<div>Transcript issued by the NDAP SUKULU classroom from the attempts recorded on the holder's device. " +
      "The QR code contains the identifier, the year, the average and a fingerprint of the transcript (" + emp + "). It is valid with the signatures affixed.</div></div></div>";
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
      var ev = { id: "EXAM-" + p.id, type: "examen", ch: "EXAM-" + p.id, partie: p.id, chs: p.chs.slice(), titre: "Exam for part " + p.num + " · " + p.titre,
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
  function niveauAcad(p) { return p == null ? null : p >= 95 ? "Excellence" : p >= 85 ? "Mastery" : p >= 70 ? "Validated" : p >= SEUIL_ACAD ? "Achieved" : null; }

  // Accueil : une table par partie (fiches des chapitres, labs, examen de la partie)
  function ligneAcad(e, p, ec) {
    var ss = sessionsDe(e.id), fin = finies(e.id), cours = ss.filter(function (s) { return s.statut === "en_cours"; })[0];
    var lab = e.type === "lab", close = !lab && estClose(e), verrou = e.type === "examen" && !examOuvert(p), b = [];
    if (C.revision && C.revision[e.ch] && e.type === "fiche") b.push('<a class="btn petit second" href="' + esc(C.revision[e.ch]) + '" target="_blank" rel="noopener" title="Open the course book at the chapter page">Review</a>');
    if (cours) b.push('<a class="btn petit" href="#/session/' + esc(cours.sid) + '">Resume</a>');
    else if (verrou) b.push('<span class="doux petit">opens when all chapters of the part are closed</span>');
    else if (close || ss.length >= e.tentatives) b.push("");
    else if (ec) b.push('<span class="doux petit">another session is in progress</span>');
    else if (!corrigeDisponible(e)) b.push('<span class="doux petit">reserved for registered students</span>');
    else b.push('<a class="btn petit" href="#/commencer/' + esc(e.id) + '">Start</a>');
    if (!lab && !close && !cours && fin.length) b.push('<button class="btn petit second" type="button" data-clore="' + esc(e.id) + '">' + (e.type === "examen" ? "Close the exam" : "Close the chapter") + "</button>");
    if (close) b.push((S.corrections || {})[e.id] ? '<span class="doux petit">marking viewed</span>' : '<a class="btn petit" href="#/correction/' + esc(e.id) + '">View the marking</a>');
    var etat = lab ? (ss.length ? etiquetteStatut(ss[ss.length - 1]) : '<span class="doux">not started</span>') :
      close ? '<span class="etiquette ok">closed</span>' : verrou ? '<span class="doux petit">locked</span>' :
      cours ? '<span class="etiquette avert">in progress</span>' : fin.length ? '<span class="etiquette avert">ouvert</span>' : '<span class="doux">not started</span>';
    return "<tr><td>" + esc(e.titre) + "</td><td>" + e.duree + " min</td><td>" + ss.length + " / " + e.tentatives + "</td><td>" + (lab ? celluleLab(e.id) : pc(noteRetenue(e.id))) +
      "</td><td>" + etat + '</td><td style="white-space:nowrap">' + b.join(" ") + "</td></tr>";
  }
  function tableauAcad(ec) {
    return PARTIES.map(function (p) {
      var bp = bilanPartie(p), lignes = p.fiches.slice();
      EVALS.forEach(function (e) { if (e.type === "lab" && p.chs.indexOf(e.ch) >= 0) lignes.push(e); });
      if (p.examen) lignes.push(p.examen);
      return "<h2>" + (p.prologue ? esc(p.titre) : "Part " + p.num + " · " + esc(p.titre)) + '</h2><div style="overflow-x:auto"><table class="tab"><thead><tr><th>Assessment</th><th>Duration</th><th>Attempts</th><th>Mark counted</th><th>Status</th><th></th></tr></thead><tbody>' +
        lignes.map(function (e) { return ligneAcad(e, p, ec); }).join("") + '</tbody></table></div><p class="petit doux">' +
        (p.prologue ? "The prologue is a part on its own: its question sheet counts for 100 % of the mark." : "Part mark = exam 40 % + average of the chapters 60 %. The exam opens when all chapters of the part are closed.") +
        " Part mark: <strong>" + pc(bp.note) + "</strong>" + (bp.close ? " (part closed)" : " (provisoire)") + ".</p>";
    }).join("");
  }
  function brancherClore() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-clore]"), function (bt) {
      bt.onclick = async function () {
        var ev = evParId[bt.getAttribute("data-clore")]; if (!ev) return;
        var ex = ev.type === "examen";
        if (!confirm((ex ? "Close the exam of the part?" : "Close this chapter?") + "\n\n" + ev.titre + "\nMark counted: " + pc(noteRetenue(ev.id)) + ".\n\n" +
          "This choice is final: you will no longer be able to make an attempt. " + (ex ? "The part will be closed and its certificate calculated." : "The marking will then be viewable once.") + "\n\nClose?")) return;
        S.clos = S.clos || {}; S.clos[ev.id] = maintenant(); await sauver(); vueAccueil();
      };
    });
  }

  // Copie d'une fiche ou d'un examen : la note seule, jamais la correction pendant les tentatives
  function vueCopieAcad(s) {
    var ev = evParId[s.eval] || { titre: s.eval }, close = evParId[s.eval] && estClose(ev), reste_ = ev.tentatives - sessionsDe(s.eval).length;
    var h = '<p class="doux">' + esc(ev.titre) + " · attempt " + s.tentative + " of " + (ev.tentatives || 3) + "</p><h1>My answer sheet</h1>" +
      '<div class="carte"><p>' + etiquetteStatut(s) + " Started on " + dateFr(s.debut) + (s.fin ? ", closed on " + dateFr(s.fin) : "") + ". " + nbReponses(s) + " / " + nbAttendues(s) + " answers.</p>" +
      (s.statut === "remise" ? "<p>Mark for this attempt: <strong>" + pc(s.score) + "</strong>. Mark counted: <strong>" + pc(noteRetenue(s.eval)) + "</strong>.</p>" :
        "<p>The time limit expired before the attempt was finished. It counts as 0 and appears in your history.</p>") +
      "<p>" + (close ? "This assessment is closed. Its marking can be viewed only once from \"My assessments\"." :
        "During the attempts, only the mark is shown. You have " + Math.max(0, reste_) + " attempt" + (reste_ > 1 ? "s" : "") +
        " left. The marking will be viewable once " + (s.type === "examen" ? "the exam is closed." : "the chapter is closed.")) + "</p>" +
      '<div class="actions"><a class="btn" href="#/accueil">My assessments</a><a class="btn second" href="#/progression">My progress</a></div></div>';
    cadre("accueil", h);
  }

  // Correction : une seule consultation, évaluation close, jamais pendant un examen de partie
  async function vueCorrection(evId) {
    var ev = evParId[evId];
    if (!ACAD || !ev || ev.type === "lab") return vueAccueil();
    var deja = (S.corrections || {})[evId];
    var motif = !estClose(ev) ? "The marking is only visible once " + (ev.type === "examen" ? "the exam is closed." : "the chapter is closed.") :
      examenEnCours() ? "The marking cannot open during a part exam. Finish your exam first." :
      deja && CORR_OUVERTE !== evId ? "You viewed this marking on " + dateFr(deja) + ". It can be viewed only once." : null;
    if (motif) return cadre("accueil", '<h1>Marking</h1><p class="message avert">' + esc(motif) + '</p><div class="actions"><a class="btn" href="#/accueil">Back</a></div>');
    if (!deja) {
      if (!confirm("View the marking of « " + ev.titre + " »?\n\nIt can be viewed only once: once this page is left or closed, you cannot come back to it.\n\nOpen?")) return (location.hash = "#/accueil");
      S.corrections = S.corrections || {}; S.corrections[evId] = maintenant(); CORR_OUVERTE = evId; await sauver();
    }
    var h = '<p class="doux">' + esc(ev.titre) + '</p><h1>Marking</h1><p class="message avert">Single viewing: when you leave this page, you cannot open it again. Take your notes now.</p>';
    var fin = finies(evId);
    for (var t = 0; t < fin.length; t++) {
      var s = fin[t];
      h += "<h2>Attempt " + s.tentative + " · " + (s.statut === "remise" ? pc(s.score) : "abandoned (0 %)") + "</h2>";
      if (!s.questions) continue;
      for (var j = 0; j < s.questions.length; j++) {
        var qq = qParId[s.questions[j]], rr = s.reponses[s.questions[j]];
        if (!qq) continue;
        var cc = (await corrige(qq)) || {}, juste = estJuste(qq, rr, cc.r);
        h += blocQuestion(s.questions[j], j, rr, true, qq.type === "qcm" ? await ordreOptions(s, qq.id, qq.options.length) : null)
          .replace(/<\/div>$/, '<p style="margin:8px 0 0"><span class="etiquette ' + (juste ? "ok" : "ko") + '">' + (juste ? "juste" : "to review") + "</span> " +
            (juste || cc.r == null ? "" : "Expected answer: <strong>" + esc(bonneReponse(qq, cc.r)) + "</strong>. ") + (cc.e ? esc(cc.e) : "") + "</p></div>");
      }
    }
    if (!fin.length) h += '<p class="doux">No attempt finished.</p>';
    h += '<div class="actions"><a class="btn" href="#/accueil">I have finished, back to my assessments</a></div>';
    cadre("accueil", h);
  }

  // Explication du calcul (Ma progression, relevé et mode d'emploi)
  function explicationCalcul() {
    var p = bilanSemestre().poids;
    return '<div class="carte"><h3 style="margin-top:0">How your mark is calculated</h3><ol style="margin:0 0 0 18px;padding:0">' +
      "<li>Each chapter question sheet and each part exam can be taken " + (ACAD.tentatives || 3) + " times at most. The best attempt is counted. An abandoned attempt counts as 0.</li>" +
      "<li>Part mark = 40 % of the part exam + 60 % of the average of its chapters. The prologue has no exam and its question sheet counts for the whole part.</li>" +
      "<li>Question-and-answer workshops mark = average of the parts, each weighted by its number of chapters.</li>" +
      "<li>Semester mark = " + (p[0] ? "labs " + Math.round(p[0] * 100) + " % + " : "") + "ateliers " + Math.round(p[1] * 100) + " % + final exam in class " + Math.round(p[2] * 100) + " %. " +
      (p[0] ? "Labs and the in-class exam are marked by your teacher." : "The in-class exam is marked by your teacher.") + "</li>" +
      "<li>Everything is calculated as a percentage. Conversion to a mark out of 20 happens only on the transcript, with 60 % = 10/20 and 100 % = 20/20, that is mark out of 20 = (percentage − 20) / 4. Below 20 %, the mark is set to 0.</li>" +
      "</ol></div>";
  }
  function introAcad() {
    return '<p class="petit doux">Each assessment is timed and can be taken ' + (ACAD.tentatives || 3) + " times at most. The best attempt is counted and an abandoned attempt counts as 0. " +
      "During the attempts, only the mark is shown. A chapter closes after its last attempt or with the \"Close the chapter\" button; its marking can then be viewed only once. " +
      "The exam of a part opens when all its chapters are closed." + (labsFC() ? " Labs are submitted to your teacher from \"My labs to submit\"." : "") +
      ' The details of the calculation are in <a href="#/progression">My progress</a>.</p>';
  }
  function carteAttAcad() {
    return '<div class="carte"><p style="margin:0">A certificate is awarded for each part when it closes (part exam closed, or prologue question sheet closed), if the part mark reaches <strong>' + SEUIL_ACAD +
      " %</strong>. Its level follows that of the badges: Achieved (" + SEUIL_ACAD + " to 70 %), Validated (70 to 85 %), Mastery (85 to 95 %), Excellence (95 to 100 %). It is signed by the teacher and carries a QR code.</p></div>";
  }
  function enseignantPourFormateur(h) {
    return h.replace(/du formateur/g, "de l'enseignant").replace(/au formateur/g, "à l'enseignant").replace(/le formateur/g, "l'enseignant").replace(/The trainer/g, "The teacher").replace(/trainer/g, "teacher");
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
    var h = "<h1>My progress</h1><p class=\"doux\">" + esc(U.prenom + " " + U.nom) + (I && I.periode ? " · " + esc(I.periode.annee + " · " + I.periode.semestre) : "") + " · pass threshold " + SEUIL_ACAD + " %</p>" +
      '<div style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0">' + tuile(chClos + " / " + chTot, "chapters closed") + tuile(closes + " / " + A.parties.length, "parts closed") +
      tuile(pc(A.pct), "question-and-answer workshops") + tuile(n20(vers20(A.pct)), "workshops out of 20") + "</div>";
    if (notees.length) h += '<h2>Score trend</h2><div class="carte">' + courbe(notees.slice(-40).map(function (x) { return x.score; })) +
      '<p class="petit doux">Your ' + Math.min(40, notees.length) + " most recent marked attempts. The dotted line shows the threshold of " + SEUIL_ACAD + " %.</p></div>";
    h += '<h2>By part</h2><div class="carte" style="overflow-x:auto"><table class="tab"><tr><th>Part and chapters</th><th>Mark counted</th><th>Attempts</th><th>Status</th></tr>' +
      A.parties.map(function (b) {
        var p = b.p, calc = p.prologue ? "question sheet 100 %" : "0,4 × " + pc(b.examen || 0) + " + 0,6 × " + pc(b.moyChap);
        var t = '<tr><td colspan="4" style="background:var(--fond2,#eef2f7)"><strong>' + (p.prologue ? esc(p.titre) : "Part " + p.num + " · " + esc(p.titre)) + "</strong> · part mark <strong>" + pc(b.note) +
          '</strong> <span class="petit doux">(' + calc + ", weight " + b.nb + ")" + (b.close ? "" : ", provisional") + "</span></td></tr>";
        b.chap.forEach(function (c) {
          t += "<tr><td>" + esc(nomModule(c.ch)) + "</td><td>" + pc(c.note) + "</td><td>" + sessionsDe(c.ev.id).length + " / " + c.ev.tentatives + "</td><td>" +
            (c.close ? '<span class="etiquette ok">closed</span>' : c.note != null ? '<span class="etiquette avert">ouvert</span>' : '<span class="doux petit">not started</span>') + "</td></tr>";
        });
        if (p.examen) t += "<tr><td><em>" + esc(p.examen.titre) + "</em></td><td>" + pc(b.examen) + "</td><td>" + sessionsDe(p.examen.id).length + " / " + p.examen.tentatives + "</td><td>" +
          (estClose(p.examen) ? '<span class="etiquette ok">closed</span>' : examOuvert(p) ? '<span class="etiquette avert">ouvert</span>' : '<span class="doux petit">locked</span>') + "</td></tr>";
        return t;
      }).join("") + "</table></div>";
    h += '<h2>Semester mark</h2><div class="carte" style="overflow-x:auto"><table class="tab"><tr><th>Component</th><th>Weight</th><th>Percentage</th><th>Out of 20</th></tr>' +
      (Sm.labs.length ? "<tr><td>Labs (marked by the teacher, " + Sm.recus + " / " + Sm.labs.length + " received)</td><td>" + Math.round(Sm.poids[0] * 100) + " %</td><td>" + pc(Sm.labsPct) + "</td><td>" + n20(Sm.l20) + "</td></tr>" : "") +
      "<tr><td>Question-and-answer workshops</td><td>" + Math.round(Sm.poids[1] * 100) + " %</td><td>" + pc(A.pct) + "</td><td>" + n20(Sm.a20) + "</td></tr>" +
      "<tr><td>Final exam in class</td><td>" + Math.round(Sm.poids[2] * 100) + " %</td><td></td><td>" + (Sm.salle == null ? '<span class="doux petit">pending</span>' : n20(Sm.salle)) + "</td></tr>" +
      "<tr><td><strong>Semester mark</strong></td><td>100 %</td><td></td><td><strong>" + n20(Sm.sem) + "</strong>" + (Sm.provisoire ? ' <span class="etiquette avert">provisoire</span>' : "") + "</td></tr></table>" +
      '<p class="petit doux">The transcript remains provisional as long as some parts are not closed and the lab marks and the in-class exam mark have not arrived. They come with your teacher\'s marking file ("My labs to submit").</p></div>';
    h += explicationCalcul();
    h += '<h2>History of all attempts</h2><div class="carte" style="overflow-x:auto"><table class="tab"><tr><th>Date</th><th>Assessment</th><th>Attempt</th><th>Duration</th><th>Mark</th><th>Status</th></tr>' +
      (fin.length ? fin.slice().reverse().map(function (x) {
        var ev = evParId[x.eval] || { titre: x.eval }, min = x.fin ? Math.max(1, Math.round((Date.parse(x.fin) - Date.parse(x.debut)) / 60000)) : null;
        return "<tr><td>" + dateFr(x.fin || x.debut) + "</td><td>" + esc(ev.titre) + "</td><td>" + x.tentative + "</td><td>" + (min ? min + " min" : "–") + "</td><td>" +
          (x.score != null ? "<strong>" + x.score + " %</strong>" : x.type === "lab" && noteFormateur(x.eval, x.tentative) != null ? "<strong>" + sur20(noteFormateur(x.eval, x.tentative)) + "</strong>" : x.statut === "abandonnee" && x.type !== "lab" ? "0 %" : "–") +
          "</td><td>" + etiquetteStatut(x) + "</td></tr>";
      }).join("") : '<tr><td colspan="6" class="doux">No attempts yet.</td></tr>') + "</table></div>";
    cadre("progression", h);
  }

  // Relevé de notes semestriel (une matière par semestre), téléchargeable en PDF
  async function vueReleveAcad() {
    var Sm = bilanSemestre(), A = Sm.A, per = I && I.periode ? I.periode.annee + " · " + I.periode.semestre : String(new Date().getFullYear());
    var resume = { cours: C.code, periode: per, matricule: U.matricule, nom: U.prenom + " " + U.nom, ateliers: A.pct, labs: Sm.labsPct, salle: Sm.salle, semestre: Sm.sem, provisoire: Sm.provisoire,
                   parties: A.parties.map(function (b) { return [b.p.id, b.note]; }) };
    var emp = (await K.sha256hex(JSON.stringify(resume))).slice(0, 16).toUpperCase();
    var qrTxt = "NDAP SUKULU " + C.sigle + " · transcript " + per + " · " + U.matricule + " · semester " + n20(Sm.sem) + (Sm.provisoire ? " (provisoire)" : "") + " · fingerprint " + emp;
    var qr = window.qrcode ? (function () { var q = window.qrcode(0, "M"); q.addData(qrTxt, "Byte"); q.make(); return q.createSvgTag({ cellSize: 3, margin: 0, scalable: true }); })() : "";
    var dt = function (t) { return new Date(t).toLocaleDateString("en-GB"); };
    var h = '<style id="style-rel">' + STYLE_REL + "</style>" +
      '<div class="rel-outils"><button class="btn" id="rel-pdf" type="button">' + (DEMO ? "Télécharger en PDF" : "Télécharger le PDF et le fichier des fiches et examens") + '</button><a class="btn second" href="#/progression">Ma progression</a></div>' +
      '<div class="rel"><div class="rel-haut">' + (C.logo_pied ? '<img src="img/' + esc(C.logo_pied) + '" alt="">' : "") +
      "<div><p>" + esc((C.pied || "").split(" · ").slice(2, 4).join(" · ")) + "</p><h1>SEMESTER TRANSCRIPT" + (Sm.provisoire ? " (PROVISOIRE)" : "") + "</h1><h2>" + esc(C.titre) + " · course unit " + esc(C.code) + " · " + esc(per) + "</h2></div>" +
      '<img class="rel-my" src="img/logo-maletyon.png" alt=""></div>' +
      '<div class="rel-id"><div><b>' + esc(U.prenom + " " + U.nom) + "</b><br>Registration number " + esc(U.matricule) + '</div><div style="text-align:right">Issued on ' + dt(Date.now()) +
      "<br>Pass threshold: " + SEUIL_ACAD + " % (10/20)</div></div>" +
      "<h3>Question-and-answer workshops</h3><table><tr><th>Part</th><th>Average of the chapters</th><th>Part exam</th><th>Part mark</th><th>Weight</th><th>Out of 20</th></tr>" +
      A.parties.map(function (b) {
        return "<tr><td>" + esc(b.p.prologue ? b.p.titre : "Part " + b.p.num + " · " + b.p.titre) + (b.close ? "" : " <i>(in progress)</i>") + '</td><td class="n">' + pc(b.moyChap) + '</td><td class="n">' +
          (b.p.prologue ? "no exam" : pc(b.examen)) + '</td><td class="n"><b>' + pc(b.note) + '</b></td><td class="n">' + b.nb + '</td><td class="n">' + n20(vers20(b.note)) + "</td></tr>";
      }).join("") + '<tr><td><b>Workshops (weighted average)</b></td><td colspan="2"></td><td class="n"><b>' + pc(A.pct) + '</b></td><td class="n">' + A.nb + '</td><td class="n"><b>' + n20(Sm.a20) + "</b></td></tr></table>" +
      "<h3>Semester mark</h3><table><tr><th>Component</th><th>Weight</th><th>Out of 20</th></tr>" +
      (Sm.labs.length ? "<tr><td>Labs (" + Sm.recus + " / " + Sm.labs.length + " marked)</td><td class=\"n\">" + Math.round(Sm.poids[0] * 100) + ' %</td><td class="n">' + n20(Sm.l20) + "</td></tr>" : "") +
      '<tr><td>Question-and-answer workshops</td><td class="n">' + Math.round(Sm.poids[1] * 100) + ' %</td><td class="n">' + n20(Sm.a20) + "</td></tr>" +
      '<tr><td>Final exam in class</td><td class="n">' + Math.round(Sm.poids[2] * 100) + ' %</td><td class="n">' + (Sm.salle == null ? "pending" : n20(Sm.salle)) + "</td></tr>" +
      '<tr><td><b>Semester mark</b></td><td class="n">100 %</td><td class="n"><b>' + n20(Sm.sem) + "</b></td></tr></table>" +
      '<p style="font-size:9pt;margin:0">Best of ' + (ACAD.tentatives || 3) + " attempts counted, abandonment counted as 0. Part = exam 40 % + chapters 60 %. Workshops = parts weighted by their number of chapters. " +
      "Calculations in percentages, conversion to 20 only on the transcript: (percentage − 20) / 4, bounded between 0 and 20." + (Sm.provisoire ? " Provisional transcript: some parts are still open or the teacher's marks have not arrived yet." : "") + "</p>" +
      "<h3>Details by chapter</h3><table><tr><th>Chapter</th><th>Attempts</th><th>Mark counted</th></tr>" +
      A.parties.map(function (b) { return b.chap.map(function (c) { return "<tr><td>" + esc(nomModule(c.ch)) + '</td><td class="n">' + sessionsDe(c.ev.id).length + " / " + c.ev.tentatives + '</td><td class="n">' + pc(c.note) + "</td></tr>"; }).join(""); }).join("") + "</table>" +
      '<div class="rel-sig"><div><b>The teacher</b>' + (ACAD.signature ? '<img src="' + esc(ACAD.signature) + '" alt="" style="height:18mm;display:block;margin:1mm auto">' : '<div style="height:18mm"></div>') +
      "<span>" + esc(ACAD.enseignant || "") + "</span></div></div>" +
      '<div class="rel-bas">' + qr + "<div>Transcript issued by the NDAP SUKULU classroom from the attempts recorded on the holder's device and the marks sent by the teacher. " +
      "The QR code contains the registration number, the period, the semester mark and a fingerprint of the transcript (" + emp + ").</div></div></div>";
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
        var txt = "NDAP SUKULU " + C.sigle + " · certificate " + numero + " · " + (U.prenom + " " + U.nom).trim() + " · " + (p.prologue ? p.titre : "part " + num + " « " + p.titre + " »") + " · " + pc(b.note) + " · " + niv;
        m.attestation = { module: num, partie: true, prologue: p.prologue, titre: p.titre, nom: U.nom, prenom: U.prenom, note: String(Math.round(b.note * 100) / 100).replace(".", ","), niveau: niv,
          fiches: p.fiches.length, labs: 0, date: (date || maintenant()).slice(0, 10), numero: numero, annee: I && I.periode ? I.periode.annee + " · " + I.periode.semestre : an,
          chapitres: p.chs.map(function (ch) { return (chapParId[ch] || {}).titre || ch; }),
          contexte: { titre: C.titre, sigle: C.sigle, pied: C.pied, seuil: SEUIL_ACAD, lien: txt, qualite: "L'enseignant",
            signataires: [{ qualite: "L'enseignant", nom: ACAD.enseignant || "", image: ACAD.signature || null }],
            texte_bas: "It is calculated by the classroom when the part closes, from the recorded attempts: best of " + (ACAD.tentatives || 3) +
              " attempts, part = exam 40 % + chapters 60 %. It certifies a continuous assessment result and is not an official transcript. The code opposite contains its content." } };
      }
      return m;
    });
  }

  // ------------------------------------------------------------ gabarit
  function cadre(actif, html) {
    var liens = [["accueil", "My assessments"]].concat(FC ? [["progression", "My progress"]] : []).concat(FC ? (RELEVE_FC ? [["resultats", "My transcript"]] : []).concat(labsFC() ? [["remises", "My labs to submit"]] : []) : [["remises", "My submissions"], ["resultats", "My transcript"]])
      .concat(BADGES_ACTIFS ? [["badges", "My badges"]] : []).concat(attestationsVisibles() ? [["attestations", "My certificates"]] : []).concat(C.ressources && C.ressources.length ? [["ressources", "Course resources"]] : []).concat(AIDE ? [["aide", "User guide"]] : []).concat([["parametres", "Settings"]]);
    $("menu").innerHTML = liens.map(function (l) {
      return '<a href="#/' + l[0] + '"' + (l[0] === actif ? ' class="actif"' : "") + ">" + l[1] + "</a>";
    }).join("") + '<a href="#/deconnexion" title="' + esc(U.prenom + " " + U.nom + " · " + U.matricule) + '">Sign out</a>';
    if (ATT) ATT.quitter();
    document.body.classList.remove("mode-rel");
    main.innerHTML = (DEMO ? bandeauDemo() : "") + (ACAD ? enseignantPourFormateur(html) : html);
    window.scrollTo(0, 0);
  }
  function bandeauDemo() {
    return '<p class="message avert">Demonstration account: your sessions stay on this device and are never sent to the teacher. ' +
      '<a href="' + esc(K.lienInscription(C)) + '">Request my registration in the classroom</a></p>';
  }
  function carteInscription() {
    return '<div class="carte"><h3 style="margin-top:0">Join the classroom</h3><p>The demonstration account does not submit any file. ' +
      "To be assessed, request your registration: the button opens your e-mail with a prefilled message, to be completed " +
      "with your name, your institution and your registration number.</p>" +
      '<div class="actions"><a class="btn" href="' + esc(K.lienInscription(C)) + '">Request my registration</a></div></div>';
  }
  function epuise(e, ss) { if (ACAD) return ss.length >= e.tentatives || (e.type !== "lab" && estClose(e)); return !DEMO && (!FC || FC_LIM) && ss.length >= e.tentatives; }
  function etiquetteStatut(s) {
    if (s.statut === "remise") return '<span class="etiquette ok">submitted' + (s.motif === "temps" ? " (time up)" : "") + "</span>";
    if (s.statut === "abandonnee") return '<span class="etiquette ko">abandoned, not submitted</span>';
    return '<span class="etiquette avert">in progress</span>';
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
      h += '<div class="carte" style="border-left:4px solid var(--avert)"><h3 style="margin-top:0">Session in progress: ' + esc(ev ? ev.titre : ec.eval) + "</h3>" +
        "<p>Attempt " + ec.tentative + ", started on " + dateFr(ec.debut) + ". You have <strong>" + reste((Date.parse(ec.echeance) - horloge()) / 1000) +
        "</strong> left (deadline at " + heure(ec.echeance) + "). After this time, the session will be closed without being submitted.</p>" +
        '<div class="actions"><a class="btn" href="#/session/' + esc(ec.sid) + '">Resume</a></div></div>';
    }
    if (BADGES_ACTIFS && (!DEMO || FC)) h += B.barre({ code: C.code, liste: listeBadges(), acceptes: S.badges || {} });
    var attAAccepter = attestationsVisibles() ? modulesResultats().filter(function (m) { return m.attestation && !(S.attestations || {})["M" + m.num + (FC ? "-" + periode() : "")]; }).length : 0;
    if (attAAccepter) h += '<p class="message avert" id="att-a-accepter">' + attAAccepter + " certificate" + (attAAccepter > 1 ? "s" : "") + ' module certificate(s) to accept. <a href="#/attestations">My certificates</a>.</p>';
    var aExporter = S.sessions.filter(function (s) { return s.statut !== "en_cours" && !s.exporte && (!FC || s.type === "lab"); }).length;
    if (aExporter && !DEMO && FC) h += '<p class="message avert">' + aExporter + ' lab(s) finished but not yet exported. <a href="#/remises">Export the file to submit to the trainer</a>.</p>';
    if (aExporter && !DEMO && !FC) h += '<p class="message avert">' + aExporter + ' session(s) finished but not yet exported. <a href="#/remises">Export my summary file</a>.</p>';
    h += ACAD ? introAcad() : FC ? '<p class="petit doux">Each assessment is timed. ' + TXT_TENT_FC +
      (FC.periode === "trimestre" ? "For each term, your best attempt is counted. " : "Your best attempt is counted. ") +
      "The marking appears at the end of each question sheet and your dashboard updates at once. Nothing has to be submitted. " +
      "A module is achieved when the average of its question sheets reaches " + SEUIL_FC + " %." + (labsFC() ? " Labs are submitted to the trainer from \"My labs to submit\": the mark appears in \"My progress\" as soon as you import the marking." : "") + "</p>" : DEMO ? '<p class="petit doux">Each assessment is timed; the demonstration account has unlimited attempts. ' +
      "The mark is not shown: the answer keys stay with the teacher, who marks only registered students.</p>" :
      '<p class="petit doux">Each assessment is timed and has a limited number of attempts. ' +
      "Your mark is not shown here: your teacher marks the summary files. As soon as the marking arrives, your marks appear in \"My transcript\", with your badges and certificates.</p>";
    if (ACAD) h += tableauAcad(ec); else ["fiche", "lab"].forEach(function (type) {
      var liste = EVALS.filter(function (e) { return e.type === type; });
      if (!liste.length) return;
      h += "<h2>" + (type === "fiche" ? "Question sheets" : "Labs") + '</h2><div style="overflow-x:auto"><table class="tab"><thead><tr><th>Assessment</th><th>Duration</th><th>Attempts</th><th>Last status</th><th></th></tr></thead><tbody>' +
        liste.map(function (e) {
          var ss = sessionsDe(e.id), der = ss[ss.length - 1], cours = ss.filter(function (s) { return s.statut === "en_cours"; })[0];
          var bouton = cours ? '<a class="btn petit" href="#/session/' + esc(cours.sid) + '">Resume</a>' :
            epuise(e, ss) ? '<span class="doux petit">attempts used up</span>' :
            ec ? '<span class="doux petit">another session is in progress</span>' :
            '<a class="btn petit" href="#/commencer/' + esc(e.id) + '">Start</a>';
          if (C.revision && C.revision[e.ch] && e.type === "fiche") bouton = '<a class="btn petit second" href="' + esc(C.revision[e.ch]) + '" target="_blank" rel="noopener" title="' + (C.revision_type === "livre" ? "Open the guide at the chapter page" : "Open the module slides") + '">Review</a> ' + bouton;
          return "<tr><td>" + esc(e.titre) + "</td><td>" + e.duree + " min</td><td>" + ss.length + (DEMO || (FC && !FC_LIM) ? "" : " / " + e.tentatives) + "</td><td>" +
            (der ? etiquetteStatut(der) + (FC && meilleur(e.id, periode()) != null ? ' <span class="petit">best ' + meilleur(e.id, periode()) + " %</span>" : "") : '<span class="doux">not started</span>') + '</td><td style="white-space:nowrap">' + bouton + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    });
    if (C.ressources && C.ressources.length) {
      // les documents et les présentations sont dans le menu « Ressources du cours »
    } else if (C.documents && C.documents.length) {   // cours.yaml « documents » : un bouton par document, chacun une seule fois
      h += '<h2>The course</h2><div class="carte"><div class="actions" style="margin-top:0">' + C.documents.map(function (d, i) {
        return '<a class="btn' + (i ? " second" : "") + '" href="' + esc(d.chemin) + '" download>Download ' + esc(d.libelle) + ' (PDF)</a>'; }).join("") + '</div></div>';
    } else if (C.pdf) { var lib = C.libelle_pdf || "the course book";
      h += '<h2>The course</h2><div class="carte"><div class="actions" style="margin-top:0"><a class="btn" href="' + esc(C.pdf) + '" target="_blank">Open ' + esc(lib) + ' (PDF)</a>' +
        '<a class="btn second" href="' + esc(C.pdf) + '" download>Download ' + esc(lib) + ' (PDF)</a></div></div>'; }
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
    if (epuise(ev, ss)) { alert("You have used your " + ev.tentatives + " attempts for this assessment."); return (location.hash = "#/accueil"); }
    if (ACAD && !corrigeDisponible(ev)) { alert("Demonstration account: only the prologue is marked. Chapters and exams are reserved for registered students."); return (location.hash = "#/accueil"); }
    if (ACAD && ev.type === "examen" && !examOuvert(partieDe(ev))) { alert("The exam of the part opens when all its chapters are closed."); return (location.hash = "#/accueil"); }
    var n = ss.length + 1;
    if (!confirm(ev.titre + "\n\nAttempt " + n + (ACAD || FC_LIM || !(DEMO || FC) ? " of " + ev.tentatives : "") + ", duration " + ev.duree + " minutes.\n\n" +
      "The timer starts now and does not stop, even if you leave the application. " +
      (ACAD ? "The best of your attempts is counted. An attempt started and then abandoned counts as 0." : FC ? (FC_LIM ? "You are allowed " + ev.tentatives + " attempts and each one is recorded in My progress." : "Attempts are unlimited and each one is recorded in My progress.") : "This attempt will be counted even if you leave without saving.") + "\n\nStart?")) return (location.hash = "#/accueil");
    if (SRV && (ev.type === "fiche" || ev.type === "examen")) {
      var t;
      try { t = await SRV.demarrer(ev.id); }
      catch (e) { alert(e.message); return (location.hash = "#/accueil"); }
      if (t.maintenant) DECALAGE = Date.parse(t.maintenant) - Date.now();
      var s2 = depuisServeur(t);
      journal(s2, "start");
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
    journal(s, "start");
    S.sessions.push(s);
    await sauver();
    location.hash = "#/session/" + s.sid;
  }

  // ------------------------------------------------------------ session
  function blocQuestion(qid, i, rep, lecture, ordre) {
    var q = qParId[qid];
    if (!q) return '<div class="carte question">Question ' + esc(qid) + " not found in this version.</div>";
    var dis = lecture ? " disabled" : "", h = '<div class="carte question"><span class="sect etiquette">' + esc(q.section) + '</span><span class="num">' + (i + 1) + ".</span>";
    if (q.type === "qcm") {
      h += esc(q.q) + '<div class="options">' + ordre.map(function (k) {
        return '<label><input type="radio" name="' + esc(qid) + '" value="' + k + '"' + (String(rep) === String(k) ? " checked" : "") + dis + ">" + esc(q.options[k]) + "</label>";
      }).join("") + "</div>";
    } else if (q.type === "vf") {
      h += '<span class="etiquette">True or false</span> ' + esc(q.q) + '<div class="options">' + ["vrai", "faux"].map(function (v) {
        return '<label><input type="radio" name="' + esc(qid) + '" value="' + v + '"' + (rep === v ? " checked" : "") + dis + ">" + (v === "vrai" ? "True" : "False") + "</label>";
      }).join("") + "</div>";
    } else if (q.type === "oral") {
      h += esc(q.q) + '<div style="margin-top:8px"><textarea name="' + esc(qid) + '" rows="4"' + dis + ' style="width:100%;padding:7px 10px;border:1px solid var(--bord);border-radius:8px;background:var(--fond);color:var(--texte)">' + esc(rep || "") + "</textarea></div>";
    } else {
      h += '<span class="etiquette">Fill in</span> ' + esc(q.q) +
        '<div style="margin-top:8px"><input type="text" name="' + esc(qid) + '" value="' + esc(rep || "") + '" autocomplete="off" placeholder="Your answer"' + dis + "></div>";
    }
    return h + "</div>";
  }
  function blocControle(l, k, i, rep, lecture) {
    return '<div class="carte question"><span class="sect etiquette">Part ' + esc(k.partie) + " · " + k.points + ' pts</span><span class="num">' + (i + 1) + ".</span>" +
      esc(k.question) + (k.unite ? ' <span class="doux">(' + esc(k.unite) + ")</span>" : "") +
      '<div style="margin-top:8px"><input type="text" name="' + esc(k.id) + '" value="' + esc(rep || "") + '" autocomplete="off" placeholder="' + (k.type === "liste" ? "Values separated by commas" : k.type === "numerique" ? "A number" : "Your finding") + '"' + (lecture ? " disabled" : "") + "></div>" +
      (k.indice && !lecture ? '<details class="petit doux" style="margin-top:6px"><summary>Hint</summary>' + esc(k.indice) + "</details>" : "") + "</div>";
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
      '<h2 style="margin-top:0">' + esc("It is too early to submit") + "</h2>" +
      "<p>" + esc("The assessment allows ") + "<strong>" + s.duree + " min</strong>" + esc(". Submission opens once half of this time has passed, that is after ") +
      "<strong>" + mmss(tempsMini(s)) + "</strong>.</p>" +
      "<p>" + esc("You can submit in ") + '<strong id="aa-reste"></strong>.</p>' +
      "<p>" + esc("Use this time to reread your paper. Read each question to the end and check each answer for yourself.") + "</p>" +
      "<p>" + esc("Do not rely on a neighbour's screen or sheet: the questions and the order of the answers change from one participant to another and from one attempt to the next.") + "</p>" +
      (manque > 0 ? "<p><strong>" + manque + "</strong> " + esc("question(s) still unanswered.") + "</p>" : "") +
      '<div class="actions"><button class="btn" type="button" id="aa-relire">' + esc("Reread my paper") + "</button></div></div>";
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
    return "<ul><li>" + esc("The assessment is taken in full screen.") + "</li><li>" +
      esc("Copying, pasting, selecting text, right-clicking and printing are disabled.") + "</li><li>" +
      esc("Each time you leave the page is counted: another tab, another window or application, leaving full screen, “Leave without saving”.") + "</li><li>" +
      esc("A warning is shown the 1st and 2nd time you leave. The 3rd time, your paper is submitted automatically as it stands and reported to the trainer.") + "</li></ul>";
  }
  function entrerPleinEcran(s) {
    oterVoile();
    return demanderPleinEcran().then(function () {
      setTimeout(function () { if (VERROU && pleinEcranPossible() && !estPleinEcran()) voileEcran(s); }, 600);
    });
  }
  function voileEcran(s) {
    cacheVerrou('<h2 style="margin-top:0">' + esc("Full-screen assessment") + "</h2>" + reglesVerrou() +
      (VERROU && VERROU.sorties ? "<p>" + esc("Times already counted: ") + "<strong>" + VERROU.sorties + " / " + SORTIES_MAX + "</strong>.</p>" : ""),
      "Go full screen and continue", function () { entrerPleinEcran(s); });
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
    var titre = n >= SORTIES_MAX - 1 ? "Final warning" : "You have left the assessment page";
    var texte = "<p>" + esc("Exit no. ") + "<strong>" + n + "</strong>" + esc(" of ") + SORTIES_MAX + esc(" (") + duree + esc(" s away from the page).") + "</p>" +
      (n >= SORTIES_MAX - 1 ? "<p><strong>" + esc("Next time you leave, your paper will be submitted automatically as it stands and reported to the trainer.") + "</strong></p>" :
        "<p>" + esc("The 3rd time you leave, your paper will be submitted automatically as it stands and reported to the trainer.") + "</p>") +
      "<p>" + esc("Stay on this page until you submit. Every exit is recorded with its time and duration.") + "</p>";
    cacheVerrou('<h2 style="margin-top:0">' + esc(titre) + "</h2>" + texte,
      pleinEcranPossible() ? "Return to full screen and continue" : "Continuer", function () { entrerPleinEcran(s); });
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
    a.textContent = "Copying, pasting, selecting, right-clicking and printing are disabled during the assessment.";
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
    var lecture = false, h = '<div class="bandeau-fiche"><span><strong>' + esc(ev.titre) + "</strong> · attempt " + s.tentative +
      '</span><span>Time left: <span class="chrono" id="chrono"></span></span><span id="compte"></span></div>';
    h += '<form id="copie">';
    if (s.questions) {
      for (var i = 0; i < s.questions.length; i++) {
        var q = qParId[s.questions[i]];
        h += blocQuestion(s.questions[i], i, s.reponses[s.questions[i]], lecture, q && q.type === "qcm" ? await ordreOptions(s, q.id, q.options.length) : null);
      }
    } else {
      var l = labParId[s.eval];
      h += '<div class="carte"><h3 style="margin-top:0">Briefing</h3><div style="white-space:pre-line">' + esc(l.briefing) + "</div></div>";
      h += '<h2>Documents</h2><div class="carte"><table class="tab"><tr><th>File</th><th>Size</th></tr>' + l.pieces.map(function (p) {
        // pièce d'un lab ajouté par l'enseignant : embarquée (data URL), téléchargée à la demande
        var lien = p.data ? '<a href="' + esc(p.data) + '" download="' + esc(p.nom) + '">' : '<a href="' + esc(p.chemin) + '" target="_blank">';
        return "<tr><td>" + lien + esc(p.nom) + "</a></td><td>" + p.taille + "</td></tr>";
      }).join("") + "</table><p class=\"petit doux\">" + (l.dossier ? "The documents are also in the folder <code>" + esc(l.dossier) + "</code> of the application. " :
        "Click on a document to save it on your computer. ") + "Work on a copy.</p></div>";
      if (l.rappel && l.rappel.length) h += '<h2>Method reminders</h2><div class="encadre">' + l.rappel.map(function (r) {
        return "<b>" + esc(r.titre) + "</b><ul>" + r.points.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>"; }).join("") + "</div>";
      h += "<h2>Your findings</h2>" + l.controles.map(function (k, i) { return blocControle(l, k, i, s.reponses[k.id], false); }).join("");
    }
    h += "</form>";
    h += '<div class="carte"><p class="petit">' + (SRV ? "Your answers are saved on this device and on your organisation's server as you type." : "Your answers are saved on this device as you type.") + '</p><div class="actions">' +
      '<button class="btn" id="remettre">Save and finish</button>' +
      '<button class="btn second" id="quitter">Leave without saving</button></div>' +
      (s.duree ? '<p class="petit doux" id="mini"></p>' : "") + "</div>";
    cadre("accueil", h);
    var f = $("copie");
    f.onsubmit = function (ev3) { ev3.preventDefault(); return false; };   // Entrée dans un champ ne recharge pas la page (pas de script en ligne : CSP)
    function lire(ev2) {
      var el = ev2.target; if (!el.name) return;
      if (String(el.value).trim() === "") delete s.reponses[el.name]; else s.reponses[el.name] = el.value;
      $("compte").textContent = nbReponses(s) + " / " + nbAttendues(s) + " answered";
      sauverBientot();
    }
    f.addEventListener("change", lire); f.addEventListener("input", lire);
    $("compte").textContent = nbReponses(s) + " / " + nbAttendues(s) + " answered";
    $("remettre").onclick = async function () {
      var manque = nbAttendues(s) - nbReponses(s);
      var ecoule = Math.max(0, (horloge() - Date.parse(s.debut)) / 1000);
      if (s.duree && ecoule < tempsMini(s)) return alerteAttente(s, manque);
      if (!sansSortie(function () { return confirm((manque > 0 ? manque + " question(s) unanswered.\n\n" : "") + "Save and finish? Your answer sheet will be locked: you will no longer be able to change it, only export it."); })) return;
      await terminer(s, "remise", "eleve");
    };
    $("quitter").onclick = async function () {
      var verr = VERROU && VERROU.s === s, n1 = verr ? (VERROU.sorties || 0) + 1 : 0;
      if (!sansSortie(function () { return confirm("Leave without saving?\n\nNothing is submitted. Your answers stay on this device and you can resume until " +
        heure(s.echeance) + ". After this time, the session will be closed without being submitted; it counts as an attempt." +
        (verr ? "\n\nQuitter compte comme une sortie de page (" + n1 + " of " + SORTIES_MAX + ")." + (n1 >= SORTIES_MAX ? " This is the 3rd time: your paper will be submitted automatically." : "") : "")); })) return;
      if (verr) {
        await depart("quitter");
        if (s.statut !== "en_cours") return;
        if (VERROU) VERROU.hors = null;
      }
      journal(s, "leave without saving"); leverVerrou(); ACTIVE = null; clearInterval(CHRONO); await sauver(); location.hash = "#/accueil";
    };
    clearInterval(CHRONO);
    function tic() {
      var r = (Date.parse(s.echeance) - horloge()) / 1000;
      var c = $("chrono"); if (c) c.textContent = reste(r);
      var mi = $("mini"), bt = $("remettre");
      if (mi && bt) {
        var att = tempsMini(s) - (horloge() - Date.parse(s.debut)) / 1000;
        if (att > 0) { bt.classList.add("second"); mi.textContent = "Submission opens at half of the planned time: still " + mmss(att) + ". Reread your paper in the meantime."; }
        else { bt.classList.remove("second"); mi.textContent = "Half of the planned time has passed: you may submit your paper."; }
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
        alert("Your answer sheet could not be handed in: the server is not responding. Your answers remain on this device. Check the connection, then click “Save and finish” again before the time runs out.");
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
    journal(s, statut === "remise" ? (motif === "temps" ? "automatic submission: time up" : motif === "sorties" ? "remise d'office : " + SORTIES_MAX + " sorties de page" : "submitted by the student") : statut);
    ACTIVE = null;
    await sauver(true);
    // Serveur NDAP SUKULU (si présent) : la tentative terminée est annoncée pour remonter au tableau de bord.
    if (!SRV) try {
      var etat = FC ? moduleEtat(s.ch, periode()) : null;
      window.dispatchEvent(new CustomEvent("ns:tentative", { detail: { eval: s.eval, ch: s.ch, type: s.type, statut: s.statut, tentative: s.tentative || null,
        motif: s.motif || "", score: s.score == null ? null : s.score, debut: s.debut || s.ouvert || null, fin: s.fin,
        valide: etat ? !!etat.valide : null, moyenne: etat ? etat.moyenne : null, devient_valide: etat ? (!avant && !!etat.valide) : false } }));
    } catch (e) { /* aucun serveur : rien à faire */ }
    if (motif === "temps") alert("Time up: your answer sheet has been saved and submitted automatically.");
    if (motif === "sorties") fenetre("Paper submitted automatically", "<p>You left the assessment page " + SORTIES_MAX + " times. " +
      "As announced, your paper was submitted automatically as it stood. It is reported to the trainer, with the time and duration of each exit.</p>");
    if (ACAD && s.questions && evParId[s.eval] && finies(s.eval).length >= evParId[s.eval].tentatives)
      fenetre(s.type === "examen" ? "Exam closed" : "Chapter closed", "<p>You have used your last attempt. " + (s.type === "examen" ? "The exam and its part are closed." : "The chapter is closed.") +
        " Mark counted: <strong>" + pc(noteRetenue(s.eval)) + "</strong>.</p><p>The marking can be viewed only once from \"My assessments\", button \"View the marking\".</p>");
    if (FC && statut === "remise" && FC.alerte_seuil && s.score != null) {
      var me = moduleEtat(s.ch, periode());
      if (me.valide && !avant) fenetre("Minimum mark reached",
        "<p>Congratulations. With " + s.score + " % on this attempt, the counted average of module <strong>" + esc(nomModule(s.ch)) + "</strong> atteint <strong>" + me.moyenne + " %</strong>" +
        (FC.periode === "trimestre" ? " for the current term (" + esc(libPeriode(periode())) + ")" : "") + ".</p><p>You have reached the minimum mark of " + SEUIL_FC +
        " %. You may stop here for this module" + (FC.periode === "trimestre" ? " and for this term" : "") + " if you wish.</p>" +
        "<p>You may also keep practising: each attempt remains recorded and your best mark is counted.</p>");
    }
    // même adresse que la session : hashchange ne se déclenche pas, on affiche la copie directement
    if (location.hash === "#/session/" + s.sid) vueCopie(s); else location.hash = "#/session/" + s.sid;
  }

  // ------------------------------------------------------------ copie verrouillée (lecture et export)
  async function vueCopie(s) {
    if (ACAD && s.questions) return vueCopieAcad(s);
    var ev = evParId[s.eval] || { titre: s.eval };
    var h = '<p class="doux">' + esc(ev.titre) + " · attempt " + s.tentative + "</p><h1>My answer sheet</h1>";
    h += '<div class="carte"><p>' + etiquetteStatut(s) + " Started on " + dateFr(s.debut) + (s.fin ? ", closed on " + dateFr(s.fin) : "") + ". " +
      nbReponses(s) + " / " + nbAttendues(s) + " answers.</p>" +
      (s.statut === "remise" && FC && s.score != null ? "<p>Score for this attempt: <strong>" + s.score + " %</strong>. It is recorded in <a href=\"#/progression\">My progress</a>. The marking appears below.</p>" :
       s.statut === "remise" && FC ? "<p>Your lab is saved. Export it from <a href=\"#/remises\">My labs to submit</a> and send the file to your trainer. " +
         (noteFormateur(s.eval, s.tentative) != null ? "Trainer's mark for this attempt: <strong>" + sur20(noteFormateur(s.eval, s.tentative)) + "</strong>.</p>" : "The mark will appear in My progress as soon as you import the marking.</p>") :
       FC ? "<p>The time limit expired before the attempt was finished. It appears in your history without a score.</p>" :
       s.statut === "remise" ? "<p>Answer sheet locked, awaiting marking by the teacher. Export your summary file and give it to your teacher.</p>" :
        "<p>The time limit expired before the answer sheet was submitted: it is not sent for marking, but appears in your summary file as an abandoned attempt.</p>") +
      (FC && s.type === "lab" && s.statut === "remise" ? '<div class="actions"><a class="btn" href="#/remises">Export for the trainer</a><a class="btn second" href="#/progression">My progress</a></div></div>' :
       FC ? '<div class="actions"><a class="btn" href="#/progression">My progress</a><a class="btn second" href="#/accueil">Back</a></div></div>' :
      '<div class="actions"><a class="btn" href="#/remises">Export my summary file</a><a class="btn second" href="#/accueil">Back</a></div></div>');
    if (s.statut === "remise" && FC && s.type === "fiche") {
      h += "<h2>Marking</h2>";
      for (var j = 0; j < s.questions.length; j++) {
        var qq = qParId[s.questions[j]], rr = s.reponses[s.questions[j]];
        if (!qq) continue;
        var cc = (await corrige(qq)) || {}, juste = estJuste(qq, rr, cc.r);
        h += blocQuestion(s.questions[j], j, rr, true, qq.type === "qcm" ? await ordreOptions(s, qq.id, qq.options.length) : null)
          .replace(/<\/div>$/, '<p style="margin:8px 0 0"><span class="etiquette ' + (juste ? "ok" : "ko") + '">' + (juste ? "juste" : "to review") + "</span> " +
            (juste || cc.r == null ? "" : "Expected answer: <strong>" + esc(bonneReponse(qq, cc.r)) + "</strong>. ") + (cc.e ? esc(cc.e) : "") + "</p></div>");
      }
    } else if (s.statut === "remise") {
      h += "<h2>My answers</h2>";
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
    var h = FC ? "<h1>My labs to submit</h1>" + (info ? '<p class="message ' + info[1] + '">' + esc(info[0]) + "</p>" : "") +
      '<p class="doux">Question sheets are marked on your device. Labs are marked by your trainer: export the file, send it to the trainer, then import the marking returned to you.</p>' : "<h1>My submissions</h1>";
    if (FC && DEMO) h += '<p class="message avert">The demonstration account cannot submit a lab: it does not contain the trainer\'s key.</p>';
    if (DEMO) h += FC ? "" : carteInscription(); else h += '<div class="carte"><h3 style="margin-top:0">' + (FC ? "1. Export my labs" : "Summary file") + "</h3><p>" + (FC ? "It gathers all your finished labs (submitted and abandoned). " : "It gathers all your finished sessions (submitted and abandoned). ") +
      "It is encrypted for your " + (FC ? "formateur" : "enseignant") + " and sealed with your key: nobody else can read it, and any change makes it invalid. " +
      "Give it to your " + (FC ? "formateur" : "enseignant") + " (e-mail, USB key…). You can export it as many times as needed: it is always complete.</p>" +
      '<div class="actions"><button class="btn" id="exporter"' + (fin.length ? "" : " disabled") + ">" + (FC ? "Export my labs (" + fin.length + " attempt(s))" : "Export my summary file (" + fin.length + " session(s))") + "</button></div>" +
      '<p id="msg-exp"></p>' + (S.exports.length ? '<p class="petit doux">Last export: ' + dateFr(S.exports[S.exports.length - 1].t) + ".</p>" : "") + "</div>";
    if (fin.length) {
      h += '<div style="overflow-x:auto"><table class="tab"><thead><tr><th>Assessment</th><th>Attempt</th><th>Status</th><th>Closed on</th><th>Answers</th><th>Exported</th>' + (FC ? "<th>Trainer's mark</th>" : "") + '<th></th></tr></thead><tbody>' +
        fin.map(function (s) {
          var ev = evParId[s.eval] || { titre: s.eval }, nf = FC ? noteFormateur(s.eval, s.tentative) : null;
          return "<tr><td>" + esc(ev.titre) + "</td><td>" + s.tentative + "</td><td>" + etiquetteStatut(s) + "</td><td>" + (s.fin ? dateFr(s.fin) : "") +
            "</td><td>" + nbReponses(s) + " / " + nbAttendues(s) + "</td><td>" + (s.exporte ? "oui" : '<span class="etiquette avert">non</span>') +
            (FC ? "</td><td>" + (nf != null ? "<strong>" + sur20(nf) + "</strong>" : s.statut === "remise" ? '<span class="doux petit">pending</span>' : "–") : "") +
            '</td><td><a class="btn petit second" href="#/session/' + esc(s.sid) + '">View</a></td></tr>';
        }).join("") + "</tbody></table></div>";
    } else h += '<p class="doux">' + (FC ? "No lab finished yet." : "No session finished yet.") + '</p>';
    if (FC && !DEMO) h += '<div class="carte"><h3 style="margin-top:0">2. Import the trainer\'s marking</h3><p class="petit doux">Marking file (<code>.json</code> or <code>resultats.js</code>) returned by your trainer. ' +
      "Only your part can be read with your account. A file that has been changed or is not signed by the trainer is rejected.</p>" +
      (S.resultats ? '<p class="petit">Marking in place: published on ' + dateFr(S.resultats.genere) + ".</p>" : "") +
      '<label class="btn second">Choose the marking file<input type="file" id="imp-cor" accept=".js,.json" hidden></label></div>';
    cadre("remises", h);
    if ($("imp-cor")) $("imp-cor").onchange = async function (ev) {
      var f = ev.target.files[0]; if (!f) return;
      try {
        var t = await f.text(), deb = t.indexOf("{"), fin2 = t.lastIndexOf("}");
        var r = await lireResultats(JSON.parse(t.slice(deb, fin2 + 1)));
        var nouveau = await enregistrerResultats(r);
        vueRemises([nouveau ? "Marking imported: your lab marks appear below and in My progress." : "This marking is already in place (or older than the one in place).", "ok"]);
      } catch (e) { vueRemises(["File rejected: " + e.message, "ko"]); }
    };
    if ($("exporter")) $("exporter").onclick = async function () {
      this.disabled = true;
      try {
        var nom = await exporter(fin);
        message("msg-exp", "File « " + nom + " » downloaded. Give it to your " + (FC ? "formateur" : "enseignant") + ".", "ok");
        vueRemisesApres();
      } catch (e) { message("msg-exp", "Export impossible: " + e.message, "ko"); this.disabled = false; }
    };
  }
  function vueRemisesApres() { setTimeout(vueRemises, 1500); }
  function message(id, t, c) { var e = $(id); if (e) { e.className = "message " + (c || ""); e.textContent = t; } }

  async function exporter(sessions, suffixe) {
    if (DEMO) throw new Error("the demonstration account does not submit any file");
    if (!I || !I.cle_publique) throw new Error(FC ? "trainer key missing from this version: the trainer must generate the class credentials from their computer" : "teacher key missing from this version");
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
    if (!o || o.format !== "ndap-sukulu-resultats") throw new Error("this is not an NDAP SUKULU results file");
    if (o.cours !== C.code) throw new Error("results of course " + o.cours + ", not " + C.code);
    if (!I || !I.cle_signature) throw new Error("this version of the application does not contain your teacher's key: ask the teacher to republish the learner version");
    var sansSig = {}; Object.keys(o).forEach(function (k) { if (k !== "sig") sansSig[k] = o[k]; });
    if (!(await K.verifierEnseignant(I.cle_signature, JSON.stringify(sansSig), o.sig)))
      throw new Error("invalid teacher signature: file changed or not coming from your teacher");
    var part = o.parts && o.parts[U.id];
    if (!part) throw new Error("this file does not contain results for your account");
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
    var R = S.resultats, h = "<h1>My transcript</h1>";
    if (info) h += '<p class="message ' + info[1] + '">' + esc(info[0]) + "</p>";
    if (erreurAuto) h += '<p class="message ko">Results file present but rejected: ' + esc(erreurAuto) + "</p>";
    if (!R) {
      h += '<div class="carte"><p>No results yet. Your teacher publishes the results after marking the summary files: ' +
        "they will appear here at your next sign-in, or import the file <code>resultats.js</code> your teacher sent you.</p></div>";
    } else {
      var c = R.contenu;
      h += '<div class="carte"><p class="doux">Results published by your teacher on ' + dateFr(R.genere) + (R.periode ? " · class " + esc(R.periode.annee + " · " + R.periode.semestre) : "") +
        ". Mark counted when there are several attempts: " + esc(c.regle) + ".</p>" +
        (c.message ? '<div class="encadre">' + esc(c.message) + "</div>" : "") + "</div>";
      var tuiles = c.cc ? [["Question sheets mark", txtNote(c.cc.fiches) + " / " + c.cc.sur_fiches]].concat(c.cc.sans_lab ? [] : [["Labs mark", txtNote(c.cc.labs) + " / " + c.cc.sur_labs]])
          .concat([["Continuous assessment mark", txtNote(c.cc.cc) + " / 20"]]) :
        [["Overall average", txtNote(c.moyenne_globale) + " / 20"], ["Average of submitted assessments", txtNote(c.moyenne_remises)]];
      h += '<div class="chiffres" id="releve-chiffres">' + tuiles.concat([["Submitted assessments", c.remises + " / " + c.total]]).concat(c.rang ? [["Rank", c.rang + " / " + c.effectif]] : []).map(function (x) {
          return '<div class="carte chiffre"><div class="val">' + x[1] + '</div><div class="lib">' + x[0] + "</div></div>"; }).join("") + "</div>";
      h += '<p class="petit doux">' + (c.cc ? (c.cc.sans_lab ? "The continuous assessment mark is based on the question sheets. " : "Continuous assessment: question sheets 60 %, labs 40 %. ") : "") +
        "An assessment not submitted counts as 0. The table gives all your attempts and the mark counted for each assessment.</p>";
      h += '<div style="overflow-x:auto"><table class="tab"><thead><tr><th>Assessment</th><th>Mark counted</th><th>Attempts</th></tr></thead><tbody>' +
        c.evaluations.map(function (e) {
          return "<tr><td>" + esc(e.titre) + "</td><td><strong>" + (e.note != null ? txtNote(e.note) + " / 20" : e.etat === "abandon" ? '<span class="doux">abandon</span>' : '<span class="doux">not submitted</span>') +
            "</strong></td><td>" + (e.tentatives.length ? e.tentatives.map(function (t) {
              return "n° " + t.n + " : " + (t.statut === "remise" ? txtNote(t.note) + (t.motif === "temps" ? " (time up)" : "") : "abandoned");
            }).join("<br>") : "") + "</td></tr>";
        }).join("") + "</tbody></table></div>";
      var avecDetail = [];
      c.evaluations.forEach(function (e) { e.tentatives.forEach(function (t) { if (t.detail) avecDetail.push({ e: e, t: t }); }); });
      if (avecDetail.length) {
        h += "<h2>Details by question</h2>" + avecDetail.map(function (x) {
          return '<details class="carte"><summary><strong>' + esc(x.e.titre) + "</strong>, attempt " + x.t.n + " : " + txtNote(x.t.note) + " / 20</summary>" +
            x.t.detail.map(function (d, i) {
              return '<div class="question ' + (d.ok ? "juste" : "faux") + '" style="margin-top:8px"><span class="num">' + (i + 1) + ".</span>" + esc(d.enonce) +
                '<div class="correction ' + (d.ok ? "ok" : "ko") + '">Your answer: ' + (d.reponse ? esc(d.reponse) : "<em>no answer</em>") + " · " + (d.ok ? "juste" : "fausse") + "</div></div>";
            }).join("") + "</details>";
        }).join("");
      }
    }
    h += '<div class="carte"><h3 style="margin-top:0">Import a results file</h3><p class="petit doux">File <code>resultats.js</code> sent by your teacher. ' +
      "Only your part can be read with your account; a file that has been changed or is not signed by your teacher is rejected.</p>" +
      '<label class="btn second">Choose the file<input type="file" id="imp-res" accept=".js,.json" hidden></label></div>';
    cadre("resultats", h);
    $("imp-res").onchange = async function (ev) {
      var f = ev.target.files[0]; if (!f) return;
      try {
        var t = await f.text(), deb = t.indexOf("{"), fin = t.lastIndexOf("}");
        var o = JSON.parse(t.slice(deb, fin + 1));
        var r = await lireResultats(o);
        var nouveau = await enregistrerResultats(r);
        vueResultats([nouveau ? "Results imported." : "These results are already shown (or older than those shown).", "ok"]);
      } catch (e) { vueResultats(["File rejected: " + e.message, "ko"]); }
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
      attente: FC ? "" : DEMO ? "The demonstration account receives no results: it cannot earn badges." :
        !S.resultats ? "Your badges are calculated from the results published by your teacher. No results have arrived yet." : "" };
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
        var txt = "NDAP SUKULU " + C.sigle + " · certificate " + numero + " · " + (U.prenom + " " + U.nom).trim() + " · module " + num + " « " + c.titre + " » · " + me.moyenne + " %" + (tri ? " · " + libPeriode(per) : "");
        m.attestation = { module: num, titre: c.titre, nom: U.nom, prenom: U.prenom, note: me.moyenne, fiches: 1, labs: 0, date: (date || maintenant()).slice(0, 10), numero: numero,
          annee: tri ? libPeriode(per) : an, periode: tri ? libPeriode(per).replace(/ trimestre /, " trim. ") : null, continue_: true, chapitres: [c.titre],
          contexte: { titre: C.titre, sigle: C.sigle, pied: C.pied, seuil: SEUIL_FC, lien: txt, titre_document: A.titre_document, sous_titre: c.titre,
            bandeau: A.bandeau, logo_gauche: A.logo_gauche ? "img/" + A.logo_gauche : null, logo_droite: A.logo_droite ? "img/" + A.logo_droite : null, logos_bandeau: (A.logos_bandeau || []).map(function (f) { return "img/" + f; }), filigrane: A.filigrane ? "img/" + A.filigrane : null, ligne_bas: A.ligne_bas || null, entete: A.entete ? { haut: A.entete.haut, bas: A.entete.bas, logos: (A.entete.logos || []).map(function (f) { return "img/" + f; }) } : null, qualite: "The trainer",
            texte_bas: "It is calculated by the classroom from the recorded attempts, the best " + (tri ? "of the term " : "") + "being counted. It is valid with the signatures affixed. The code opposite contains its content." } };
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
      cadre("attestations", '<div class="att-outils"><a class="btn second" href="#/attestations">Back</a><button class="btn" id="att-imprimer" type="button">Print or save as PDF</button>' +
        "<span>A4 landscape, margins \"none\", background graphics on</span></div>" +
        ATT.html(m.attestation, Object.assign({}, x, { logo: "img/logo-maletyon.png" }, ACAD ? { signataires: x.signataires } : FC ? { signataires: (FC.attestation || {}).signataires || [] } : { signature: R.signature_enseignant || null })));
      ATT.entrer();
      $("att-imprimer").onclick = function () { window.print(); };
      return;
    }
    var acceptees = mods.filter(function (m) { return m.attestation && S.attestations["M" + m.num + (FC ? "-" + periode() : "")]; }).length;
    var PARC = R && R.type_attestation === "parcours";
    var h = (PARC ? "<h1>My learning path certificate</h1>" : "<h1>My certificates</h1>") + '<p class="doux">' + esc(U.nom + " " + U.prenom) + " · " + acceptees + " certificate" + (acceptees > 1 ? "s" : "") + " of " + mods.length + (ACAD ? " parts" : " modules") + "</p>";
    if (ACAD) h += carteAttAcad();
    else if (FC) h += '<div class="carte"><p style="margin:0">A module certificate is obtained as soon as the best mark of the module ' + (FC.periode === "trimestre" ? "for the current term (" + esc(libPeriode(periode())) + ") " : "") +
      "reaches <strong>" + SEUIL_FC + " %</strong>. It is calculated from your dashboard and carries a QR code and the planned signatures: " +
      esc(((FC.attestation || {}).signataires || []).map(function (g) { return g.qualite.charAt(0).toLowerCase() + g.qualite.slice(1); }).join(", ")) + "." + (FC.periode === "trimestre" ? " Each term opens a new certificate." : "") + "</p></div>";
    else if (!R) h += '<p class="message avert">Your certificates arrive with the results published by your teacher. No results have arrived yet.</p>';
    h += PARC ? '<div class="carte"><p style="margin:0">Your learning path gathers the chapters of your workshop. The whole course remains open, but only these chapters count. The certificate is obtained when each of them is validated and the average reaches <strong>' + seuil + ' %</strong>, counting your best attempt. It is signed by your trainer and can be checked with its QR code.</p></div>' : "";
    if (!PARC && !FC) h += '<div class="carte"><p style="margin:0">A module is a part of the book. The certificate is obtained when all the assessments of the module are submitted, question sheets and labs, ' +
      "with an average of at least <strong>" + seuil + " %</strong>, counting your best attempt. It is signed by your teacher and can be checked with its QR code.</p></div>";
    h += mods.map(function (m) {
      var a = m.attestation, cle = "M" + m.num + (FC ? "-" + periode() : ""), acc = a && S.attestations[cle];
      var etat = acc ? "accepte" : a ? "obtenu" : "verrou";
      var c = '<div class="carte att-module" data-module="' + cle + '" data-etat="' + etat + '"><h3 style="margin-top:0">' + (PARC || (m.acad && m.prologue) ? "" : (m.acad ? "Part " : "Module ") + m.num + " · ") + esc(m.titre) + "</h3>";
      if (acc) c += '<p><span class="etiquette ok">certificate accepted</span> No. <strong>' + esc(a.numero) + "</strong> · " + (m.acad ? "niveau " + a.niveau + " · part mark " : "module mark ") + a.note + " % · issued on " + esc(ATT.dateLongue(a.date)) + "</p>" +
        '<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div class="att-qr-mini" data-lien="' + esc(a.contexte.lien) + '" style="width:96px">' + ATT.qr(a.contexte.lien) + "</div>" +
        '<div class="actions" style="margin:0"><a class="btn petit" href="#/attestations/imprimer/' + cle + '">Display and print</a>' + (FC ? "" : '<a class="btn petit second" href="' + esc(a.contexte.lien) + '" target="_blank" rel="noopener">Check online</a>') + "</div></div>";
      else if (a) c += '<p><span class="etiquette avert">obtained, to accept</span> ' + (m.acad ? "niveau " + a.niveau + " · part mark " : "module mark ") + a.note + " %</p>" +
        '<div class="actions"><button class="btn petit" data-att-accepter="' + cle + '">Accept this certificate</button></div>';
      else c += '<p class="doux" style="margin-bottom:0">' + (m.acad ? (m.complet ? "Part closed with " + pc(m.pct) + ", below the threshold of " + seuil + " %." : "Part in progress, current mark " + pc(m.pct) + ". The certificate is awarded when the part closes.") : !m.total ? "This module has no assessment." : m.complet ? "Average of " + m.pct + " %, below the threshold of " + seuil + " %." :
        m.remis + " assessment" + (m.remis > 1 ? "s" : "") + (m.remis > 1 ? " submitted" : " submitted") + " of " + m.total + ".") + "</p>";
      return c + "</div>";
    }).join("");
    cadre("attestations", h);
    Array.prototype.forEach.call(document.querySelectorAll("[data-att-accepter]"), function (bt) {
      bt.onclick = async function () {
        var cle = bt.getAttribute("data-att-accepter"), m = mods.filter(function (x) { return "M" + x.num + (FC ? "-" + periode() : "") === cle; })[0];
        if (!m || !m.attestation) return;
        if (!confirm("Accept the certificate " + (m.acad ? "of part " : "of module ") + m.num + "?\n\nIt is issued in the name of: " + (m.attestation.nom + " " + (m.attestation.prenom || "")).trim() + ".")) return;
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
    var h = "<h1>Course resources</h1><p class=\"doux\">Each resource opens in a new tab with <strong>Read online</strong>. " +
      "<strong>Download</strong> saves it on your device, to read it offline.</p>";
    groupes.forEach(function (g) {
      h += "<h2>" + esc(g) + '</h2><div style="overflow-x:auto"><table class="tab" style="table-layout:fixed;min-width:36rem"><colgroup><col><col style="width:8rem"><col style="width:14.5rem"></colgroup>' +
        "<thead><tr><th>Resource</th><th>Format</th><th></th></tr></thead><tbody>" +
        R.filter(function (r) { return r.groupe === g; }).map(function (r) {
          return "<tr><td>" + esc(r.libelle) + '</td><td>PDF' + (r.taille ? " · " + esc(r.taille) : "") + '</td><td style="white-space:nowrap">' +
            '<a class="btn petit" href="' + esc(r.chemin) + '" target="_blank" rel="noopener">Read online</a> ' +
            '<a class="btn petit second" href="' + esc(r.chemin) + '" download="' + esc(r.nom || "") + '">Download</a></td></tr>';
        }).join("") + "</tbody></table></div>";
    });
    cadre("ressources", h);
  }

  // ------------------------------------------------------------ mode d'emploi
  function vueAide() {
    if (!AIDE) return vueAccueil();
    var sections = AIDE.apprenant("evaluation", C.sigle, FC ? Object.assign({}, FC, { academique: !!ACAD, tentatives: ACAD ? ACAD.tentatives || 3 : null, seuil: FC.seuil, reviser: C.revision_type || "diapos", livre: C.libelle_pdf || "the participant guide", labs_formateur: labsFC() && !FC.labs, releve: RELEVE_FC, ressources: !!(C.ressources && C.ressources.length) }) : FC).filter(function (s) {
      return (BADGES_ACTIFS || s.id !== "badges") && (!FC || s.id !== "attestations" || attestationsVisibles()) && (!FC || s.id !== "reviser" || !!C.revision) && (s.id !== "ressources" || !!(C.ressources && C.ressources.length));
    });
    cadre("aide", AIDE.page("User guide", "Everything you need to know to use NDAP SUKULU, without leaving the application.", [{ cle: "apprenant", titre: "Learner", sections: sections }]));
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
    if (!o || o.format !== "ndap-sukulu-contexte") throw new Error("this is not an NDAP SUKULU session context");
    if (o.cours !== C.code) throw new Error("context of course " + o.cours + ", not " + C.code);
    if (o.compte !== U.id) throw new Error("this context belongs to another account");
    var X;
    try { X = await K.dechiffrer(CLES.aes, o.boite); } catch (e) { throw new Error("file unreadable with your account: it has been changed, or your password has changed since the export"); }
    if (!X || !Array.isArray(X.sessions)) throw new Error("unexpected content");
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
    var h = "<h1>Settings</h1>";
    h += '<div class="carte"><h3 style="margin-top:0">My account</h3><p>' + esc(U.prenom + " " + U.nom) + " · registration number " + esc(U.matricule) +
      (I && I.periode ? "<br>Class " + esc(I.periode.annee + " · " + I.periode.semestre) : "") +
      '</p><p class="petit doux">Signed in on ' + dateFr(U.ouvert) + ". Closing the tab signs you out.</p>" +
      '<div class="actions"><a class="btn petit second" href="#/deconnexion">Sign out</a></div></div>';
    if (DEMO) h += carteInscription();
    if (!DEMO && window.NS_CHANGER_MDP) h += '<h2>Change my password</h2><div class="carte">' +
      (window.NS_SERVEUR
        ? '<p class="message">The new password is stored on your organisation\'s server. It replaces the old one on every device and in every browser, from your next sign-in.</p>'
        : '<p class="message avert"><strong>Know this before changing.</strong> The new password works only on the device and in the browser where you changed it. On another device or in another browser, the password given by your trainer still opens your account. If you clear this browser, the new password is lost.</p>' +
          (window.NS_MDP_LOCAL && window.NS_MDP_LOCAL() ? '<p class="petit">You have already changed your password on this device.</p>' : "")) +
      '<form id="f-mdp" autocomplete="off">' +
      '<label class="champ">Current password<input type="password" id="mdp-ancien" autocomplete="current-password" required></label>' +
      '<label class="champ">New password (' + (window.NS_SERVEUR ? "at least 10 characters, with one letter and one digit" : "at least 8 characters") + ')<input type="password" id="mdp-nouveau" autocomplete="new-password" minlength="' + (window.NS_SERVEUR ? 10 : 8) + '" required></label>' +
      '<label class="champ">Confirm the new password<input type="password" id="mdp-confirme" autocomplete="new-password" minlength="' + (window.NS_SERVEUR ? 10 : 8) + '" required></label>' +
      '<div class="actions"><button class="btn" type="submit">Change the password</button></div></form><p id="msg-mdp"></p>' +
      '<p class="petit doux">Your results remain readable after the change. The user guide, section "Changing your password", repeats these explanations.</p></div>';
    if (CFG.protection_donnees && (!DEMO || CFG.protection_donnees.demo)) h += '<h2>Your personal data</h2><div class="carte"><p>' + (S.consentement && S.consentement.accord ? "Consent given on " + dateFr(S.consentement.date) + " (notice version " + esc(S.consentement.version) + ")." : "No consent recorded.") +
      (C.protection_donnees_lien ? ' <a href="' + esc(C.protection_donnees_lien) + '" target="_blank" rel="noopener">Read the information notice</a>' : "") + '</p>' + (CFG.protection_donnees.avertissement_retrait ? '<p class="message avert">' + esc(CFG.protection_donnees.avertissement_retrait) + '</p>' : "") + '<p class="petit doux">You can withdraw your consent at any time, without giving a reason. The platform will then be closed to you; write to ' + esc(CFG.protection_donnees.contact || "your trainer") + " to request the deletion of your account.</p>" +
      '<div class="actions"><button class="btn petit second" id="cd-retirer" type="button">Withdraw my consent</button></div></div>';
    if (!DEMO) h += '<h2>Changing browser or device</h2><div class="carte"><p>Your sessions, your results, your badges and your accepted certificates are saved in this browser, on this device. ' +
      "To continue elsewhere, export your session context here, then import it in the other browser after signing in there.</p>" +
      '<p class="petit doux">The file is encrypted with your personal key: on its own, without your password, it reveals nothing. The import adds to what already exists, it deletes nothing. ' +
      "This file is not a submission: to be marked, always export your summary file in \"My submissions\".</p>" +
      '<div class="actions"><button class="btn" id="ctx-exporter">Export my session context</button>' +
      '<label class="btn second">Import a context<input type="file" id="ctx-importer" accept=".json" hidden></label></div><p id="msg-ctx"></p></div>';
    h += '<h2>Display</h2><div class="carte"><div class="actions" style="margin-top:0">' +
      '<button class="btn petit second" data-theme="">Automatic</button><button class="btn petit second" data-theme="clair">Light</button>' +
      '<button class="btn petit second" data-theme="sombre">Dark</button></div></div>';
    if ((window.NS_LANGUES || []).length > 1) h += '<h2>Language</h2><div class="carte"><div class="actions" style="margin-top:0">' +
      window.NS_LANGUES.map(function (l) { return '<button class="btn petit' + (l === (window.NS_LANGUE || "fr") ? "" : " second") + '" data-langue="' + l + '">' + ({ fr: "Français", en: "English" })[l] + "</button>"; }).join("") +
      '</div><p class="petit doux">The interface and the content already translated switch to the chosen language. What is not yet translated stays in French, which is the authoritative text. The choice is kept on this device.</p>' +
      (C.note_traduction ? '<p class="petit doux">' + esc(C.note_traduction) + "</p>" : "") + "</div>";
    h += '<h2>About</h2><div class="carte petit">NDAP SUKULU stand-alone, assessment mode, edition ' + (TEL ? "phone" : "computer") +
      ", version " + esc(D.version) + " of " + esc(D.genere) + ". " + EVALS.length + " assessments. Your sessions are encrypted on this device with your personal key." +
      "<br>" + esc(C.pied) + "</div>";
    cadre("parametres", h);
    if ($("f-mdp")) $("f-mdp").onsubmit = async function (ev) {
      ev.preventDefault();
      var n = $("mdp-nouveau").value;
      if (n !== $("mdp-confirme").value) { message("msg-mdp", "The two entries of the new password differ.", "ko"); return; }
      try { await window.NS_CHANGER_MDP($("mdp-ancien").value, n); $("f-mdp").reset(); message("msg-mdp", window.NS_SERVEUR ? "Password changed. Use it the next time you sign in, on any device." : "Password changed. Use it at your next sign-in on this device. Elsewhere, the password given by your trainer remains valid.", "ok"); }
      catch (e) { message("msg-mdp", "Change refused: " + e.message + ".", "ko"); }
    };
    if ($("cd-retirer")) $("cd-retirer").onclick = async function () {
      if (!confirm("Withdraw your consent?\n\n" + (CFG.protection_donnees.avertissement_retrait ? CFG.protection_donnees.avertissement_retrait + "\n\n" : "") + "The platform will be closed to you and you will be signed out.")) return;
      S.consentement = { accord: false, version: CFG.protection_donnees.version, date: maintenant() }; (S.consentements = S.consentements || []).push(S.consentement);
      await sauver(); window.NS_DECONNEXION();
    };
    if ($("ctx-exporter")) {
      $("ctx-exporter").onclick = async function () {
        try { message("msg-ctx", "File downloaded: " + (await exporterContexte()) + ". Store it in your Exports folder.", "ok"); }
        catch (e) { message("msg-ctx", "Export impossible: " + e.message, "ko"); }
      };
      $("ctx-importer").onchange = async function (ev) {
        var f = ev.target.files[0]; if (!f) return;
        try {
          var r = await importerContexte(JSON.parse(await f.text()));
          message("msg-ctx", "Context imported: " + r.sessions + " session" + (r.sessions > 1 ? "s" : "") + " added" + (r.sessions > 1 ? "s" : "") + ", " + r.maj + " mise" + (r.maj > 1 ? "s" : "") + " updated" +
            (r.resultats ? ", results restored" : "") + (r.badges ? ", " + r.badges + " badge" + (r.badges > 1 ? "s" : "") + " repris" : "") +
            (r.attestations ? ", " + r.attestations + " certificate" + (r.attestations > 1 ? "s" : "") + " reprise" + (r.attestations > 1 ? "s" : "") : "") + ".", "ok");
        } catch (e) { message("msg-ctx", "File rejected: " + e.message, "ko"); }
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
        sansSortie(function () { alert("During the assessment you cannot change page. Submit your paper, or use “Leave without saving” at the bottom of the page (this counts as leaving)."); });
        return;
      }
      if (cible !== "#/session/" + ACTIVE.sid) {
        if (!confirm("Leave the current session? Nothing is submitted; you can resume it until " + heure(ACTIVE.echeance) + ".")) {
          history.replaceState(null, "", "#/session/" + ACTIVE.sid); return;
        }
        journal(ACTIVE, "leave without saving"); sauver(); ACTIVE = null; clearInterval(CHRONO);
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
        '<h2 style="margin-top:0">Protection of your personal data</h2>' +
        '<p class="petit doux">Information notice, version ' + esc(P.version) + ". Law No. 2024/017 of 23 December 2024 relating to personal data protection in Cameroon.</p>" +
        "<ul>" + (P.resume || []).map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul>" +
        (C.protection_donnees_lien ? '<p><a href="' + esc(C.protection_donnees_lien) + '" target="_blank" rel="noopener">Read the full notice</a></p>' : "") +
        '<label style="display:flex;gap:10px;align-items:flex-start;margin:12px 0;font-weight:600"><input type="checkbox" id="cd-case" style="margin-top:4px">' +
        "<span>" + esc(P.consentement) + "</span></label>" +
        '<div class="actions"><button class="btn" id="cd-oui" type="button" disabled>I accept</button><button class="btn second" id="cd-non" type="button">I refuse</button></div>' +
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
        m.innerHTML = "You have refused: the platform will not be opened to you. " + (P.refus ? esc(P.refus) + " " : "") + "To request the deletion of your account or to ask a question, write to " +
          esc(P.contact || "your trainer") + '. <br><button class="btn petit" type="button" id="cd-sortir" style="margin-top:8px">Sign out</button>';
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
    main.innerHTML = '<div class="carte"><h1>Unreadable data</h1><p>The sessions saved on this device cannot be decrypted with this account (' + esc(e.message) + ").</p></div>";
  });
})();
