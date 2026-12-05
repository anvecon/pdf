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
  errorInvalidData: '無効なデータです。',

  // Print dialog
  print: '印刷',
  printTooltip: '印刷 (Ctrl+P)',
  printDialogTitle: '印刷',
  printPrinter: 'プリンター',
  printPrinterDefault: '{name}（既定）',
  printNoPrinters: 'プリンターが見つかりません',
  printLoadingPrinters: 'プリンターを検索中…',
  printCopies: '部数',
  printCollate: '部単位で印刷',
  printPages: 'ページ',
  printRangeAll: 'すべてのページ',
  printRangeCurrent: '現在のページ（{page}）',
  printRangeSelection: '選択したページ（{pages}）',
  printRangeCustom: 'ページ指定',
  printRangePlaceholder: '例: 1-3, 5, 8-',
  printRangeErrorEmpty: '印刷するページを入力してください',
  printRangeErrorSyntax: '無効な入力: 「{token}」',
  printRangeErrorOutOfRange: '範囲外のページ: 「{token}」（1–{total}）',
  printPaper: '用紙サイズ',
  printPaperPrinter: 'プリンターの既定（{paper}）',
  printPaperPrinterUnknown: 'プリンターの既定',
  printScale: '倍率',
  printScaleFit: '用紙に合わせる',
  printScaleShrink: '大きいページを縮小',
  printScaleActual: '実際のサイズ（100%）',
  printScaleCustom: 'カスタム',
  printScalePercent: '倍率（%）',
  printOrientation: '向き',
  printOrientationAuto: '自動（ページごと）',
  printOrientationPortrait: '縦',
  printOrientationLandscape: '横',
  printColorMode: 'カラー',
  printColor: 'カラー',
  printGrayscale: 'グレースケール',
  printDuplex: '両面印刷',
  printDuplexSimplex: '片面',
  printDuplexLong: '長辺とじ',
  printDuplexShort: '短辺とじ',
  printDuplexUnsupported: 'このプリンターは両面印刷に対応していない可能性があります。',
  printPreview: 'プレビュー',
  printPaperSizeMm: '{width} × {height} mm',
  printSheetCount: { other: '{count} 枚' },
  printClipped: 'ページの一部が用紙からはみ出し、印刷されません。',
  printPreparing: '{total} ページ中 {current} ページ目を準備中…',
  printSending: 'プリンターに送信中…',
  printSystemDialog: 'システムダイアログ…',
  printSystemDialogTooltip: 'Windows の印刷ダイアログで印刷（プリンター固有の設定）',
  printButton: '印刷',
  printError: '印刷に失敗しました: {message}',
  printSent: 'プリンターに送信しました: {printer}',
  printErrInvalid: '印刷設定が無効です',
  printErrPrinterNotFound: 'プリンターが見つかりません',
  printErrLoad: '印刷用に文書を準備できませんでした',
  printErrFailed: '印刷に失敗しました',
  printErrBusy: '別の印刷ジョブを送信中です'
} satisfies Messages

export default ja
