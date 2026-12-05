import type { AnveconApi } from '../shared/api'

declare global {
  interface Window {
    api: AnveconApi
  }
}

export {}
