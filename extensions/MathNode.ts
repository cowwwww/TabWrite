'use client'
import { Node, mergeAttributes } from '@tiptap/core'
import katex from 'katex'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    mathBlock: {
      insertMathBlock: (latex?: string) => ReturnType
    }
  }
}

export const MathNode = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      latex: { default: '' },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="math-block"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'math-block',
        class: 'math-node',
      }),
    ]
  },

  addCommands() {
    return {
      insertMathBlock:
        (latex = '') =>
        ({ tr, dispatch, editor }) => {
          const nodeType = editor.schema.nodes.mathBlock
          if (!nodeType) return false
          const node = nodeType.create({ latex })
          if (dispatch) {
            const { from } = tr.selection
            // Insert the math block and a trailing paragraph so cursor has somewhere to go
            tr.replaceSelectionWith(node)
            // Add an empty paragraph after if there isn't one
            const $pos = tr.doc.resolve(Math.min(from + 1, tr.doc.content.size))
            const after = $pos.nodeAfter
            if (!after || after.type.name === 'mathBlock') {
              const paragraph = editor.schema.nodes.paragraph.create()
              tr.insert(from + node.nodeSize, paragraph)
            }
          }
          return true
        },
    }
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      const dom = document.createElement('div')
      dom.classList.add('math-node')
      dom.setAttribute('data-type', 'math-block')
      dom.contentEditable = 'false'

      const renderMath = (latex: string) => {
        if (!latex) {
          dom.innerHTML =
            '<em class="math-placeholder">Double-click to add equation</em>'
          return
        }
        try {
          dom.innerHTML = katex.renderToString(latex, {
            displayMode: true,
            throwOnError: false,
            output: 'html',
          })
        } catch {
          dom.innerHTML = `<pre class="math-fallback">${latex}</pre>`
        }
      }

      renderMath(node.attrs.latex)

      dom.addEventListener('dblclick', () => {
        const newLatex = prompt('Edit LaTeX equation:', node.attrs.latex)
        if (newLatex !== null && typeof getPos === 'function') {
          editor
            .chain()
            .focus()
            .command(({ tr }) => {
              const pos = getPos()
              if (typeof pos === 'number') {
                tr.setNodeMarkup(pos, undefined, { ...node.attrs, latex: newLatex })
              }
              return true
            })
            .run()
        }
      })

      return {
        dom,
        update(updatedNode) {
          if (updatedNode.type.name !== 'mathBlock') return false
          renderMath(updatedNode.attrs.latex)
          return true
        },
      }
    }
  },
})
