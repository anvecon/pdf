/**
 * Brazilian Portuguese (Português do Brasil) — machine-translated. Native speakers are welcome to review and
 * improve these strings; see ../README.md.
 */
import type { Messages } from '../types'

const ptBR = {
  // Toolbar
  open: 'Abrir',
  openTooltip: 'Abrir PDF (Ctrl+O)',
  openDialogTitle: 'Abrir PDF',
  save: 'Salvar',
  saveTooltip: 'Salvar (Ctrl+S)',
  saveAs: 'Salvar como',
  saveAsTooltip: 'Salvar como (Ctrl+Shift+S)',
  saveAsDialogTitle: 'Salvar como',
  toggleThumbnails: 'Mostrar/ocultar miniaturas',
  prevPage: 'Página anterior',
  nextPage: 'Próxima página',
  pageInput: 'Número da página',
  pageOf: '/ {total}',
  pageCount: { one: '{count} página', other: '{count} páginas' },
  zoomOut: 'Diminuir zoom (Ctrl+-)',
  zoomIn: 'Aumentar zoom (Ctrl++)',
  fitWidth: 'Ajustar à largura da página (Ctrl+0)',
  rotate: 'Girar visualização',
  find: 'Localizar (Ctrl+F)',
  settings: 'Configurações',

  // Thumbnail sidebar
  thumbnails: 'Miniaturas',
  thumbnailPage: 'Página {page}',

  // Find bar
  findPlaceholder: 'Pesquisar no documento…',
  findPrev: 'Anterior (Shift+Enter)',
  findNext: 'Próximo (Enter)',
  findClose: 'Fechar (Esc)',
  findSearching: 'Pesquisando…',
  findNoResults: 'Nenhum resultado',
  findCount: '{current} / {total}',
  findMatches: { one: '{count} resultado', other: '{count} resultados' },

  // Empty state, drag & drop
  emptyTitle: 'Abra um arquivo PDF',
  emptyHint: 'Arraste e solte um arquivo aqui ou pressione Ctrl+O.',
  dropHere: 'Solte o arquivo PDF',
  loading: 'Carregando…',

  // Settings dialog
  language: 'Idioma',
  languageSystem: 'Idioma do sistema ({language})',
  close: 'Fechar',

  // Editing and view menu
  undo: 'Desfazer (Ctrl+Z)',
  redo: 'Refazer (Ctrl+Y)',
  rotateLeft: 'Girar para a esquerda: páginas selecionadas ou a página atual',
  rotateRight: 'Girar para a direita: páginas selecionadas ou a página atual',
  viewMenu: 'Exibir',
  pageLayout: 'Layout da página',
  layoutSingle: 'Página única',
  layoutTwo: 'Duas páginas lado a lado',
  layoutFour: 'Quatro páginas',
  coverPage: 'Capa separada',
  rotateViewHint: 'Apenas na tela; o arquivo não é alterado',

  // Page selection
  selectionCount: { one: '{count} página selecionada', other: '{count} páginas selecionadas' },
  clearSelection: 'Limpar seleção (Esc)',

  // Unsaved changes dialog
  unsavedTitle: 'Alterações não salvas',
  unsavedMessage: 'Deseja salvar as alterações em “{name}”?',
  dontSave: 'Não salvar',
  cancel: 'Cancelar',

  // Notifications and errors
  saved: 'Salvo: {name}',
  untitled: 'Sem título.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'Não foi possível abrir o arquivo',
  errorOpenNamed: 'Não foi possível abrir {name}',
  errorSave: 'Não foi possível salvar',
  errorEdit: 'Não foi possível aplicar a alteração',
  errorDropNotPdf: 'Escolha um arquivo .pdf.',
  errorPassword: 'Este PDF é protegido por senha; senhas ainda não são suportadas.',
  errorInvalid: 'Arquivo PDF inválido ou corrompido.',
  errorNotPdf: 'Somente arquivos .pdf são suportados.',
  errorNotFile: 'Não é um arquivo válido.',
  errorTooLarge: 'O arquivo é muito grande.',
  errorInvalidData: 'Dados inválidos.'
} satisfies Messages

export default ptBR
