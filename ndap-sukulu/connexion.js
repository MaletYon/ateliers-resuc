/* NDAP SUKULU autonome : connexion de l'apprenant.
   Les comptes viennent de identifiants.js (window.NS_IDENT), produit par l'espace enseignant.
   La vérification se fait sur l'appareil, sans réseau : le mot de passe donne, par PBKDF2, un
   vérificateur comparé à celui du fichier, puis la clé qui déchiffre le profil de l'étudiant.
   La session ouverte vit dans sessionStorage (onglet courant) : fermer l'onglet déconnecte.
   Une fois connecté, l'application (app.js) est chargée avec window.NS_UTILISATEUR. */
(function () {
  "use strict";
  var K = window.NS_CRYPTO, D = window.NS_DATA, I = window.NS_IDENT;
  var C = D.cours;
  var CLE_SESSION = "ndap-sukulu-session:" + C.code;
  var CLE_ECHECS = "ndap-sukulu-echecs:" + C.code;
  var main = document.getElementById("app");

  // Langue de l'interface (04/12/2026). La page a déjà chargé les scripts de la langue retenue (window.NS_LANGUE).
  // Le contenu porte ses traductions dans des blocs « en » : ils remplacent le français quand ils existent,
  // sinon le français reste, il fait foi. Choix : écran de connexion et Paramètres ; à défaut, la langue
  // prévue par le compte (profil « langue »), puis le français.
  var LANGUES = C.langues || ["fr"], LANGUE = window.NS_LANGUE || "fr";
  var CLE_LANGUE = "ndap-sukulu:langue:" + C.code, CLE_LANGUE_CHOISIE = "ndap-sukulu:langue-choisie:" + C.code;
  function objet(x) { return x && typeof x === "object" && !Array.isArray(x); }
  function fusion(a, e) {
    Object.keys(e).forEach(function (k) {
      if (Array.isArray(a[k]) && Array.isArray(e[k]) && a[k].length === e[k].length && a[k].every(objet) && e[k].every(objet)) a[k].forEach(function (x, i) { fusion(x, e[k][i]); });
      else if (objet(a[k]) && objet(e[k])) fusion(a[k], e[k]);
      else a[k] = e[k];
    });
  }
  function localiser(x) {
    if (Array.isArray(x)) { x.forEach(localiser); return x; }
    if (!objet(x)) return x;
    var e = x[LANGUE];
    if (LANGUE !== "fr" && objet(e)) fusion(x, e);
    LANGUES.forEach(function (l) { if (l !== "fr" && objet(x[l])) delete x[l]; });
    Object.keys(x).forEach(function (k) { if (x[k] && typeof x[k] === "object") localiser(x[k]); });
    return x;
  }
  function langueCompte(id, profil) {
    if (LANGUES.length < 2) return "fr";
    var l = null;
    try { l = localStorage.getItem(CLE_LANGUE + ":" + id); } catch (e) {}
    if (l && LANGUES.indexOf(l) >= 0) return l;
    var choisie = false;
    try { choisie = sessionStorage.getItem(CLE_LANGUE_CHOISIE) === "1"; } catch (e) {}
    if (choisie) { try { localStorage.setItem(CLE_LANGUE + ":" + id, LANGUE); } catch (e) {} return LANGUE; }
    var p = String((profil && profil.langue) || "").toLowerCase().slice(0, 2);
    p = p === "an" ? "en" : p;   // « anglais » accepté
    return LANGUES.indexOf(p) >= 0 ? p : "fr";
  }
  window.NS_LANGUES = LANGUES;
  window.NS_LOCALISER = localiser;
  window.NS_CHOISIR_LANGUE = function (l) {
    if (LANGUES.indexOf(l) < 0) return;
    var u = window.NS_UTILISATEUR;
    try {
      localStorage.setItem(CLE_LANGUE, l);
      if (u && u.id) localStorage.setItem(CLE_LANGUE + ":" + u.id, l); else sessionStorage.setItem(CLE_LANGUE_CHOISIE, "1");
    } catch (e) {}
    location.reload();
  };
  localiser(D);

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function entete() {
    document.getElementById("bandeau").textContent = C.bandeau;
    document.getElementById("sous").textContent = C.sigle + " · " + C.titre;
    document.getElementById("pied").textContent = C.pied;
  // logo de l'organisme à l'extrême droite du pied de page, MaletYon à gauche (cours.yaml « logo_pied »), facultatif
  (function () { var sp = document.getElementById("pied"); if (C.logo_pied && sp && !document.getElementById("logo-pied")) { var ft = sp.parentNode, im = document.createElement("img"); im.id = "logo-pied"; im.src = "img/" + C.logo_pied; im.alt = ""; im.style.margin = "0 0 0 8px"; ft.style.display = "flex"; ft.style.alignItems = "center"; ft.style.justifyContent = "space-between"; ft.appendChild(im); } })();
  // cours.yaml « logos_pied » : logos des partenaires alignés après le texte du pied de page (RESUC, 02/12/2026)
  (function () { var sp = document.getElementById("pied"); if (C.logos_pied && C.logos_pied.length && sp && !document.getElementById("logos-pied")) { var d = document.createElement("span"); d.id = "logos-pied"; d.style.cssText = "display:inline-flex;flex-wrap:wrap;justify-content:center;gap:6px;align-items:center;margin:6px 0 0 10px;vertical-align:middle;max-width:100%"; C.logos_pied.forEach(function (f) { var im = document.createElement("img"); im.src = "img/" + f; im.alt = ""; im.style.cssText = "height:34px;width:auto;background:#fff;padding:2px;border-radius:4px"; d.appendChild(im); }); sp.parentNode.insertBefore(d, sp.nextSibling); } })();
    document.title = "NDAP SUKULU · " + C.sigle;
    document.getElementById("menu").innerHTML = "";
    try { var t = localStorage.getItem("ndap-sukulu:theme"); if (t) document.documentElement.setAttribute("data-theme", t); } catch (e) {}
  }
  function page(html) { main.innerHTML = '<div class="connexion">' + html + "</div>"; }

  // Contenu scellé (D.scelle) : il n'existe en clair qu'après la connexion, avec la clé remise au compte.
  async function desceller(u) {
    if (!D.scelle) return;
    var cle = await crypto.subtle.importKey("raw", K.deb64(u.cc), "AES-GCM", false, ["decrypt"]);
    var plein = await K.dechiffrer(cle, D.scelle);
    Object.assign(D, plein);
    delete D.scelle;
    localiser(D);
    var attente = {};
    window.NS_SCELLE = function (id, boite) { if (attente[id]) attente[id](boite); };
    function charger(rel) {
      return new Promise(function (ok, ko) {
        attente[rel.replace(/^(\.\.\/)+/, "")] = ok;   // le fichier scellé s'annonce sous « scelle/… », même appelé depuis telephone/
        var s = document.createElement("script");
        s.src = rel; s.onerror = ko;
        document.body.appendChild(s);
      });
    }
    async function ouvrirFichier(rel) {
      var b = await charger(rel);
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: K.deb64(b.iv) }, cle, K.deb64(b.ct));
    }
    document.addEventListener("click", function (ev) {
      var a = ev.target && ev.target.closest && ev.target.closest("a[href]");
      if (!a) return;
      var h = (a.getAttribute("href") || "").split("#"), rel = (D.fichiers_scelles || {})[h[0]];
      if (!rel) return;
      ev.preventDefault();
      var pdf = /\.pdf$/i.test(h[0]) && !a.hasAttribute("download");   // « download » : enregistrer au lieu d'ouvrir
      var fen = pdf ? window.open("about:blank", "_blank") : null;
      ouvrirFichier(rel).then(function (brut) {
        var url = URL.createObjectURL(new Blob([brut], { type: /\.pdf$/i.test(h[0]) ? "application/pdf" : "application/octet-stream" }));
        if (pdf) { fen.location = url + (h[1] ? "#" + h[1] : ""); return; }
        var t = document.createElement("a");
        t.href = url; t.download = h[0].split("/").pop();
        document.body.appendChild(t); t.click(); t.remove();
      });
    }, true);
  }

  async function demarrer(u) {
    // Classe parallèle : le profil du compte porte sa propre période (année, semestre), qui remplace celle du fichier.
    if (u.periode && u.periode.annee) I.periode = u.periode;
    await desceller(u);
    window.NS_UTILISATEUR = u;
    window.NS_DECONNEXION = function () {
      try { sessionStorage.removeItem(CLE_SESSION); } catch (e) {}
      location.hash = "#/accueil"; location.reload();
    };
    var s = document.createElement("script");
    s.src = C.mode === "evaluation" ? "eval.js?v=202612272044" : "app.js?v=202612272044";   // évaluation sans corrigé, ou révision
    if (LANGUE !== "fr" && C.mode === "evaluation") s.src = s.src.replace("/eval.js", "/eval_" + LANGUE + ".js");
    document.body.appendChild(s);
  }

  // Mot de passe changé par le participant (Paramètres) : sur cet appareil, un nouveau sel et un nouveau
  // vérificateur protègent ses clés personnelles d'origine, rechiffrées avec le nouveau mot de passe.
  // Ses résultats restent lisibles. Ailleurs, le mot de passe remis par le formateur reste valable.
  var CLE_MDP = "ndap-sukulu-mdp:" + C.code + ":";
  function mdpLocal(id, compte) {
    try { var o = JSON.parse(localStorage.getItem(CLE_MDP + id)); return o && compte && o.vc === compte.v ? o : null; } catch (e) { return null; }
  }
  async function ouvrirCompte(id, compte, mdp) {
    var o = mdpLocal(id, compte);
    if (o) {
      var k2 = await K.clesEtudiant(mdp, o.s, I.iter);
      if (k2.verificateur !== o.v) throw new Error("refus");
      var w = await K.dechiffrer(k2.aes, o.w);
      return { aesBrut: w.aes, macBrut: w.mac, profil: w.profil, cc: w.cc };
    }
    var k = await K.clesEtudiant(mdp, compte ? compte.s : K.b64(new Uint8Array(16)), I.iter);
    if (!compte || k.verificateur !== compte.v) throw new Error("refus");
    var profil = compte.d && !compte.p.ct ? compte.p : await K.dechiffrer(k.aes, compte.p);
    return { aesBrut: k.aesBrut, macBrut: k.macBrut, profil: profil, cc: compte.k ? (await K.dechiffrer(k.aes, compte.k)).k : null };
  }
  window.NS_CHANGER_MDP = async function (ancien, nouveau) {
    var u = window.NS_UTILISATEUR, compte = u && I.comptes[u.id];
    if (!compte || compte.d) throw new Error("ce compte ne permet pas de changer de mot de passe");
    if (String(nouveau || "").length < 8) throw new Error("le nouveau mot de passe doit compter au moins 8 caractères");
    var o;
    try { o = await ouvrirCompte(u.id, compte, ancien); } catch (e) { throw new Error("mot de passe actuel incorrect"); }
    var sel = K.nouveauSel(), k = await K.clesEtudiant(nouveau, sel, I.iter);
    var w = await K.chiffrer(k.aes, { aes: o.aesBrut, mac: o.macBrut, profil: o.profil, cc: o.cc || u.cc || null });
    localStorage.setItem(CLE_MDP + u.id, JSON.stringify({ vc: compte.v, s: sel, v: k.verificateur, w: w, date: new Date().toISOString() }));
    return true;
  };
  window.NS_MDP_LOCAL = function () { var u = window.NS_UTILISATEUR; return !!(u && mdpLocal(u.id, I.comptes[u.id])); };

  function echecs() { try { return JSON.parse(localStorage.getItem(CLE_ECHECS)) || { n: 0, t: 0 }; } catch (e) { return { n: 0, t: 0 }; } }
  function noterEchec() { var e = echecs(); e.n++; e.t = Date.now(); try { localStorage.setItem(CLE_ECHECS, JSON.stringify(e)); } catch (x) {} return e; }
  function attente() {
    var e = echecs(); if (e.n < 5) return 0;
    var d = Math.min(300, 15 * Math.pow(2, e.n - 5));       // 15 s, 30 s, 60 s… plafonné à 5 min
    return Math.max(0, Math.ceil((e.t + d * 1000 - Date.now()) / 1000));
  }

  function aDemo() { return !D.scelle && Object.keys(I.comptes).some(function (k) { return I.comptes[k].d; }); }

  function choixLangue() {
    if (LANGUES.length < 2) return "";
    var noms = { fr: "Français", en: "English" };
    return '<p class="petit" style="margin-top:0">' + LANGUES.map(function (l) {
      return l === LANGUE ? "<strong>" + noms[l] + "</strong>" : '<a href="#" data-langue="' + l + '">' + noms[l] + "</a>"; }).join(" · ") + "</p>";
  }
  function formulaire(msg) {
    page('<div class="carte">' + choixLangue() + '<h1 style="margin-top:0">Connexion</h1>' +
      '<p class="petit doux">' + esc(C.sigle) + " · " + esc(C.titre) +
      (I.periode ? "<br>Classe " + esc(I.periode.annee) + " · " + esc(I.periode.semestre) : "") +
      ".<br>Saisissez le matricule et le mot de passe remis par " + (C.vocabulaire ? "votre formateur.</p>" : "votre enseignant.</p>") +
      '<form id="f-cnx" autocomplete="on"><label class="champ">Matricule<input id="mat" autocomplete="username" autocapitalize="characters" required></label>' +
      '<label class="champ">Mot de passe<input type="password" id="mdp" autocomplete="current-password" required></label>' +
      '<div class="actions"><button class="btn" type="submit" id="ok">Se connecter</button></div></form>' +
      '<p id="msg" class="message' + (msg ? " ko" : "") + '">' + esc(msg || "") + "</p>" +
      // note d'information sur les données personnelles, lisible avant la connexion (formations continues)
      (C.protection_donnees_lien ? '<p class="petit" style="margin-bottom:0"><a href="' + esc(C.protection_donnees_lien) + '" target="_blank" rel="noopener">Protection de vos données personnelles</a></p>' : "") +
      (C.note_traduction ? '<p class="petit doux" style="margin-bottom:0">' + esc(C.note_traduction) + "</p>" : "") + "</div>" +
      (aDemo() ? '<div class="carte"><h3 style="margin-top:0">Essayer NDAP SUKULU</h3><p class="petit">Compte de démonstration, ouvert à tous : ' +
        "matricule <b>" + esc(K.DEMO.matricule) + "</b>, mot de passe <b>" + esc(K.DEMO.motDePasse) + "</b>. " +
        "Vos essais restent sur cet appareil et ne sont jamais transmis à l'enseignant.</p></div>" : ""));
    document.getElementById("mat").focus();
    Array.prototype.forEach.call(document.querySelectorAll("[data-langue]"), function (a) {
      a.onclick = function (ev) { ev.preventDefault(); window.NS_CHOISIR_LANGUE(a.getAttribute("data-langue")); };
    });
    document.getElementById("f-cnx").onsubmit = async function (ev) {
      ev.preventDefault();
      var w = attente(), m = document.getElementById("msg"), b = document.getElementById("ok");
      if (w) { m.className = "message ko"; m.textContent = "Trop d'essais infructueux. Réessayez dans " + w + " s."; return; }
      b.disabled = true; m.className = "message"; m.textContent = "Vérification…";
      var mat = document.getElementById("mat").value, mdp = document.getElementById("mdp").value;
      try {
        var id = await K.idCompte(C.code, mat), compte = I.comptes[id];
        // même calcul que le compte existe ou non, pour ne pas révéler les matricules inscrits ;
        // un mot de passe changé sur cet appareil (Paramètres) remplace celui remis par le formateur
        var o = await ouvrirCompte(id, compte, mdp), profil = o.profil;
        var u = { id: id, v: compte.v, matricule: profil.matricule, nom: profil.nom, prenom: profil.prenom, atelier: profil.atelier || "",
                  aes: o.aesBrut, mac: o.macBrut, ouvert: new Date().toISOString(), demo: !!compte.d,
                  periode: o.profil.periode || null, classe: o.profil.classe || "" };
        if (D.scelle) u.cc = o.cc;
        try { sessionStorage.setItem(CLE_SESSION, JSON.stringify(u)); localStorage.removeItem(CLE_ECHECS); } catch (e) {}
        // langue du compte : si elle diffère de celle de la page, on recharge (la session reste ouverte)
        var lc = langueCompte(id, profil);
        if (lc !== LANGUE) { try { localStorage.setItem(CLE_LANGUE, lc); } catch (e) {} location.reload(); return; }
        demarrer(u);
      } catch (e) {
        var n = noterEchec().n;
        m.className = "message ko";
        m.textContent = "Matricule ou mot de passe incorrect." + (n >= 5 ? " Prochain essai possible dans " + attente() + " s." : "");
        b.disabled = false;
      }
    };
  }

  entete();
  // Module personnel sans classe (par exemple la préparation de la thèse) : pas de connexion.
  if (C.connexion === false) {
    demarrer({ id: "personnel", v: "", matricule: "", nom: "", prenom: "", aes: "", mac: "", ouvert: new Date().toISOString(), personnel: true });
    return;
  }
  if (!K || !K.disponible) {
    page('<div class="carte"><h1 style="margin-top:0">Navigateur incompatible</h1><p>Ce navigateur ne fournit pas la cryptographie nécessaire (WebCrypto). Utilisez Edge, Chrome ou Firefox récents.</p></div>');
    return;
  }
  // Serveur de l'entité (ns_serveur.js) : le compte est vérifié par le serveur, qui renvoie le profil et les clés du compte.
  // identifiants.js ne contient alors aucun compte (rien à attaquer hors ligne).
  if (window.NS_SERVEUR && window.NS_SERVEUR_CONNEXION && I && I.serveur) {
    window.NS_SERVEUR_CONNEXION({ formulaire: formulaire, demarrer: demarrer, langueCompte: langueCompte, langue: LANGUE, cleLangue: CLE_LANGUE });
    return;
  }
  if (!I || I.format !== "ndap-sukulu-identifiants" || I.cours !== C.code || !I.comptes) {
    page('<div class="carte"><h1 style="margin-top:0">Version non activée</h1><p>Cette copie de l\'application ne contient pas encore les identifiants de la classe ' +
      "(fichier <code>identifiants.js</code>). Votre enseignant le produit depuis son espace enseignant et le place à côté de cette page.</p></div>");
    return;
  }
  var s = null;
  try { s = JSON.parse(sessionStorage.getItem(CLE_SESSION)); } catch (e) {}
  // La session reste valable tant que le compte existe toujours avec le même vérificateur.
  if (s && I.comptes[s.id] && I.comptes[s.id].v === s.v) demarrer(s);
  else formulaire();
})();
