'use client'

import { useState } from 'react'
import type { Editor } from '@tiptap/react'

interface ReferenceDialogProps {
  editor: Editor | null
  backendUrl: string
  onClose: () => void
  onAppendToFooter?: (text: string) => void
}

export default function ReferenceDialog({ editor, backendUrl, onClose, onAppendToFooter }: ReferenceDialogProps) {
  const [input, setInput] = useState('')
  const [format, setFormat] = useState('APA')
  const [generatedRef, setGeneratedRef] = useState('')
  const [loading, setLoading] = useState(false)
  const [manualMode, setManualMode] = useState(false)
  const [target, setTarget] = useState<'document' | 'footer'>('footer')

  const generateReference = async () => {
    if (!input.trim()) return
    setLoading(true)
    try {
      const apiKey = typeof window !== 'undefined' ? localStorage.getItem('tabwrite_api_key') ?? '' : ''
      const res = await fetch(`${backendUrl}/api/generate-reference`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { 'X-API-Key': apiKey } : {}),
        },
        body: JSON.stringify({ input: input.trim(), format }),
      })
      if (!res.ok) throw new Error('Generation failed')
      const data = await res.json() as { reference: string }
      setGeneratedRef(data.reference)
    } catch (e) {
      console.error('[Reference]', e)
      setGeneratedRef('Failed to generate reference. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const insertReference = () => {
    if (!editor || !generatedRef.trim()) return

    // Count existing [n] style references to auto-number
    let maxRef = 0
    editor.state.doc.descendants((node) => {
      if (node.isText && node.text) {
        const matches = node.text.match(/\[(\d+)\]/g)
        if (matches) matches.forEach((m) => {
          const n = parseInt(m.replace(/[[\]]/g, ''))
          if (n > maxRef) maxRef = n
        })
      }
    })
    const refNum = maxRef + 1

    // Insert superscript [N] at cursor position using proper mark
    editor.chain().focus()
      .insertContent({
        type: 'text',
        text: `[${refNum}]`,
        marks: [{ type: 'superscript' }],
      })
      .run()

    if (target === 'footer' && onAppendToFooter) {
      // Add reference text to the footer
      onAppendToFooter(`[${refNum}] ${generatedRef}`)
    } else {
      // Add reference text at end of document
      const size = editor.state.doc.content.size
      editor.chain().insertContentAt(Math.max(size - 1, 0), [
        { type: 'paragraph', content: [{ type: 'text', text: `[${refNum}] ${generatedRef}` }] },
      ]).run()
    }

    onClose()
  }

  return (
    <div className="settings-overlay" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="ref-dialog">
        <h3>Insert Reference</h3>

        <div className="ref-tabs">
          <button type="button" className={`ref-tab ${!manualMode ? 'active' : ''}`} onClick={() => setManualMode(false)}>
            ✨ AI Generate
          </button>
          <button type="button" className={`ref-tab ${manualMode ? 'active' : ''}`} onClick={() => setManualMode(true)}>
            ✏️ Manual
          </button>
        </div>

        {!manualMode ? (
          <>
            <label className="settings-label">Paste URL, DOI, or describe the source</label>
            <input
              className="settings-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="e.g., https://arxiv.org/abs/... or Smith 2023 Machine Learning"
              onKeyDown={(e) => { if (e.key === 'Enter') generateReference() }}
            />

            <label className="settings-label" style={{ marginTop: '12px' }}>Citation Format</label>
            <select
              className="ref-format-select"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
            >
              <option value="APA">APA (7th ed.)</option>
              <option value="MLA">MLA (9th ed.)</option>
              <option value="Chicago">Chicago</option>
              <option value="Harvard">Harvard</option>
              <option value="IEEE">IEEE</option>
              <option value="Vancouver">Vancouver</option>
            </select>

            <button
              type="button"
              className="ref-generate-btn"
              onClick={generateReference}
              disabled={loading || !input.trim()}
            >
              {loading ? 'Generating…' : '✨ Generate Reference'}
            </button>
          </>
        ) : (
          <>
            <label className="settings-label">Enter reference text manually</label>
            <textarea
              className="ref-textarea"
              value={generatedRef}
              onChange={(e) => setGeneratedRef(e.target.value)}
              placeholder='e.g., Smith, J. (2023). Title of the work. Journal Name, 1(1), 1-10.'
              rows={3}
            />
          </>
        )}

        {generatedRef && !manualMode && (
          <div className="ref-preview">
            <label className="settings-label">Preview</label>
            <div className="ref-preview-text">{generatedRef}</div>
          </div>
        )}

        {/* Insert target: document body or footer */}
        <div className="ref-target-row">
          <label className="settings-label">Insert reference text to</label>
          <div className="ref-target-options">
            <label className="ref-target-option">
              <input type="radio" name="ref-target" value="footer" checked={target === 'footer'} onChange={() => setTarget('footer')} disabled={!onAppendToFooter} />
              <span>Footnote (bottom of cited page)</span>
            </label>
            <label className="ref-target-option">
              <input type="radio" name="ref-target" value="document" checked={target === 'document'} onChange={() => setTarget('document')} />
              <span>End of document</span>
            </label>
          </div>
        </div>

        <div className="settings-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" onClick={insertReference} disabled={!generatedRef.trim()}>
            Insert Reference
          </button>
        </div>
      </div>
    </div>
  )
}
