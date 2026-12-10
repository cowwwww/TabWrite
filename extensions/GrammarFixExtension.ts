'use client'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Editor } from '@tiptap/core'

const grammarPluginKey = new PluginKey('grammar-fix')

export interface GrammarSuggestion {
  from: number
  to: number
  original: string
  corrected: string
}

interface GrammarPluginState {
  suggestion: GrammarSuggestion | null
  decorations: DecorationSet
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const grammarStorage = (editor: Editor) => (editor.storage as any).grammarFix as {
  suggestion: GrammarSuggestion | null
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    grammarFix: {
      applyGrammarFix: () => ReturnType
      clearGrammarFix: () => ReturnType
    }
  }
}

// Sentence-ending punctuation (English + Chinese + more)
const SENTENCE_END_RE = /[.?!。？！；;]\s*$/
// Capture last complete sentence (English + Chinese)
const SENTENCE_EXTRACT_RE = /(?:^|[.!?。？！；;]\s*)([^.!?。？！；;]+[.!?。？！；;])\s*$/

/* ── Character / word-aware diff for grammar preview ── */
interface DiffSegment {
  type: 'equal' | 'remove' | 'add'
  text: string
}

/**
 * Tokenize text into diffable units:
 *  - Each CJK character is its own token (Chinese has no spaces)
 *  - Consecutive Latin / digit chars form one token (English words)
 *  - Whitespace tokens are preserved
 */
const CJK_RANGE = /[\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef]/
function tokenize(text: string): string[] {
  const tokens: string[] = []
  let buf = ''
  for (const ch of text) {
    if (CJK_RANGE.test(ch)) {
      if (buf) { tokens.push(buf); buf = '' }
      tokens.push(ch)
    } else if (/\s/.test(ch)) {
      if (buf) { tokens.push(buf); buf = '' }
      // Merge consecutive whitespace
      if (tokens.length > 0 && /^\s+$/.test(tokens[tokens.length - 1])) {
        tokens[tokens.length - 1] += ch
      } else {
        tokens.push(ch)
      }
    } else {
      // Latin / digit / punctuation – accumulate as a word
      buf += ch
    }
  }
  if (buf) tokens.push(buf)
  return tokens
}

function computeWordDiff(original: string, corrected: string): DiffSegment[] {
  const a = tokenize(original)
  const b = tokenize(corrected)

  // LCS-based diff
  const m = a.length, n = b.length
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0))
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])

  const raw: { type: 'equal' | 'remove' | 'add'; text: string }[] = []
  let i = m, j = n
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      raw.push({ type: 'equal', text: a[i - 1] })
      i--; j--
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      raw.push({ type: 'add', text: b[j - 1] })
      j--
    } else {
      raw.push({ type: 'remove', text: a[i - 1] })
      i--
    }
  }
  raw.reverse()

  // Merge consecutive segments of same type
  const segments: DiffSegment[] = []
  for (const seg of raw) {
    if (segments.length > 0 && segments[segments.length - 1].type === seg.type) {
      segments[segments.length - 1].text += seg.text
    } else {
      segments.push({ ...seg })
    }
  }
  return segments
}

export const GrammarFixExtension = Extension.create<
  {
    backendUrl: string
    onSuggestionChange?: (suggestion: GrammarSuggestion | null) => void
  },
  { suggestion: GrammarSuggestion | null }
>({
  name: 'grammarFix',

  addOptions() {
    return { backendUrl: '' }
  },

  addStorage() {
    return { suggestion: null }
  },

  addCommands() {
    return {
      applyGrammarFix:
        () =>
        ({ editor, tr, dispatch }) => {
          const suggestion = grammarStorage(editor).suggestion
          if (!suggestion) return false
          if (dispatch) {
            const { from, to, corrected } = suggestion
            tr.replaceWith(from, to, editor.schema.text(corrected))
            dispatch(tr)
          }
          grammarStorage(editor).suggestion = null
          this.options.onSuggestionChange?.(null)
          editor.view.dispatch(
            editor.state.tr.setMeta(grammarPluginKey, { suggestion: null }),
          )
          return true
        },
      clearGrammarFix:
        () =>
        ({ editor }) => {
          grammarStorage(editor).suggestion = null
          this.options.onSuggestionChange?.(null)
          editor.view.dispatch(
            editor.state.tr.setMeta(grammarPluginKey, { suggestion: null }),
          )
          return true
        },
    }
  },

  addKeyboardShortcuts() {
    return {
      // ── Use SPACE to accept grammar/phrasing improvement ──
      Space: () => {
        if (grammarStorage(this.editor).suggestion) {
          return this.editor.commands.applyGrammarFix()
        }
        return false
      },
      Escape: () => {
        if (grammarStorage(this.editor).suggestion) {
          return this.editor.commands.clearGrammarFix()
        }
        return false
      },
    }
  },

  addProseMirrorPlugins() {
    const ext = this
    let lastCheckedKey = ''
    let debounceTimer: ReturnType<typeof setTimeout> | null = null
    let abortController: AbortController | null = null

    const plugin: Plugin = new Plugin({
      key: grammarPluginKey,

      state: {
        init(): GrammarPluginState {
          return { suggestion: null, decorations: DecorationSet.empty }
        },
        apply(tr, prev, _old, newState): GrammarPluginState {
          const meta = tr.getMeta(grammarPluginKey)
          if (meta !== undefined) {
            const suggestion = meta.suggestion as GrammarSuggestion | null
            if (!suggestion) return { suggestion: null, decorations: DecorationSet.empty }

            // Build diff-aware decorations
            const diff = computeWordDiff(suggestion.original, suggestion.corrected)
            const decos: Decoration[] = []
            let pos = suggestion.from

            for (let idx = 0; idx < diff.length; idx++) {
              const seg = diff[idx]
              const prevType = idx > 0 ? diff[idx - 1].type : null
              const nextType = idx < diff.length - 1 ? diff[idx + 1].type : null

              if (seg.type === 'equal') {
                pos += seg.text.length
              } else if (seg.type === 'remove') {
                // If this remove is part of a replacement (followed by add),
                // collapse it visually and let the ghost text take over
                const isReplacement = nextType === 'add'
                decos.push(Decoration.inline(pos, pos + seg.text.length, {
                  class: isReplacement ? 'grammar-remove grammar-replaced' : 'grammar-remove',
                }))
                pos += seg.text.length
              } else if (seg.type === 'add') {
                const isReplacement = prevType === 'remove'
                decos.push(Decoration.widget(pos, () => {
                  const span = document.createElement('span')
                  span.className = isReplacement ? 'grammar-add grammar-replacement' : 'grammar-add'
                  span.textContent = seg.text
                  return span
                }, { side: 0 }))
              }
            }

            return {
              suggestion,
              decorations: DecorationSet.create(newState.doc, decos),
            }
          }
          if (tr.docChanged) {
            const mapped = prev.decorations.map(tr.mapping, tr.doc)
            const mappedSuggestion = prev.suggestion
              ? {
                  ...prev.suggestion,
                  from: tr.mapping.map(prev.suggestion.from),
                  to: tr.mapping.map(prev.suggestion.to),
                }
              : null
            return { suggestion: mappedSuggestion, decorations: mapped }
          }
          return prev
        },
      },

      props: {
        decorations(state) {
          return plugin.getState(state)?.decorations ?? DecorationSet.empty
        },
      },

      view() {
        const clearSuggestion = (view: Parameters<NonNullable<Plugin['spec']['view']>>[0]) => {
          grammarStorage(ext.editor).suggestion = null
          ext.options.onSuggestionChange?.(null)
          view.dispatch(view.state.tr.setMeta(grammarPluginKey, { suggestion: null }))
        }

        const getSentenceAtCursor = (view: Parameters<NonNullable<Plugin['spec']['view']>>[0]) => {
          const { state } = view
          const { $from } = state.selection
          if (!state.selection.empty) return null

          const textBeforeCursor = $from.parent.textContent.slice(0, $from.parentOffset)
          if (!textBeforeCursor) return null
          if (!SENTENCE_END_RE.test(textBeforeCursor)) return null

          const sentenceMatch = textBeforeCursor.match(SENTENCE_EXTRACT_RE)
          if (!sentenceMatch) return null

          const sentence = sentenceMatch[1].trim()
          if (sentence.length < 3) return null

          const sentenceStartInBlock = textBeforeCursor.lastIndexOf(sentence)
          if (sentenceStartInBlock < 0) return null

          const from = $from.start() + sentenceStartInBlock
          const to = from + sentence.length

          return { sentence, from, to }
        }

        return {
          update(view, prevState) {
            const docChanged = !view.state.doc.eq(prevState.doc)
            if (!docChanged) return

            // Clear pending requests on any edit
            if (grammarStorage(ext.editor).suggestion) {
              clearSuggestion(view)
            }
            abortController?.abort()

            const candidate = getSentenceAtCursor(view)
            if (!candidate) return

            const sentenceKey = `${candidate.from}:${candidate.to}:${candidate.sentence}`
            if (sentenceKey === lastCheckedKey) return

            if (debounceTimer) clearTimeout(debounceTimer)
            debounceTimer = setTimeout(async () => {
              try {
                const apiKey =
                  typeof window !== 'undefined'
                    ? localStorage.getItem('tabwrite_api_key') ?? ''
                    : ''

                const tone =
                  typeof window !== 'undefined'
                    ? localStorage.getItem('tabwrite_ai_tone') ?? ''
                    : ''

                abortController = new AbortController()
                const res = await fetch(`${ext.options.backendUrl}/api/grammar`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    ...(apiKey ? { 'X-API-Key': apiKey } : {}),
                  },
                  body: JSON.stringify({ sentence: candidate.sentence, tone }),
                  signal: abortController.signal,
                })
                if (!res.ok) return

                const { corrected } = (await res.json()) as { corrected: string }
                if (!corrected || corrected === candidate.sentence) {
                  lastCheckedKey = sentenceKey
                  return
                }

                // Grammar found a correction — clear ghost text if active so grammar shows
                try { ext.editor.commands.clearGhostText() } catch { /* noop */ }

                const suggestion: GrammarSuggestion = {
                  from: candidate.from,
                  to: candidate.to,
                  original: candidate.sentence,
                  corrected,
                }
                grammarStorage(ext.editor).suggestion = suggestion
                ext.options.onSuggestionChange?.(suggestion)
                view.dispatch(view.state.tr.setMeta(grammarPluginKey, { suggestion }))
                lastCheckedKey = sentenceKey
              } catch (e) {
                if (e instanceof Error && e.name !== 'AbortError') {
                  console.error('[GrammarFix]', e)
                }
              }
            }, 300)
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
