/**
 * French (Français) — machine-translated. Native speakers are welcome to review and
 * improve these strings; see ../README.md.
 */
import type { Messages } from '../types'

// French typography: a no-break space ( ) goes before ":" and ";".
const fr = {
  // Toolbar
  open: 'Ouvrir',
  openTooltip: 'Ouvrir un PDF (Ctrl+O)',
  openDialogTitle: 'Ouvrir un PDF',
  save: 'Enregistrer',
  saveTooltip: 'Enregistrer (Ctrl+S)',
  saveAs: 'Enregistrer sous',
  saveAsTooltip: 'Enregistrer sous (Ctrl+Maj+S)',
  saveAsDialogTitle: 'Enregistrer sous',
  toggleThumbnails: 'Afficher/masquer les miniatures',
  prevPage: 'Page précédente',
  nextPage: 'Page suivante',
  pageInput: 'Numéro de page',
  pageOf: '/ {total}',
  pageCount: { one: '{count} page', other: '{count} pages' },
  zoomOut: 'Zoom arrière (Ctrl+-)',
  zoomIn: 'Zoom avant (Ctrl++)',
  fitWidth: 'Ajuster à la largeur (Ctrl+0)',
  rotate: 'Faire pivoter la vue',
  find: 'Rechercher (Ctrl+F)',
  settings: 'Paramètres',

  // Thumbnail sidebar
  thumbnails: 'Miniatures',
  thumbnailPage: 'Page {page}',

  // Find bar
  findPlaceholder: 'Rechercher dans le document…',
  findPrev: 'Précédent (Maj+Entrée)',
  findNext: 'Suivant (Entrée)',
  findClose: 'Fermer (Échap)',
  findSearching: 'Recherche…',
  findNoResults: 'Aucun résultat',
  findCount: '{current} / {total}',
  findMatches: { one: '{count} résultat', other: '{count} résultats' },

  // Empty state, drag & drop
  emptyTitle: 'Ouvrez un fichier PDF',
  emptyHint: 'Glissez-déposez un fichier ici ou appuyez sur Ctrl+O.',
  dropHere: 'Déposez le fichier PDF',
  loading: 'Chargement…',

  // Settings dialog
  language: 'Langue',
  languageSystem: 'Langue du système ({language})',
  close: 'Fermer',

  // Editing and view menu
  undo: 'Annuler (Ctrl+Z)',
  redo: 'Rétablir (Ctrl+Y)',
  rotateLeft: 'Faire pivoter à gauche : pages sélectionnées ou page actuelle',
  rotateRight: 'Faire pivoter à droite : pages sélectionnées ou page actuelle',
  viewMenu: 'Affichage',
  pageLayout: 'Disposition des pages',
  layoutSingle: 'Une page',
  layoutTwo: 'Deux pages côte à côte',
  layoutFour: 'Quatre pages',
  coverPage: 'Page de couverture seule',
  rotateViewHint: 'Affichage uniquement ; le fichier n’est pas modifié',

  // Page selection
  selectionCount: { one: '{count} page sélectionnée', other: '{count} pages sélectionnées' },
  clearSelection: 'Effacer la sélection (Échap)',

  // Unsaved changes dialog
  unsavedTitle: 'Modifications non enregistrées',
  unsavedMessage: 'Enregistrer les modifications apportées à « {name} » ?',
  dontSave: 'Ne pas enregistrer',
  cancel: 'Annuler',

  // Notifications and errors
  saved: 'Enregistré : {name}',
  untitled: 'Sans titre.pdf',
  errorDetail: '{message} : {detail}',
  errorOpen: 'Impossible d’ouvrir le fichier',
  errorOpenNamed: 'Impossible d’ouvrir {name}',
  errorSave: 'Échec de l’enregistrement',
  errorEdit: 'La modification n’a pas pu être appliquée',
  errorDropNotPdf: 'Veuillez choisir un fichier .pdf.',
  errorPassword: 'Ce PDF est protégé par un mot de passe ; les mots de passe ne sont pas encore pris en charge.',
  errorInvalid: 'Fichier PDF non valide ou endommagé.',
  errorNotPdf: 'Seuls les fichiers .pdf sont pris en charge.',
  errorNotFile: 'Ce n’est pas un fichier valide.',
  errorTooLarge: 'Le fichier est trop volumineux.',
  errorInvalidData: 'Données non valides.'
} satisfies Messages

export default fr
