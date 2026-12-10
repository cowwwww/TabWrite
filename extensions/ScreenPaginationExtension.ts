'use client'

import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export interface ScreenPageBreak {
  pos: number
  height: number
  offset?: number
  label?: string
}

interface PaginationPluginState {
  breaks: ScreenPageBreak[]
  decorations: DecorationSet
}

const screenPaginationPluginKey = new PluginKey('screen-pagination')

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    screenPagination: {
      setScreenPageBreaks: (breaks: ScreenPageBreak[]) => ReturnType
    }
  }
}

function buildDecorations(breaks: ScreenPageBreak[], doc: Parameters<typeof DecorationSet.create>[0]) {
  return DecorationSet.create(doc, breaks.map((pageBreak, index) => (
    Decoration.widget(pageBreak.pos, () => {
      const spacer = document.createElement('div')
      spacer.className = 'page-flow-spacer'
      spacer.setAttribute('aria-hidden', 'true')
      spacer.style.setProperty('--page-flow-height', `${pageBreak.height}px`)
      spacer.style.setProperty('--page-flow-offset', `${pageBreak.offset ?? 0}px`)
      if (pageBreak.label) spacer.setAttribute('data-label', pageBreak.label)
      return spacer
    }, { side: -1, key: `page-flow-${index}` })
  )))
}

export const ScreenPaginationExtension = Extension.create({
  name: 'screenPagination',

  addCommands() {
    return {
      setScreenPageBreaks:
        (breaks) =>
        ({ editor }) => {
          editor.view.dispatch(editor.state.tr.setMeta(screenPaginationPluginKey, { breaks }))
          return true
        },
    }
  },

  addProseMirrorPlugins() {
    const plugin: Plugin<PaginationPluginState> = new Plugin<PaginationPluginState>({
      key: screenPaginationPluginKey,
      state: {
        init() {
          return { breaks: [], decorations: DecorationSet.empty }
        },
        apply(tr, previous, _oldState, newState) {
          const meta = tr.getMeta(screenPaginationPluginKey)
          if (meta !== undefined) {
            const breaks = meta.breaks as ScreenPageBreak[]
            return { breaks, decorations: buildDecorations(breaks, newState.doc) }
          }
          if (tr.docChanged && previous.breaks.length > 0) {
            const breaks = previous.breaks.map((pageBreak) => ({
              ...pageBreak,
              pos: tr.mapping.map(pageBreak.pos),
            }))
            return { breaks, decorations: buildDecorations(breaks, newState.doc) }
          }
          return previous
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
