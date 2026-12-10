'use client'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { Editor } from '@tiptap/core'

const aiChatPreviewPluginKey = new PluginKey('ai-chat-preview')

export interface AIChatPreview {
  from: number
  to: number
  original: string
  replacement: string
  asBlocks?: boolean
}

interface AIChatPreviewPluginState {
  preview: AIChatPreview | null
  decorations: DecorationSet
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const previewStorage = (editor: Editor) => (editor.storage as any).aiChatPreview as {
  preview: AIChatPreview | null
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    aiChatPreview: {
      previewAIChatChange: (preview: AIChatPreview) => ReturnType
      acceptAIChatPreview: () => ReturnType
      clearAIChatPreview: () => ReturnType
    }
  }
}

interface DiffSegment {
  type: 'equal' | 'remove' | 'add'
  text: string
}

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
      if (tokens.length > 0 && /^\s+$/.test(tokens[tokens.length - 1])) tokens[tokens.length - 1] += ch
      else tokens.push(ch)
    } else {
      buf += ch
    }
  }
  if (buf) tokens.push(buf)
  return tokens
}

function computeDiff(original: string, replacement: string): DiffSegment[] {
  const a = tokenize(original)
  const b = tokenize(replacement)
  const m = a.length, n = b.length
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0))
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])

  const raw: DiffSegment[] = []
  let i = m, j = n
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) { raw.push({ type: 'equal', text: a[i - 1] }); i--; j-- }
    else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) { raw.push({ type: 'add', text: b[j - 1] }); j-- }
    else { raw.push({ type: 'remove', text: a[i - 1] }); i-- }
  }
  raw.reverse()

  const segments: DiffSegment[] = []
  for (const seg of raw) {
    if (segments.length && segments[segments.length - 1].type === seg.type) segments[segments.length - 1].text += seg.text
    else segments.push({ ...seg })
  }
  return segments
}

function buildDecorations(preview: AIChatPreview | null, stateDoc: ProseMirrorNode) {
  if (!preview) return DecorationSet.empty
  const diff = computeDiff(preview.original, preview.replacement)
  const decos: Decoration[] = []
  let pos = preview.from

  for (const seg of diff) {
    if (seg.type === 'equal') {
      pos += seg.text.length
    } else if (seg.type === 'remove') {
      decos.push(Decoration.inline(pos, pos + seg.text.length, { class: 'ai-chat-remove' }))
      pos += seg.text.length
    } else {
      decos.push(Decoration.widget(pos, () => {
        const element = document.createElement(preview.asBlocks ? 'div' : 'span')
        element.className = preview.asBlocks ? 'ai-chat-add ai-chat-add-block' : 'ai-chat-add'
        element.textContent = seg.text
        return element
      }, { side: 1 }))
    }
  }

  return DecorationSet.create(stateDoc, decos)
}

export const AIChatPreviewExtension = Extension.create<
  Record<string, never>,
  { preview: AIChatPreview | null }
>({
  name: 'aiChatPreview',
  priority: 1000,

  addStorage() {
    return { preview: null }
  },

  addCommands() {
    return {
      previewAIChatChange:
        (preview) =>
        ({ editor }) => {
          previewStorage(editor).preview = preview
          editor.view.dispatch(editor.state.tr.setMeta(aiChatPreviewPluginKey, { preview }))
          return true
        },
      acceptAIChatPreview:
        () =>
        ({ editor, tr, dispatch }) => {
          const preview = previewStorage(editor).preview
          if (!preview) return false
          if (dispatch) {
            if (preview.asBlocks && preview.from === preview.to) {
              const paragraphs = preview.replacement
                .split(/\n+/)
                .map((text) => text.trim())
                .filter(Boolean)
                .map((text) => editor.schema.nodes.paragraph.create(null, editor.schema.text(text)))
              if (paragraphs.length) tr.insert(preview.from, Fragment.fromArray(paragraphs))
            } else {
              tr.replaceWith(preview.from, preview.to, editor.schema.text(preview.replacement))
            }
            dispatch(tr.setMeta(aiChatPreviewPluginKey, { preview: null }))
          }
          previewStorage(editor).preview = null
          return true
        },
      clearAIChatPreview:
        () =>
        ({ editor }) => {
          previewStorage(editor).preview = null
          editor.view.dispatch(editor.state.tr.setMeta(aiChatPreviewPluginKey, { preview: null }))
          return true
        },
    }
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => {
        if (previewStorage(this.editor).preview) return this.editor.commands.acceptAIChatPreview()
        return false
      },
      Escape: () => {
        if (previewStorage(this.editor).preview) return this.editor.commands.clearAIChatPreview()
        return false
      },
    }
  },

  addProseMirrorPlugins() {
    const plugin: Plugin<AIChatPreviewPluginState> = new Plugin({
      key: aiChatPreviewPluginKey,
      state: {
        init(): AIChatPreviewPluginState {
          return { preview: null, decorations: DecorationSet.empty }
        },
        apply(tr, prev, _oldState, newState): AIChatPreviewPluginState {
          const meta = tr.getMeta(aiChatPreviewPluginKey)
          if (meta !== undefined) {
            const preview = meta.preview as AIChatPreview | null
            return { preview, decorations: buildDecorations(preview, newState.doc) }
          }
          if (tr.docChanged) {
            const mappedPreview = prev.preview
              ? {
                  ...prev.preview,
                  from: tr.mapping.map(prev.preview.from),
                  to: tr.mapping.map(prev.preview.to),
                }
              : null
            return {
              preview: mappedPreview,
              decorations: prev.decorations.map(tr.mapping, tr.doc),
            }
          }
          return prev
        },
      },
      props: {
        decorations(state) {
          return plugin.getState(state)?.decorations ?? DecorationSet.empty
        },
      },
    })
    return [plugin]
  },
})
