# Recettes

Mon carnet de recettes : une appli web installable (iPad, Android, PC) qui marche aussi hors ligne.

**Ouvrir l'appli : https://vincentferrand-alt.github.io/Recettes/**

## Installer l'appli

- **iPad (Safari)** : ouvrir le lien → bouton Partager → « Sur l'écran d'accueil ».
- **Android / Galaxy Fold (Chrome)** : ouvrir le lien → ⋮ → « Installer l'application ».
  Une fois installée, l'appli apparaît dans le menu « Partager » : partage une page de recette depuis Chrome et elle s'importe toute seule.
- **PC (Chrome ou Edge)** : ouvrir le lien → icône d'installation à droite de la barre d'adresse.

## Synchroniser entre appareils

Les recettes sont enregistrées dans ce dépôt (`data/recipes.json`, photos dans `images/`).
Pour que l'appli puisse y écrire, chaque appareil a besoin d'un jeton GitHub (une seule fois) :

1. Ouvrir https://github.com/settings/personal-access-tokens/new
2. Nom « Recettes », expiration la plus longue proposée.
3. *Repository access* → *Only select repositories* → **Recettes**.
4. *Permissions* → *Add permissions* → chercher **contents**, le cocher, puis choisir **Read and write**.
5. *Generate token*, copier, puis le coller dans l'appli : ⚙️ Réglages → « Jeton d'accès ».

Sans jeton, l'appli fonctionne quand même, mais les ajouts restent sur l'appareil (bouton « Exporter » dans les réglages).

## Ajouter une recette

Bouton **Ajouter** :
- **L'écrire** : formulaire simple (un ingrédient par ligne, une étape par ligne, `## Titre` pour une sous-partie).
- **Depuis un lien** : tout site qui publie ses recettes au format standard [schema.org/Recipe](https://schema.org/Recipe) (Marmiton, 750g, Cuisine AZ, Jow, BBC Good Food, etc.).
- **Coller du texte** : l'appli repère titre, « Ingrédients » et « Préparation ».
- **Importer un fichier** : Paprika (`.paprikarecipes`), Mealie / Tandoor (`.json`), page web enregistrée (`.html`), sauvegarde de cette appli.

## Liste de courses

Sur une recette : « 🛒 Ajouter aux courses » (quantités ajustées au nombre de portions). La liste est rangée par rayon, partagée entre tous les appareils connectés (`data/courses.json`), et se coche au magasin.

## Valeurs nutritionnelles

Dans « Modifier », le bouton « ⚡ Calculer depuis les ingrédients » estime calories, glucides, protéines et lipides avec la table [Ciqual de l'Anses](https://ciqual.anses.fr/) (licence ouverte Etalab, fichier `data/ciqual.json`). Chaque aliment reconnu et chaque poids peut être corrigé.

## Photos

- « Changer la photo » sur une recette : appareil photo, galerie, ou recherche de photos libres de droits (Openverse, Wikimedia Commons).
- Une recette sans photo reçoit automatiquement une photo réelle libre de droits à la prochaine publication (script `scripts/default-photos.mjs`), avec l'auteur et la licence affichés sur la photo.

## Publication

Chaque modification du dépôt republie l'appli via GitHub Actions (`.github/workflows/pages.yml`).
Réglage requis une fois : *Settings → Pages → Source : GitHub Actions*.

Recettes d'origine importées depuis Notion (base « Repas » du planificateur de repas).
