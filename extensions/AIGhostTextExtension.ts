'use client'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Editor } from '@tiptap/core'

const ghostPluginKey = new PluginKey('ai-ghost-text')

// Typed accessor to avoid TS errors on editor.storage dynamic keys
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ghostStorage = (editor: Editor) => (editor.storage as any).aiGhostText as {
  ghost: string
  hasSuggestion: boolean
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    aiGhostText: {
      acceptGhostText: () => ReturnType
      clearGhostText: () => ReturnType
    }
  }
}

/* ── CJK-aware text helpers ── */
const HAS_CJK = /[\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef]/
const hasCJK = (text: string): boolean => HAS_CJK.test(text)

/**
 * Count "content units" — handles both English (space-separated words)
 * and Chinese (each CJK character ≈ 0.5 word).
 */
const countUnits = (text: string): number => {
  if (!text.trim()) return 0
  if (hasCJK(text)) {
    const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length
    const eng = text.replace(/[\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef]/g, ' ')
      .trim().split(/\s+/).filter(Boolean).length
    return Math.ceil(cjk * 0.5) + eng
  }
  return text.trim().split(/\s+/).filter(Boolean).length
}

/**
 * Trim prediction to max length — character-based for CJK, word-based for English.
 */
const trimPrediction = (text: string, maxWords: number): string => {
  if (hasCJK(text)) {
    // For CJK, allow ~2 characters per "word unit"
    return text.slice(0, maxWords * 3)
  }
  return text.split(' ').slice(0, maxWords).join(' ')
}

export const AIGhostTextExtension = Extension.create<
  {
    backendUrl: string
    debounceMs: number
    minWords: number
    maxWords: number
    onStatusChange?: (status: 'idle' | 'loading' | 'ready') => void
  },
  { ghost: string; hasSuggestion: boolean }
>({
  name: 'aiGhostText',

  addOptions() {
    return {
      backendUrl: '',
      debounceMs: 200,
      minWords: 5,
      maxWords: 20,
    }
  },

  addStorage() {
    return { ghost: '', hasSuggestion: false }
  },

  addCommands() {
    return {
      acceptGhostText:
        () =>
        ({ editor, commands }) => {
          const store = ghostStorage(editor)
          const ghost = store.ghost
          if (!ghost) return false
          commands.insertContent(ghost)
          store.ghost = ''
          store.hasSuggestion = false
          this.options.onStatusChange?.('idle')
          editor.view.dispatch(editor.state.tr.setMeta(ghostPluginKey, { ghost: '' }))
          return true
        },
      clearGhostText:
        () =>
        ({ editor }) => {
          const store = ghostStorage(editor)
          store.ghost = ''
          store.hasSuggestion = false
          this.options.onStatusChange?.('idle')
          editor.view.dispatch(editor.state.tr.setMeta(ghostPluginKey, { ghost: '' }))
          return true
        },
    }
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => {
        if (ghostStorage(this.editor).hasSuggestion) {
          return this.editor.commands.acceptGhostText()
        }
        return false
      },
      Escape: () => {
        if (ghostStorage(this.editor).hasSuggestion) {
          return this.editor.commands.clearGhostText()
        }
        return false
      },
    }
  },

  addProseMirrorPlugins() {
    const ext = this

    let debounceTimer: ReturnType<typeof setTimeout> | null = null
    let abortController: AbortController | null = null

    const clearGhost = (view: Parameters<NonNullable<Plugin['spec']['view']>>[0]) => {
      const store = ghostStorage(ext.editor)
      if (!store.ghost && !store.hasSuggestion) return // already clean
      store.ghost = ''
      store.hasSuggestion = false
      ext.options.onStatusChange?.('idle')
      view.dispatch(view.state.tr.setMeta(ghostPluginKey, { ghost: '' }))
    }

    const normalizePrediction = (raw: string) => {
      const compact = raw.replace(/\s+/g, ' ').trim()
      if (!compact) return ''
      return trimPrediction(compact, ext.options.maxWords)
    }

    const plugin: Plugin = new Plugin({
      key: ghostPluginKey,

      state: {
        init() {
          return { ghost: '', decorations: DecorationSet.empty }
        },
        apply(tr, prev, _oldState, newState) {
          const meta = tr.getMeta(ghostPluginKey)
          const ghost = meta?.ghost ?? prev.ghost

          if (!ghost) {
            return { ghost: '', decorations: DecorationSet.empty }
          }

          const { from } = newState.selection
          const deco = Decoration.widget(from, () => {
            const span = document.createElement('span')
            span.className = 'ghost-text'
            span.textContent = ghost
            return span
          })

          return {
            ghost,
            decorations: DecorationSet.create(newState.doc, [deco]),
          }
        },
      },

      props: {
        decorations(state) {
          return plugin.getState(state)?.decorations ?? DecorationSet.empty
        },
      },

      view() {
        return {
          update(view, prevState) {
            const docChanged = !view.state.doc.eq(prevState.doc)
            const selChanged = !view.state.selection.eq(prevState.selection)

            // ── FIX: If selection changed without doc change (user clicked
            //    elsewhere, arrow-keyed, etc.) → clear ghost text immediately ──
            if (!docChanged && selChanged) {
              const prevGhost = plugin.getState(prevState)?.ghost ?? ''
              if (prevGhost) {
                clearGhost(view)
                abortController?.abort()
                if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null }
              }
              return
            }

            if (!docChanged) return

            // Cancel existing ghost text on any edit
            const prevGhost = plugin.getState(prevState)?.ghost ?? ''
            if (prevGhost) clearGhost(view)
            abortController?.abort()
            ext.options.onStatusChange?.('idle')

            if (debounceTimer) clearTimeout(debounceTimer)
            debounceTimer = setTimeout(async () => {
              const { state } = view
              if (!state.selection.empty) return

              const text = state.doc.textContent
              // Lower threshold: 5 chars for CJK, 10 for English
              const minChars = hasCJK(text) ? 5 : 10
              if (text.trim().length < minChars) return

              ext.options.onStatusChange?.('loading')
              abortController = new AbortController()

              try {
                const apiKey =
                  typeof window !== 'undefined'
                    ? localStorage.getItem('tabwrite_api_key') ?? ''
                    : ''

                const tone =
                  typeof window !== 'undefined'
                    ? localStorage.getItem('tabwrite_ai_tone') ?? ''
                    : ''

                // Domain-specific tones need more context for accurate suggestions
                const isDomain = ['legal','medical','business','tech','science'].includes(tone)
                const ctxLen = isDomain ? 3000 : 500

                const res = await fetch(`${ext.options.backendUrl}/api/predict`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    ...(apiKey ? { 'X-API-Key': apiKey } : {}),
                  },
                  body: JSON.stringify({ text: text.slice(-ctxLen), tone }),
                  signal: abortController.signal,
                })

                if (!res.ok || !res.body) return

                const reader = res.body.getReader()
                const decoder = new TextDecoder()
                let accumulated = ''

                while (true) {
                  const { done, value } = await reader.read()
                  if (done) break
                  accumulated += decoder.decode(value, { stream: true })

                  const normalized = normalizePrediction(accumulated)
                  const units = countUnits(normalized)

                  if (units < ext.options.minWords) continue

                  const store = ghostStorage(ext.editor)
                  store.ghost = normalized
                  store.hasSuggestion = true
                  ext.options.onStatusChange?.('ready')
                  view.dispatch(view.state.tr.setMeta(ghostPluginKey, { ghost: normalized }))
                }

                const finalGhost = ghostStorage(ext.editor).ghost
                const finalUnits = countUnits(finalGhost)
                if (finalUnits < ext.options.minWords) {
                  clearGhost(view)
                }
              } catch (e: unknown) {
                if (e instanceof Error && e.name !== 'AbortError') {
                  console.error('[AIGhostText]', e.message)
                }
                clearGhost(view)
              }
            }, ext.options.debounceMs)
          },
          destroy() {
            if (debounceTimer) clearTimeout(debounceTimer)
            abortController?.abort()
          },
        }
      },
    })

    return [plugin]
  },
})
