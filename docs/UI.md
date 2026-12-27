# Ecrans

Interface en francais, responsive (usage telephone possible), theme clair par defaut.

## Connexion
Nom, mot de passe, bouton Se connecter. Message generique en cas d'echec. Message de verrouillage temporaire apres 5 echecs.

## Structure
Barre du haut : nom de l'app, onglets Dashboard / Prompt / Couple, etat de la derniere synchronisation (pastille verte, orange si plus de 36 h), deconnexion.

## Dashboard
Grille de cartes (1 colonne sur mobile, 2 a 3 sur bureau). Chaque carte : titre, valeur ou graphique, periode, menu (modifier, supprimer, voir les transactions). Glisser-deposer ou boutons haut/bas pour reordonner. Bouton Ajouter une carte (ouvre Prompt). Etat vide : message et bouton.

## Prompt
Editeur de texte avec mentions : # tags, @ periode, / categories, + comptes, > beneficiaires, menu de suggestions filtre pendant la frappe. Sous l'editeur : choix du type de carte (stat, barres, courbe, anneau, tableau). Bouton Generer, puis apercu de la carte, phrase decrivant la spec, JSON deplie sur demande, boutons Enregistrer et Modifier. Zone Question libre avec reponse, spec utilisee et bouton Epingler.

## Detail des transactions
Panneau lateral : liste (date, beneficiaire, categorie, compte, montant, tags), tri, total en pied de liste, pagination de 50.

## Couple
Parametres (salaires, regle), contribution du mois, depenses communes (ajout, part, payeur), remboursements de tiers, historique.

## Etats communs
Chargement (squelette), erreur lisible avec bouton Reessayer, mode DEMO signale par un bandeau.

## Apports (J16)

L'écran initial Couple affiche les virements du mois civil suivant, le ratio salarial en anneau et une fenêtre de modification des salaires. Le budget retenu est modifiable et le détail des moyennes s'ouvre sur demande. Les avances personnelles du mois courant peuvent être ajoutées ou supprimées. Le suivi historique des dépenses et remboursements est masqué dans l'interface.

Chaque personne peut confirmer son virement. Le montant confirmé reste visible et tout écart après modification des apports est affiché. Une confirmation peut être annulée.
