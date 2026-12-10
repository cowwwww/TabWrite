'use client'
import { Node, mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    resizableImage: {
      insertImage: (options: { src: string; alt?: string; width?: number; alignment?: string }) => ReturnType
      setImageAlignment: (alignment: 'left' | 'center' | 'right') => ReturnType
    }
  }
}

export const ResizableImage = Node.create({
  name: 'resizableImage',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: { default: null },
      alt: { default: '' },
      width: { default: null },
      alignment: { default: 'center' },
    }
  },

  parseHTML() {
    return [{ tag: 'figure[data-type="resizable-image"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'figure',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'resizable-image',
        class: 'image-wrapper',
      }),
      ['img', { src: HTMLAttributes.src, alt: HTMLAttributes.alt }],
    ]
  },

  addCommands() {
    return {
      insertImage:
        (options) =>
        ({ chain }) => {
          return chain()
            .insertContent({ type: this.name, attrs: options })
            .run()
        },
      setImageAlignment:
        (alignment) =>
        ({ tr, state, dispatch }) => {
          const { selection } = state
          const node = (selection as { node?: { type: { name: string }; attrs: Record<string, unknown> } }).node
          if (node?.type.name === this.name && dispatch) {
            tr.setNodeMarkup(selection.from, undefined, { ...node.attrs, alignment })
            dispatch(tr)
            return true
          }
          return false
        },
    }
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      const figure = document.createElement('figure')
      figure.classList.add('image-wrapper')
      figure.setAttribute('data-type', 'resizable-image')
      figure.style.textAlign = node.attrs.alignment || 'center'
      figure.contentEditable = 'false'

      const container = document.createElement('div')
      container.classList.add('image-resize-container')

      const img = document.createElement('img')
      img.src = node.attrs.src || ''
      img.alt = node.attrs.alt || ''
      img.draggable = false
      if (node.attrs.width) {
        img.style.width = `${node.attrs.width}px`
      } else {
        img.style.maxWidth = '100%'
      }

      // Resize handle (bottom-right corner)
      const handle = document.createElement('div')
      handle.classList.add('image-resize-handle')

      container.appendChild(img)
      container.appendChild(handle)
      figure.appendChild(container)

      // Alignment toolbar on click
      figure.addEventListener('click', () => {
        // Remove any existing alignment bar
        document.querySelectorAll('.image-align-bar').forEach((el) => el.remove())

        const bar = document.createElement('div')
        bar.className = 'image-align-bar'
        const alignments: Array<{ label: string; value: string }> = [
          { label: '◀', value: 'left' },
          { label: '◆', value: 'center' },
          { label: '▶', value: 'right' },
        ]
        alignments.forEach(({ label, value }) => {
          const btn = document.createElement('button')
          btn.textContent = label
          btn.title = `Align ${value}`
          btn.className = node.attrs.alignment === value ? 'active' : ''
          btn.addEventListener('click', (e) => {
            e.stopPropagation()
            if (typeof getPos === 'function') {
              const pos = getPos()
              if (typeof pos === 'number') {
                editor.chain().focus().command(({ tr }) => {
                  tr.setNodeMarkup(pos, undefined, { ...node.attrs, alignment: value })
                  return true
                }).run()
              }
            }
            bar.remove()
          })
          bar.appendChild(btn)
        })
        container.appendChild(bar)

        // Remove bar on outside click
        const removeBar = (e: MouseEvent) => {
          if (!bar.contains(e.target as globalThis.Node)) {
            bar.remove()
            document.removeEventListener('mousedown', removeBar)
          }
        }
        setTimeout(() => document.addEventListener('mousedown', removeBar), 0)
      })

      // Resize drag logic
      let startX = 0
      let startWidth = 0
      const onMouseDown = (e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        startX = e.clientX
        startWidth = img.offsetWidth

        const onMouseMove = (ev: MouseEvent) => {
          const dx = ev.clientX - startX
          img.style.width = `${Math.max(50, startWidth + dx)}px`
        }
        const onMouseUp = () => {
          document.removeEventListener('mousemove', onMouseMove)
          document.removeEventListener('mouseup', onMouseUp)
          if (typeof getPos === 'function') {
            const pos = getPos()
            if (typeof pos === 'number') {
              editor.chain().focus().command(({ tr }) => {
                tr.setNodeMarkup(pos, undefined, {
                  ...node.attrs,
                  width: img.offsetWidth,
                })
                return true
              }).run()
            }
          }
        }
        document.addEventListener('mousemove', onMouseMove)
        document.addEventListener('mouseup', onMouseUp)
      }
      handle.addEventListener('mousedown', onMouseDown)

      return {
        dom: figure,
        update(updatedNode) {
          if (updatedNode.type.name !== 'resizableImage') return false
          img.src = updatedNode.attrs.src || ''
          img.alt = updatedNode.attrs.alt || ''
          if (updatedNode.attrs.width) img.style.width = `${updatedNode.attrs.width}px`
          else img.style.maxWidth = '100%'
          figure.style.textAlign = updatedNode.attrs.alignment || 'center'
          return true
        },
      }
    }
  },

  // Handle paste and drop of images
  addProseMirrorPlugins() {
    const nodeName = this.name
    return [
      new Plugin({
        key: new PluginKey('image-paste-drop'),
        props: {
          handleDOMEvents: {
            drop: (view, event) => {
              const dragEvent = event as DragEvent
              const files = dragEvent.dataTransfer?.files
              if (!files || files.length === 0) return false

              const imageFile = Array.from(files).find((f) => f.type.startsWith('image/'))
              if (!imageFile) return false

              event.preventDefault()
              const reader = new FileReader()
              reader.onload = () => {
                const src = reader.result as string
                const coords = view.posAtCoords({ left: (event as DragEvent).clientX, top: (event as DragEvent).clientY })
                const pos = coords?.pos ?? view.state.selection.from
                const node = view.state.schema.nodes[nodeName].create({ src })
                const tr = view.state.tr.insert(pos, node)
                view.dispatch(tr)
              }
              reader.readAsDataURL(imageFile)
              return true
            },
            paste: (view, event) => {
              const clipEvent = event as ClipboardEvent
              const items = clipEvent.clipboardData?.items
              if (!items) return false

              const imageItem = Array.from(items).find((item) => item.type.startsWith('image/'))
              if (!imageItem) return false

              event.preventDefault()
              const file = imageItem.getAsFile()
              if (!file) return false

              const reader = new FileReader()
              reader.onload = () => {
                const src = reader.result as string
                const node = view.state.schema.nodes[nodeName].create({ src })
                const tr = view.state.tr.replaceSelectionWith(node)
                view.dispatch(tr)
              }
              reader.readAsDataURL(file)
              return true
            },
          },
        },
      }),
    ]
  },
})
