/* NDAP SUKULU autonome : gabarit de l'attestation de module, commun à l'espace enseignant (qui la
   délivre et la signe) et à la version apprenant (qui l'affiche une fois acceptée et l'imprime).
   Ce fichier ne signe rien et ne calcule rien : il met en page une attestation déjà délivrée.
   Il a besoin de qr.js (fonction globale qrcode). */
(function () {
  "use strict";
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function dateLongue(iso) {
    var d = new Date(iso + "T12:00:00"), j = d.getDate();
    return (j === 1 ? "1er" : j) + " " + d.toLocaleDateString("fr-FR", { month: "long" }) + " " + d.getFullYear();
  }
  // Dessin SVG d'un QR code ; couleur facultative.
  function qr(lien, couleur) {
    if (!window.qrcode) return "";
    var q = window.qrcode(0, "M");
    q.addData(lien, "Byte"); q.make();
    return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }).replace(/fill="black"/g, 'fill="' + (couleur || "#012F6B") + '"');
  }
  var STYLE = "@page{size:A4 landscape;margin:0}" +
    "body.mode-att{background:#D5DCE3}body.mode-att header.barre,body.mode-att footer.pied,body.mode-att main>.message{display:none !important}body.mode-att main{max-width:none;padding:0;margin:0}" +
    ".att-outils{display:flex;gap:10px;justify-content:center;align-items:center;padding:14px;font:14px system-ui,sans-serif;color:#1e1e1e}" +
    ".att{position:relative;width:297mm;height:209.5mm;margin:0 auto 20px;background:#fff;color:#1e1e1e;display:flex;flex-direction:column;overflow:hidden;" +
    "font-family:'Latin Modern Roman','CMU Serif',Cambria,Georgia,serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;page-break-after:always;break-after:page}" +
    ".att:last-of-type{page-break-after:auto;break-after:auto}" +
    ".att-haut{display:flex;align-items:center;gap:10mm;background:#051B31;color:#fff;padding:0 12mm;height:33mm;flex:none}.att-haut img{height:19mm;display:block}" +
    ".att-haut div{flex:1;text-align:center}.att-haut p{margin:0 0 1.2mm;font-size:12pt;font-weight:700}.att-haut h2{margin:0;color:#DDB764;font-size:18pt;font-weight:700}" +
    ".att-filet{height:2mm;background:#C28D10;flex:none}.att-centre{flex:1;text-align:center;padding:9mm 16mm 0}" +
    ".att-centre h1{margin:0;font-size:33pt;font-weight:700;color:#012F6B;letter-spacing:.5px}.att-sous{margin:1.5mm 0 6.5mm;font-size:14.5pt;font-weight:700;color:#C28D10}" +
    ".att-texte{margin:0;font-size:15pt}.att-nom{margin:3.5mm 0 4mm;font-size:27pt;font-weight:700;color:#012F6B}" +
    ".att-chiffres{display:flex;justify-content:center;gap:6mm;margin:6mm 0 5.5mm}.att-chiffres div{width:47mm;border:1px solid #D5DCE3;border-radius:3mm;padding:3mm 1mm;background:#F2F4F7}" +
    ".att-chiffres b{display:block;font-size:21pt;color:#012F6B}.att-chiffres span{font-size:10pt;color:#5B6770}.att-chap{margin:0 auto;max-width:255mm;font-size:11.5pt;line-height:1.3}" +
    ".att-bas{display:flex;align-items:center;gap:6mm;margin:0 12mm;padding:3.5mm 0 6mm;border-top:1px solid #D5DCE3;flex:none}.att-qr{flex:none;width:27mm;height:27mm}.att-qr svg{width:27mm;height:27mm;display:block}" +
    ".att-bas p{margin:0;font-size:9.6pt;line-height:1.3;color:#5B6770;text-align:justify}.att-bas p.att-ens{margin-top:1.4mm;color:#012F6B;text-align:left;font-size:9.1pt}.att-ens span{white-space:nowrap}" +
    ".att-sig{flex:none;width:54mm;text-align:center;color:#012F6B;font-size:9.1pt;line-height:1.25}.att-sig span{display:block;font-size:8.8pt;color:#5B6770}" +
    ".att-sig img{display:block;height:20mm;max-width:54mm;margin:.6mm auto 0;object-fit:contain}.att-sig b{display:block}" +
    ".att-sigs{display:flex;gap:3mm;flex:none}.att-sigs .att-sig{width:46mm}.att-sigs .att-sig img{height:15mm}.att-sigs .att-vide{height:15mm}.att-sigs .att-sig b{font-size:7.6pt;line-height:1.15}" +
    ".att-logos{display:flex;gap:2.5mm;justify-content:center;align-items:center;margin-top:1.6mm}.att-haut .att-logos img{height:9mm;background:#fff;padding:.8mm;border-radius:1.5mm}" +
    ".att-haut img.att-blanc{background:#fff;padding:1.2mm;border-radius:2mm;height:17mm}.att-haut img.att-large{height:10mm;padding:2mm}" +
    // En-tête blanc officiel (cours.yaml attestation.entete, RESUC 02/12/2026) : deux lignes, logos encadrés, filet, ligne du projet
    ".att-entete{flex:none;background:#fff;color:#000;text-align:center;padding:5mm 14mm 0;font-family:'Times New Roman',Times,serif}.att-entete .e1{margin:0;font-size:17pt;font-weight:700}.att-entete .e2{margin:0 0 2mm;font-size:13.5pt;font-weight:700}" +
    ".att-entete .elogos{display:flex;justify-content:center;margin:0 auto;width:205mm}.att-entete .elogos div{flex:1;height:21mm;display:flex;align-items:center;justify-content:center;border:1px dashed #C8C8C8;margin-left:-1px}" +
    ".att-entete .elogos img{max-height:18mm;max-width:44mm;display:block}.att-entete hr{border:0;border-top:1px solid #BFBFBF;margin:2.5mm -14mm 1.5mm}.att-entete .e3{margin:0;font-size:12pt}" +
    ".att.ent .att-centre{padding-top:3.5mm}.att.ent .att-centre h1{font-size:28pt}.att.ent .att-sous{margin:1mm 0 4mm}.att.ent .att-nom{margin:2.5mm 0 3mm;font-size:25pt}.att.ent .att-chiffres{margin:4mm 0 4mm}" +
    // Filigrane (cours.yaml attestation.filigrane, RESUC 03/12/2026) : logo pâle au centre, derrière le texte
    ".att-filigrane{position:absolute;left:50%;top:57%;transform:translate(-50%,-50%);height:125mm;max-width:200mm;opacity:.08;z-index:0;pointer-events:none}.att.fil>*:not(.att-filigrane){position:relative;z-index:1}.att.fil .att-centre,.att.fil .att-bas{background:transparent}.att.fil .att-chiffres div{background:rgba(242,244,247,.7)}" +
    "@media print{body.mode-att{background:#fff}.att-outils{display:none}.att{margin:0}}";
  // a : attestation délivrée ; x : { titre, sigle, pied, seuil, enseignant, mention, lien, logo, signature }
  // signature : image de la signature de l'enseignant (adresse data:), facultative. L'image porte le nom du signataire.
  function html(a, x) {
    var segs = String(x.pied || "").split(" · "), contexte = segs.slice(1).filter(function (s) { return !/^©/.test(s); }).join(" · ");
    // Document propre au cours (cours.yaml, clé « attestation ») : bandeau, logos, titre et qualité du signataire
    var doc = x.titre_document, qual = x.qualite || "L'enseignant", part = !!a.partie;   // a.partie : attestation de partie (cours académiques)
    var haut = x.bandeau
      ? (x.logo_gauche ? '<img class="att-blanc" src="' + esc(x.logo_gauche) + '" alt="">' : "") + "<div><p>" + esc(x.titre) + "</p><h2>" + esc(x.bandeau) + "</h2>" +
        // x.logos_bandeau : rangée de logos sous le bandeau (RESUC : MINAS, PFSAIE, RESUC, Banque mondiale)
        (x.logos_bandeau && x.logos_bandeau.length ? '<div class="att-logos">' + x.logos_bandeau.map(function (l) { return '<img src="' + esc(l) + '" alt="">'; }).join("") + "</div>" : "") + "</div>" +
        (x.logo_droite ? '<img class="att-blanc att-large" src="' + esc(x.logo_droite) + '" alt="">' : "")
      : '<img src="' + esc(x.logo || "maletyon_logo.jpeg") + '" alt="MaletYon"><div><p>Les cours ouverts en audit, sécurité et investigation numérique</p><h2>' +
        esc(x.titre) + '</h2></div><img src="img/logo-ndap-sukulu.png" alt="NDAP SUKULU">';
    var tuiles = part ? [[a.note + " %", "Note de la partie"], [a.niveau, "Niveau"], [a.fiches + (a.fiches > 1 ? " chapitres" : " chapitre"), a.prologue ? "Fiche close" : "Chapitres clos et examen"]] :
      [[a.note + " %", doc && !a.periode && !a.continue_ ? "Note du parcours" : "Note du module"], a.periode ? [a.periode, "Période"] : [a.fiches + " / " + a.fiches, "Fiches de chapitre remises"]];
    if (a.labs) tuiles.push([a.labs + " / " + a.labs, "Laboratoires réalisés"]);
    tuiles.push([x.seuil + " %", "Seuil de réussite"]);
    var E = x.entete;   // en-tête blanc officiel à la place du bandeau sombre
    var FIL = x.filigrane ? '<img class="att-filigrane" src="' + esc(x.filigrane) + '" alt="">' : "";
    return (E ? '<article class="att ent' + (FIL ? " fil" : "") + '">' + FIL + '<header class="att-entete">' + (E.haut || []).map(function (l, i) { return '<p class="e' + (i + 1) + '">' + esc(l) + "</p>"; }).join("") +
        '<div class="elogos">' + (E.logos || []).map(function (l) { return '<div><img src="' + esc(l) + '" alt=""></div>'; }).join("") + "</div><hr>" + (E.bas ? '<p class="e3">' + esc(E.bas) + "</p>" : "") + "</header>"
      : '<article class="att' + (FIL ? " fil" : "") + '">' + FIL + '<header class="att-haut">' + haut + '</header><div class="att-filet"></div>') +
      '<div class="att-centre"><h1>' + esc(doc || "ATTESTATION DE RÉUSSITE") + '</h1><p class="att-sous">' + (part ? (a.prologue ? "" : "Partie " + a.module + " · ") + esc(a.titre) : doc ? esc(x.sous_titre || a.titre) : "Module " + a.module + " · " + esc(a.titre)) +
      '</p><p class="att-texte">' + (doc || part ? esc(qual) + " atteste que" : "MaletYon atteste que") + '</p><p class="att-nom">' +
      esc((a.nom + " " + (a.prenom || "")).trim()) + '</p><p class="att-texte">' + (part ?
        "a validé, le <b>" + esc(dateLongue(a.date)) + "</b>, " + (a.prologue ? "le prologue" : "la partie " + a.module) + " du cours <b>" + esc(x.titre) + " (" + esc(x.sigle) + ")</b> avec le niveau <b>" + esc(a.niveau) + "</b>.</p>" :
        a.periode || a.continue_ ?
        "a atteint, le <b>" + esc(dateLongue(a.date)) + "</b>, la note minimale du module " + a.module + " de la formation <b>" + esc(x.titre) + " (" + esc(x.sigle) + ")</b>.</p>" :
        "a validé, le <b>" + esc(dateLongue(a.date)) + "</b>, " + (doc ? "son parcours <b>" + esc(a.titre) + "</b>" : "le module " + a.module) + " du cours <b>" + esc(x.titre) + " (" + esc(x.sigle) + ")</b>.</p>") +
      '<div class="att-chiffres">' + tuiles.map(function (t) { return "<div><b" + (String(t[0]).length > 8 ? ' style="font-size:15pt;white-space:nowrap;line-height:1.55"' : "") + ">" + t[0] + "</b><span>" + t[1] + "</span></div>"; }).join("") + "</div>" +
      '<p class="att-chap"><b>Chapitres évalués :</b> ' + esc((a.chapitres || []).join(" · ")) + "</p></div>" +
      '<footer class="att-bas"><div class="att-qr" data-lien="' + esc(x.lien) + '">' + qr(x.lien) + "</div><div><p>Attestation produite par " + (x.produit_par || (x.texte_bas ? "la salle de classe" : "l'espace enseignant")) + " NDAP SUKULU sous le N° <b>" + esc(a.numero) +
      "</b>. " + (x.texte_bas ? esc(x.texte_bas) : "Elle atteste un résultat de contrôle continu obtenu à distance, sans surveillance des épreuves. Elle n'est ni un diplôme ni un relevé de notes officiel et n'engage pas l'établissement où le cours est dispensé. " +
      "Son authenticité se vérifie en scannant le code ci-contre.") + (x.mention ? " " + esc(x.mention) : "") + "</p>" +
      '<p class="att-ens">' + (x.enseignant && !x.signature ? "<b>Enseignant :</b> " + esc(x.enseignant) + " · " : "") + esc(x.ligne_bas || contexte) + " · <span>" + esc(a.annee) + "</span></p></div>" +
      // x.signataires : [{ qualite, nom, image }] (formation continue) ; un emplacement vide attend une signature à venir
      (x.signataires ? '<div class="att-sigs">' + x.signataires.map(function (g) {
        return '<div class="att-sig"><span>' + esc(g.qualite) + "</span>" + (g.image ? '<img src="' + esc(g.image) + '" alt="">' : '<div class="att-vide"></div>') + "<b>" + esc(g.nom || "") + "</b></div>"; }).join("") + "</div>" :
      x.signature ? '<div class="att-sig"><span>' + esc(qual) + '</span><img src="' + esc(x.signature) + '" alt="Signature de ' + esc(x.enseignant || "l'enseignant") + '"' + (x.nom_sig ? ' style="height:15mm"' : "") + '>' + (x.nom_sig ? "<b>" + esc(x.nom_sig) + "</b>" : "") + "</div>" : "") +
      "</footer></article>";
  }
  // Passe la page en mode impression (A4 paysage) ; quitter() remet l'affichage normal.
  function entrer() {
    if (!document.getElementById("style-att")) { var st = document.createElement("style"); st.id = "style-att"; st.textContent = STYLE; document.head.appendChild(st); }
    document.body.classList.add("mode-att");
  }
  function quitter() {
    document.body.classList.remove("mode-att");
    var st = document.getElementById("style-att"); if (st) st.remove();
  }
  // Vocabulaire propre au cours (cours.yaml « vocabulaire », formations continues, 04/12/2026) : « lab » devient par
  // exemple « cas pratique » dans toute l'interface, le mode d'emploi et les attestations. Les identifiants en capitales
  // (RESUC-LAB-01) et le mot « laboratoire » du contenu ne sont pas touchés, sauf l'intitulé « Laboratoires réalisés ».
  function vocabulaire(V) {
    if (!V || !V.lab || window.NS_VOCAB_ACTIF) return;
    window.NS_VOCAB_ACTIF = true;
    var sg = V.lab, pl = V.labs || V.lab.replace(/^(\S+)/, "$1s").replace(/ (\S+)$/, " $1s");
    var maj = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
    var R = [[/\b([A-Z]+)-LAB-(\d+)/g, "$1-CP-$2"], [/\bLAB(\d{2})\b/g, "CP$1"], [/Laboratoires réalisés/g, maj(pl) + " réalisés"], [/\bLabs\b/g, maj(pl)], [/\blabs\b/g, pl], [/\bLab\b/g, maj(sg)], [/\blab\b/g, sg]];
    var conv = function (t) { if (!t || !/[Ll]ab|LAB/.test(t)) return t; t = t.replace(/Trace Labs/g, "Trace\u0001"); R.forEach(function (r) { t = t.replace(r[0], r[1]); }); return t.replace(/Trace\u0001/g, "Trace Labs"); };
    window.NS_VOCAB = conv;
    var SAUT = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, CODE: 1, PRE: 1 };
    function traiter(n) {
      if (n.nodeType === 3) { var v = conv(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; return; }
      if (n.nodeType !== 1 || SAUT[n.nodeName]) return;
      ["title", "placeholder", "aria-label", "alt"].forEach(function (a) { var x = n.getAttribute && n.getAttribute(a); if (x) { var y = conv(x); if (y !== x) n.setAttribute(a, y); } });
      for (var c = n.firstChild; c; c = c.nextSibling) traiter(c);
    }
    traiter(document.body); document.title = conv(document.title);
    new MutationObserver(function (ms) { ms.forEach(function (m) {
      if (m.type === "characterData") traiter(m.target); else for (var i = 0; i < m.addedNodes.length; i++) traiter(m.addedNodes[i]);
    }); }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  window.NS_ATTESTATION = { STYLE: STYLE, html: html, qr: qr, dateLongue: dateLongue, entrer: entrer, quitter: quitter, vocabulaire: vocabulaire };
})();
