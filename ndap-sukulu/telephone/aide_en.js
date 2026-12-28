/* NDAP SUKULU autonome : mode d'emploi intégré à l'application.
   Ce fichier porte le moteur d'affichage (sommaire, recherche) et le mode d'emploi de l'apprenant.
   Le mode d'emploi de l'enseignant vit dans l'espace enseignant, jamais dans la version apprenant.
   Source : NDAP_SUKULU_Guide_apprenant.docx, partie « version en ligne ». */
(function () {
  "use strict";
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function ol(a) { return "<ol>" + a.map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ol>"; }
  function ul(a) { return "<ul>" + a.map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ul>"; }
  function tab(entetes, lignes) {
    return '<div style="overflow-x:auto"><table class="tab"><thead><tr>' + entetes.map(function (e) { return "<th>" + e + "</th>"; }).join("") + "</tr></thead><tbody>" +
      lignes.map(function (l) { return "<tr>" + l.map(function (c) { return "<td>" + c + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
  }
  function note(titre, texte) { return '<div class="encadre"><strong>' + titre + "</strong><br>" + texte + "</div>"; }

  // ------------------------------------------------------------ mode d'emploi de l'apprenant
  // modes : "evaluation" (copies remises à l'enseignant) ou "revision" (correction immédiate)
  var BADGES = {
    id: "badges", titre: "Earning and accepting a badge",
    html: "<p>A badge rewards a successful chapter. There are four levels.</p>" +
      tab(["Level", "Chapter score", "Colour"], [["Achieved", "60 to 69 %", "vermeil"], ["Validated", "70 to 84 %", "bronze"], ["Mastery", "85 to 94 %", "silver"], ["Excellence", "95 to 100 %", "gold"]]) +
      ul(["The score of a chapter is the average of its assessments: the chapter question sheet and, if any, its labs.",
          "For each assessment, your <strong>best attempt</strong> is counted.",
          "All the assessments of the chapter must be done. Below 60 %, no badge."]) +
      "<p><strong>Accepting a badge</strong></p>" +
      ol(["Open the <strong>My badges</strong> menu. A badge obtained is marked \"obtained, to accept\".",
          "Click on <strong>Accept this badge</strong>, check your name, then confirm.",
          "The badge turns to colour. It also appears in the badge bar of the home page."]) +
      ul(["A grey slot marks a chapter whose badge is still to be obtained. The reason is written below it.",
          "If you improve your score, a button offers to accept the higher level. An accepted badge never goes down."]) +
      note("Signed badge", "When your teacher publishes the results, the teacher signs your badges. A QR code then appears under the accepted badge: it proves its authenticity to whoever scans it. In review mode, without a teacher, the badge stays local and has no QR code.")
  };
  var ORGANISER = {
    id: "dossiers", titre: "Organising your files",
    html: "<p>Create, once and for all, a folder named after the course at the root of your disk, with two subfolders.</p>" +
      tab(["Folder", "What you store there"], [
        ["<code>C:\\{SIGLE}\\Exports</code>", "Everything you export: {EXPORTS}"],
        ["<code>C:\\{SIGLE}\\Imports</code>", "Everything your teacher sends you by e-mail: {RECUS}"]]) +
      ol(["Open File Explorer, then the <code>C:</code> drive.", "Create the folder <code>{SIGLE}</code>, then inside it the folders <code>Exports</code> and <code>Imports</code>.",
          "After each export, the file arrives in Downloads: move it at once into <code>Exports</code>.",
          "Save in <code>Imports</code> each attachment received from your teacher, then import it from this folder."]) +
      ul(["You will then find the right file at once, and keep a record of what you have submitted.", "Do not rename the files and do not open them to change them: a changed file is rejected.",
          "On a phone, create a folder with the same name in Documents."]) +
      note("To stop moving files", "In your browser settings, Downloads section, turn on \"Always ask where to save files\". You will then choose the Exports folder at each export.")
  };
  // Changement de mot de passe (Paramètres) et sa limite, expliquée avant que l'utilisateur ne s'y engage.
  var MOTDEPASSE = window.NS_SERVEUR ? {
    id: "motdepasse", titre: "Changing your password",
    html: "<p>In <strong>Settings</strong>, under <strong>Change my password</strong>, enter your current password, then the new one twice: at least 10 characters, with one letter and one digit.</p>" +
      ul(["The new password is stored on your organisation's server: it works on every device and in every browser.",
          "Your sessions, your results, your badges and your certificates remain readable after the change.",
          "If you forget it, ask your trainer or the platform manager for a new password."])
  } : {
    id: "motdepasse", titre: "Changing your password",
    html: "<p>In <strong>Settings</strong>, section <strong>Change my password</strong>, enter your current password, then the new one twice, with at least 8 characters.</p>" +
      note("Know this before changing", "The new password works only on the device and in the browser where you changed it. On another device or in another browser, the password given by your trainer still opens your account. If you clear this browser, the new password is lost and the trainer's password becomes the only valid one again.") +
      ul(["Your sessions, your results, your badges and your certificates remain readable after the change.",
          "To use a new password on another device, make the change again on that device.",
          "If your trainer resets your account, the changed password stops working. Use the one the trainer gives you."])
  };
  // Choix de la langue (04/12/2026) : rubrique affichée seulement quand le cours existe en plusieurs langues.
  var LANGUE = {
    id: "langue", titre: "Choosing the language",
    html: "<p>On the sign-in screen, then in <strong>Settings</strong>, under <strong>Language</strong>, choose Français or English. The application reloads in the chosen language without signing you out.</p>" +
      ul(["The choice is kept on this device and in this browser.",
          "If your account is set to English, the application opens in English when you first sign in. You can switch back to French at any time.",
          "What is not yet translated stays in French. The French text is authoritative.",
          "Your sessions, results, badges and certificates are the same in both languages."])
  };
  var CHANGER = {
    id: "navigateur", titre: "Changing browser or device",
    html: "<p>Your sessions, your results, your badges and your accepted certificates live in a single browser. To continue elsewhere, take your session context with you.</p>" +
      ol(["In the old browser, open <strong>Settings</strong>, then click on <strong>Export my session context</strong>.", "Store the file <code>NDAP_SUKULU_&lt;CODE&gt;_&lt;matricule&gt;_contexte_&lt;date&gt;.json</code> in your <code>Exports</code> folder.",
          "In the new browser, open the application and sign in with the same registration number and the same password.", "Open <strong>Settings</strong>, click on <strong>Import a context</strong>, then choose the file."]) +
      ul(["The file is encrypted with your personal key. It opens only with your account.", "The import adds to what already exists. It deletes nothing and gives back no attempt.",
          "This file is not a submission. To be marked, always export your summary file in <strong>My submissions</strong>.", "Export your context after each work session: it is also your backup."])
  };
  var PRATIQUES = {
    id: "pratiques", titre: "Good practices",
    html: ul(["Preferably work on the same device and the same browser: your sessions are saved there. If you must change, take your session context or your progress with you.",
              "Store each export in your Exports folder and each file received in your Imports folder.",
              "Do not clear the browsing data of this browser before exporting your work.",
              "Do not use private browsing: everything is erased when it closes.",
              "Keep your device clock at the exact time: the timer relies on it."])
  };
  var EVALUATION = [
    { id: "ouvrir", titre: "Opening the application",
      html: "<p><strong>On a computer connected to the Internet</strong></p>" +
        ol(["Open Edge, Chrome or Firefox.", "Type the address of your course, given by your teacher, then press Enter.", "Add the page to your favourites (Ctrl+D)."]) +
        "<p><strong>On a computer without Internet</strong></p>" +
        ol(["When you have Internet, open the GitHub page of your course, then the <code>ndap-sukulu</code> folder.",
            "Download the file <code>NDAP_SUKULU_&lt;SIGLE&gt;_ordinateur.zip</code>.",
            "Right-click on the file, then Extract all, into a fixed folder, for example Documents.",
            "Double-click on <code>NDAP_SUKULU_&lt;SIGLE&gt;.html</code>. The application opens without Internet.",
            "Double-click once on <code>Creer_raccourci_Bureau.cmd</code> to place an icon on your Desktop."]) +
        note("Important", "Do not move the extracted folder any more and always open the application with the same browser: your sessions are saved in this browser, for this folder.") +
        "<p><strong>On a phone</strong></p>" +
        ol(["Open the address of your course followed by <code>telephone/</code>.", "In the browser menu, choose Add to home screen.", "Then open NDAP SUKULU from the icon. Question sheets work even without a network."]) +
        "<p>Labs are offered only on a computer.</p>" +
        "<p><strong>If the address is blocked by the school network</strong></p><p>Use the backup address <code>https://raw.githack.com/MaletYon/&lt;repository&gt;/main/ndap-sukulu/</code>, or work with the offline archive.</p>" },
    { id: "connexion", titre: "Signing in",
      html: ol(["Enter your <strong>Registration number</strong> exactly as it appears on the slip given by " + (((window.NS_DATA || {}).cours || {}).vocabulaire ? "your trainer." : "your teacher."),
                "Enter your <strong>Password</strong>, respecting upper and lower case exactly.",
                "Click on <strong>Sign in</strong>."]) +
        ul(["The check is done on your device: signing in works even without a network.",
            "After five errors, signing in is suspended for a few seconds, then for longer and longer.",
            "Closing the tab signs you out. Your sessions remain saved."]) +
        note("Your password is personal", "It is also the key to your answer sheets and your results. Do not share it with anyone. If you have lost it, ask your teacher for a new one.") },
    { id: "ecran", titre: "Discovering the screen",
      html: tab(["Menu", "What you find there"], [
        ["My assessments", "The list of question sheets (one per chapter) and labs, with their duration, your attempts and their status"],
        ["My submissions", "Your finished sessions and the button to export your summary file"],
        ["My transcript", "All your marks, attempt by attempt, and the mark counted, as soon as the teacher's marking has arrived"],
        ["My badges", "The chapter badges obtained, to accept or still to obtain"],
        ["My certificates", "The module certificates obtained, to accept, display and print"],
        ["User guide", "This page"],
        ["Settings", "Your account, the light or dark display, signing out"],
        ["Sign out", "Closes your session on this device"]]) },
    { id: "fiche", titre: "Taking a question sheet",
      html: ol(["In <strong>My assessments</strong>, find the chapter question sheet and click on <strong>Start</strong>.",
                "A window shows the attempt number and the duration. Click on OK to start. The timer starts at that moment.",
                "Answer: tick an option for a multiple-choice question, choose True or False, or type the missing word.",
                "Watch the time left shown at the top of the page.",
                "Click on <strong>Save and finish</strong>. Your answer sheet is then submitted and locked."]) +
        tab(["Situation", "What happens"], [
          ["You click on Save and finish", "The answer sheet is submitted and locked: you can read it again, but no longer change it"],
          ["You click on Leave without saving", "Nothing is submitted. You can Resume while the time is running"],
          ["The time runs out while you are working", "The answer sheet is submitted automatically"],
          ["The time limit expires after you had left", "The attempt is closed without being submitted, and it counts"]]) +
        note("The timer never stops", "Once the attempt has started, the time runs even if you close the application. Only start a question sheet when you have time to finish it.") +
        ul(["Only one session can be in progress at a time.", "The number of attempts is limited. When it is reached, the question sheet shows \"attempts used up\".",
            "Questions are drawn at random for each attempt: two students do not get the same question sheet."]) },
    { id: "lab", titre: "Doing a lab (on a computer)",
      html: ol(["In <strong>My assessments</strong>, Labs section, click on <strong>Start</strong> next to the chosen lab, then confirm.",
                "Read the instructions. The <strong>Documents</strong> section lists the files to analyse: click on each one to download or open it.",
                "Analyse the documents with the tools requested. The Method reminders section guides you without giving the answers.",
                "In <strong>Your findings</strong>, answer each checkpoint.",
                "Click on <strong>Save and finish</strong> to submit the lab."]) },
    { id: "remise", titre: "Submitting your work to the teacher",
      html: "<p>Your answer sheets are saved on your device. For the teacher to mark them, you must give the teacher your summary file.</p>" +
        ol(["Click on the <strong>My submissions</strong> menu.",
            "Click on <strong>Export my summary file</strong>. A file <code>NDAP_SUKULU_&lt;CODE&gt;_&lt;matricule&gt;_&lt;date&gt;.json</code> is downloaded.",
            "Give this file to your teacher in the way you were told: e-mail, USB key or the school platform."]) +
        ul(["The file contains all your finished sessions. The last export is always complete.",
            "It is encrypted for your teacher only. Do not change it: a changed file is rejected.",
            "Export your file after each assessment and keep a copy."]) },
    { id: "resultats", titre: "Viewing your transcript",
      html: "<p>As long as the teacher has not marked, you see no mark. As soon as the marking arrives, <strong>My transcript</strong> shows everything.</p>" +
        ul(["In the online version, the marking arrives by itself at your next sign-in.",
            "Offline, your teacher sends you the file <code>resultats.js</code>: in My transcript, click on <strong>Choose the file</strong>."]) +
        tab(["What you read there", "What it means"], [
          ["Question sheets mark", "The average of all the question sheets of the course, counted for 60 %"],
          ["Labs mark", "The average of all the labs of the course, counted for 40 %"],
          ["Continuous assessment mark", "The sum of both, out of 20"],
          ["The table", "Each assessment, all your attempts and the mark counted"]]) +
        ul(["An assessment not submitted counts as 0. The transcript is shown even if all your marks are zero.",
            "In a course without labs, the continuous assessment mark is based on the question sheets.",
            "You see only your own marks. A file that has been changed or does not come from your teacher is rejected.",
            "At the same time, your badges and your certificates become ready to accept."]) },
    BADGES,
    { id: "attestations", titre: "Accepting and printing a module certificate",
      html: "<p>A module is a part of the book. The certificate is obtained when all the assessments of the module are submitted, question sheets and labs, with an average of at least 70 %, counting your best attempt.</p>" +
        note("Learning path course", "In some continuing education courses, each account follows the learning path of its workshop. The whole course remains open, but only the chapters of the learning path count for the badges. The document is then called a completed learning path certificate. It requires each chapter of the learning path to be validated at 60 % and the average to reach 70 %.") +
        ol(["Open the <strong>My certificates</strong> menu. A certificate obtained is marked \"obtained, to accept\".",
            "Click on <strong>Accept this certificate</strong>, check your name, then confirm.",
            "Click on <strong>Display and print</strong>, then on <strong>Print or save as PDF</strong>. Choose A4 landscape, margins \"none\", background graphics on."]) +
        ul(["The certificate carries a number and a QR code signed by your teacher. <strong>Check online</strong> opens the verification page.",
            "Under each module not achieved, the reason is written: missing assessments or average below the threshold.",
            "The certificate is neither a diploma nor an official transcript of the institution."]) },
    ORGANISER,
    CHANGER,
    MOTDEPASSE,
    LANGUE,
    { id: "affichage", titre: "Adjusting the display",
      html: "<p>In <strong>Settings</strong>, Display section, choose Light, Dark or Automatic.</p>" },
    PRATIQUES,
    { id: "demo", titre: "Demonstration account and registration",
      html: "<p>The demonstration account is for discovering the application. It submits no file and receives neither results nor badges.</p>" +
        ol(["Click on <strong>Request my registration</strong>, in My submissions or Settings. Your e-mail opens with a message already written.",
            "Complete the lines Surname, First name, Institution, Programme and level, Registration number and Academic year.",
            "Send the e-mail. You will receive your personal credentials when your registration is accepted."]) },
    { id: "pannes", titre: "Common problems",
      html: tab(["What you see", "What to do"], [
        ["\"Incorrect registration number or password\"", "Check the upper case letters of the password and the Caps Lock key. If the problem persists, tell your teacher."],
        ["\"Too many failed attempts\"", "Wait for the time shown before trying again."],
        ["\"Version not activated\"", "The class is not online yet. Tell your teacher."],
        ["\"Incompatible browser\"", "Use a recent version of Edge, Chrome or Firefox."],
        ["The page shows an old version", "Press Ctrl+F5 to fully reload the page."],
        ["My new password is refused", "You are on another device or in another browser, or you have cleared the browser. Use the password given by your trainer."],
        ["My sessions or my badges have disappeared", "You have changed browser, device or folder, or cleared the browser. Import your last session context in Settings. Without this file, go back to the original device, or import your results again and then accept your badges again."],
        ["\"This context belongs to another account\"", "The file was exported with another registration number. Sign in with the account that exported it."],
        ["\"attempts used up\"", "The number of attempts for this assessment has been reached. Only the teacher can increase it."],
        ["\"Results file rejected\"", "The file does not come from your teacher or does not concern you. Ask the teacher for the right file."],
        ["No badge although I submitted everything", "Badges wait for the results published by the teacher. Also check that each assessment of the chapter has been submitted."]]) }
  ];
  var REVISION = [
    { id: "ouvrir", titre: "Opening the application", html: EVALUATION[0].html },
    { id: "connexion", titre: "Signing in", html: EVALUATION[1].html },
    { id: "ecran", titre: "Discovering the screen",
      html: tab(["Menu", "What you find there"], [
        ["Dashboard", "Your mastery of the question bank, your work suggestions, your chapters and your badge bar"],
        ["Review", "The summary of each chapter: objectives, definitions, key points"],
        ["Question sheets", "One question sheet per chapter, marked at once"],
        ["Mock exam", "A draw across several chapters, with a time limit"],
        ["Labs", "Practical work on documents (computer only)"],
        ["Progress", "The history of your scores"],
        ["My badges", "The chapter badges obtained, to accept or still to obtain"],
        ["User guide", "This page"],
        ["Settings", "Display, export and import of your progress"]]) },
    { id: "reviser", titre: "Reviewing a chapter",
      html: ol(["Open <strong>Review</strong>, then the chapter you want.", "Read the objectives, the definitions and the key points.", "Click on <strong>Take the question sheet</strong> when you are ready."]) +
        "<p>The dashboard shows you the sections where you fail most. The <strong>Practise</strong> button starts a targeted series on a section.</p>" },
    { id: "fiche", titre: "Taking a question sheet",
      html: ol(["In <strong>Question sheets</strong>, choose the chapter.", "Answer the questions before the time runs out.", "Click on <strong>Validate</strong>. The marking appears at once, with the expected answer and an explanation."]) +
        ul(["You can take a question sheet again as many times as you like: the draw changes each time.", "Your best score counts for the chapter badge."]) },
    { id: "examen", titre: "Taking a mock exam",
      html: "<p>In <strong>Mock exam</strong>, choose the chapters then start the draw. The result is detailed by chapter. The mock exam does not count for badges.</p>" },
    { id: "lab", titre: "Doing a lab (on a computer)",
      html: ol(["In <strong>Labs</strong>, click on <strong>Start</strong>.", "Analyse the documents provided in the application folder with your tools.", "Enter your findings then submit. You can submit as many times as you want: the best score is kept."]) },
    BADGES,
    { id: "progression", titre: "Following and saving your progress",
      html: "<p><strong>Progress</strong> shows the history of your scores.</p><p>In <strong>Settings</strong>, you can export your progress to a file, then import it on another device. Your accepted badges travel with it.</p>" },
    ORGANISER,
    PRATIQUES,
    { id: "pannes", titre: "Common problems",
      html: tab(["What you see", "What to do"], [
        ["\"Incorrect registration number or password\"", "Check the upper case letters of the password. If the problem persists, tell your teacher."],
        ["\"Incompatible browser\"", "Use a recent version of Edge, Chrome or Firefox."],
        ["The page shows an old version", "Press Ctrl+F5 to fully reload the page."],
        ["My progress has disappeared", "You have changed browser or device, or cleared the browser. Import your last backup in Settings."],
        ["No badge for a chapter", "Take the chapter question sheet and its labs, then reach a 60 % average."]]) }
  ];

  // ------------------------------------------------------------ affichage
  // onglets : [{ cle, titre, sections }] ; un seul onglet n'affiche pas de sélecteur
  function page(titre, intro, onglets, actif) {
    var o = onglets.filter(function (x) { return x.cle === actif; })[0] || onglets[0];
    var h = "<h1>" + esc(titre) + '</h1><p class="doux">' + esc(intro) + "</p>";
    if (onglets.length > 1) h += '<div class="actions" style="margin-top:0">' + onglets.map(function (x) {
      return '<button class="btn petit' + (x.cle === o.cle ? "" : " second") + '" data-aide-onglet="' + esc(x.cle) + '">' + esc(x.titre) + "</button>"; }).join("") + "</div>";
    h += '<div class="carte"><label class="champ" style="margin:0">Search the user guide<input type="search" id="aide-chercher" placeholder="for example: badge, results, password"></label>' +
      '<p class="petit doux" id="aide-compte" style="margin:6px 0 0"></p></div>';
    h += '<div class="carte" id="aide-sommaire"><strong>Contents</strong><ol style="margin-bottom:0">' + o.sections.map(function (s) {
      return '<li><a href="#" data-aide-aller="' + esc(s.id) + '">' + esc(s.titre) + "</a></li>"; }).join("") + "</ol></div>";
    h += o.sections.map(function (s, i) {
      return '<details class="carte aide-section" id="aide-' + esc(s.id) + '"' + (i === 0 ? " open" : "") + "><summary><strong>" + (i + 1) + ". " + esc(s.titre) + "</strong></summary>" + s.html + "</details>";
    }).join("");
    return h;
  }
  // surOnglet(cle) : appelé quand l'utilisateur change d'onglet
  function brancher(surOnglet) {
    var champ = document.getElementById("aide-chercher"), compte = document.getElementById("aide-compte");
    var sections = Array.prototype.slice.call(document.querySelectorAll(".aide-section"));
    function norm(s) { return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); }
    if (champ) champ.oninput = function () {
      var q = norm(champ.value.trim()), n = 0;
      sections.forEach(function (d) {
        var vu = !q || norm(d.textContent).indexOf(q) >= 0;
        d.style.display = vu ? "" : "none";
        if (q && vu) { d.open = true; n++; }
      });
      document.getElementById("aide-sommaire").style.display = q ? "none" : "";
      compte.textContent = q ? (n ? n + " rubrique" + (n > 1 ? "s" : "") + " found" + (n > 1 ? "s" : "") : "No section contains this word.") : "";
    };
    Array.prototype.forEach.call(document.querySelectorAll("[data-aide-aller]"), function (a) {
      a.onclick = function (ev) {
        ev.preventDefault();
        var d = document.getElementById("aide-" + a.getAttribute("data-aide-aller"));
        if (d) { d.open = true; d.scrollIntoView({ behavior: "smooth", block: "start" }); }
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-aide-onglet]"), function (b) {
      b.onclick = function () { if (surOnglet) surOnglet(b.getAttribute("data-aide-onglet")); };
    });
  }
  // Formation continue (cours.yaml « formation_continue ») : tentatives illimitées, correction immédiate, aucune remise,
  // tableau de bord, relevé annuel, badges et attestations calculés sur l'appareil.
  function formationContinue(fc) {
    var tri = fc.periode === "trimestre", seuil = fc.seuil || 70;
    var unite = fc.reviser === "livre" ? "chapter" : "module";
    var retenue = tri ? "the best attempt of the term" : "your best attempt";
    return [
      { id: "ouvrir", titre: "Opening the application", html: EVALUATION[0].html.replace(/remise par votre enseignant/g, "qui vous a été communiquée") },
      { id: "connexion", titre: "Signing in",
        html: ol(["Enter your <strong>identifier</strong>, as it was given to you with your password.",
                  "Enter your <strong>password</strong>, respecting upper and lower case exactly.",
                  "Click on <strong>Sign in</strong>."]) +
          ul([window.NS_SERVEUR ? "The check is done by your organisation's server: the room network must be available." : "The check is done on your device: signing in works even without a network.",
              "After five errors, signing in is suspended for a few seconds, then for longer and longer.",
              window.NS_SERVEUR ? "Your progress is kept on the server: you find it exactly as you left it on any computer or browser, attempts included." : "Closing the tab signs you out. Your attempts remain saved."]) +
          note("Your password is personal", "It also opens the course content and protects your results. Do not share it with anyone. If you have lost it, ask for a new one from the person who gave you your credentials.") },
      { id: "ecran", titre: "Discovering the screen",
        html: tab(["Menu", "What you find there"], [
          ["My assessments", "One question sheet per " + unite + ", with the <strong>Review</strong> and <strong>Start</strong> buttons" + (fc.ressources ? ", then the labs" : ", then the labs and the documents to download")],
          ["My progress", "Your dashboard: modules achieved, score curve, table by module and history of all your attempts"],
          ].concat(fc.releve === false ? [] : [["My transcript", "The annual transcript, term by term, to download as PDF"]])
          .concat(fc.labs_formateur ? [["My labs to submit", "Export of your labs for the trainer and import of the trainer's marking"]] : []).concat([
          ["My badges", "The module badges obtained, to accept"],
          ["My certificates", "The module certificates" + (tri ? " of the term" : "") + ", to accept, display and print"]]).concat(fc.ressources ? [["Course resources", (fc.livre || "the participant guide").replace(/^l/, "L") + " and the course presentations as PDF, to read online or download"]] : []).concat([
          ["User guide", "This page"],
          ["Settings", "Your account, the light or dark display"],
          ["Sign out", "Closes your session on this device"]])) +
          (fc.labs_formateur ? "<p>Your question sheets are marked as soon as they end. Only labs are submitted to the trainer.</p>" : "<p>Nothing has to be submitted: your results appear at the end of each question sheet.</p>") },
      { id: "reviser", titre: "Reviewing a " + unite,
        html: fc.reviser === "livre" ?
          "<p>Next to each question sheet, the <strong>Review</strong> button opens " + (fc.livre || "the participant guide") + " in a new tab, directly at the first page of the chapter. Read the chapter again before starting the question sheet: the questions are taken from it.</p>" :
          "<p>Next to each question sheet, the <strong>Review</strong> button opens the slides of the module session, as PDF, in a new tab. Go through them before starting the question sheet: they cover the essentials of the participant guide.</p>" },
      { id: "ressources", titre: "Viewing the course resources",
        html: "<p>The <strong>Course resources</strong> menu brings together " + (fc.livre || "the participant guide") + ", the course documents and all the course presentations, as PDF.</p>" +
          tab(["Button", "What it does"], [
            ["Read online", "Opens the resource in a new browser tab"],
            ["Download", "Saves the resource on your device, to read it offline"]]) +
          note("Restricted resources", "The files are protected. They open only once you are signed in with your account. Do not share them outside the course.") },
      { id: "fiche", titre: "Taking a question sheet",
        html: ol(["In <strong>My assessments</strong>, find the module question sheet and click on <strong>Start</strong>.",
                  "A window shows the attempt number and the duration. Click on OK: the timer starts.",
                  "Answer: tick an option for a multiple-choice question, choose True or False, or type the missing word.",
                  "Click on <strong>Save and finish</strong>.",
                  "Your score appears at once, followed by the marking question by question: correct or to review, expected answer and explanation."]) +
          tab(["Situation", "What happens"], [
            ["You click on Save and finish", "The question sheet is marked and corrected at once. It goes into your history"],
            ["You click on Leave without saving", "You can resume while the time is running"],
            ["The time runs out while you are working", "The question sheet is finished and marked automatically"],
            ["The time limit expires after you had left", "The attempt is closed without a mark and appears as abandoned"]]) +
          ul([(+fc.tentatives > 0 ? "Each question sheet can be taken <strong>" + fc.tentatives + " times at most</strong>." : "Attempts are <strong>unlimited</strong>: start again as often as you wish."),
              "For each question sheet, " + retenue + " is counted.",
              "Questions are drawn at random at each attempt.",
              "Only one session can be in progress at a time."].concat(window.NS_SERVEUR ? [
              "The server draws your questions, keeps the timer, counts your attempts and marks your answer sheet: changing computer or browser does not give you an extra attempt.",
              "Submission only opens once half of the planned time has passed. Before that, a window invites you to reread your paper and shows how long you still have to wait.",
              "Graded question sheets and exams are taken in full screen. Copying, pasting, selecting, right-clicking and printing are disabled there.",
              "Each time you leave the page is counted (another tab, another window, leaving full screen, Leave without saving). A warning the 1st and 2nd time; the 3rd time, the paper is submitted automatically and reported to the trainer. Review mode stays free.",
              "If the network fails when you hand in, your answers stay on the computer: click Save and finish again as soon as it is back, before the time runs out."] : [])) +
          note("Minimum mark reached", "As soon as the mark of a module reaches " + seuil + " %" + (tri ? " for the term" : "") + ", a window tells you. You may stop there for this module" + (tri ? " and this term" : "") + ", or keep practising.") },
      { id: "lab", titre: "Doing a lab (on a computer)",
        html: "<p>Each lab puts the module's standard report into practice, on the documents of a fictitious organisation.</p>" +
          ol(["In <strong>My assessments</strong>, Labs section, click on <strong>Start</strong>.",
              "Download the documents, work on a copy and fill in the report template.",
              "Enter your indicators in <strong>Your findings</strong>, then click on <strong>Save and finish</strong>."]) +
          (fc.labs_formateur ? note("Trainer's mark", "The lab is marked by your trainer, on the trainer's computer. Submit it from \"My labs to submit\". Its mark, out of 20, does not yet count towards achieving a module or for the certificates.") :
            note("For now", "Labs are not yet marked online. They go into your history without a mark and count neither for the modules nor for the certificates.")) },
      { id: "remettre-lab", titre: "Submitting a lab and receiving its mark",
        html: ol(["Open <strong>My labs to submit</strong>. Your finished labs appear there, with the \"Exported\" column.",
                  "Click on <strong>Export my labs</strong>. A <code>.json</code> file is downloaded. It is encrypted for your trainer.",
                  "Send this file to your trainer, by e-mail or on a USB key.",
                  "The trainer marks your labs on their computer and sends you back a marking file <code>.json</code>.",
                  "Go back to <strong>My labs to submit</strong> and click on <strong>Choose the marking file</strong>.",
                  "Your lab marks appear on the same page and in <strong>My progress</strong>, \"Lab\" column."]) +
          ul(["Export as many times as needed: the file always contains all your finished labs.",
              "Only your part of the marking can be read with your account.",
              "A marking file that has been changed or is not signed by the trainer is rejected."]) },
      { id: "progression", titre: "Following your progress",
        html: "<p>The <strong>My progress</strong> menu is your dashboard. It updates after each question sheet.</p>" +
          tab(["Section", "What it shows"], [
            ["Key figures", "Modules achieved" + (tri ? " this term" : "") + ", average, marked and unfinished attempts"],
            ["Score trend", "Your most recent attempts, with the threshold of " + seuil + " %"],
            ["By module", "The mark counted, the number of attempts and the status: not started, in progress or achieved"],
            ["History", "All your attempts: date, assessment, number, duration, score, status" + (tri ? ", term" : "")]]) +
          (tri ? "<p>Each term starts again from zero for the mark counted. Your history keeps everything.</p>" : "") },
      { id: "resultats", titre: "Downloading your transcript",
        html: ol(["Open <strong>My transcript</strong> and choose the year.",
                  "Check the transcript: one row per module, one column per term, then the details of each attempt (day, number, status, mark).",
                  "Click on <strong>Download as PDF</strong> and choose Save as PDF in the print window."]) +
          ul(["The transcript is annual. It carries the signature places and a QR code that contains its content.", "It is valid with the signatures affixed."]) },
      { id: "badges", titre: "Earning and accepting a badge", html: BADGES.html.replace(/chapter/g, "module").replace("la fiche du module et, s'il en a, ses labs", "la fiche du module")
          .replace(/<div class="encadre"><strong>Badge signé<\/strong>.*<\/div>$/, note("Continuing education badge", "The badge is calculated from your dashboard, at the end of each question sheet. It has no QR code.")) },
      { id: "attestations", titre: "Accepting and printing a module certificate",
        html: "<p>The certificate of a module is obtained as soon as its counted mark" + (tri ? " for the term" : "") + " atteint " + seuil + " %. It is calculated from your dashboard, without waiting for anyone.</p>" +
          ol(["Open the <strong>My certificates</strong> menu. A certificate obtained is marked \"obtained, to accept\".",
              "Click on <strong>Accept this certificate</strong>, check your name, then confirm.",
              "Click on <strong>Display and print</strong>, then on <strong>Print or save as PDF</strong>. Choose A4 landscape, margins \"none\", background graphics on."]) +
          ul(["The certificate carries a number, a QR code that contains its content and the signatures planned by the organisation.", tri ? "Each term opens a new certificate for each module." : "It remains obtained once awarded."]) },
      ORGANISER,
      CHANGER,
      MOTDEPASSE,
      LANGUE,
      { id: "affichage", titre: "Adjusting the display", html: "<p>In <strong>Settings</strong>, Display section, choose Light, Dark or Automatic.</p>" },
      PRATIQUES,
      { id: "pannes", titre: "Common problems",
        html: tab(["What you see", "What to do"], [
          ["\"Incorrect registration number or password\"", "Check the upper case letters of the password and the Caps Lock key."],
          ["\"Too many failed attempts\"", "Wait for the time shown before trying again."],
          ["\"Incompatible browser\"", "Use a recent version of Edge, Chrome or Firefox."],
          ["The page shows an old version", "Press Ctrl+F5 to fully reload the page."],
          ["The Review button opens nothing", "Allow pop-up windows for this address, then click again."],
          ["My new password is refused", "You are on another device or in another browser, or you have cleared the browser. Use the password given by your trainer."],
          ["My attempts have disappeared", "You have changed browser, device or folder, or cleared the browser. Import your last session context in Settings."],
          ["The PDF transcript is cut off", "In the print window, choose A4 portrait and turn on background graphics."]]) }
    ];
  }
  // sigle : sigle du cours, pour nommer le dossier conseillé à la racine du disque ; fc : réglages de formation continue
  // Cours académiques (cours.yaml « academique ») : mêmes écrans que la formation continue, règles du 30/11/2026.
  function academique(fc) {
    var n = fc.tentatives || 3, seuil = fc.seuil || 60;
    var base = formationContinue(Object.assign({}, fc, { periode: "tout", reviser: "livre", livre: fc.livre || "the course book" }));
    var R = {
      ecran: { id: "ecran", titre: "Discovering the screen",
        html: tab(["Menu", "What you find there"], [
          ["My assessments", "One table per part of the course: the question sheet of each chapter (buttons <strong>Review</strong>, <strong>Start</strong>, <strong>Close the chapter</strong>, <strong>View the marking</strong>), the labs, then the part exam"],
          ["My progress", "Your dashboard: chapters and parts closed, mark of each part, workshops mark, components of the semester mark, explanation of the calculation and history"],
          ["My transcript", "The semester transcript, provisional while marks are missing, to download as PDF"]]
          .concat(fc.labs_formateur ? [["My labs to submit", "Export of your labs for the teacher and import of the teacher's marking"]] : []).concat([
          ["My badges", "One badge per chapter, to accept"],
          ["My certificates", "One certificate per closed part, to accept, display and print"]])
          .concat(fc.ressources ? [["Course resources", "The course book and the presentations, to read online or download"]] : []).concat([
          ["User guide", "This page"], ["Settings", "Your account, changing browser, the display"], ["Sign out", "Closes your session on this device"]])) },
      fiche: { id: "fiche", titre: "Taking a question sheet",
        html: ol(["In <strong>My assessments</strong>, find the chapter question sheet and click on <strong>Start</strong>.",
                  "A window shows the attempt number (out of " + n + ") and the duration. Click on OK: the timer starts.",
                  "Answer: tick an option for a multiple-choice question, choose True or False, or type the missing word.",
                  "Click on <strong>Save and finish</strong>. Your mark appears, without the marking."]) +
          tab(["Situation", "What happens"], [
            ["You click on Save and finish", "The attempt is marked. Only the mark is shown"],
            ["You click on Leave without saving", "You can resume while the time is running"],
            ["The time runs out while you are working", "The attempt is finished and marked automatically"],
            ["The time limit expires after you had left", "The attempt is closed and counts as 0"]]) +
          ul(["Each question sheet can be taken <strong>" + n + " times at most</strong>. All your attempts are recorded.",
              "Your <strong>best</strong> attempt is counted. An abandoned attempt counts as 0.",
              "Questions are drawn at random at each attempt.",
              "Only one session can be in progress at a time."]) },
      progression: { id: "progression", titre: "Following your progress",
        html: "<p>The <strong>My progress</strong> menu updates after each attempt.</p>" +
          tab(["Section", "What it shows"], [
            ["Key figures", "Chapters closed, parts closed, workshops mark as a percentage and out of 20"],
            ["Score trend", "Your most recent attempts, with the threshold of " + seuil + " %"],
            ["By part", "For each part, the calculation of its mark, then each chapter and the exam: mark counted, attempts, status"],
            ["Semester mark", "The three components (labs, workshops, in-class exam) and the provisional mark"],
            ["How your mark is calculated", "The calculation rules, recalled below"],
            ["History", "All your attempts: date, assessment, number, duration, mark, status"]]) }
    };
    var CLOTURE = { id: "cloture", titre: "Closing a chapter and viewing its marking",
      html: "<p>A chapter is <strong>closed</strong> in two ways: automatically after attempt " + n + ", or when you click on <strong>Close the chapter</strong>. You may stop after the first attempt if its mark suits you. Closing is final.</p>" +
        ol(["Once the chapter is closed, the <strong>View the marking</strong> button appears on its row.",
            "Click on it and confirm. The marking of all your attempts appears: correct or to review, expected answer and explanation.",
            "Take your notes. When you leave the page, it does not open again."]) +
        note("A single viewing", "The marking can be viewed once. It cannot open while you are sitting the exam of a part.") };
    var EXAMEN = { id: "examen", titre: "Taking the exam of a part",
      html: "<p>Each part of the course ends with an exam. It opens when <strong>all the chapters of the part are closed</strong>, passed or not. Its questions are drawn from all the chapters of the part.</p>" +
        ul(["The exam can be taken " + n + " times at most. The best attempt is counted.",
            "It closes after the last attempt or with the <strong>Close the exam</strong> button. The part is then closed.",
            "The prologue is a part on its own: it has no exam and its question sheet counts for the whole part."]) };
    var CALCUL = { id: "calcul", titre: "Understanding how your marks are calculated",
      html: ol(["For each question sheet and each exam, the best of your " + n + " attempts is counted. An abandoned attempt counts as 0.",
                "Part mark = 40 % of the part exam + 60 % of the average of its chapters.",
                "Question-and-answer workshops mark = average of the parts, each weighted by its number of chapters.",
                "Semester mark = labs 20 % + workshops 40 % + final exam in class 40 %. Labs and the in-class exam are marked by your teacher.",
                "Everything is calculated as a percentage. Only on the transcript does the percentage become a mark out of 20: 60 % gives 10/20 and 100 % gives 20/20, that is (percentage − 20) / 4. Below 20 %, the mark is 0."]) +
        note("Example", "Exam at 70 %, chapters at an 80 % average: the part is worth 0.4 × 70 + 0.6 × 80 = 76 %, that is 14/20 on the transcript.") };
    var RELEVE = { id: "resultats", titre: "Downloading your transcript",
      html: ol(["Open <strong>My transcript</strong>.",
                "Check the transcript: the mark of each part, the workshops mark, then the three components of the semester mark and the details by chapter.",
                "Click on <strong>Download as PDF</strong> and choose Save as PDF in the print window."]) +
        ul(["The transcript is per semester: one subject per semester.", "It remains <strong>provisional</strong> while a part is open or the lab and in-class exam marks have not arrived.",
            "It carries the teacher's signature and a QR code that contains its content."]) };
    var ATTEST = { id: "attestations", titre: "Accepting and printing a part certificate",
      html: "<p>A certificate is awarded for each part when it closes, if the part mark reaches " + seuil + " %. Its level follows that of the badges: Achieved (" + seuil + " to 70 %), Validated (70 to 85 %), Mastery (85 to 95 %), Excellence (95 to 100 %).</p>" +
        ol(["Open the <strong>My certificates</strong> menu. A certificate obtained is marked \"obtained, to accept\".",
            "Click on <strong>Accept this certificate</strong>, check your name, then confirm.",
            "Click on <strong>Display and print</strong>, then on <strong>Print or save as PDF</strong>. Choose A4 landscape, margins \"none\", background graphics on."]) };
    var BADGE = { id: "badges", titre: "Earning and accepting a badge", html: BADGES.html.replace(/<div class="encadre"><strong>Badge signé<\/strong>.*<\/div>$/,
      note("Course badge", "The badge of a chapter is calculated from your dashboard, as soon as an attempt of its question sheet is marked. Only the best attempt counts.")) };
    var out = [];
    base.forEach(function (s) {
      var x = s.id === "resultats" ? RELEVE : s.id === "attestations" ? ATTEST : s.id === "badges" ? BADGE : R[s.id] || s;
      out.push(x);
      if (s.id === "fiche") { out.push(CLOTURE); out.push(EXAMEN); }
      if (s.id === "progression") out.push(CALCUL);
    });
    return out;
  }

  function apprenant(mode, sigle, fc) {
    var ev = mode === "evaluation", nom = String(sigle || "COURS").replace(/[^A-Za-z0-9_-]/g, "");
    return (fc ? (fc.academique ? academique(fc) : formationContinue(fc)).filter(function (x) { return (fc.releve !== false || x.id !== "resultats") && (fc.labs_formateur || x.id !== "remettre-lab"); }) : ev ? EVALUATION : REVISION).filter(function (s) {
      return s.id !== "langue" || ((window.NS_DATA && window.NS_DATA.cours && window.NS_DATA.cours.langues) || []).length > 1; }).map(function (s) {
      return { id: s.id, titre: s.titre, html: s.html.replace(/\{SIGLE\}/g, nom)
        .replace(/\{EXPORTS\}/g, fc ? "your session context" : ev ? "your summary files, your session context" : "your progress")
        .replace(/\{RECUS\}/g, ev ? "the file <code>resultats.js</code>" : "the course files") };
    });
  }

  window.NS_AIDE = { page: page, brancher: brancher, apprenant: apprenant, outils: { ol: ol, ul: ul, tab: tab, note: note } };
})();
