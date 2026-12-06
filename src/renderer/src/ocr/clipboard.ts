/**
 * Copies text in the sandboxed renderer: the async Clipboard API (allowed for the focused app
 * page without a permission prompt), else the classic execCommand fallback. No IPC is needed.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const active = document.activeElement as HTMLElement | null
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    // Inside a modal dialog only its subtree is interactive: put the helper there.
    const host = document.querySelector('dialog[open]') ?? document.body
    host.appendChild(area)
    area.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    area.remove()
    active?.focus?.({ preventScroll: true })
    return ok
  }
}
