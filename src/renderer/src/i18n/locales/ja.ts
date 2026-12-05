/**
 * Japanese (日本語) — machine-translated. Native speakers are welcome to review and
 * improve these strings; see ../README.md.
 */
import type { Messages } from '../types'

const ja = {
  // Toolbar
  open: '開く',
  openTooltip: 'PDF を開く (Ctrl+O)',
  openDialogTitle: 'PDF を開く',
  save: '保存',
  saveTooltip: '上書き保存 (Ctrl+S)',
  saveAs: '名前を付けて保存',
  saveAsTooltip: '名前を付けて保存 (Ctrl+Shift+S)',
  saveAsDialogTitle: '名前を付けて保存',
  toggleThumbnails: 'サムネイルの表示/非表示',
  prevPage: '前のページ',
  nextPage: '次のページ',
  pageInput: 'ページ番号',
  pageOf: '/ {total}',
  pageCount: { other: '{count} ページ' },
  zoomOut: '縮小 (Ctrl+-)',
  zoomIn: '拡大 (Ctrl++)',
  fitWidth: 'ページ幅に合わせる (Ctrl+0)',
  rotate: '表示を回転',
  find: '検索 (Ctrl+F)',
  settings: '設定',

  // Thumbnail sidebar
  thumbnails: 'サムネイル',
  thumbnailPage: '{page} ページ',

  // Find bar
  findPlaceholder: '文書内を検索…',
  findPrev: '前へ (Shift+Enter)',
  findNext: '次へ (Enter)',
  findClose: '閉じる (Esc)',
  findSearching: '検索中…',
  findNoResults: '見つかりません',
  findCount: '{current} / {total}',
  findMatches: { other: '{count} 件' },

  // Empty state, drag & drop
  emptyTitle: 'PDF ファイルを開く',
  emptyHint: 'ここにファイルをドラッグ＆ドロップするか、Ctrl+O を押してください。',
  dropHere: 'PDF ファイルをドロップ',
  loading: '読み込み中…',

  // Settings dialog
  language: '言語',
  languageSystem: 'システムの言語（{language}）',
  close: '閉じる',

  // Editing and view menu
  undo: '元に戻す (Ctrl+Z)',
  redo: 'やり直し (Ctrl+Y)',
  rotateLeft: '左に回転：選択したページまたは現在のページ',
  rotateRight: '右に回転：選択したページまたは現在のページ',
  viewMenu: '表示',
  pageLayout: 'ページレイアウト',
  layoutSingle: '単一ページ',
  layoutTwo: '見開き (2 ページ)',
  layoutFour: '4 ページ',
  coverPage: '表紙を単独で表示',
  rotateViewHint: '表示のみ。ファイルは変更されません',

  // Page selection
  selectionCount: { other: '{count} ページを選択中' },
  clearSelection: '選択を解除 (Esc)',

  // Unsaved changes dialog
  unsavedTitle: '未保存の変更',
  unsavedMessage: '「{name}」への変更を保存しますか？',
  dontSave: '保存しない',
  cancel: 'キャンセル',

  // Notifications and errors
  saved: '保存しました: {name}',
  untitled: '無題.pdf',
  errorDetail: '{message}: {detail}',
  errorOpen: 'ファイルを開けませんでした',
  errorOpenNamed: '{name} を開けませんでした',
  errorSave: '保存できませんでした',
  errorEdit: '変更を適用できませんでした',
  errorDropNotPdf: '.pdf ファイルを選択してください。',
  errorPassword: 'この PDF はパスワードで保護されています。パスワードにはまだ対応していません。',
  errorInvalid: '無効または破損した PDF ファイルです。',
  errorNotPdf: '.pdf ファイルのみ対応しています。',
  errorNotFile: '有効なファイルではありません。',
  errorTooLarge: 'ファイルが大きすぎます。',
  errorInvalidData: '無効なデータです。'
} satisfies Messages

export default ja
