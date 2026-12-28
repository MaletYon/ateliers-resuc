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
    id: "badges", titre: "Gagner et accepter un badge",
    html: "<p>Un badge récompense un chapitre réussi. Il existe quatre niveaux.</p>" +
      tab(["Niveau", "Score du chapitre", "Couleur"], [["Acquis", "60 à 69 %", "vermeil"], ["Validé", "70 à 84 %", "bronze"], ["Maîtrise", "85 à 94 %", "argenté"], ["Excellence", "95 à 100 %", "doré"]]) +
      ul(["Le score d'un chapitre est la moyenne de ses évaluations : la fiche du chapitre et, s'il en a, ses labs.",
          "Pour chaque évaluation, votre <strong>meilleur essai</strong> est retenu.",
          "Toutes les évaluations du chapitre doivent être faites. Sous 60 %, aucun badge."]) +
      "<p><strong>Accepter un badge</strong></p>" +
      ol(["Ouvrez le menu <strong>Mes badges</strong>. Un badge obtenu porte la mention « obtenu, à accepter ».",
          "Cliquez sur <strong>Accepter ce badge</strong>, vérifiez votre nom, puis confirmez.",
          "Le badge passe en couleur. Il apparaît aussi dans la barre de badges de la page d'accueil."]) +
      ul(["Un emplacement gris marque un chapitre dont le badge reste à obtenir. La raison est écrite dessous.",
          "Si vous améliorez votre score, un bouton propose d'accepter le niveau supérieur. Un badge accepté ne redescend jamais."]) +
      note("Badge signé", "Quand votre enseignant publie les résultats, il signe vos badges. Un QR code apparaît alors sous le badge accepté : il prouve son authenticité à qui le scanne. En mode révision, sans enseignant, le badge reste local et sans QR code.")
  };
  var ORGANISER = {
    id: "dossiers", titre: "Organiser vos fichiers",
    html: "<p>Créez une fois pour toutes un dossier au nom du cours à la racine de votre disque, avec deux sous-dossiers.</p>" +
      tab(["Dossier", "Ce que vous y rangez"], [
        ["<code>C:\\{SIGLE}\\Exports</code>", "Tout ce que vous exportez : {EXPORTS}"],
        ["<code>C:\\{SIGLE}\\Imports</code>", "Tout ce que votre enseignant vous envoie par courriel : {RECUS}"]]) +
      ol(["Ouvrez l'Explorateur de fichiers, puis le disque <code>C:</code>.", "Créez le dossier <code>{SIGLE}</code>, puis à l'intérieur les dossiers <code>Exports</code> et <code>Imports</code>.",
          "Après chaque export, le fichier arrive dans Téléchargements : déplacez-le aussitôt dans <code>Exports</code>.",
          "Enregistrez dans <code>Imports</code> chaque pièce jointe reçue de votre enseignant, puis importez-la depuis ce dossier."]) +
      ul(["Vous retrouvez ainsi tout de suite le bon fichier, et vous gardez la trace de ce que vous avez remis.", "Ne renommez pas les fichiers et ne les ouvrez pas pour les modifier : un fichier modifié est refusé.",
          "Sur un téléphone, créez un dossier du même nom dans Documents."]) +
      note("Pour ne plus déplacer les fichiers", "Dans les paramètres de votre navigateur, rubrique Téléchargements, activez « Toujours demander où enregistrer les fichiers ». Vous choisirez alors le dossier Exports à chaque export.")
  };
  // Changement de mot de passe (Paramètres) et sa limite, expliquée avant que l'utilisateur ne s'y engage.
  var MOTDEPASSE = window.NS_SERVEUR ? {
    id: "motdepasse", titre: "Changer son mot de passe",
    html: "<p>Dans <strong>Paramètres</strong>, rubrique <strong>Changer mon mot de passe</strong>, saisissez votre mot de passe actuel, puis deux fois le nouveau, de 10 caractères au moins, avec une lettre et un chiffre.</p>" +
      ul(["Le nouveau mot de passe est enregistré sur le serveur de votre entité : il vaut sur tous les appareils et dans tous les navigateurs.",
          "Vos sessions, vos résultats, vos badges et vos attestations restent lisibles après le changement.",
          "En cas d'oubli, demandez un nouveau mot de passe à votre formateur ou au gestionnaire de la plateforme."])
  } : {
    id: "motdepasse", titre: "Changer son mot de passe",
    html: "<p>Dans <strong>Paramètres</strong>, rubrique <strong>Changer mon mot de passe</strong>, saisissez votre mot de passe actuel, puis deux fois le nouveau, de 8 caractères au moins.</p>" +
      note("À savoir avant de changer", "Le nouveau mot de passe ne vaut que sur l'appareil et dans le navigateur où vous l'avez changé. Sur un autre appareil ou dans un autre navigateur, c'est toujours le mot de passe remis par votre formateur qui ouvre votre compte. Si vous videz ce navigateur, le nouveau mot de passe est perdu et celui du formateur redevient le seul valable.") +
      ul(["Vos sessions, vos résultats, vos badges et vos attestations restent lisibles après le changement.",
          "Pour utiliser un nouveau mot de passe sur un autre appareil, refaites le changement sur cet appareil.",
          "Si votre formateur réinitialise votre compte, le mot de passe changé cesse de fonctionner. Utilisez celui qu'il vous remet."])
  };
  // Choix de la langue (04/12/2026) : rubrique affichée seulement quand le cours existe en plusieurs langues.
  var LANGUE = {
    id: "langue", titre: "Choisir la langue",
    html: "<p>Sur l'écran de connexion, puis dans <strong>Paramètres</strong>, rubrique <strong>Langue</strong>, choisissez Français ou English. L'application se recharge dans la langue choisie, sans vous déconnecter.</p>" +
      ul(["Le choix est retenu sur cet appareil et dans ce navigateur.",
          "Si votre compte prévoit l'anglais, l'application s'ouvre en anglais à votre première connexion. Vous pouvez revenir au français à tout moment.",
          "Ce qui n'est pas encore traduit reste en français. Le texte français fait foi.",
          "Vos sessions, vos résultats, vos badges et vos attestations sont les mêmes dans les deux langues."])
  };
  var CHANGER = {
    id: "navigateur", titre: "Changer de navigateur ou d'appareil",
    html: "<p>Vos sessions, vos résultats, vos badges et vos attestations acceptés vivent dans un seul navigateur. Pour continuer ailleurs, emportez votre contexte de session.</p>" +
      ol(["Dans l'ancien navigateur, ouvrez <strong>Paramètres</strong>, puis cliquez sur <strong>Exporter mon contexte de session</strong>.", "Rangez le fichier <code>NDAP_SUKULU_&lt;CODE&gt;_&lt;matricule&gt;_contexte_&lt;date&gt;.json</code> dans votre dossier <code>Exports</code>.",
          "Dans le nouveau navigateur, ouvrez l'application et connectez-vous avec le même matricule et le même mot de passe.", "Ouvrez <strong>Paramètres</strong>, cliquez sur <strong>Importer un contexte</strong>, puis choisissez le fichier."]) +
      ul(["Le fichier est chiffré avec votre clé personnelle. Il ne s'ouvre qu'avec votre compte.", "L'import complète ce qui existe déjà. Il n'efface rien et ne rend aucune tentative.",
          "Ce fichier n'est pas une remise. Pour être corrigé, exportez toujours votre fichier de synthèse dans <strong>Mes remises</strong>.", "Exportez votre contexte après chaque séance de travail : c'est aussi votre sauvegarde."])
  };
  var PRATIQUES = {
    id: "pratiques", titre: "Les bonnes pratiques",
    html: ul(["Travaillez de préférence sur le même appareil et le même navigateur : vos sessions y sont enregistrées. Si vous devez en changer, emportez votre contexte de session ou votre progression.",
              "Rangez chaque export dans votre dossier Exports et chaque fichier reçu dans votre dossier Imports.",
              "Ne videz pas les données de navigation de ce navigateur avant d'avoir exporté votre travail.",
              "N'utilisez pas la navigation privée : tout est effacé à la fermeture.",
              "Laissez l'heure de votre appareil à l'heure exacte : la minuterie s'appuie sur elle."])
  };
  var EVALUATION = [
    { id: "ouvrir", titre: "Ouvrir l'application",
      html: "<p><strong>Sur un ordinateur connecté à Internet</strong></p>" +
        ol(["Ouvrez Edge, Chrome ou Firefox.", "Tapez l'adresse de votre cours, remise par votre enseignant, puis appuyez sur Entrée.", "Ajoutez la page à vos favoris (Ctrl+D)."]) +
        "<p><strong>Sur un ordinateur sans Internet</strong></p>" +
        ol(["Quand vous avez Internet, ouvrez la page GitHub de votre cours, puis le dossier <code>ndap-sukulu</code>.",
            "Téléchargez le fichier <code>NDAP_SUKULU_&lt;SIGLE&gt;_ordinateur.zip</code>.",
            "Faites un clic droit sur le fichier, puis Extraire tout, dans un dossier fixe, par exemple Documents.",
            "Double-cliquez sur <code>NDAP_SUKULU_&lt;SIGLE&gt;.html</code>. L'application s'ouvre sans Internet.",
            "Double-cliquez une fois sur <code>Creer_raccourci_Bureau.cmd</code> pour placer une icône sur votre Bureau."]) +
        note("Important", "Ne déplacez plus le dossier extrait et ouvrez toujours l'application avec le même navigateur : vos sessions sont enregistrées dans ce navigateur, pour ce dossier.") +
        "<p><strong>Sur un téléphone</strong></p>" +
        ol(["Ouvrez l'adresse de votre cours suivie de <code>telephone/</code>.", "Dans le menu du navigateur, choisissez Ajouter à l'écran d'accueil.", "Ouvrez ensuite NDAP SUKULU depuis l'icône. Les fiches fonctionnent même sans réseau."]) +
        "<p>Les labs ne sont proposés que sur ordinateur.</p>" +
        "<p><strong>Si l'adresse est bloquée par le réseau de l'école</strong></p><p>Utilisez l'adresse de secours <code>https://raw.githack.com/MaletYon/&lt;dépôt&gt;/main/ndap-sukulu/</code>, ou travaillez avec l'archive hors ligne.</p>" },
    { id: "connexion", titre: "Se connecter",
      html: ol(["Saisissez votre <strong>Matricule</strong>, tel qu'il figure sur le coupon remis par " + (((window.NS_DATA || {}).cours || {}).vocabulaire ? "votre formateur." : "votre enseignant."),
                "Saisissez votre <strong>Mot de passe</strong> en respectant exactement les majuscules et les minuscules.",
                "Cliquez sur <strong>Se connecter</strong>."]) +
        ul(["La vérification se fait sur votre appareil : la connexion fonctionne même sans réseau.",
            "Après cinq erreurs, la connexion est suspendue quelques secondes, puis de plus en plus longtemps.",
            "Fermer l'onglet vous déconnecte. Vos sessions restent enregistrées."]) +
        note("Votre mot de passe est personnel", "Il sert aussi de clé à vos copies et à vos résultats. Ne le communiquez à personne. Si vous l'avez perdu, demandez-en un nouveau à votre enseignant.") },
    { id: "ecran", titre: "Découvrir l'écran",
      html: tab(["Menu", "Ce que vous y trouvez"], [
        ["Mes évaluations", "La liste des fiches (une par chapitre) et des labs, avec leur durée, vos tentatives et leur état"],
        ["Mes remises", "Vos sessions terminées et le bouton pour exporter votre fichier de synthèse"],
        ["Mon relevé de notes", "Toutes vos notes, tentative par tentative, et la note retenue, dès que la correction de l'enseignant est arrivée"],
        ["Mes badges", "Les badges de chapitre obtenus, à accepter ou restant à obtenir"],
        ["Mes attestations", "Les attestations de module obtenues, à accepter, à afficher et à imprimer"],
        ["Mode d'emploi", "Cette page"],
        ["Paramètres", "Votre compte, l'affichage clair ou sombre, la déconnexion"],
        ["Se déconnecter", "Ferme votre session sur cet appareil"]]) },
    { id: "fiche", titre: "Passer une fiche de questions",
      html: ol(["Dans <strong>Mes évaluations</strong>, repérez la fiche du chapitre et cliquez sur <strong>Commencer</strong>.",
                "Une fenêtre indique le numéro de la tentative et la durée. Cliquez sur OK pour démarrer. La minuterie commence à cet instant.",
                "Répondez : cochez une proposition pour un QCM, choisissez Vrai ou Faux, ou tapez le mot manquant.",
                "Surveillez le temps restant affiché en haut de la page.",
                "Cliquez sur <strong>Enregistrer et terminer</strong>. Votre copie est alors remise et verrouillée."]) +
        tab(["Situation", "Ce qui se passe"], [
          ["Vous cliquez sur Enregistrer et terminer", "La copie est remise et verrouillée : vous pouvez la relire, plus la modifier"],
          ["Vous cliquez sur Quitter sans enregistrer", "Rien n'est remis. Vous pouvez Reprendre tant que le délai court"],
          ["Le temps s'écoule pendant que vous travaillez", "La copie est remise automatiquement"],
          ["Le délai expire alors que vous aviez quitté", "La tentative est close sans être remise, et elle compte"]]) +
        note("La minuterie ne s'arrête jamais", "Une fois la tentative commencée, le temps court même si vous fermez l'application. Ne commencez une fiche que lorsque vous avez le temps de la finir.") +
        ul(["Une seule session peut être en cours à la fois.", "Le nombre de tentatives est limité. Quand il est atteint, la fiche indique « tentatives épuisées ».",
            "Les questions sont tirées au sort pour chaque tentative : deux étudiants n'ont pas la même fiche."]) },
    { id: "lab", titre: "Faire un lab (sur ordinateur)",
      html: ol(["Dans <strong>Mes évaluations</strong>, rubrique Labs, cliquez sur <strong>Commencer</strong> devant le lab choisi, puis confirmez.",
                "Lisez l'énoncé. La rubrique <strong>Pièces</strong> liste les fichiers à analyser : cliquez sur chacun pour le télécharger ou l'ouvrir.",
                "Analysez les pièces avec les outils demandés. La rubrique Rappels de méthode vous guide sans donner les réponses.",
                "Dans <strong>Vos constats</strong>, répondez à chaque point de contrôle.",
                "Cliquez sur <strong>Enregistrer et terminer</strong> pour remettre le lab."]) },
    { id: "remise", titre: "Remettre votre travail à l'enseignant",
      html: "<p>Vos copies sont enregistrées sur votre appareil. Pour que l'enseignant les corrige, vous devez lui remettre votre fichier de synthèse.</p>" +
        ol(["Cliquez sur le menu <strong>Mes remises</strong>.",
            "Cliquez sur <strong>Exporter mon fichier de synthèse</strong>. Un fichier <code>NDAP_SUKULU_&lt;CODE&gt;_&lt;matricule&gt;_&lt;date&gt;.json</code> est téléchargé.",
            "Remettez ce fichier à votre enseignant de la façon qu'il vous a indiquée : courriel, clé USB ou plateforme de l'école."]) +
        ul(["Le fichier contient toutes vos sessions terminées. Le dernier export est toujours complet.",
            "Il est chiffré pour votre enseignant seul. Ne le modifiez pas : un fichier modifié est refusé.",
            "Exportez votre fichier après chaque évaluation et gardez-en une copie."]) },
    { id: "resultats", titre: "Consulter votre relevé de notes",
      html: "<p>Tant que l'enseignant n'a pas corrigé, vous ne voyez aucune note. Dès que sa correction arrive, <strong>Mon relevé de notes</strong> affiche tout.</p>" +
        ul(["Sur la version en ligne, la correction arrive seule à votre connexion suivante.",
            "Hors ligne, votre enseignant vous envoie le fichier <code>resultats.js</code> : dans Mon relevé de notes, cliquez sur <strong>Choisir le fichier</strong>."]) +
        tab(["Ce que vous y lisez", "Ce que cela veut dire"], [
          ["Note des fiches", "La moyenne de toutes les fiches du cours, comptée pour 60 %"],
          ["Note des labs", "La moyenne de tous les labs du cours, comptée pour 40 %"],
          ["Note de contrôle continu", "La somme des deux, sur 20"],
          ["Le tableau", "Chaque évaluation, toutes vos tentatives et la note retenue"]]) +
        ul(["Une évaluation non remise compte 0. Le relevé s'affiche même si toutes vos notes sont à zéro.",
            "Dans un cours sans lab, la note de contrôle continu repose sur les fiches.",
            "Vous ne voyez que vos propres notes. Un fichier modifié ou qui ne vient pas de votre enseignant est refusé.",
            "Au même moment, vos badges et vos attestations passent en attente d'acceptation."]) },
    BADGES,
    { id: "attestations", titre: "Accepter et imprimer une attestation de module",
      html: "<p>Un module est une partie du livre. L'attestation est acquise quand toutes les évaluations du module sont remises, fiches et labs, avec une moyenne d'au moins 70 %, en retenant votre meilleur essai.</p>" +
        note("Formation à parcours", "Dans certaines formations continues, chaque compte suit le parcours de son atelier. Toute la formation reste ouverte, mais seuls les chapitres du parcours comptent pour les badges. Le document s'appelle alors certificat de parcours validé. Il demande que chaque chapitre du parcours soit validé à 60 % et que la moyenne atteigne 70 %.") +
        ol(["Ouvrez le menu <strong>Mes attestations</strong>. Une attestation obtenue porte la mention « obtenue, à accepter ».",
            "Cliquez sur <strong>Accepter cette attestation</strong>, vérifiez votre nom, puis confirmez.",
            "Cliquez sur <strong>Afficher et imprimer</strong>, puis sur <strong>Imprimer ou enregistrer en PDF</strong>. Choisissez A4 paysage, marges « aucune », arrière-plans activés."]) +
        ul(["L'attestation porte un numéro et un QR code signé par votre enseignant. <strong>Vérifier en ligne</strong> ouvre la page de contrôle.",
            "Sous chaque module non acquis, la raison est écrite : évaluations manquantes ou moyenne sous le seuil.",
            "L'attestation n'est ni un diplôme ni un relevé officiel de l'établissement."]) },
    ORGANISER,
    CHANGER,
    MOTDEPASSE,
    LANGUE,
    { id: "affichage", titre: "Régler l'affichage",
      html: "<p>Dans <strong>Paramètres</strong>, rubrique Affichage, choisissez Clair, Sombre ou Automatique.</p>" },
    PRATIQUES,
    { id: "demo", titre: "Compte de démonstration et inscription",
      html: "<p>Le compte de démonstration sert à découvrir l'application. Il ne remet aucun fichier et ne reçoit ni résultat ni badge.</p>" +
        ol(["Cliquez sur <strong>Demander mon inscription</strong>, dans Mes remises ou Paramètres. Votre messagerie s'ouvre avec un courriel déjà rédigé.",
            "Complétez les lignes Nom, Prénom, Établissement, Filière et niveau, Matricule et Année académique.",
            "Envoyez le courriel. Vous recevrez vos identifiants personnels quand votre inscription sera acceptée."]) },
    { id: "pannes", titre: "Problèmes fréquents",
      html: tab(["Ce que vous voyez", "Que faire"], [
        ["« Matricule ou mot de passe incorrect »", "Vérifiez les majuscules du mot de passe et la touche Verr. Maj. Si le problème persiste, prévenez votre enseignant."],
        ["« Trop d'essais infructueux »", "Attendez le délai indiqué avant de réessayer."],
        ["« Version non activée »", "La classe n'est pas encore en ligne. Prévenez votre enseignant."],
        ["« Navigateur incompatible »", "Utilisez Edge, Chrome ou Firefox dans une version récente."],
        ["La page montre une ancienne version", "Appuyez sur Ctrl+F5 pour recharger complètement la page."],
        ["Mon nouveau mot de passe est refusé", "Vous êtes sur un autre appareil ou un autre navigateur, ou vous avez vidé le navigateur. Utilisez le mot de passe remis par votre formateur."],
        ["Mes sessions ou mes badges ont disparu", "Vous avez changé de navigateur, d'appareil ou de dossier, ou vidé le navigateur. Importez votre dernier contexte de session dans Paramètres. Sans ce fichier, revenez à l'appareil d'origine, ou réimportez vos résultats puis acceptez de nouveau vos badges."],
        ["« Ce contexte appartient à un autre compte »", "Le fichier a été exporté avec un autre matricule. Connectez-vous avec le compte qui l'a exporté."],
        ["« tentatives épuisées »", "Le nombre de tentatives de cette évaluation est atteint. Seul l'enseignant peut l'augmenter."],
        ["« Fichier de résultats refusé »", "Le fichier ne vient pas de votre enseignant ou ne vous concerne pas. Demandez-lui le bon fichier."],
        ["Aucun badge alors que j'ai tout remis", "Les badges attendent les résultats publiés par l'enseignant. Vérifiez aussi que chaque évaluation du chapitre est remise."]]) }
  ];
  var REVISION = [
    { id: "ouvrir", titre: "Ouvrir l'application", html: EVALUATION[0].html },
    { id: "connexion", titre: "Se connecter", html: EVALUATION[1].html },
    { id: "ecran", titre: "Découvrir l'écran",
      html: tab(["Menu", "Ce que vous y trouvez"], [
        ["Tableau de bord", "Votre maîtrise de la banque, vos suggestions de travail, vos chapitres et votre barre de badges"],
        ["Réviser", "Le résumé de chaque chapitre : objectifs, définitions, points à retenir"],
        ["Fiches", "Une fiche de questions par chapitre, corrigée tout de suite"],
        ["Examen blanc", "Un tirage sur plusieurs chapitres, en temps limité"],
        ["Labs", "Les travaux pratiques sur pièces (ordinateur seulement)"],
        ["Progression", "L'historique de vos scores"],
        ["Mes badges", "Les badges de chapitre obtenus, à accepter ou restant à obtenir"],
        ["Mode d'emploi", "Cette page"],
        ["Paramètres", "L'affichage, l'export et l'import de votre progression"]]) },
    { id: "reviser", titre: "Réviser un chapitre",
      html: ol(["Ouvrez <strong>Réviser</strong>, puis le chapitre voulu.", "Lisez les objectifs, les définitions et les points à retenir.", "Cliquez sur <strong>Faire la fiche</strong> quand vous êtes prêt."]) +
        "<p>Le tableau de bord vous signale les sections où vous échouez le plus. Le bouton <strong>M'entraîner</strong> lance une série ciblée sur une section.</p>" },
    { id: "fiche", titre: "Faire une fiche",
      html: ol(["Dans <strong>Fiches</strong>, choisissez le chapitre.", "Répondez aux questions avant la fin du temps.", "Cliquez sur <strong>Valider</strong>. La correction s'affiche tout de suite, avec la réponse attendue et une explication."]) +
        ul(["Vous pouvez refaire une fiche autant de fois que vous voulez : le tirage change à chaque fois.", "Votre meilleur score compte pour le badge du chapitre."]) },
    { id: "examen", titre: "Passer un examen blanc",
      html: "<p>Dans <strong>Examen blanc</strong>, choisissez les chapitres puis lancez le tirage. Le résultat est détaillé par chapitre. L'examen blanc ne compte pas pour les badges.</p>" },
    { id: "lab", titre: "Faire un lab (sur ordinateur)",
      html: ol(["Dans <strong>Labs</strong>, cliquez sur <strong>Commencer</strong>.", "Analysez les pièces fournies dans le dossier de l'application avec vos outils.", "Saisissez vos constats puis soumettez. Vous pouvez soumettre autant de fois que vous le voulez : le meilleur score est gardé."]) },
    BADGES,
    { id: "progression", titre: "Suivre et sauvegarder votre progression",
      html: "<p><strong>Progression</strong> affiche l'historique de vos scores.</p><p>Dans <strong>Paramètres</strong>, vous pouvez exporter votre progression dans un fichier, puis l'importer sur un autre appareil. Vos badges acceptés voyagent avec elle.</p>" },
    ORGANISER,
    PRATIQUES,
    { id: "pannes", titre: "Problèmes fréquents",
      html: tab(["Ce que vous voyez", "Que faire"], [
        ["« Matricule ou mot de passe incorrect »", "Vérifiez les majuscules du mot de passe. Si le problème persiste, prévenez votre enseignant."],
        ["« Navigateur incompatible »", "Utilisez Edge, Chrome ou Firefox dans une version récente."],
        ["La page montre une ancienne version", "Appuyez sur Ctrl+F5 pour recharger complètement la page."],
        ["Ma progression a disparu", "Vous avez changé de navigateur ou d'appareil, ou vidé le navigateur. Importez votre dernière sauvegarde dans Paramètres."],
        ["Pas de badge pour un chapitre", "Faites la fiche du chapitre et ses labs, puis atteignez 60 % de moyenne."]]) }
  ];

  // ------------------------------------------------------------ affichage
  // onglets : [{ cle, titre, sections }] ; un seul onglet n'affiche pas de sélecteur
  function page(titre, intro, onglets, actif) {
    var o = onglets.filter(function (x) { return x.cle === actif; })[0] || onglets[0];
    var h = "<h1>" + esc(titre) + '</h1><p class="doux">' + esc(intro) + "</p>";
    if (onglets.length > 1) h += '<div class="actions" style="margin-top:0">' + onglets.map(function (x) {
      return '<button class="btn petit' + (x.cle === o.cle ? "" : " second") + '" data-aide-onglet="' + esc(x.cle) + '">' + esc(x.titre) + "</button>"; }).join("") + "</div>";
    h += '<div class="carte"><label class="champ" style="margin:0">Chercher dans le mode d\'emploi<input type="search" id="aide-chercher" placeholder="par exemple : badge, résultats, mot de passe"></label>' +
      '<p class="petit doux" id="aide-compte" style="margin:6px 0 0"></p></div>';
    h += '<div class="carte" id="aide-sommaire"><strong>Sommaire</strong><ol style="margin-bottom:0">' + o.sections.map(function (s) {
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
      compte.textContent = q ? (n ? n + " rubrique" + (n > 1 ? "s" : "") + " trouvée" + (n > 1 ? "s" : "") : "Aucune rubrique ne contient ce mot.") : "";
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
    var unite = fc.reviser === "livre" ? "chapitre" : "module";
    var retenue = tri ? "la meilleure tentative du trimestre" : "votre meilleure tentative";
    return [
      { id: "ouvrir", titre: "Ouvrir l'application", html: EVALUATION[0].html.replace(/remise par votre enseignant/g, "qui vous a été communiquée") },
      { id: "connexion", titre: "Se connecter",
        html: ol(["Saisissez votre <strong>identifiant</strong>, tel qu'il vous a été remis avec votre mot de passe.",
                  "Saisissez votre <strong>mot de passe</strong> en respectant exactement les majuscules et les minuscules.",
                  "Cliquez sur <strong>Se connecter</strong>."]) +
          ul([window.NS_SERVEUR ? "La vérification se fait sur le serveur de votre organisation : le réseau de la salle doit être disponible." : "La vérification se fait sur votre appareil : la connexion fonctionne même sans réseau.",
              "Après cinq erreurs, la connexion est suspendue quelques secondes, puis de plus en plus longtemps.",
              window.NS_SERVEUR ? "Votre progression est gardée sur le serveur : vous la retrouvez telle quelle sur n'importe quel poste ou navigateur, tentatives comprises." : "Fermer l'onglet vous déconnecte. Vos tentatives restent enregistrées."]) +
          note("Votre mot de passe est personnel", "Il ouvre aussi le contenu de la formation et protège vos résultats. Ne le communiquez à personne. Si vous l'avez perdu, demandez-en un nouveau à la personne qui vous a remis vos identifiants.") },
      { id: "ecran", titre: "Découvrir l'écran",
        html: tab(["Menu", "Ce que vous y trouvez"], [
          ["Mes évaluations", "Une fiche de questions par " + unite + ", avec les boutons <strong>Réviser</strong> et <strong>Commencer</strong>" + (fc.ressources ? ", puis les labs" : ", puis les labs et les documents à télécharger")],
          ["Ma progression", "Votre tableau de bord : modules atteints, courbe des scores, tableau par module et historique de toutes vos tentatives"],
          ].concat(fc.releve === false ? [] : [["Mon relevé de notes", "Le relevé annuel, trimestre par trimestre, à télécharger en PDF"]])
          .concat(fc.labs_formateur ? [["Mes labs à remettre", "L'export de vos labs pour le formateur et l'import de sa correction"]] : []).concat([
          ["Mes badges", "Les badges de module obtenus, à accepter"],
          ["Mes attestations", "Les attestations de module" + (tri ? " du trimestre" : "") + ", à accepter, afficher et imprimer"]]).concat(fc.ressources ? [["Ressources du cours", (fc.livre || "le guide du participant").replace(/^l/, "L") + " et les présentations du cours en PDF, à lire en ligne ou à télécharger"]] : []).concat([
          ["Mode d'emploi", "Cette page"],
          ["Paramètres", "Votre compte, l'affichage clair ou sombre"],
          ["Se déconnecter", "Ferme votre session sur cet appareil"]])) +
          (fc.labs_formateur ? "<p>Vos fiches sont notées dès leur fin. Seuls les labs se remettent au formateur.</p>" : "<p>Rien n'est à remettre : vos résultats s'affichent dès la fin de chaque fiche.</p>") },
      { id: "reviser", titre: "Réviser un " + unite,
        html: fc.reviser === "livre" ?
          "<p>Devant chaque fiche, le bouton <strong>Réviser</strong> ouvre " + (fc.livre || "le guide du participant") + " dans un nouvel onglet, directement à la première page du chapitre. Relisez le chapitre avant de commencer la fiche : les questions en sont tirées.</p>" :
          "<p>Devant chaque fiche, le bouton <strong>Réviser</strong> ouvre les diapositives de la séance du module, au format PDF, dans un nouvel onglet. Parcourez-les avant de commencer la fiche : elles reprennent l'essentiel du guide du participant.</p>" },
      { id: "ressources", titre: "Consulter les ressources du cours",
        html: "<p>Le menu <strong>Ressources du cours</strong> réunit " + (fc.livre || "le guide du participant") + ", les documents de la formation et toutes les présentations du cours, au format PDF.</p>" +
          tab(["Bouton", "Ce qu'il fait"], [
            ["Lire en ligne", "Ouvre la ressource dans un nouvel onglet du navigateur"],
            ["Télécharger", "Enregistre la ressource sur votre appareil, pour la lire hors connexion"]]) +
          note("Ressources réservées", "Les fichiers sont protégés. Ils ne s'ouvrent qu'une fois connecté avec votre compte. Ne les diffusez pas en dehors de la formation.") },
      { id: "fiche", titre: "Passer une fiche de questions",
        html: ol(["Dans <strong>Mes évaluations</strong>, repérez la fiche du module et cliquez sur <strong>Commencer</strong>.",
                  "Une fenêtre indique le numéro de la tentative et la durée. Cliquez sur OK : la minuterie démarre.",
                  "Répondez : cochez une proposition pour un QCM, choisissez Vrai ou Faux, ou tapez le mot manquant.",
                  "Cliquez sur <strong>Enregistrer et terminer</strong>.",
                  "Votre score s'affiche aussitôt, suivi de la correction question par question : juste ou à revoir, réponse attendue et explication."]) +
          tab(["Situation", "Ce qui se passe"], [
            ["Vous cliquez sur Enregistrer et terminer", "La fiche est notée et corrigée tout de suite. Elle entre dans votre historique"],
            ["Vous cliquez sur Quitter sans enregistrer", "Vous pouvez reprendre tant que le délai court"],
            ["Le temps s'écoule pendant que vous travaillez", "La fiche est terminée et notée automatiquement"],
            ["Le délai expire alors que vous aviez quitté", "La tentative est close sans note et figure comme abandonnée"]]) +
          ul([(+fc.tentatives > 0 ? "Chaque fiche se passe <strong>" + fc.tentatives + " fois au plus</strong>." : "Les tentatives sont <strong>illimitées</strong> : recommencez autant que vous le souhaitez."),
              "Pour chaque fiche, " + retenue + " est retenue.",
              "Les questions sont tirées au sort à chaque tentative.",
              "Une seule session peut être en cours à la fois."].concat(window.NS_SERVEUR ? [
              "Le serveur tire vos questions, tient la minuterie, compte vos tentatives et corrige votre copie : changer de poste ou de navigateur ne donne pas de tentative de plus.",
              "La remise ne s'ouvre qu'à la moitié du temps prévu. Avant, une fenêtre vous invite à relire votre copie et affiche le temps qui reste à attendre.",
              "Les fiches notées et les examens se passent en plein écran. Copier, coller, sélectionner, le clic droit et l'impression y sont désactivés.",
              "Chaque sortie de la page est comptée (autre onglet, autre fenêtre, sortie du plein écran, Quitter sans enregistrer). Avertissement à la 1re et à la 2e sortie ; à la 3e, la copie est remise d'office et signalée au formateur. Le mode Réviser reste libre.",
              "Si le réseau coupe au moment de remettre, vos réponses restent sur le poste : cliquez de nouveau sur Enregistrer et terminer dès qu'il revient, avant la fin du temps."] : [])) +
          note("Note minimale atteinte", "Dès que la note d'un module atteint " + seuil + " %" + (tri ? " pour le trimestre" : "") + ", une fenêtre vous l'annonce. Vous pouvez vous arrêter là pour ce module" + (tri ? " et ce trimestre" : "") + ", ou continuer à vous entraîner.") },
      { id: "lab", titre: "Faire un lab (sur ordinateur)",
        html: "<p>Chaque lab met en situation le rapport type du module, sur les pièces d'une organisation fictive.</p>" +
          ol(["Dans <strong>Mes évaluations</strong>, rubrique Labs, cliquez sur <strong>Commencer</strong>.",
              "Téléchargez les pièces, travaillez sur une copie et remplissez le modèle de rapport.",
              "Reportez vos indicateurs dans <strong>Vos constats</strong>, puis cliquez sur <strong>Enregistrer et terminer</strong>."]) +
          (fc.labs_formateur ? note("Note du formateur", "Le lab est corrigé par votre formateur, sur son poste. Remettez-le depuis « Mes labs à remettre ». Sa note, sur 20, ne compte pas encore pour atteindre un module ni pour les attestations.") :
            note("Pour l'instant", "Les labs ne sont pas encore notés en ligne. Ils entrent dans votre historique sans note et ne comptent ni pour les modules ni pour les attestations.")) },
      { id: "remettre-lab", titre: "Remettre un lab et recevoir sa note",
        html: ol(["Ouvrez <strong>Mes labs à remettre</strong>. Vos labs terminés y figurent, avec la colonne « Exportée ».",
                  "Cliquez sur <strong>Exporter mes labs</strong>. Un fichier <code>.json</code> se télécharge. Il est chiffré pour votre formateur.",
                  "Transmettez ce fichier à votre formateur, par courriel ou sur clé USB.",
                  "Le formateur corrige vos labs sur son poste et vous renvoie un fichier de correction <code>.json</code>.",
                  "Revenez dans <strong>Mes labs à remettre</strong> et cliquez sur <strong>Choisir le fichier de correction</strong>.",
                  "Vos notes de labs s'affichent dans la même page et dans <strong>Ma progression</strong>, colonne « Lab »."]) +
          ul(["Exportez autant de fois que nécessaire : le fichier contient toujours tous vos labs terminés.",
              "Seule votre part de la correction est lisible avec votre compte.",
              "Un fichier de correction modifié ou non signé par le formateur est refusé."]) },
      { id: "progression", titre: "Suivre votre progression",
        html: "<p>Le menu <strong>Ma progression</strong> est votre tableau de bord. Il se met à jour après chaque fiche.</p>" +
          tab(["Rubrique", "Ce qu'elle montre"], [
            ["Les chiffres clés", "Modules atteints" + (tri ? " ce trimestre" : "") + ", moyenne, tentatives notées et non terminées"],
            ["Évolution des scores", "Vos dernières tentatives, avec le seuil de " + seuil + " %"],
            ["Par module", "La note retenue, le nombre de tentatives et l'état : non commencé, en cours ou atteint"],
            ["Historique", "Toutes vos tentatives : date, évaluation, numéro, durée, score, état" + (tri ? ", trimestre" : "")]]) +
          (tri ? "<p>Chaque trimestre repart de zéro pour la note retenue. Votre historique, lui, garde tout.</p>" : "") },
      { id: "resultats", titre: "Télécharger votre relevé de notes",
        html: ol(["Ouvrez <strong>Mon relevé de notes</strong> et choisissez l'année.",
                  "Vérifiez le relevé : une ligne par module, une colonne par trimestre, puis le détail de chaque tentative (jour, numéro, état, note).",
                  "Cliquez sur <strong>Télécharger en PDF</strong> et choisissez Enregistrer au format PDF dans la fenêtre d'impression."]) +
          ul(["Le relevé est annuel. Il porte les emplacements des signatures et un QR code qui reprend son contenu.", "Il vaut avec les signatures apposées."]) },
      { id: "badges", titre: "Gagner et accepter un badge", html: BADGES.html.replace(/chapitre/g, "module").replace("la fiche du module et, s'il en a, ses labs", "la fiche du module")
          .replace(/<div class="encadre"><strong>Badge signé<\/strong>.*<\/div>$/, note("Badge de formation continue", "Le badge se calcule à partir de votre tableau de bord, dès la fin de chaque fiche. Il ne porte pas de QR code.")) },
      { id: "attestations", titre: "Accepter et imprimer une attestation de module",
        html: "<p>L'attestation d'un module est acquise dès que sa note retenue" + (tri ? " pour le trimestre" : "") + " atteint " + seuil + " %. Elle se calcule à partir de votre tableau de bord, sans attendre personne.</p>" +
          ol(["Ouvrez le menu <strong>Mes attestations</strong>. Une attestation obtenue porte la mention « obtenue, à accepter ».",
              "Cliquez sur <strong>Accepter cette attestation</strong>, vérifiez votre nom, puis confirmez.",
              "Cliquez sur <strong>Afficher et imprimer</strong>, puis sur <strong>Imprimer ou enregistrer en PDF</strong>. Choisissez A4 paysage, marges « aucune », arrière-plans activés."]) +
          ul(["L'attestation porte un numéro, un QR code qui reprend son contenu et les signatures prévues par l'organisme.", tri ? "Chaque trimestre ouvre une nouvelle attestation pour chaque module." : "Elle reste acquise une fois obtenue."]) },
      ORGANISER,
      CHANGER,
      MOTDEPASSE,
      LANGUE,
      { id: "affichage", titre: "Régler l'affichage", html: "<p>Dans <strong>Paramètres</strong>, rubrique Affichage, choisissez Clair, Sombre ou Automatique.</p>" },
      PRATIQUES,
      { id: "pannes", titre: "Problèmes fréquents",
        html: tab(["Ce que vous voyez", "Que faire"], [
          ["« Matricule ou mot de passe incorrect »", "Vérifiez les majuscules du mot de passe et la touche Verr. Maj."],
          ["« Trop d'essais infructueux »", "Attendez le délai indiqué avant de réessayer."],
          ["« Navigateur incompatible »", "Utilisez Edge, Chrome ou Firefox dans une version récente."],
          ["La page montre une ancienne version", "Appuyez sur Ctrl+F5 pour recharger complètement la page."],
          ["Le bouton Réviser n'ouvre rien", "Autorisez les fenêtres surgissantes pour cette adresse, puis cliquez de nouveau."],
          ["Mon nouveau mot de passe est refusé", "Vous êtes sur un autre appareil ou un autre navigateur, ou vous avez vidé le navigateur. Utilisez le mot de passe remis par votre formateur."],
          ["Mes tentatives ont disparu", "Vous avez changé de navigateur, d'appareil ou de dossier, ou vidé le navigateur. Importez votre dernier contexte de session dans Paramètres."],
          ["Le relevé en PDF est coupé", "Dans la fenêtre d'impression, choisissez A4 portrait et activez les graphiques d'arrière-plan."]]) }
    ];
  }
  // sigle : sigle du cours, pour nommer le dossier conseillé à la racine du disque ; fc : réglages de formation continue
  // Cours académiques (cours.yaml « academique ») : mêmes écrans que la formation continue, règles du 30/11/2026.
  function academique(fc) {
    var n = fc.tentatives || 3, seuil = fc.seuil || 60;
    var base = formationContinue(Object.assign({}, fc, { periode: "tout", reviser: "livre", livre: fc.livre || "le livre du cours" }));
    var R = {
      ecran: { id: "ecran", titre: "Découvrir l'écran",
        html: tab(["Menu", "Ce que vous y trouvez"], [
          ["Mes évaluations", "Une table par partie du cours : la fiche de chaque chapitre (boutons <strong>Réviser</strong>, <strong>Commencer</strong>, <strong>Clore le chapitre</strong>, <strong>Regarder la correction</strong>), les labs, puis l'examen de la partie"],
          ["Ma progression", "Votre tableau de bord : chapitres et parties clos, note de chaque partie, note des ateliers, composantes de la note du semestre, explication du calcul et historique"],
          ["Mon relevé de notes", "Le relevé semestriel, provisoire tant que des notes manquent, à télécharger en PDF"]]
          .concat(fc.labs_formateur ? [["Mes labs à remettre", "L'export de vos labs pour l'enseignant et l'import de sa correction"]] : []).concat([
          ["Mes badges", "Un badge par chapitre, à accepter"],
          ["Mes attestations", "Une attestation par partie close, à accepter, afficher et imprimer"]])
          .concat(fc.ressources ? [["Ressources du cours", "Le livre du cours et les présentations, à lire en ligne ou à télécharger"]] : []).concat([
          ["Mode d'emploi", "Cette page"], ["Paramètres", "Votre compte, le changement de navigateur, l'affichage"], ["Se déconnecter", "Ferme votre session sur cet appareil"]])) },
      fiche: { id: "fiche", titre: "Passer une fiche de questions",
        html: ol(["Dans <strong>Mes évaluations</strong>, repérez la fiche du chapitre et cliquez sur <strong>Commencer</strong>.",
                  "Une fenêtre indique le numéro de la tentative (sur " + n + ") et la durée. Cliquez sur OK : la minuterie démarre.",
                  "Répondez : cochez une proposition pour un QCM, choisissez Vrai ou Faux, ou tapez le mot manquant.",
                  "Cliquez sur <strong>Enregistrer et terminer</strong>. Votre note s'affiche, sans la correction."]) +
          tab(["Situation", "Ce qui se passe"], [
            ["Vous cliquez sur Enregistrer et terminer", "La tentative est notée. Seule la note s'affiche"],
            ["Vous cliquez sur Quitter sans enregistrer", "Vous pouvez reprendre tant que le délai court"],
            ["Le temps s'écoule pendant que vous travaillez", "La tentative est terminée et notée automatiquement"],
            ["Le délai expire alors que vous aviez quitté", "La tentative est close et compte pour 0"]]) +
          ul(["Chaque fiche se passe <strong>" + n + " fois au plus</strong>. Toutes vos tentatives sont enregistrées.",
              "Votre <strong>meilleure</strong> tentative est retenue. Une tentative abandonnée vaut 0.",
              "Les questions sont tirées au sort à chaque tentative.",
              "Une seule session peut être en cours à la fois."]) },
      progression: { id: "progression", titre: "Suivre votre progression",
        html: "<p>Le menu <strong>Ma progression</strong> se met à jour après chaque tentative.</p>" +
          tab(["Rubrique", "Ce qu'elle montre"], [
            ["Les chiffres clés", "Chapitres clos, parties closes, note des ateliers en pourcentage et sur 20"],
            ["Évolution des scores", "Vos dernières tentatives, avec le seuil de " + seuil + " %"],
            ["Par partie", "Pour chaque partie, le calcul de sa note, puis chaque chapitre et l'examen : note retenue, tentatives, état"],
            ["Note du semestre", "Les trois composantes (labs, ateliers, examen en salle) et la note provisoire"],
            ["Comment votre note est calculée", "Les règles de calcul, rappelées ci-dessous"],
            ["Historique", "Toutes vos tentatives : date, évaluation, numéro, durée, note, état"]]) }
    };
    var CLOTURE = { id: "cloture", titre: "Clore un chapitre et regarder sa correction",
      html: "<p>Un chapitre est <strong>clos</strong> de deux façons : automatiquement après sa " + n + "e tentative, ou quand vous cliquez sur <strong>Clore le chapitre</strong>. Vous pouvez vous arrêter dès la première tentative si sa note vous convient. La clôture est définitive.</p>" +
        ol(["Une fois le chapitre clos, le bouton <strong>Regarder la correction</strong> apparaît sur sa ligne.",
            "Cliquez dessus et confirmez. La correction de toutes vos tentatives s'affiche : juste ou à revoir, réponse attendue et explication.",
            "Prenez vos notes. Quand vous quittez la page, elle ne se rouvre plus."]) +
        note("Une seule consultation", "La correction se consulte une fois. Elle ne peut pas s'ouvrir pendant que vous composez l'examen d'une partie.") };
    var EXAMEN = { id: "examen", titre: "Passer l'examen d'une partie",
      html: "<p>Chaque partie du cours se termine par un examen. Il s'ouvre quand <strong>tous les chapitres de la partie sont clos</strong>, réussis ou non. Ses questions sont tirées de l'ensemble des chapitres de la partie.</p>" +
        ul(["L'examen se passe " + n + " fois au plus. La meilleure tentative est retenue.",
            "Il se clôt après la dernière tentative ou par le bouton <strong>Clore l'examen</strong>. La partie est alors close.",
            "Le prologue est à lui seul sa partie : il n'a pas d'examen et sa fiche vaut toute la partie."]) };
    var CALCUL = { id: "calcul", titre: "Comprendre le calcul de vos notes",
      html: ol(["Pour chaque fiche et chaque examen, la meilleure de vos " + n + " tentatives est retenue. Une tentative abandonnée vaut 0.",
                "Note d'une partie = 40 % de l'examen de la partie + 60 % de la moyenne de ses chapitres.",
                "Note des ateliers questions-réponses = moyenne des parties, chacune pondérée par son nombre de chapitres.",
                "Note du semestre = labs 20 % + ateliers 40 % + examen final en salle 40 %. Les labs et l'examen en salle sont notés par votre enseignant.",
                "Tout se calcule en pourcentage. Sur le relevé seulement, le pourcentage devient une note sur 20 : 60 % donne 10/20 et 100 % donne 20/20, soit (pourcentage − 20) / 4. En dessous de 20 %, la note est 0."]) +
        note("Exemple", "Examen à 70 %, chapitres à 80 % de moyenne : la partie vaut 0,4 × 70 + 0,6 × 80 = 76 %, soit 14/20 sur le relevé.") };
    var RELEVE = { id: "resultats", titre: "Télécharger votre relevé de notes",
      html: ol(["Ouvrez <strong>Mon relevé de notes</strong>.",
                "Vérifiez le relevé : la note de chaque partie, celle des ateliers, puis les trois composantes de la note du semestre et le détail par chapitre.",
                "Cliquez sur <strong>Télécharger en PDF</strong> et choisissez Enregistrer au format PDF dans la fenêtre d'impression."]) +
        ul(["Le relevé est semestriel : une matière par semestre.", "Il reste <strong>provisoire</strong> tant qu'une partie est ouverte ou que les notes de labs et d'examen en salle ne sont pas arrivées.",
            "Il porte la signature de l'enseignant et un QR code qui reprend son contenu."]) };
    var ATTEST = { id: "attestations", titre: "Accepter et imprimer une attestation de partie",
      html: "<p>Une attestation est remise pour chaque partie, à sa clôture, si la note de la partie atteint " + seuil + " %. Son niveau suit celui des badges : Acquis (" + seuil + " à 70 %), Validé (70 à 85 %), Maîtrise (85 à 95 %), Excellence (95 à 100 %).</p>" +
        ol(["Ouvrez le menu <strong>Mes attestations</strong>. Une attestation obtenue porte la mention « obtenue, à accepter ».",
            "Cliquez sur <strong>Accepter cette attestation</strong>, vérifiez votre nom, puis confirmez.",
            "Cliquez sur <strong>Afficher et imprimer</strong>, puis sur <strong>Imprimer ou enregistrer en PDF</strong>. Choisissez A4 paysage, marges « aucune », arrière-plans activés."]) };
    var BADGE = { id: "badges", titre: "Gagner et accepter un badge", html: BADGES.html.replace(/<div class="encadre"><strong>Badge signé<\/strong>.*<\/div>$/,
      note("Badge du cours", "Le badge d'un chapitre se calcule à partir de votre tableau de bord, dès qu'une tentative de sa fiche est notée. Seule la meilleure tentative compte.")) };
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
        .replace(/\{EXPORTS\}/g, fc ? "votre contexte de session" : ev ? "vos fichiers de synthèse, votre contexte de session" : "votre progression")
        .replace(/\{RECUS\}/g, ev ? "le fichier <code>resultats.js</code>" : "les fichiers du cours") };
    });
  }

  window.NS_AIDE = { page: page, brancher: brancher, apprenant: apprenant, outils: { ol: ol, ul: ul, tab: tab, note: note } };
})();
