# Cahier des charges : répartition des apports (J14)

Statut : v1.1 à valider. Ce jalon met à jour l'onglet Couple (J11). Il ne crée aucune écriture dans Actual (lecture seule, hors exception J12 de synchronisation bancaire).

## 1. Objectif

Chaque mois, Lucas et Mathilde virent chacun une somme depuis leur compte individuel vers le compte commun. L'application calcule combien chacun doit virer, en partant de la moyenne des dépenses des trois derniers mois et du ratio des salaires. Elle tient compte des virements déjà faits et du reste de l'argent sur le compte.

## 2. Périmètre

Dans le périmètre :
- Salaires modifiables et persistants, bouton Calculer.
- Ratio des salaires et apport de chacun.
- Moyenne des dépenses par catégorie sur les 3 derniers mois civils complets, avec tableau de détail.
- Prise en compte des apports déjà versés et détection du mois concerné.
- Déduction du reste du mois dernier des apports (bouton « Déduire le solde courant »).

Hors périmètre (v1) :
- Aucun virement ni aucune écriture dans Actual.
- L'épargne n'est pas gérée : aucun bouton ni montant d'épargne.
- Pas de lissage des dépenses annuelles.
- Un seul ratio, appliqué à toutes les catégories.
- La Pocket Revolut n'est pas suivie.
- Les reports entre partenaires de J11 ne sont pas intégrés au calcul (voir points ouverts).

## 3. Relation avec J11

L'onglet Couple est mis à jour :
- La section Apports devient la vue principale.
- Les salaires saisis servent aux deux fonctions (une seule source, `salaryACents` et `salaryBCents` de J11).
- Le champ « charges communes du mois » de J11 n'est plus saisi à la main pour les apports : il est calculé depuis Actual.
- Le suivi des dépenses communes, des créances de tiers et des reports de J11 reste disponible sous la section Apports, sans changement de contrat.

## 4. Définitions

- Personne A : Lucas par défaut. Personne B : Mathilde par défaut. Les prénoms sont configurables.
- Compte commun : le seul compte suivi dans Actual, choisi dans les paramètres.
- Apport : transaction positive du compte commun classée dans la catégorie « Income Lucas » (apport de A) ou « Income Mathilde » (apport de B). Les deux catégories sont choisies dans les paramètres, et l'application les présélectionne si elle trouve ces noms exacts.
- Dépense : transaction négative du compte commun, hors catégories exclues et hors catégories d'apport. Un remboursement (montant positif dans une catégorie de dépense) vient en déduction de sa catégorie.
- Cycle de versement du mois M : fenêtre allant du jour `cycleStartDay` du mois M-1 au jour précédent du même jour du mois M. Par défaut `cycleStartDay` = 20, soit du 20 de M-1 au 19 de M. Un apport daté dans cette fenêtre compte pour le mois M. Ce découpage reflète des virements faits vers la fin du mois précédent, le loyer partant le 1er.
- Mois cible : mois M dont le cycle contient la date du jour (fuseau Europe/Paris).

## 5. Paramètres persistants

Stockés dans la table `settings` (clé `apports`, JSON validé par Zod) :

| Paramètre | Défaut | Règle |
|---|---|---|
| `nameA`, `nameB` | Lucas, Mathilde | 1 à 40 caractères |
| `salaryACents`, `salaryBCents` | vides | entiers positifs ou nuls, au moins un > 0 (partagés avec J11) |
| `commonAccountId` | aucun | identifiant d'un compte Actual existant |
| `incomeCategoryAId`, `incomeCategoryBId` | catégories « Income Lucas » et « Income Mathilde » si elles existent | identifiants de catégories Actual existants et distincts |
| `excludedCategoryIds` | liste vide | catégories de dépense ignorées (virements internes, revenus autres) |
| `cycleStartDay` | 20 | entier de 2 à 28 |

Sans `commonAccountId` ou sans catégories d'apport, l'écran affiche un message invitant à configurer ces paramètres et désactive le calcul.

## 6. Règles de calcul

Tous les montants sont en centimes entiers. Les calculs utilisent des `BigInt`, comme `shared/src/couple.ts`.

### 6.1 Ratio

`ratioB = salaryB / (salaryA + salaryB)`. Le ratio s'affiche en pourcentage avec deux décimales (exemple 66,67 % et 33,33 %).

### 6.2 Base de dépenses

1. Prendre les 3 mois civils complets précédant le mois civil en cours (le mois en cours est exclu).
2. Somme des dépenses par catégorie et par mois (remboursements déduits), puis moyenne par catégorie sur les mois disponibles.
3. Moyenne arrondie au centime le plus proche (demi vers l'extérieur).
4. S'il y a moins de 3 mois de données, utiliser ceux disponibles et afficher « moyenne sur N mois ». Sans aucun mois, afficher « Pas assez de données » et désactiver le calcul.
5. Les catégories de `excludedCategoryIds` et les deux catégories d'apport sont ignorées. Les dépenses sans catégorie sont regroupées dans « Sans catégorie ».

### 6.3 Répartition

- Total des dépenses moyennes `T`.
- Part de B = `floor(T × salaryB / (salaryA + salaryB))`. Part de A = `T − part de B` (le centime résiduel revient à A).
- Détail par catégorie : même ratio. Les parts de B par catégorie sont arrondies par la méthode du plus fort reste, de sorte que la somme des lignes égale exactement la part de B affichée. Le total des parts de A égale donc la part de A affichée.

### 6.4 Apports déjà versés et mois cible

1. Pour chaque personne, sommer les transactions positives de sa catégorie d'apport, datées dans le cycle du mois cible.
2. Reste à verser = `max(0, dû − versé)`.
3. Si les deux restes valent 0, le statut est « À jour pour le mois M ». L'écran affiche alors les montants du cycle suivant en information (mois M+1), sans apports versés.
4. Un apport supérieur au dû est affiché comme un surplus. Il n'est pas redistribué automatiquement.

### 6.5 Reste du mois dernier

Le but est de distinguer l'argent déjà viré ce mois-ci de l'argent resté du mois précédent.

```
reste = solde actuel du compte commun
      + dépenses du mois cible déjà débitées (date ≥ 1er du mois M, ≤ aujourd'hui)
      - apports versés dans le cycle du mois cible
```

- Le solde actuel est celui du compte commun à la date du jour, sans les transactions futures.
- Si `reste ≤ 0`, rien n'est proposé et un message l'indique. Si `reste` est négatif, afficher l'écart avec l'avertissement « le solde est inférieur aux apports versés : une dépense du mois précédent ou un virement manque ».
- Le reste est réparti selon le ratio des salaires, avec la même règle d'arrondi (centime résiduel à A).

### 6.6 Déduction du reste

Le bouton « Déduire le solde courant » est un interrupteur, désactivé par défaut. Une fois activé, le `dû` de chacun diminue de sa part du reste, et le résultat ne descend jamais sous 0. Désactivé, les apports restent calculés sur la seule base de dépenses. L'épargne n'est pas traitée.

## 7. Exemple chiffré

Lucas gagne 2 000 €, Mathilde 1 000 €. Moyenne des dépenses sur 3 mois : Loyer 900 €, Courses 600 €, Autres 300 €, soit 1 800 €.

| Catégorie | Moyenne | Part Lucas | Part Mathilde |
|---|---|---|---|
| Loyer | 900,00 € | 600,00 € | 300,00 € |
| Courses | 600,00 € | 400,00 € | 200,00 € |
| Autres | 300,00 € | 200,00 € | 100,00 € |
| Total | 1 800,00 € | 1 200,00 € | 600,00 € |

Reste du mois dernier : 90 €, soit 60 € pour Lucas et 30 € pour Mathilde. Avec « Déduire le solde courant », les apports dus deviennent 1 140 € et 570 €. Si Lucas a déjà versé 1 140 € et Mathilde 300 € dans leurs catégories Income, il reste 0 € à verser pour Lucas et 270 € pour Mathilde. Quand les deux restes valent 0, le statut passe à « À jour » et le mois suivant s'affiche.

## 8. Interface (français)

Section Apports de l'onglet Couple :
1. Champs « Salaire de Lucas » et « Salaire de Mathilde », préremplis avec les valeurs enregistrées, et bouton Calculer. Calculer enregistre les salaires, puis affiche le ratio.
2. Bloc résultat : mois cible, statut, apport dû, versé et reste à verser pour chacun, moyenne sur N mois.
3. Bouton Détail : affiche dans la même page le tableau Catégorie, Moyenne, Part Lucas, Part Mathilde, avec une ligne de total.
4. Bloc Reste du mois dernier : montant, répartition, et bouton « Déduire le solde courant ».
5. Panneau Paramètres : prénoms, compte commun, catégories d'apport, catégories exclues, jour de début de cycle.

Exigences d'accessibilité et d'ergonomie : champs étiquetés, valeurs au format français, états de chargement et d'erreur annoncés, usage sur mobile.

## 9. API (contrats à ajouter à `docs/CONTRATS.md`)

Tous les endpoints exigent la session, et les écritures le jeton CSRF.

- `GET /api/apports/settings` renvoie les paramètres ou `null`. `PUT /api/apports/settings` enregistre les paramètres complets.
- `GET /api/apports/summary?deduct=true|false` (défaut `false`) renvoie :
  `{ month, status: 'due' | 'up_to_date', ratio: { aBp, bBp }, averageMonths, totalCents, due: { aCents, bCents }, paid: { aCents, bCents }, remaining: { aCents, bCents }, surplus: { aCents, bCents }, leftover: { cents, shareACents, shareBCents, warning? }, detail: [{ categoryId, label, averageCents, shareACents, shareBCents }], nextCycle? }`.
- Erreurs : 400 `VALIDATION`, 404 si le compte commun ou une catégorie d'apport est introuvable, 503 `ACTUAL_UNAVAILABLE` avec le message public habituel.

Côté serveur, ajouter à l'interface `ActualClient` une lecture du solde d'un compte (méthode `getAccountBalance` du SDK). `read-only.test.ts`, `OPERATIONS.md` et `AGENTS.md` doivent l'autoriser explicitement comme lecture seule.

## 10. Sécurité et confidentialité

- Aucune donnée de ce jalon n'est envoyée au LLM.
- Les erreurs renvoyées ne contiennent ni texte interne ni donnée financière. Les journaux n'enregistrent aucun montant.

## 11. Tests automatiques

- Calcul : exemples du paragraphe 7, propriété « la somme des parts égale le total et le détail égale les apports » (fast-check), arrondis aux centimes, mois manquants (1, 2 ou 3 mois), absence de données.
- Cycle : dates limites (19, 20, 28, 1er), passage de décembre à janvier et années bissextiles, fuseau Europe/Paris.
- Apports : reconnaissance par catégorie Income, apport en surplus, cycle complet et passage à « À jour », catégories d'apport exclues de la base de dépenses.
- Reste : solde avec dépenses déjà débitées, apports déjà versés, solde négatif, répartition selon le ratio, interrupteur de déduction sans valeur négative.
- API : authentification, CSRF, validation Zod, indisponibilité d'Actual, absence de lecture d'écriture dans le SDK.
- Interface : parcours Playwright en mode démo (saisie des salaires, calcul, détail, déduction), avec fixtures inventées et catégories Income.

## 12. Vérifications humaines

1. Comparer la moyenne par catégorie avec les rapports d'Actual sur les 3 derniers mois.
2. Vérifier que les virements des catégories « Income Lucas » et « Income Mathilde » sont bien reconnus sur le vrai compte commun.
3. Vérifier le reste du mois dernier avec le solde réel, avant puis après un virement.
4. Valider avec Mathilde le ratio, l'arrondi et le principe de répartition.
5. Valider le jour de début de cycle sur un mois complet (loyer le 1er).

## 13. Points ouverts

- Reports J11 : décider s'ils doivent s'ajouter aux apports dus dans une version ultérieure.
- Transactions positives hors catégories d'apport et hors catégories de dépense (revenus divers sans catégorie) : actuellement ignorées. À confirmer après essai sur le vrai budget.
- Dépenses annuelles (assurances, impôts) : non lissées en v1.
- Épargne : exclue de cette version.
