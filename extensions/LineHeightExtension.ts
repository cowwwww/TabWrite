'use client'

import { Extension } from '@tiptap/core'
import type { EditorState, Transaction } from '@tiptap/pm/state'

const MIN_READABLE_LINE_HEIGHT = 1.15
const MAX_LINE_HEIGHT = 2.25

const normalizeLineHeight = (value: unknown) => {
  if (typeof value !== 'string') return null
  const matches = value.match(/\d*\.?\d+/g)
  const parsed = matches?.length
    ? Number.parseFloat(matches[matches.length - 1])
    : Number.parseFloat(value)
  if (!Number.isFinite(parsed)) return null
  return String(Math.min(Math.max(parsed, MIN_READABLE_LINE_HEIGHT), MAX_LINE_HEIGHT))
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    lineHeight: {
      setLineHeight: (lineHeight: string) => ReturnType
      unsetLineHeight: () => ReturnType
    }
  }
}

export const LineHeightExtension = Extension.create({
  name: 'lineHeight',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (element) => normalizeLineHeight(element.style.lineHeight?.replace(/['"]+/g, '')),
            renderHTML: (attributes) => {
              const lineHeight = normalizeLineHeight(attributes.lineHeight)
              if (!lineHeight) return {}
              return { style: `line-height: ${lineHeight}em` }
            },
          },
        },
      },
    ]
  },

  addCommands() {
    const updateLineHeight = (lineHeight: string | null) => ({ tr, state, dispatch }: {
      tr: Transaction
      state: EditorState
      dispatch?: (transaction: Transaction) => void
    }) => {
      const { selection } = state
      const normalized = lineHeight ? normalizeLineHeight(lineHeight) : null
      let changed = false
      if (selection.empty) {
        for (let depth = selection.$from.depth; depth > 0; depth -= 1) {
          const node = selection.$from.node(depth)
          if (!['paragraph', 'heading'].includes(node.type.name)) continue
          const pos = selection.$from.before(depth)
          if (node.attrs.lineHeight !== normalized) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, lineHeight: normalized })
            changed = true
          }
          break
        }
      }
      selection.ranges.forEach((range) => {
        state.doc.nodesBetween(range.$from.pos, range.$to.pos, (node, pos) => {
          if (!['paragraph', 'heading'].includes(node.type.name)) return
          if (node.attrs.lineHeight === normalized) return
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, lineHeight: normalized })
          changed = true
        })
      })
      if (changed && dispatch) dispatch(tr)
      return true
    }

    return {
      setLineHeight:
        (lineHeight) =>
        updateLineHeight(lineHeight),
      unsetLineHeight:
        () =>
        updateLineHeight(null),
    }
  },
})
