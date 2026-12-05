/**
 * Simplified Chinese (简体中文) — machine-translated. Native speakers are welcome to review and
 * improve these strings; see ../README.md.
 */
import type { Messages } from '../types'

const zhCN = {
  // Toolbar
  open: '打开',
  openTooltip: '打开 PDF (Ctrl+O)',
  openDialogTitle: '打开 PDF',
  save: '保存',
  saveTooltip: '保存 (Ctrl+S)',
  saveAs: '另存为',
  saveAsTooltip: '另存为 (Ctrl+Shift+S)',
  saveAsDialogTitle: '另存为',
  toggleThumbnails: '显示/隐藏缩略图',
  prevPage: '上一页',
  nextPage: '下一页',
  pageInput: '页码',
  pageOf: '/ {total}',
  pageCount: { other: '共 {count} 页' },
  zoomOut: '缩小 (Ctrl+-)',
  zoomIn: '放大 (Ctrl++)',
  fitWidth: '适合页宽 (Ctrl+0)',
  rotate: '旋转视图',
  find: '查找 (Ctrl+F)',
  settings: '设置',

  // Thumbnail sidebar
  thumbnails: '缩略图',
  thumbnailPage: '第 {page} 页',

  // Find bar
  findPlaceholder: '在文档中查找…',
  findPrev: '上一个 (Shift+Enter)',
  findNext: '下一个 (Enter)',
  findClose: '关闭 (Esc)',
  findSearching: '正在查找…',
  findNoResults: '无结果',
  findCount: '{current} / {total}',
  findMatches: { other: '{count} 个结果' },

  // Empty state, drag & drop
  emptyTitle: '打开 PDF 文件',
  emptyHint: '将文件拖放到此处，或按 Ctrl+O 打开。',
  dropHere: '松开鼠标以打开 PDF 文件',
  loading: '正在加载…',

  // Settings dialog
  language: '语言',
  languageSystem: '系统语言（{language}）',
  close: '关闭',

  // Editing and view menu
  undo: '撤销 (Ctrl+Z)',
  redo: '重做 (Ctrl+Y)',
  rotateLeft: '向左旋转：所选页面或当前页',
  rotateRight: '向右旋转：所选页面或当前页',
  viewMenu: '视图',
  pageLayout: '页面布局',
  layoutSingle: '单页',
  layoutTwo: '双页并排',
  layoutFour: '四页',
  coverPage: '封面单独显示',
  rotateViewHint: '仅改变显示，不修改文件',

  // Page selection
  selectionCount: { other: '已选择 {count} 页' },
  clearSelection: '取消选择 (Esc)',

  // Unsaved changes dialog
  unsavedTitle: '未保存的更改',
  unsavedMessage: '是否保存对“{name}”的更改？',
  dontSave: '不保存',
  cancel: '取消',

  // Notifications and errors
  saved: '已保存：{name}',
  untitled: '未命名.pdf',
  errorDetail: '{message}：{detail}',
  errorOpen: '无法打开文件',
  errorOpenNamed: '无法打开 {name}',
  errorSave: '无法保存',
  errorEdit: '无法应用更改',
  errorDropNotPdf: '请选择 .pdf 文件。',
  errorPassword: '此 PDF 受密码保护；暂不支持密码。',
  errorInvalid: 'PDF 文件无效或已损坏。',
  errorNotPdf: '仅支持 .pdf 文件。',
  errorNotFile: '不是有效的文件。',
  errorTooLarge: '文件过大。',
  errorInvalidData: '数据无效。'
} satisfies Messages

export default zhCN
