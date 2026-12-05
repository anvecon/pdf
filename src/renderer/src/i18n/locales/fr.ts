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

  // Notifications and errors
  saved: 'Enregistré : {name}',
  untitled: 'Sans titre.pdf',
  errorDetail: '{message} : {detail}',
  errorOpen: 'Impossible d’ouvrir le fichier',
  errorOpenNamed: 'Impossible d’ouvrir {name}',
  errorSave: 'Échec de l’enregistrement',
  errorDropNotPdf: 'Veuillez choisir un fichier .pdf.',
  errorPassword: 'Ce PDF est protégé par un mot de passe ; les mots de passe ne sont pas encore pris en charge.',
  errorInvalid: 'Fichier PDF non valide ou endommagé.',
  errorNotPdf: 'Seuls les fichiers .pdf sont pris en charge.',
  errorNotFile: 'Ce n’est pas un fichier valide.',
  errorTooLarge: 'Le fichier est trop volumineux.',
  errorInvalidData: 'Données non valides.'
} satisfies Messages

export default fr
