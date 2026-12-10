'use client'

import type { Editor } from '@tiptap/react'
import { useState, useRef, useEffect, useCallback, type ReactNode, type CSSProperties } from 'react'

/* ------------------------------------------------------------------ */
/*  SVG icon helpers                                                   */
/* ------------------------------------------------------------------ */

const I = ({ d, ...r }: { d: string } & React.SVGProps<SVGSVGElement>) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...r}>{typeof d === 'string' ? <path d={d} /> : null}</svg>
)

const IconUndo = () => <I d="M3 10h10a5 5 0 0 1 0 10H9M3 10l4-4M3 10l4 4" />
const IconRedo = () => <I d="M21 10H11a5 5 0 0 0 0 10h4M21 10l-4-4M21 10l-4 4" />
const IconBold = () => <svg width="18" height="18" viewBox="0 0 24 24"><path d="M6 4h7a4 4 0 0 1 0 8H6V4zm0 8h8a4 4 0 0 1 0 8H6v-8z" stroke="currentColor" strokeWidth="1.5" fill="none"/></svg>
const IconItalic = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/></svg>
const IconUnderline = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 3v7a6 6 0 0 0 12 0V3"/><line x1="4" y1="21" x2="20" y2="21"/></svg>
const IconStrike = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M16 4H9a3 3 0 0 0 0 6"/><path d="M8 20h7a3 3 0 0 0 0-6"/><line x1="4" y1="12" x2="20" y2="12"/></svg>
const IconHighlight = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
const IconLink = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
const IconUnlink = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 15l-2 2a5 5 0 0 1-7-7l2-2"/><path d="M15 9l2-2a5 5 0 0 1 7 7l-2 2"/><line x1="8" y1="8" x2="16" y2="16"/></svg>
const IconAlignLeft = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="18" y2="18"/></svg>
const IconAlignCenter = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="5" y1="18" x2="19" y2="18"/></svg>
const IconAlignRight = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="6" y1="18" x2="21" y2="18"/></svg>
const IconAlignJustify = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
const IconBulletList = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="4" cy="6" r="1.5" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1.5" fill="currentColor" stroke="none"/></svg>
const IconOrderedList = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="10" y1="6" x2="20" y2="6"/><line x1="10" y1="12" x2="20" y2="12"/><line x1="10" y1="18" x2="20" y2="18"/><text x="2.5" y="8" fontSize="7" fill="currentColor" stroke="none" fontFamily="sans-serif">1</text><text x="2.5" y="14" fontSize="7" fill="currentColor" stroke="none" fontFamily="sans-serif">2</text><text x="2.5" y="20" fontSize="7" fill="currentColor" stroke="none" fontFamily="sans-serif">3</text></svg>
const IconBlockquote = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M10 8c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v4c0 1.1.9 2 2 2h4l-2 4h2.5l2-4V8zM22 8c0-1.1-.9-2-2-2h-4c-1.1 0-2 .9-2 2v4c0 1.1.9 2 2 2h4l-2 4h2.5l2-4V8z" opacity="0.7"/></svg>
const IconCode = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
const IconTable = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/></svg>
const IconClearFormat = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 4h12l-6 16"/><line x1="3" y1="21" x2="21" y2="3" strokeWidth="2.5" stroke="#ef4444"/></svg>
const IconTranslate = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8l6 0"/><path d="M4 5h8"/><path d="M8 5v1c0 3-2 5.5-5 7.5"/><path d="M6 15l3-3"/><path d="M13 19l3-7 3 7"/><path d="M14.5 17h5"/></svg>
const IconMath = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><text x="3" y="17" fontSize="14" fill="currentColor" stroke="none" fontFamily="serif" fontStyle="italic">∑</text></svg>
const IconTOC = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="7" y1="12" x2="20" y2="12"/><line x1="7" y1="18" x2="20" y2="18"/><circle cx="4" cy="12" r="1" fill="currentColor"/><circle cx="4" cy="18" r="1" fill="currentColor"/></svg>
const IconExport = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
const IconFormatPaint = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 3H5a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2z"/><path d="M12 10v4"/><path d="M10 14h4l-2 7-2-7z"/></svg>
const IconMic = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>
const IconRef = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
const IconPageBreak = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 8 3 2 21 2 21 8"/><polyline points="3 16 3 22 21 22 21 16"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="10" y1="12" x2="14" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/></svg>
const IconImage = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
const IconSuperscript = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 19l6-12 6 12"/><line x1="6.5" y1="15" x2="13.5" y2="15"/><text x="17" y="10" fontSize="9" fill="currentColor" stroke="none" fontFamily="sans-serif">2</text></svg>
const IconSubscript = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 16l6-12 6 12"/><line x1="6.5" y1="12" x2="13.5" y2="12"/><text x="17" y="22" fontSize="9" fill="currentColor" stroke="none" fontFamily="sans-serif">2</text></svg>
const IconHeader = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="3" x2="9" y2="9"/></svg>
const IconPageNum = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="3" width="18" height="18" rx="2"/><text x="8" y="16" fontSize="10" fill="currentColor" stroke="none" fontFamily="sans-serif">#</text></svg>
const IconColumns = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/></svg>
const IconIdea = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>
const IconSidebar = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="15" y1="3" x2="15" y2="21"/></svg>
const IconLineSpacing = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h11"/><path d="M4 12h11"/><path d="M4 18h11"/><path d="M19 5v14"/><path d="M17 7l2-2 2 2"/><path d="M17 17l2 2 2-2"/></svg>
const Caret = () => <svg className="tb-caret" width="8" height="8" viewBox="0 0 8 8" fill="none"><path d="M1.5 2.5L4 5.5L6.5 2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>

const FONT_FAMILIES = [
  { label: 'Sans Serif', value: '' },
  { label: 'Inter', value: 'Inter' },
  { label: 'Arial', value: 'Arial' },
  { label: 'Baskerville', value: 'Baskerville' },
  { label: 'Calibri', value: 'Calibri' },
  { label: 'Cambria', value: 'Cambria' },
  { label: 'Comic Sans MS', value: 'Comic Sans MS' },
  { label: 'Courier New', value: 'Courier New' },
  { label: 'Garamond', value: 'Garamond' },
  { label: 'Georgia', value: 'Georgia' },
  { label: 'Helvetica Neue', value: 'Helvetica Neue' },
  { label: 'Roboto', value: 'Roboto' },
  { label: 'Times New Roman', value: 'Times New Roman' },
  { label: 'Verdana', value: 'Verdana' },
  { label: 'Amatic SC', value: 'Amatic SC' },
  { label: 'Caveat', value: 'Caveat' },
  { label: 'Comfortaa', value: 'Comfortaa' },
  { label: 'EB Garamond', value: 'EB Garamond' },
  { label: '宋体 SimSun', value: 'SimSun' },
  { label: '宋体 STSong', value: 'STSong' },
  { label: '仿宋 FangSong', value: 'FangSong' },
  { label: '仿宋 STFangsong', value: 'STFangsong' },
  { label: '微软雅黑', value: 'Microsoft YaHei' },
  { label: '楷体', value: 'KaiTi' },
  { label: '黑体', value: 'SimHei' },
]

const AUTOMATIC_TEXT_COLORS = new Set(['#000000', '#ffffff', '#000', '#fff'])
const HIGHLIGHT_COLORS = [
  { label: 'Yellow', value: '#fef08a' },
  { label: 'Green', value: '#bbf7d0' },
  { label: 'Blue', value: '#bfdbfe' },
  { label: 'Pink', value: '#fbcfe8' },
  { label: 'Orange', value: '#fed7aa' },
  { label: 'Purple', value: '#ddd6fe' },
  { label: 'Gray', value: '#e5e7eb' },
]
const LINE_HEIGHTS = [
  { label: 'Default', value: '' },
  { label: 'Single', value: '1' },
  { label: '1.15', value: '1.15' },
  { label: '1.25', value: '1.25' },
  { label: '1.5', value: '1.5' },
  { label: 'Double', value: '2' },
]

/* ------------------------------------------------------------------ */
/*  Reusable Toolbar Dropdown                                          */
/* ------------------------------------------------------------------ */

function ToolbarDropdown({ icon, label, isActive, renderContent }: {
  icon: ReactNode
  label: string
  isActive?: boolean
  renderContent: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({})

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (
        btnRef.current && !btnRef.current.contains(e.target as Node) &&
        menuRef.current && !menuRef.current.contains(e.target as Node)
      ) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const toggle = useCallback(() => {
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect()
      const menuWidth = 220
      const menuHeight = 360
      // Ensure dropdown doesn't go off the right or bottom edge
      const left = Math.min(Math.max(rect.left, 8), window.innerWidth - menuWidth - 8)
      const top = rect.bottom + 4 + menuHeight > window.innerHeight
        ? Math.max(rect.top - menuHeight - 4, 8)
        : rect.bottom + 4
      setMenuStyle({
        position: 'fixed',
        top: `${top}px`,
        left: `${left}px`,
        zIndex: 200,
      })
    }
    setOpen((prev) => !prev)
  }, [open])

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`tb-btn tb-btn-dd${open || isActive ? ' active' : ''}`}
        onClick={toggle}
        title={label}
        aria-label={label}
      >
        {icon}
        <Caret />
      </button>
      {open && (
        <div ref={menuRef} className="tb-dropdown-panel" style={menuStyle}>
          {renderContent(() => setOpen(false))}
        </div>
      )}
    </>
  )
}

/* ------------------------------------------------------------------ */
/*  Toolbar                                                            */
/* ------------------------------------------------------------------ */

interface ToolbarProps {
  editor: Editor | null
  onSettingsOpen: () => void
  onTranslate: () => void
  isTranslating?: boolean
  onExport: (format: 'pdf' | 'doc' | 'txt' | 'html') => void
  onInsertEquation: () => void
  onToggleTOC: () => void
  showTOC: boolean
  onInsertReference: () => void
  columns: 1 | 2 | 3
  onColumnsChange: (c: 1 | 2 | 3) => void
  formatPainterActive: boolean
  onFormatPainter: () => void
  isVoiceTyping: boolean
  onToggleVoice: () => void
  onPageBreak: () => void
  onInsertImage: () => void
  showHeaderFooter: boolean
  onToggleHeaderFooter: () => void
  showPageNumbers: boolean
  onTogglePageNumbers: () => void
  onAIIdeas: () => void
  aiIdeasLoading?: boolean
  showRightSidebar: boolean
  onToggleRightSidebar: () => void
}

export default function Toolbar({
  editor,
  onSettingsOpen,
  onTranslate,
  isTranslating,
  onExport,
  onInsertEquation,
  onToggleTOC,
  showTOC,
  onInsertReference,
  columns,
  onColumnsChange,
  formatPainterActive,
  onFormatPainter,
  isVoiceTyping,
  onToggleVoice,
  onPageBreak,
  onInsertImage,
  showHeaderFooter,
  onToggleHeaderFooter,
  showPageNumbers,
  onTogglePageNumbers,
  onAIIdeas,
  aiIdeasLoading,
  showRightSidebar,
  onToggleRightSidebar,
}: ToolbarProps) {
  if (!editor) return null

  const active = (name: string, attrs?: Record<string, unknown>) => editor.isActive(name, attrs)
  const inTable = editor.isActive('table')
  const textColor = (editor.getAttributes('textStyle').color as string | undefined) || ''
  const hasCustomTextColor = Boolean(textColor) && !AUTOMATIC_TEXT_COLORS.has(textColor.toLowerCase())
  const cellAttributes = (
    editor.isActive('tableHeader')
      ? editor.getAttributes('tableHeader')
      : editor.getAttributes('tableCell')
  ) as {
    borderColor?: string | null
    borderWidth?: string | null
    borderStyle?: string | null
    backgroundColor?: string | null
    verticalAlign?: string | null
  }
  const lineHeight = (editor.getAttributes('paragraph').lineHeight || editor.getAttributes('heading').lineHeight || '') as string

  const btn = (
    label: string,
    icon: ReactNode,
    action: () => void,
    isActive = false,
    title?: string,
  ) => (
    <button
      type="button"
      className={`tb-btn${isActive ? ' active' : ''}`}
      onClick={action}
      title={title ?? label}
      aria-label={label}
    >
      {icon}
    </button>
  )

  const divider = () => <span className="tb-divider" />

  const applyLink = () => {
    const current = editor.getAttributes('link').href || ''
    const url = window.prompt('Enter URL', current)
    if (url === null) return
    if (url === '') { editor.chain().focus().extendMarkRange('link').unsetLink().run(); return }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
  }

  const removeLink = () => editor.chain().focus().extendMarkRange('link').unsetLink().run()

  const setTextColor = (color: string) => {
    if (AUTOMATIC_TEXT_COLORS.has(color.toLowerCase())) {
      editor.chain().focus().unsetColor().run()
      return
    }
    editor.chain().focus().setColor(color).run()
  }

  /* ── Dropdown item helper ── */
  const ddItem = (
    icon: ReactNode,
    label: string,
    action: () => void,
    isActive: boolean,
    close: () => void,
    disabled = false,
  ) => (
    <button
      type="button"
      className={`tb-dd-item${isActive ? ' active' : ''}`}
      onClick={() => { action(); close() }}
      disabled={disabled}
    >
      <span className="tb-dd-icon">{icon}</span>
      <span>{label}</span>
    </button>
  )

  const insertTable = () => {
    const inserted = editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
    if (!inserted || editor.state.doc.lastChild?.type.name !== 'table') return
    const tableSelection = editor.state.selection.from
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph' })
    editor.commands.setTextSelection(tableSelection)
  }

  const updateTableBorder = (attributes: Record<string, string | null>) => {
    const chain = editor.chain().focus()
    Object.entries(attributes).forEach(([attribute, value]) => {
      chain.setCellAttribute(attribute, value)
    })
    chain.run()
  }

  const setCellAppearance = (attribute: 'backgroundColor' | 'verticalAlign', value: string | null) => {
    editor.chain().focus().setCellAttribute(attribute, value).run()
  }

  const setLineHeight = (value: string) => {
    if (!value) editor.chain().focus().unsetLineHeight().run()
    else editor.chain().focus().setLineHeight(value).run()
  }

  return (
    <div className="toolbar">
      {/* ── Undo / Redo ── */}
      {btn('Undo', <IconUndo />, () => editor.chain().focus().undo().run(), false, 'Undo (⌘Z)')}
      {btn('Redo', <IconRedo />, () => editor.chain().focus().redo().run(), false, 'Redo (⌘⇧Z)')}
      {divider()}

      {/* ── Font Family & Size ── */}
      <select
        className="tb-select"
        value={editor.getAttributes('textStyle').fontFamily || ''}
        onChange={(e) => {
          const v = e.target.value
          if (!v) editor.chain().focus().unsetFontFamily().run()
          else editor.chain().focus().setFontFamily(v).run()
        }}
        title="Font family"
      >
        {FONT_FAMILIES.map((font) => (
          <option key={font.label} value={font.value} style={font.value ? { fontFamily: font.value } : undefined}>
            {font.label}
          </option>
        ))}
      </select>

      <select
        className="tb-select tb-select-sm"
        value={editor.getAttributes('textStyle').fontSize || ''}
        onChange={(e) => {
          const v = e.target.value
          if (!v) editor.chain().focus().unsetFontSize().run()
          else editor.chain().focus().setFontSize(v).run()
        }}
        title="Font size"
      >
        <option value="">–</option>
        {[10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72].map((s) => (
          <option key={s} value={`${s}px`}>{s}</option>
        ))}
      </select>

      {/* ── Heading style ── */}
      <select
        className="tb-select tb-select-md"
        value={active('heading',{level:1})?'h1':active('heading',{level:2})?'h2':active('heading',{level:3})?'h3':'p'}
        onChange={(e) => {
          const v = e.target.value
          if (v === 'p') editor.chain().focus().setParagraph().run()
          else editor.chain().focus().setHeading({ level: Number(v.replace('h','')) as 1|2|3 }).run()
        }}
        title="Text style"
      >
        <option value="p">Normal</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>
      {divider()}

      {/* ── Bold / Italic / Underline (most common – always visible) ── */}
      {btn('Bold', <IconBold />, () => editor.chain().focus().toggleBold().run(), active('bold'), 'Bold (⌘B)')}
      {btn('Italic', <IconItalic />, () => editor.chain().focus().toggleItalic().run(), active('italic'), 'Italic (⌘I)')}
      {btn('Underline', <IconUnderline />, () => editor.chain().focus().toggleUnderline().run(), active('underline'), 'Underline (⌘U)')}

      {/* ── More Format ▾ ── */}
      <ToolbarDropdown
        icon={<IconStrike />}
        label="More format"
        isActive={active('strike') || active('superscript') || active('subscript') || active('highlight')}
        renderContent={(close) => (
          <>
            {ddItem(<IconStrike />, 'Strikethrough', () => editor.chain().focus().toggleStrike().run(), active('strike'), close)}
            {ddItem(<IconSuperscript />, 'Superscript', () => editor.chain().focus().toggleSuperscript().run(), active('superscript'), close)}
            {ddItem(<IconSubscript />, 'Subscript', () => editor.chain().focus().toggleSubscript().run(), active('subscript'), close)}
            {ddItem(<IconHighlight />, 'Highlight', () => editor.chain().focus().toggleHighlight().run(), active('highlight'), close)}
            {ddItem(<IconCode />, 'Inline code', () => editor.chain().focus().toggleCode().run(), active('code'), close)}
            <div className="tb-dd-sep" />
            <div className="tb-highlight-palette" aria-label="Highlight colours">
              <span className="tb-dd-color-label">Highlight</span>
              <div className="tb-highlight-swatches">
                {HIGHLIGHT_COLORS.map((color) => (
                  <button
                    key={color.value}
                    type="button"
                    className="tb-highlight-swatch"
                    style={{ background: color.value }}
                    title={color.label}
                    aria-label={`${color.label} highlight`}
                    onClick={() => editor.chain().focus().setHighlight({ color: color.value }).run()}
                  />
                ))}
                <button
                  type="button"
                  className="tb-highlight-clear"
                  onClick={() => editor.chain().focus().unsetHighlight().run()}
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="tb-dd-sep" />
            <div className="tb-dd-color">
              <span className="tb-dd-color-label">Text color</span>
              <input
                type="color"
                value={hasCustomTextColor ? textColor : '#000000'}
                onChange={(e) => setTextColor(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                title="Choose text color"
              />
            </div>
            {ddItem(<span className="tb-auto-color">A</span>, 'Automatic color', () => editor.chain().focus().unsetColor().run(), !hasCustomTextColor, close)}
            <div className="tb-dd-sep" />
            {ddItem(<IconFormatPaint />, formatPainterActive ? 'Cancel Painter' : 'Format Painter', onFormatPainter, formatPainterActive, close)}
            {ddItem(<IconClearFormat />, 'Clear formatting', () => editor.chain().focus().clearNodes().unsetAllMarks().run(), false, close)}
          </>
        )}
      />
      {divider()}

      {/* ── Paragraph ▾ (alignment, lists, block) ── */}
      <ToolbarDropdown
        icon={<IconAlignLeft />}
        label="Paragraph"
        renderContent={(close) => (
          <>
            {ddItem(<IconAlignLeft />, 'Align left', () => editor.chain().focus().setTextAlign('left').run(), editor.isActive({ textAlign: 'left' }), close)}
            {ddItem(<IconAlignCenter />, 'Align center', () => editor.chain().focus().setTextAlign('center').run(), editor.isActive({ textAlign: 'center' }), close)}
            {ddItem(<IconAlignRight />, 'Align right', () => editor.chain().focus().setTextAlign('right').run(), editor.isActive({ textAlign: 'right' }), close)}
            {ddItem(<IconAlignJustify />, 'Justify', () => editor.chain().focus().setTextAlign('justify').run(), editor.isActive({ textAlign: 'justify' }), close)}
            <div className="tb-dd-sep" />
            <div className="tb-dd-row">
              <span className="tb-dd-row-label"><span className="tb-dd-inline-icon"><IconLineSpacing /></span> Line spacing</span>
              <select
                className="tb-dd-select"
                value={lineHeight}
                onChange={(e) => setLineHeight(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                title="Line spacing"
              >
                {LINE_HEIGHTS.map((option) => (
                  <option key={option.label} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
            <div className="tb-dd-sep" />
            {ddItem(<IconBulletList />, 'Bullet list', () => editor.chain().focus().toggleBulletList().run(), active('bulletList'), close)}
            {ddItem(<IconOrderedList />, 'Numbered list', () => editor.chain().focus().toggleOrderedList().run(), active('orderedList'), close)}
            <div className="tb-dd-sep" />
            {ddItem(<IconBlockquote />, 'Blockquote', () => editor.chain().focus().toggleBlockquote().run(), active('blockquote'), close)}
            {ddItem(<IconCode />, 'Code block', () => editor.chain().focus().toggleCodeBlock().run(), active('codeBlock'), close)}
          </>
        )}
      />

      {/* ── Insert ▾ ── */}
      <ToolbarDropdown
        icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>}
        label="Insert"
        renderContent={(close) => (
          <>
            {ddItem(<IconLink />, 'Link', () => { applyLink(); close() }, active('link'), () => {})}
            {ddItem(<IconUnlink />, 'Remove link', () => removeLink(), false, close)}
            {ddItem(<IconTable />, inTable ? 'Table (active)' : 'Table', () => {
              if (!inTable) insertTable()
            }, inTable, close)}
            {ddItem(<IconImage />, 'Image', () => { onInsertImage(); close() }, false, () => {})}
            {ddItem(<IconMath />, 'Equation', () => { onInsertEquation(); close() }, false, () => {})}
            {ddItem(<IconPageBreak />, 'Page break (⌘↵)', () => { onPageBreak(); close() }, false, () => {})}
            <div className="tb-dd-sep" />
            {ddItem(<IconTOC />, 'Table of Contents', () => { onToggleTOC(); close() }, showTOC, () => {})}
            {ddItem(<IconRef />, 'Reference (AI)', () => { onInsertReference(); close() }, false, () => {})}
          </>
        )}
      />

      {/* ── Table operations (when inside a table) ── */}
      {inTable && (
        <ToolbarDropdown
          icon={<IconTable />}
          label="Table"
          isActive
          renderContent={(close) => (
            <>
              {ddItem(<IconTable />, 'Add row below', () => editor.chain().focus().addRowAfter().run(), false, close)}
              {ddItem(<IconTable />, 'Add row above', () => editor.chain().focus().addRowBefore().run(), false, close)}
              {ddItem(<IconTable />, 'Add column right', () => editor.chain().focus().addColumnAfter().run(), false, close)}
              {ddItem(<IconTable />, 'Add column left', () => editor.chain().focus().addColumnBefore().run(), false, close)}
              <div className="tb-dd-sep" />
              {ddItem(<IconTable />, 'Delete row', () => editor.chain().focus().deleteRow().run(), false, close)}
              {ddItem(<IconTable />, 'Delete column', () => editor.chain().focus().deleteColumn().run(), false, close)}
              <div className="tb-dd-sep" />
              {ddItem(<IconHeader />, 'Toggle header row', () => editor.chain().focus().toggleHeaderRow().run(), false, close)}
              {ddItem(<IconTable />, 'Merge cells', () => editor.chain().focus().mergeCells().run(), false, close, !editor.can().mergeCells())}
              {ddItem(<IconTable />, 'Split cell', () => editor.chain().focus().splitCell().run(), false, close, !editor.can().splitCell())}
              <div className="tb-dd-sep" />
              <div className="tb-table-format">
                <div className="tb-dd-row">
                  <span className="tb-dd-row-label">Cell border</span>
                  <input
                    className="tb-table-color"
                    type="color"
                    value={cellAttributes.borderColor || '#6b7280'}
                    onChange={(event) => updateTableBorder({ borderColor: event.target.value })}
                    title="Selected cell border color"
                  />
                  <button type="button" className="tb-table-reset" onClick={() => updateTableBorder({ borderColor: null })}>Auto</button>
                </div>
                <div className="tb-dd-row">
                  <span className="tb-dd-row-label">Line weight</span>
                  <select
                    className="tb-dd-select"
                    value={cellAttributes.borderWidth || '2px'}
                    onChange={(event) => updateTableBorder({ borderWidth: event.target.value })}
                    title="Line weight"
                  >
                    <option value="0px">None</option>
                    <option value="1px">1 px</option>
                    <option value="2px">2 px</option>
                    <option value="3px">3 px</option>
                    <option value="4px">4 px</option>
                  </select>
                </div>
                <div className="tb-dd-row">
                  <span className="tb-dd-row-label">Line style</span>
                  <select
                    className="tb-dd-select"
                    value={cellAttributes.borderStyle || 'solid'}
                    onChange={(event) => updateTableBorder({ borderStyle: event.target.value })}
                    title="Line style"
                  >
                    <option value="solid">Solid</option>
                    <option value="dashed">Dashed</option>
                    <option value="dotted">Dotted</option>
                    <option value="double">Double</option>
                  </select>
                </div>
                <div className="tb-dd-row">
                  <span className="tb-dd-row-label">Cell fill</span>
                  <input
                    className="tb-table-color"
                    type="color"
                    value={cellAttributes.backgroundColor || '#ffffff'}
                    onChange={(event) => setCellAppearance('backgroundColor', event.target.value)}
                    title="Selected cell fill"
                  />
                  <button type="button" className="tb-table-reset" onClick={() => setCellAppearance('backgroundColor', null)}>Clear</button>
                </div>
                <div className="tb-dd-row">
                  <span className="tb-dd-row-label">Vertical align</span>
                  <select
                    className="tb-dd-select"
                    value={cellAttributes.verticalAlign || 'top'}
                    onChange={(event) => setCellAppearance('verticalAlign', event.target.value)}
                    title="Selected cell vertical alignment"
                  >
                    <option value="top">Top</option>
                    <option value="middle">Middle</option>
                    <option value="bottom">Bottom</option>
                  </select>
                </div>
              </div>
              <div className="tb-dd-sep" />
              {ddItem(<IconTable />, 'Delete table', () => editor.chain().focus().deleteTable().run(), false, close)}
            </>
          )}
        />
      )}
      {divider()}

      {/* ── Page Layout ▾ (no portrait/landscape) ── */}
      <ToolbarDropdown
        icon={<IconColumns />}
        label="Page layout"
        renderContent={(close) => (
          <>
            <div className="tb-dd-row">
              <span className="tb-dd-row-label">Columns</span>
              <select
                className="tb-dd-select"
                value={columns}
                onChange={(e) => { onColumnsChange(Number(e.target.value) as 1|2|3); close() }}
                onClick={(e) => e.stopPropagation()}
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
                <option value={3}>3</option>
              </select>
            </div>
            <div className="tb-dd-sep" />
            {ddItem(<IconHeader />, showHeaderFooter ? 'Hide header/footer' : 'Show header/footer', onToggleHeaderFooter, showHeaderFooter, close)}
            {ddItem(<IconPageNum />, showPageNumbers ? 'Hide page numbers' : 'Show page numbers', onTogglePageNumbers, showPageNumbers, close)}
          </>
        )}
      />
      {divider()}

      {/* ── Translate, Voice, AI Ideas ── */}
      {btn('Translate', <IconTranslate />, onTranslate, false, isTranslating ? 'Translating…' : 'Translate (中↔EN)')}
      {btn('Voice', <IconMic />, onToggleVoice, isVoiceTyping, isVoiceTyping ? 'Stop voice typing' : 'Voice typing')}
      {btn('AI Ideas', <IconIdea />, onAIIdeas, false, aiIdeasLoading ? 'Generating ideas…' : 'AI writing suggestions')}
      {btn('Sidebar', <IconSidebar />, onToggleRightSidebar, showRightSidebar, showRightSidebar ? 'Hide sidebar' : 'Show sidebar')}
      {divider()}

      {/* ── Export ▾ ── */}
      <ToolbarDropdown
        icon={<IconExport />}
        label="Export"
        renderContent={(close) => (
          <>
            <button type="button" className="tb-dd-item" onClick={() => { onExport('pdf'); close() }}>
              <span className="tb-dd-icon">📄</span><span>Export as PDF</span>
            </button>
            <button type="button" className="tb-dd-item" onClick={() => { onExport('doc'); close() }}>
              <span className="tb-dd-icon">📝</span><span>Export as DOC</span>
            </button>
            <button type="button" className="tb-dd-item" onClick={() => { onExport('txt'); close() }}>
              <span className="tb-dd-icon">📃</span><span>Export as TXT</span>
            </button>
            <button type="button" className="tb-dd-item" onClick={() => { onExport('html'); close() }}>
              <span className="tb-dd-icon">🌐</span><span>Export as HTML</span>
            </button>
          </>
        )}
      />

      {/* ── Right side: settings ── */}
      <span style={{ flex: 1 }} />
      <button type="button" className="tb-btn" onClick={onSettingsOpen} title="Settings">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
      </button>
    </div>
  )
}
