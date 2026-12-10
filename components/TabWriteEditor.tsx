'use client'

import type { Editor as TiptapEditor, JSONContent } from '@tiptap/core'
import { Extension } from '@tiptap/core'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import CharacterCount from '@tiptap/extension-character-count'
import Underline from '@tiptap/extension-underline'
import Highlight from '@tiptap/extension-highlight'
import TextStyle from '@tiptap/extension-text-style'
import Color from '@tiptap/extension-color'
import FontFamily from '@tiptap/extension-font-family'
import TextAlign from '@tiptap/extension-text-align'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import Link from '@tiptap/extension-link'
import Superscript from '@tiptap/extension-superscript'
import Subscript from '@tiptap/extension-subscript'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AIGhostTextExtension } from '../extensions/AIGhostTextExtension'
import { AIChatPreviewExtension } from '../extensions/AIChatPreviewExtension'
import { GrammarFixExtension } from '../extensions/GrammarFixExtension'
import { FontSizeExtension } from '../extensions/FontSizeExtension'
import { LineHeightExtension } from '../extensions/LineHeightExtension'
import { MathNode } from '../extensions/MathNode'
import { ResizableImage } from '../extensions/ResizableImage'
import { ScreenPaginationExtension, type ScreenPageBreak } from '../extensions/ScreenPaginationExtension'
import { StyledTableCell, StyledTableHeader } from '../extensions/StyledTableExtensions'
import Toolbar from './Toolbar'
import SettingsPanel from './SettingsPanel'
import ReferenceDialog from './ReferenceDialog'
import RightSidebar, { type SidebarTab } from './RightSidebar'

import 'katex/dist/katex.min.css'

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const DEFAULT_BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL?.trim().replace(/\/+$/, '') || ''
const AUTO_SAVE_DELAY = 2000
const DOCS_STORAGE_KEY = 'tabwrite_docs_v2'
const FOLDERS_STORAGE_KEY = 'tabwrite_folders_v1'

/* Page dimensions for the on-screen writing canvas, at 96 DPI. */
const PAGE_HEIGHT = 960
const PAGE_GAP = 30
const PAGE_TOP_MARGIN = 40
const PAGE_BOTTOM_MARGIN = 56

interface PageSplitPoint {
  pos: number
  top: number
}

function findLineOffset(textNode: Text, lineTop: number) {
  const range = document.createRange()
  for (let offset = 0; offset < textNode.length; offset += 1) {
    range.setStart(textNode, offset)
    range.setEnd(textNode, offset + 1)
    const rect = range.getBoundingClientRect()
    if (rect.height > 0 && Math.abs(rect.top - lineTop) < 1) return offset
  }
  return 0
}

function findPageSplitPoint(editor: TiptapEditor, paperTop: number, pageBottom: number): PageSplitPoint | null {
  const editorEl = editor.view.dom as HTMLElement
  const blocks = Array.from(editorEl.children).filter((node): node is HTMLElement => (
    node instanceof HTMLElement && !node.classList.contains('page-flow-spacer')
  ))

  for (const block of blocks) {
    const blockRect = block.getBoundingClientRect()
    const blockTop = blockRect.top - paperTop
    const blockBottom = blockRect.bottom - paperTop
    if (blockBottom <= pageBottom + 0.5) continue

    const mustStayWhole = block.matches('table, pre, hr') || Boolean(block.querySelector('table, pre, .image-wrapper'))
    if (!mustStayWhole) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
      let current = walker.nextNode()
      while (current) {
        const textNode = current as Text
        if (textNode.data.trim()) {
          const range = document.createRange()
          range.selectNodeContents(textNode)
          const lineRects = Array.from(range.getClientRects())
          const line = lineRects.find((rect) => rect.bottom - paperTop > pageBottom + 0.5)
          if (line) {
            const offset = findLineOffset(textNode, line.top)
            return {
              pos: editor.view.posAtDOM(textNode, offset),
              top: line.top - paperTop,
            }
          }
        }
        current = walker.nextNode()
      }
    }

    return {
      pos: editor.view.posAtDOM(block, 0),
      top: blockTop,
    }
  }
  return null
}

function findManualPageSplitPoint(
  editor: TiptapEditor,
  paperTop: number,
  pageBottom: number,
  existingBreaks: ScreenPageBreak[],
): PageSplitPoint | null {
  const editorEl = editor.view.dom as HTMLElement
  const usedPositions = new Set(existingBreaks.map((pageBreak) => pageBreak.pos))
  const pageRules = Array.from(editorEl.children).filter((node): node is HTMLElement => (
    node instanceof HTMLElement && !node.classList.contains('page-flow-spacer') && node.matches('hr')
  ))

  for (const rule of pageRules) {
    const position = editor.view.posAtDOM(rule, 0) + 1
    const top = rule.getBoundingClientRect().bottom - paperTop
    if (!usedPositions.has(position) && top <= pageBottom + 0.5) return { pos: position, top }
  }

  return null
}

/* ------------------------------------------------------------------ */
/*  Footnote parser: splits footer text into general text + [N] refs   */
/* ------------------------------------------------------------------ */
function parseFootnotes(footerText: string) {
  if (!footerText) return { general: '', refs: [] as { num: number; text: string }[] }
  const lines = footerText.split('\n')
  const general: string[] = []
  const refs: { num: number; text: string }[] = []
  let cur: { num: number; text: string } | null = null
  for (const line of lines) {
    const m = line.match(/^\[(\d+)\]\s*(.*)/)
    if (m) {
      if (cur) refs.push(cur)
      cur = { num: parseInt(m[1]), text: line }
    } else if (cur && line.trim()) {
      cur.text += '\n' + line
    } else if (line.trim()) {
      general.push(line)
    }
  }
  if (cur) refs.push(cur)
  return { general: general.join('\n'), refs }
}

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface DocTab {
  id: string
  title: string
  content: JSONContent
}

type HFAlign = 'left' | 'center' | 'right'
type ThemeMode = 'light' | 'dark' | 'black'

interface LocalDoc {
  id: string
  title: string
  tabs: DocTab[]
  activeTabId: string
  updatedAt: number
  createdAt: number
  headerText?: string
  footerText?: string
  headerAlign?: HFAlign
  footerAlign?: HFAlign
  folderId?: string | null
  kind?: 'document' | 'diary'
  diaryDate?: string
}

interface LocalFolder {
  id: string
  name: string
  createdAt: number
}

interface LocalStoreSnapshot {
  docs: LocalDoc[]
  folders: LocalFolder[]
  exists?: boolean
}

interface TOCItem {
  level: number
  text: string
  pos: number
}

interface ContextMenuState {
  visible: boolean
  x: number
  y: number
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

const emptyContent: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
}

const createTab = (title = 'Tab 1'): DocTab => ({
  id: `tab-${uid()}`,
  title,
  content: emptyContent,
})

const createDoc = (
  title = 'Untitled document',
  folderId: string | null = null,
  kind: 'document' | 'diary' = 'document',
  diaryDate?: string,
): LocalDoc => {
  const tab = createTab()
  return {
    id: `doc-${uid()}`,
    title,
    tabs: [tab],
    activeTabId: tab.id,
    updatedAt: Date.now(),
    createdAt: Date.now(),
    headerText: '',
    footerText: '',
    headerAlign: 'center',
    footerAlign: 'center',
    folderId,
    kind,
    diaryDate,
  }
}

const getDocumentText = (doc: LocalDoc) => {
  const activeTab = doc.tabs.find((tab) => tab.id === doc.activeTabId) || doc.tabs[0]
  const parts: string[] = []
  const visit = (node?: JSONContent) => {
    if (!node) return
    if (node.text) parts.push(node.text)
    node.content?.forEach(visit)
  }
  visit(activeTab?.content)
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

const getDocumentPreview = (doc: LocalDoc) => getDocumentText(doc).slice(0, 160)

const getWordCount = (text: string) => (
  text.match(/[\p{Script=Han}]|[A-Za-z0-9]+(?:[''-][A-Za-z0-9]+)*/gu)?.length || 0
)

const getDateKey = (date: Date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const getDateFromKey = (key: string) => {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

const formatDiaryDate = (key: string, includeWeekday = true) => (
  new Intl.DateTimeFormat(undefined, {
    ...(includeWeekday ? { weekday: 'long' } : {}),
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(getDateFromKey(key))
)

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/* ── Inline extension for Cmd+Enter page break ── */
const PageBreakExtension = Extension.create({
  name: 'pageBreak',
  addKeyboardShortcuts() {
    return {
      'Mod-Enter': () => {
        return this.editor.chain().setHorizontalRule().focus().run()
      },
    }
  },
})

/* ================================================================== */
/*  Component                                                          */
/* ================================================================== */

export default function TabWriteEditor() {
  /* ----- view state ----- */
  const [view, setView] = useState<'home' | 'editor'>('home')
  const [homeSpace, setHomeSpace] = useState<'documents' | 'diary'>('documents')

  /* ----- documents ----- */
  const [docs, setDocs] = useState<LocalDoc[]>([])
  const [activeDocId, setActiveDocId] = useState<string | null>(null)
  const [folders, setFolders] = useState<LocalFolder[]>([])
  const [activeFolderId, setActiveFolderId] = useState<'all' | 'recent' | 'unfiled' | string>('all')
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [diaryMonth, setDiaryMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const [selectedDiaryDate, setSelectedDiaryDate] = useState(() => getDateKey(new Date()))

  /* ----- AI / save indicators ----- */
  const [ghostStatus, setGhostStatus] = useState<'idle' | 'loading' | 'ready'>('idle')
  const [hasGhostSuggestion, setHasGhostSuggestion] = useState(false)
  const [hasGrammarSuggestion, setHasGrammarSuggestion] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'saving' | 'saved'>('saved')
  const [showSettings, setShowSettings] = useState(false)
  const [backendUrl, setBackendUrl] = useState(DEFAULT_BACKEND_URL)
  const [aiTone, setAiTone] = useState('neutral')

  /* ----- layout/feature states ----- */
  const [columns, setColumns] = useState<1 | 2 | 3>(1)
  const [showTOC, setShowTOC] = useState(false)
  const [tocItems, setTocItems] = useState<TOCItem[]>([])
  const [formatPainterActive, setFormatPainterActive] = useState(false)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [storedMarks, setStoredMarks] = useState<any[] | null>(null)
  const [isVoiceTyping, setIsVoiceTyping] = useState(false)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null)
  const [showRefDialog, setShowRefDialog] = useState(false)
  const [showHeaderFooter, setShowHeaderFooter] = useState(false)
  const [showPageNumbers, setShowPageNumbers] = useState(true)
  const [focusMode, setFocusMode] = useState(false)
  const [pageCount, setPageCount] = useState(1)
  const [pageBoundaries, setPageBoundaries] = useState<number[]>([])

  /* ----- home search ----- */
  const [searchQuery, setSearchQuery] = useState('')

  /* ----- AI Ideas ----- */
  const [showAIIdeas, setShowAIIdeas] = useState(false)
  const [aiIdeasLoading, setAiIdeasLoading] = useState(false)
  const [aiIdeas, setAiIdeas] = useState('')

  /* ----- Right sidebar ----- */
  const [showRightSidebar, setShowRightSidebar] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(380)
  const [rightSidebarTab, setRightSidebarTab] = useState<SidebarTab>('chat')
  const sidebarDragRef = useRef(false)

  /* ----- Theme ----- */
  const [theme, setTheme] = useState<ThemeMode>('light')

  /* ----- Footnote page tracking ----- */
  const [footnotePageMap, setFootnotePageMap] = useState<Map<number, number>>(new Map())

  /* ----- table context menu ----- */
  const [tableCtx, setTableCtx] = useState<ContextMenuState>({ visible: false, x: 0, y: 0 })

  /* ----- refs for stable callbacks ----- */
  const isSwitchingRef = useRef(false)
  const activeDocIdRef = useRef<string | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const docsRef = useRef<LocalDoc[]>([])
  const foldersRef = useRef<LocalFolder[]>([])
  const paperRef = useRef<HTMLDivElement>(null)
  const tableMenuRef = useRef<HTMLDivElement>(null)
  const paginationApplyingRef = useRef(false)
  /* FIX Cmd+Z: use refs for format painter so useEditor deps don't change */
  const formatPainterActiveRef = useRef(false)
  const storedMarksRef = useRef(storedMarks)

  useEffect(() => { activeDocIdRef.current = activeDocId }, [activeDocId])
  useEffect(() => { docsRef.current = docs }, [docs])
  useEffect(() => { foldersRef.current = folders }, [folders])
  useEffect(() => { formatPainterActiveRef.current = formatPainterActive }, [formatPainterActive])
  useEffect(() => { storedMarksRef.current = storedMarks }, [storedMarks])

  const saveToLocalDisk = useCallback((nextDocs: LocalDoc[], nextFolders = foldersRef.current) => {
    if (typeof window === 'undefined') return
    void fetch('/api/local-store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ docs: nextDocs, folders: nextFolders }),
    }).catch((error) => {
      console.warn('[TabWrite] Could not write local disk backup:', error)
    })
  }, [])

  /* ----- hydrate from local project folder, then browser fallback ----- */
  useEffect(() => {
    if (typeof window === 'undefined') return
    let cancelled = false

    const persistedUrl = localStorage.getItem('tabwrite_backend_url')
    if (persistedUrl?.trim()) setBackendUrl(persistedUrl.trim())
    const persistedTone = localStorage.getItem('tabwrite_ai_tone')
    if (persistedTone) setAiTone(persistedTone)

    const readBrowserFolders = () => {
      try {
        const rawFolders = localStorage.getItem(FOLDERS_STORAGE_KEY)
        const parsedFolders = rawFolders ? JSON.parse(rawFolders) as LocalFolder[] : []
        return Array.isArray(parsedFolders) ? parsedFolders : []
      } catch { return [] }
    }

    const readBrowserDocs = () => {
      try {
        const rawDocs = localStorage.getItem(DOCS_STORAGE_KEY)
        const parsedDocs = rawDocs ? JSON.parse(rawDocs) as LocalDoc[] : []
        return Array.isArray(parsedDocs) ? parsedDocs : []
      } catch { return [] }
    }

    const applyStore = (nextDocs: LocalDoc[], nextFolders: LocalFolder[], mirrorToDisk: boolean) => {
      if (cancelled) return
      const docsToUse = nextDocs.length > 0 ? nextDocs : [createDoc()]
      const foldersToUse = Array.isArray(nextFolders) ? nextFolders : []
      setFolders(foldersToUse)
      setDocs(docsToUse)
      localStorage.setItem(FOLDERS_STORAGE_KEY, JSON.stringify(foldersToUse))
      localStorage.setItem(DOCS_STORAGE_KEY, JSON.stringify(docsToUse))
      if (mirrorToDisk) saveToLocalDisk(docsToUse, foldersToUse)
    }

    const hydrate = async () => {
      const browserFolders = readBrowserFolders()
      const browserDocs = readBrowserDocs()
      try {
        const res = await fetch('/api/local-store', { cache: 'no-store' })
        if (res.ok) {
          const diskStore = await res.json() as LocalStoreSnapshot
          const diskDocs = Array.isArray(diskStore.docs) ? diskStore.docs : []
          const diskFolders = Array.isArray(diskStore.folders) ? diskStore.folders : []
          if (diskStore.exists && diskDocs.length > 0) {
            applyStore(diskDocs, diskFolders, false)
            return
          }
        }
      } catch (error) {
        console.warn('[TabWrite] Could not read local disk backup:', error)
      }

      applyStore(browserDocs, browserFolders, true)
    }

    void hydrate()
    return () => { cancelled = true }
  }, [saveToLocalDisk])

  /* ----- theme: init from localStorage / system ----- */
  useEffect(() => {
    if (typeof window === 'undefined') return
    const stored = localStorage.getItem('tabwrite_theme')
    const nextTheme: ThemeMode =
      stored === 'light' || stored === 'dark' || stored === 'black'
        ? stored
        : window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
    setTheme(nextTheme)
    document.documentElement.setAttribute('data-theme', nextTheme)
  }, [])

  const cycleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : prev === 'dark' ? 'black' : 'light'
      document.documentElement.setAttribute('data-theme', next)
      localStorage.setItem('tabwrite_theme', next)
      return next
    })
  }, [])

  const nextThemeLabel = theme === 'light' ? 'dark' : theme === 'dark' ? 'black' : 'light'

  /* ----- sidebar drag-to-resize ----- */
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!sidebarDragRef.current) return
      const newWidth = Math.max(260, Math.min(700, window.innerWidth - e.clientX))
      setSidebarWidth(newWidth)
    }
    const onMouseUp = () => {
      if (sidebarDragRef.current) {
        sidebarDragRef.current = false
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
      }
    }
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => { window.removeEventListener('mousemove', onMouseMove); window.removeEventListener('mouseup', onMouseUp) }
  }, [])

  const startSidebarDrag = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    sidebarDragRef.current = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [])

  /* ----- persist helpers ----- */
  const persistDocs = useCallback((nextDocs: LocalDoc[]) => {
    if (typeof window === 'undefined') return
    localStorage.setItem(DOCS_STORAGE_KEY, JSON.stringify(nextDocs))
    saveToLocalDisk(nextDocs)
  }, [saveToLocalDisk])

  const persistFolders = useCallback((nextFolders: LocalFolder[]) => {
    if (typeof window === 'undefined') return
    localStorage.setItem(FOLDERS_STORAGE_KEY, JSON.stringify(nextFolders))
    saveToLocalDisk(docsRef.current, nextFolders)
  }, [saveToLocalDisk])

  const scheduleSave = useCallback(
    (contentJSON: JSONContent) => {
      if (isSwitchingRef.current) return
      const docId = activeDocIdRef.current
      if (!docId) return
      const tabId = docsRef.current.find((doc) => doc.id === docId)?.activeTabId
      if (!tabId) return
      setSaveStatus('saving')
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(() => {
        setDocs((prev) => {
          const next = prev.map((doc) => {
            if (doc.id !== docId) return doc
            const tabs = doc.tabs.map((tab) =>
              tab.id === tabId ? { ...tab, content: contentJSON } : tab,
            )
            return { ...doc, tabs, updatedAt: Date.now() }
          })
          persistDocs(next)
          return next
        })
        setSaveStatus('saved')
      }, AUTO_SAVE_DELAY)
    },
    [persistDocs],
  )

  /* ----- editor instance ----- */
  /* FIX Cmd+Z: removed formatPainterActive and storedMarks from deps
     so the editor is NOT recreated when format painter toggles. Uses refs instead. */
  const editor = useEditor({
    extensions: [
      StarterKit,
      Placeholder.configure({ placeholder: 'Start writing… AI will suggest as you type.' }),
      CharacterCount,
      Underline,
      Highlight.configure({ multicolor: true }),
      TextStyle,
      FontSizeExtension,
      LineHeightExtension,
      Color,
      FontFamily,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Link.configure({ autolink: true, openOnClick: false }),
      Table.configure({ resizable: true, allowTableNodeSelection: true }),
      TableRow,
      StyledTableHeader,
      StyledTableCell,
      Superscript,
      Subscript,
      MathNode,
      ResizableImage,
      PageBreakExtension,
      ScreenPaginationExtension,
      AIChatPreviewExtension,
      AIGhostTextExtension.configure({
        backendUrl,
        debounceMs: 200,
        minWords: 5,
        maxWords: 20,
        onStatusChange: (s) => { setGhostStatus(s); setHasGhostSuggestion(s === 'ready') },
      }),
      GrammarFixExtension.configure({
        backendUrl,
        onSuggestionChange: (s) => setHasGrammarSuggestion(s !== null),
      }),
    ],
    immediatelyRender: false,
    editorProps: { attributes: { class: 'tiptap-editor', spellcheck: 'false' } },
    onUpdate: ({ editor: ed }) => scheduleSave(ed.getJSON()),
    onSelectionUpdate: ({ editor: ed }) => {
      // Format painter: apply stored marks when clicking on text
      if (formatPainterActiveRef.current && storedMarksRef.current && !ed.state.selection.empty) {
        ed.chain().focus().unsetAllMarks().run()
        for (const mark of storedMarksRef.current) {
          try {
            ed.chain().focus().setMark(mark.type.name, mark.attrs).run()
          } catch { /* unsupported mark */ }
        }
        setFormatPainterActive(false)
        setStoredMarks(null)
      }
    },
  }, [backendUrl, scheduleSave])

  /* ----- load content when active doc/tab changes ----- */
  const activeDoc = docs.find((d) => d.id === activeDocId) ?? null
  const activeTab = activeDoc?.tabs.find((t) => t.id === activeDoc.activeTabId) ?? null

  useEffect(() => {
    if (!editor || !activeTab) return
    isSwitchingRef.current = true
    editor.commands.setContent(activeTab.content || emptyContent, false)
    try { editor.commands.clearGhostText() } catch { /* noop */ }
    try { editor.commands.clearGrammarFix() } catch { /* noop */ }
    try { editor.commands.clearAIChatPreview() } catch { /* noop */ }
    setTimeout(() => { isSwitchingRef.current = false; setSaveStatus('saved') }, 0)
  }, [activeDocId, activeDoc?.activeTabId, editor]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { return () => { if (saveTimer.current) clearTimeout(saveTimer.current) } }, [])

  /* ----- Screen pagination: reserve page gaps even inside long paragraphs ----- */
  useEffect(() => {
    if (!editor || !paperRef.current) return
    let paginationTimer: ReturnType<typeof setTimeout> | null = null
    let paginationRun = 0

    const applyPageBreaks = (breaks: ScreenPageBreak[]) => {
      paginationApplyingRef.current = true
      editor.commands.setScreenPageBreaks(breaks)
      paginationApplyingRef.current = false
    }

    const commitPageLayout = (contentTop: number, breaks: ScreenPageBreak[]) => {
      const totalPages = breaks.length + 1
      const labeledBreaks = breaks.map((pageBreak, index) => ({
        ...pageBreak,
        label: showPageNumbers ? `${index + 2} / ${totalPages}` : '',
      }))
      applyPageBreaks(labeledBreaks)
      const boundaries = breaks.map((_pageBreak, index) => (
        contentTop + PAGE_HEIGHT + index * (PAGE_HEIGHT + PAGE_GAP)
      ))
      setPageBoundaries((current) => (
        current.length === boundaries.length && current.every((value, index) => Math.abs(value - boundaries[index]) < 0.5)
          ? current
          : boundaries
      ))
      setPageCount(boundaries.length + 1)
    }

    const runPagination = () => {
      const currentRun = ++paginationRun
      applyPageBreaks([])

      const paper = paperRef.current
      if (!paper || currentRun !== paginationRun) return
      const editorEl = editor.view.dom as HTMLElement
      const paperTop = paper.getBoundingClientRect().top
      const contentTop = editorEl.getBoundingClientRect().top - paperTop
      const contentBottom = editorEl.getBoundingClientRect().bottom - paperTop
      const breaks: ScreenPageBreak[] = []
      let insertedHeight = 0

      for (let guard = 0; guard < 80; guard += 1) {
        const pageTop = contentTop + breaks.length * (PAGE_HEIGHT + PAGE_GAP)
        const writableBottom = pageTop + PAGE_HEIGHT - PAGE_BOTTOM_MARGIN
        const writableBottomInOriginalFlow = writableBottom - insertedHeight

        if (contentBottom + insertedHeight <= writableBottom + 0.5) break

        const manualSplit = findManualPageSplitPoint(editor, paperTop, writableBottomInOriginalFlow, breaks)
        const split = manualSplit || findPageSplitPoint(editor, paperTop, writableBottomInOriginalFlow)
        if (!split) break

        const splitTopWithInsertedBreaks = split.top + insertedHeight
        const pageEdgeOffset = Math.max(0, pageTop + PAGE_HEIGHT - splitTopWithInsertedBreaks)
        const nextBreak: ScreenPageBreak = {
          pos: split.pos,
          offset: pageEdgeOffset,
          height: pageEdgeOffset + PAGE_GAP + PAGE_TOP_MARGIN,
        }
        breaks.push(nextBreak)
        insertedHeight += nextBreak.height
      }

      commitPageLayout(contentTop, breaks)
    }

    const schedulePagination = (delay = 90) => {
      if (paginationApplyingRef.current) return
      if (paginationTimer) clearTimeout(paginationTimer)
      paginationTimer = setTimeout(runPagination, delay)
    }

    const handleEditorUpdate = () => schedulePagination()
    const handleResize = () => schedulePagination(0)

    schedulePagination(0)
    editor.on('update', handleEditorUpdate)
    window.addEventListener('resize', handleResize)
    return () => {
      paginationRun += 1
      if (paginationTimer) clearTimeout(paginationTimer)
      applyPageBreaks([])
      editor.off('update', handleEditorUpdate)
      window.removeEventListener('resize', handleResize)
    }
  }, [editor, view, sidebarWidth, showRightSidebar, columns, showHeaderFooter, showPageNumbers])

  /* ----- TOC: update when editor content changes ----- */
  useEffect(() => {
    if (!editor) return
    const updateTOC = () => {
      const items: TOCItem[] = []
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
          items.push({ level: node.attrs.level, text: node.textContent, pos })
        }
      })
      setTocItems(items)
    }
    editor.on('update', updateTOC)
    updateTOC()
    return () => { editor.off('update', updateTOC) }
  }, [editor, view])

  /* ----- Scan superscript citations to map [N] → page index ----- */
  useEffect(() => {
    if (!editor || !paperRef.current) return
    const scan = () => {
      const paper = paperRef.current
      if (!paper) return
      const sups = paper.querySelectorAll('.tiptap-editor sup')
      const paperRect = paper.getBoundingClientRect()
      const map = new Map<number, number>()
      sups.forEach((sup) => {
        const txt = sup.textContent?.trim() || ''
        const m = txt.match(/\[(\d+)\]/)
        if (!m) return
        const n = parseInt(m[1])
        if (map.has(n)) return // use first occurrence
        const supRect = sup.getBoundingClientRect()
        const relTop = supRect.top - paperRect.top
        const pageIndex = pageBoundaries.filter((boundary) => relTop >= boundary + PAGE_GAP).length
        map.set(n, pageIndex)
      })
      setFootnotePageMap(map)
    }
    const raf = () => requestAnimationFrame(scan)
    editor.on('update', raf)
    // Also re-scan when page-count ResizeObserver fires
    const scrollEl = paperRef.current.closest('.ed-main')
    if (scrollEl) scrollEl.addEventListener('scroll', raf, { passive: true })
    raf()
    return () => {
      editor.off('update', raf)
      if (scrollEl) scrollEl.removeEventListener('scroll', raf)
    }
  }, [editor, view, pageBoundaries])

  /* ----- Table context menu ----- */
  useEffect(() => {
    if (!editor) return
    const handleContext = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      const cell = target.closest('td, th')
      if (!cell) return
      e.preventDefault()
      const position = editor.view.posAtDOM(cell, 0) + 1
      editor.chain().focus().setTextSelection(position).run()
      setTableCtx({
        visible: true,
        x: Math.min(e.clientX, window.innerWidth - 205),
        y: Math.min(e.clientY, window.innerHeight - 330),
      })
    }
    const editorEl = editor.view.dom
    editorEl.addEventListener('contextmenu', handleContext)
    return () => editorEl.removeEventListener('contextmenu', handleContext)
  }, [editor])

  // Close table context menu outside the menu, or with Escape.
  useEffect(() => {
    if (!tableCtx.visible) return
    const handler = (event: MouseEvent) => {
      if (tableMenuRef.current?.contains(event.target as Node)) return
      setTableCtx({ visible: false, x: 0, y: 0 })
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTableCtx({ visible: false, x: 0, y: 0 })
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [tableCtx.visible])

  /* ----- translate handler ----- */
  const handleTranslate = useCallback(() => {
    setRightSidebarTab('translate')
    setShowRightSidebar(true)
  }, [])

  /* ----- export handler ----- */
  const handleExport = useCallback((format: 'pdf' | 'doc' | 'txt' | 'html') => {
    if (!editor) return
    const title = activeDoc?.title || 'document'
    const hdr = activeDoc?.headerText || ''
    const ftr = activeDoc?.footerText || ''
    const hdrAlign = activeDoc?.headerAlign || 'center'
    const ftrAlign = activeDoc?.footerAlign || 'center'
    switch (format) {
      case 'pdf': {
        const html = editor.getHTML()
        const printWin = window.open('', '_blank', 'width=800,height=1000')
        if (!printWin) { window.print(); break }
        printWin.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 760px; margin: 40px auto; padding: 0 24px; line-height: 1.7; color: #1f2937; font-size: 15px; }
          h1 { font-size: 26px; margin: 0 0 0.5em; border-bottom: 1px solid #e5e7eb; padding-bottom: 8px; }
          h2 { font-size: 20px; margin: 1em 0 0.4em; } h3 { font-size: 16px; margin: 0.8em 0 0.3em; }
          table { border-collapse: collapse; width: 100%; margin: 1em 0; }
          td, th { border: 1px solid #d1d5db; padding: 8px 12px; font-size: 14px; } th { background: #f9fafb; font-weight: 600; }
          blockquote { border-left: 3px solid #0f766e; padding-left: 16px; color: #6b7280; font-style: italic; margin: 1em 0; }
          pre { background: #f3f4f6; padding: 12px; border-radius: 6px; overflow-x: auto; font-size: 13px; }
          code { background: #f3f4f6; padding: 2px 4px; border-radius: 3px; font-size: 0.9em; } pre code { background: none; padding: 0; }
          mark { background: #fef08a; padding: 1px 2px; } a { color: #0f766e; }
          sup { font-size: 0.75em; color: #0f766e; font-weight: 600; }
          hr { border: none; page-break-after: always; break-after: page; margin: 2em 0; }
          .image-wrapper { margin: 1em 0; } .image-wrapper img { max-width: 100%; }
          .header-area { color: #9ca3af; font-size: 12px; margin-bottom: 24px; border-bottom: 1px solid #e5e7eb; padding-bottom: 8px; }
          .footer-area { color: #9ca3af; font-size: 12px; margin-top: 24px; border-top: 1px solid #e5e7eb; padding-top: 8px; white-space: pre-line; }
          @media print { body { margin: 0; max-width: none; } @page { margin: 1in; @bottom-center { content: counter(page); } } }
        </style></head><body>${hdr ? `<div class="header-area" style="text-align:${hdrAlign}">${hdr}</div>` : ''}<h1>${title}</h1>${html}${ftr ? `<div class="footer-area" style="text-align:${ftrAlign}">${ftr}</div>` : ''}</body></html>`)
        printWin.document.close()
        setTimeout(() => { printWin.print(); }, 500)
        break
      }
      case 'doc': {
        const html = editor.getHTML()
        const docContent = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:sans-serif;line-height:1.6}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:8px}th{background:#f5f5f5}</style></head><body>${hdr ? `<div style="text-align:${hdrAlign};color:#999;font-size:10pt;border-bottom:1px solid #ddd;padding-bottom:6px">${hdr}</div>` : ''}<h1>${title}</h1>${html}${ftr ? `<div style="text-align:${ftrAlign};color:#999;font-size:10pt;border-top:1px solid #ddd;padding-top:6px;margin-top:24px;white-space:pre-line">${ftr}</div>` : ''}</body></html>`
        downloadBlob(new Blob(['\ufeff', docContent], { type: 'application/msword' }), `${title}.doc`)
        break
      }
      case 'txt':
        downloadBlob(new Blob([editor.getText({ blockSeparator: '\n' })], { type: 'text/plain;charset=utf-8' }), `${title}.txt`)
        break
      case 'html': {
        const fullHTML = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:sans-serif;max-width:800px;margin:40px auto;padding:0 20px;line-height:1.6}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:8px}th{background:#f5f5f5}.image-wrapper{margin:1em 0}.image-wrapper img{max-width:100%}</style></head><body><h1>${title}</h1>${editor.getHTML()}</body></html>`
        downloadBlob(new Blob([fullHTML], { type: 'text/html;charset=utf-8' }), `${title}.html`)
        break
      }
    }
  }, [editor, activeDoc?.title, activeDoc?.headerText, activeDoc?.footerText, activeDoc?.headerAlign, activeDoc?.footerAlign])

  /* ----- insert equation ----- */
  const handleInsertEquation = useCallback(() => {
    if (!editor) return
    const latex = prompt('Enter LaTeX equation (e.g., E = mc^2, \\frac{a}{b}, \\int_0^1 f(x)dx):', '')
    if (latex === null) return
    editor.chain().focus().insertMathBlock(latex).run()
  }, [editor])

  /* ----- page break ----- */
  const handlePageBreak = useCallback(() => {
    if (!editor) return
    editor.chain().focus().setHorizontalRule().run()
  }, [editor])

  /* ----- insert image ----- */
  const handleInsertImage = useCallback(() => {
    if (!editor) return
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        const src = reader.result as string
        editor.chain().focus().insertImage({ src }).run()
      }
      reader.readAsDataURL(file)
    }
    input.click()
  }, [editor])

  /* ----- format painter ----- */
  const handleFormatPainter = useCallback(() => {
    if (!editor) return
    if (formatPainterActive) {
      setFormatPainterActive(false)
      setStoredMarks(null)
      return
    }
    const { $from } = editor.state.selection
    const marks = $from.marks()
    setStoredMarks(marks.map((m) => ({ type: { name: m.type.name }, attrs: m.attrs })))
    setFormatPainterActive(true)
  }, [editor, formatPainterActive])

  /* ----- voice typing ----- */
  const handleToggleVoice = useCallback(() => {
    if (isVoiceTyping) {
      recognitionRef.current?.stop()
      setIsVoiceTyping(false)
      return
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) { alert('Voice typing is not supported in this browser. Please use Chrome.'); return }
    const recognition = new SR()
    recognition.continuous = true
    recognition.interimResults = false
    const text = editor?.getText() || ''
    recognition.lang = /[\u4e00-\u9fff]/.test(text) ? 'zh-CN' : 'en-US'
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = (event: any) => {
      let transcript = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) transcript += event.results[i][0].transcript
      }
      if (transcript && editor) editor.chain().focus().insertContent(transcript).run()
    }
    recognition.onerror = () => setIsVoiceTyping(false)
    recognition.onend = () => setIsVoiceTyping(false)
    recognition.start()
    recognitionRef.current = recognition
    setIsVoiceTyping(true)
  }, [editor, isVoiceTyping])

  /* ----- header/footer updaters ----- */
  const updateHeaderText = useCallback((text: string) => {
    setDocs((prev) => {
      const next = prev.map((d) => d.id === activeDocId ? { ...d, headerText: text, updatedAt: Date.now() } : d)
      persistDocs(next)
      return next
    })
  }, [activeDocId, persistDocs])

  const updateFooterText = useCallback((text: string) => {
    setDocs((prev) => {
      const next = prev.map((d) => d.id === activeDocId ? { ...d, footerText: text, updatedAt: Date.now() } : d)
      persistDocs(next)
      return next
    })
  }, [activeDocId, persistDocs])

  const updateHeaderAlign = useCallback((align: HFAlign) => {
    setDocs((prev) => {
      const next = prev.map((d) => d.id === activeDocId ? { ...d, headerAlign: align, updatedAt: Date.now() } : d)
      persistDocs(next)
      return next
    })
  }, [activeDocId, persistDocs])

  const updateFooterAlign = useCallback((align: HFAlign) => {
    setDocs((prev) => {
      const next = prev.map((d) => d.id === activeDocId ? { ...d, footerAlign: align, updatedAt: Date.now() } : d)
      persistDocs(next)
      return next
    })
  }, [activeDocId, persistDocs])

  /** Append text to the footer (used by Reference dialog) */
  const appendToFooter = useCallback((text: string) => {
    setShowHeaderFooter(true) // ensure header/footer is visible
    setDocs((prev) => {
      const next = prev.map((d) => {
        if (d.id !== activeDocId) return d
        const existing = d.footerText || ''
        const footerText = existing ? `${existing}\n${text}` : text
        return { ...d, footerText, updatedAt: Date.now() }
      })
      persistDocs(next)
      return next
    })
  }, [activeDocId, persistDocs])

  /* ----- AI Ideas handler ----- */
  const handleAIIdeas = useCallback(async () => {
    if (!editor || aiIdeasLoading) return
    const text = editor.getText()
    if (!text.trim()) { alert('Write some content first so AI can suggest ideas.'); return }
    setAiIdeasLoading(true)
    setShowAIIdeas(true)
    try {
      const apiKey = typeof window !== 'undefined' ? localStorage.getItem('tabwrite_api_key') ?? '' : ''
      const res = await fetch(`${backendUrl}/api/ai-ideas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(apiKey ? { 'X-API-Key': apiKey } : {}) },
        body: JSON.stringify({ text, tone: aiTone }),
      })
      if (!res.ok) { const err = await res.json().catch(() => ({})); alert(`AI Ideas failed: ${(err as {error?:string}).error || 'Unknown'}`); return }
      const { ideas } = await res.json() as { ideas: string }
      setAiIdeas(ideas || 'No ideas generated.')
    } catch (e) { console.error('[AIIdeas]', e); alert('AI Ideas failed.') }
    finally { setAiIdeasLoading(false) }
  }, [editor, backendUrl, aiTone, aiIdeasLoading])

  /* ----- doc operations (home page) ----- */
  const createNewDoc = () => {
    const folderId = folders.some((folder) => folder.id === activeFolderId) ? activeFolderId : null
    const d = createDoc('Untitled document', folderId, 'document')
    setDocs((prev) => { const next = [d, ...prev]; persistDocs(next); return next })
    setActiveDocId(d.id)
    setView('editor')
  }
  const openDoc = (id: string) => { setActiveDocId(id); setView('editor') }
  const deleteDocFromHome = (id: string) => {
    setDocs((prev) => {
      const deletedDoc = prev.find((doc) => doc.id === id)
      let next = prev.filter((doc) => doc.id !== id)
      if (deletedDoc?.kind !== 'diary' && !next.some((doc) => doc.kind !== 'diary')) {
        next = [createDoc(), ...next]
      }
      persistDocs(next); return next
    })
    if (activeDocId === id) setActiveDocId(null)
  }

  const openOrCreateDiaryEntry = (dateKey: string) => {
    const existing = docs.find((doc) => doc.kind === 'diary' && doc.diaryDate === dateKey)
    if (existing) {
      openDoc(existing.id)
      return
    }
    const entry = createDoc(formatDiaryDate(dateKey, false), null, 'diary', dateKey)
    setDocs((prev) => {
      const next = [entry, ...prev]
      persistDocs(next)
      return next
    })
    setActiveDocId(entry.id)
    setView('editor')
  }

  const createFolder = (event: React.FormEvent) => {
    event.preventDefault()
    const name = newFolderName.trim()
    if (!name) return
    const existing = folders.find((folder) => folder.name.toLowerCase() === name.toLowerCase())
    if (existing) {
      setActiveFolderId(existing.id)
      setCreatingFolder(false)
      setNewFolderName('')
      return
    }
    const folder: LocalFolder = { id: `folder-${uid()}`, name, createdAt: Date.now() }
    setFolders((prev) => {
      const next = [...prev, folder]
      persistFolders(next)
      return next
    })
    setActiveFolderId(folder.id)
    setCreatingFolder(false)
    setNewFolderName('')
  }

  const deleteFolder = (folderId: string) => {
    const folder = folders.find((candidate) => candidate.id === folderId)
    if (!folder || !window.confirm(`Delete "${folder.name}"? Documents in it will be moved to Unfiled.`)) return
    setFolders((prev) => {
      const next = prev.filter((folder) => folder.id !== folderId)
      persistFolders(next)
      return next
    })
    setDocs((prev) => {
      const next = prev.map((doc) => (doc.folderId === folderId ? { ...doc, folderId: null } : doc))
      persistDocs(next)
      return next
    })
    if (activeFolderId === folderId) setActiveFolderId('unfiled')
  }

  const moveDocToFolder = (docId: string, folderId: string) => {
    setDocs((prev) => {
      const next = prev.map((doc) => (
        doc.id === docId ? { ...doc, folderId: folderId || null, updatedAt: Date.now() } : doc
      ))
      persistDocs(next)
      return next
    })
  }

  /* ----- tab operations ----- */
  const updateActiveDoc = (fn: (doc: LocalDoc) => LocalDoc) => {
    setDocs((prev) => { const next = prev.map((d) => (d.id === activeDocId ? fn(d) : d)); persistDocs(next); return next })
  }
  const addTab = () => {
    const tab = createTab(`Tab ${(activeDoc?.tabs.length ?? 0) + 1}`)
    const contentJSON = editor?.getJSON()
    if (saveTimer.current) clearTimeout(saveTimer.current)
    updateActiveDoc((doc) => ({
      ...doc,
      tabs: [
        ...doc.tabs.map((existing) =>
          contentJSON && existing.id === doc.activeTabId
            ? { ...existing, content: contentJSON }
            : existing,
        ),
        tab,
      ],
      activeTabId: tab.id,
      updatedAt: Date.now(),
    }))
    setSaveStatus('saved')
  }
  const switchTab = (tabId: string) => {
    if (!activeDoc || !editor) return
    const contentJSON = editor.getJSON()
    if (saveTimer.current) clearTimeout(saveTimer.current)
    setDocs((prev) => {
      const next = prev.map((doc) => {
        if (doc.id !== activeDocId) return doc
        const tabs = doc.tabs.map((t) => (t.id === doc.activeTabId ? { ...t, content: contentJSON } : t))
        return { ...doc, tabs, activeTabId: tabId, updatedAt: Date.now() }
      })
      persistDocs(next); return next
    })
    setSaveStatus('saved')
  }
  const renameTab = (tabId: string, title: string) => {
    updateActiveDoc((doc) => ({ ...doc, tabs: doc.tabs.map((t) => (t.id === tabId ? { ...t, title } : t)), updatedAt: Date.now() }))
  }
  const deleteTab = (tabId: string) => {
    if (!activeDoc || activeDoc.tabs.length <= 1) return
    updateActiveDoc((doc) => {
      const tabs = doc.tabs.filter((t) => t.id !== tabId)
      return { ...doc, tabs, activeTabId: doc.activeTabId === tabId ? tabs[0].id : doc.activeTabId, updatedAt: Date.now() }
    })
  }
  const renameDoc = (newTitle: string) => {
    updateActiveDoc((doc) => ({ ...doc, title: newTitle, updatedAt: Date.now() }))
  }

  /* ----- computed ----- */
  const wordCount = editor?.storage.characterCount?.words() ?? 0
  const charCount = editor?.storage.characterCount?.characters() ?? 0
  const showGhostHint = hasGhostSuggestion
  const showGrammarHint = !hasGhostSuggestion && hasGrammarSuggestion
  const showHint = showGhostHint || showGrammarHint

  /* ----- Parsed footnotes & per-page grouping ----- */
  const parsedFooter = useMemo(() => parseFootnotes(activeDoc?.footerText || ''), [activeDoc?.footerText])
  const pageFootnotes = useMemo(() => {
    const groups = new Map<number, { num: number; text: string }[]>()
    for (const ref of parsedFooter.refs) {
      const pg = footnotePageMap.get(ref.num)
      if (pg === undefined) continue
      if (!groups.has(pg)) groups.set(pg, [])
      groups.get(pg)!.push(ref)
    }
    return groups
  }, [parsedFooter.refs, footnotePageMap])

  const regularDocs = useMemo(() => docs.filter((doc) => doc.kind !== 'diary'), [docs])
  const diaryDocs = useMemo(() => (
    docs.filter((doc) => doc.kind === 'diary' && doc.diaryDate)
      .sort((a, b) => (b.diaryDate || '').localeCompare(a.diaryDate || ''))
  ), [docs])

  const folderCounts = useMemo(() => {
    const counts = new Map<string, number>()
    regularDocs.forEach((doc) => {
      if (doc.folderId) counts.set(doc.folderId, (counts.get(doc.folderId) || 0) + 1)
    })
    return counts
  }, [regularDocs])

  const visibleDocs = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return regularDocs
      .filter((doc) => {
        const folderMatches = activeFolderId === 'all'
          || activeFolderId === 'recent'
          || (activeFolderId === 'unfiled' ? !doc.folderId : doc.folderId === activeFolderId)
        const searchMatches = !query || doc.title.toLowerCase().includes(query)
        return folderMatches && searchMatches
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, activeFolderId === 'recent' ? 12 : undefined)
  }, [activeFolderId, regularDocs, searchQuery])

  const diaryEntriesByDate = useMemo(() => (
    new Map(diaryDocs.map((entry) => [entry.diaryDate as string, entry]))
  ), [diaryDocs])

  const selectedDiaryEntry = diaryEntriesByDate.get(selectedDiaryDate)
  const diaryTotalWords = useMemo(() => (
    diaryDocs.reduce((total, entry) => total + getWordCount(getDocumentText(entry)), 0)
  ), [diaryDocs])

  const diaryStreak = useMemo(() => {
    const recordedDates = new Set(diaryDocs.map((entry) => entry.diaryDate as string))
    if (recordedDates.size === 0) return 0
    const cursor = new Date()
    if (!recordedDates.has(getDateKey(cursor))) cursor.setDate(cursor.getDate() - 1)
    let streak = 0
    while (recordedDates.has(getDateKey(cursor))) {
      streak += 1
      cursor.setDate(cursor.getDate() - 1)
    }
    return streak
  }, [diaryDocs])

  const diaryCalendarCells = useMemo(() => {
    const year = diaryMonth.getFullYear()
    const month = diaryMonth.getMonth()
    const leading = new Date(year, month, 1).getDay()
    const numberOfDays = new Date(year, month + 1, 0).getDate()
    return [
      ...Array.from({ length: leading }, () => null),
      ...Array.from({ length: numberOfDays }, (_, index) => getDateKey(new Date(year, month, index + 1))),
    ]
  }, [diaryMonth])

  const chooseDiaryDate = (dateKey: string) => {
    setSelectedDiaryDate(dateKey)
    const existing = diaryEntriesByDate.get(dateKey)
    if (existing) openDoc(existing.id)
  }

  const currentFolderLabel = activeFolderId === 'all'
    ? 'All documents'
    : activeFolderId === 'recent'
      ? 'Recent'
      : activeFolderId === 'unfiled'
        ? 'Unfiled'
        : folders.find((folder) => folder.id === activeFolderId)?.name || 'Folder'

  /* ================================================================ */
  /*  HOME VIEW                                                        */
  /* ================================================================ */
  if (view === 'home') {
  return (
      <div className="home-shell">
        <header className="home-header">
          <div className="home-logo">
            <div className="logo-mark">T</div>
            <span className="logo-text">TabWrite</span>
          </div>
          <div className="home-header-actions">
            <button type="button" className="theme-toggle" onClick={cycleTheme} title={`Switch to ${nextThemeLabel} mode`} aria-label={`Switch to ${nextThemeLabel} mode`}>
              <ThemeIcon theme={theme} size={18} />
            </button>
            <button type="button" className="home-settings-btn" onClick={() => setShowSettings(true)} title="Settings">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            </button>
          </div>
        </header>
        <div className="home-body">
          <nav className="home-space-tabs" aria-label="Workspace">
            <button type="button" className={homeSpace === 'documents' ? 'active' : ''} onClick={() => setHomeSpace('documents')}>
              Documents
            </button>
            <button type="button" className={homeSpace === 'diary' ? 'active' : ''} onClick={() => setHomeSpace('diary')}>
              Diary
            </button>
          </nav>
          {homeSpace === 'documents' ? (
          <>
          <div className="home-hero">
            <div>
              <h1>Documents</h1>
              <p>{regularDocs.length} file{regularDocs.length === 1 ? '' : 's'} across {folders.length} folder{folders.length === 1 ? '' : 's'}</p>
            </div>
            <div className="home-actions">
              <button type="button" className="home-folder-btn" onClick={() => setCreatingFolder(true)}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7h6l2 2h10v10H3z"/><path d="M12 12v5"/><path d="M9.5 14.5h5"/></svg>
                New folder
              </button>
              <button type="button" className="home-new-btn" onClick={createNewDoc}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                New document
              </button>
            </div>
          </div>
          <div className="home-library">
            <aside className="folder-sidebar" aria-label="Folders">
              <div className="folder-sidebar-heading">Library</div>
              <button type="button" className={`folder-item${activeFolderId === 'all' ? ' active' : ''}`} onClick={() => setActiveFolderId('all')}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>
                <span>All documents</span><small>{regularDocs.length}</small>
              </button>
              <button type="button" className={`folder-item${activeFolderId === 'recent' ? ' active' : ''}`} onClick={() => setActiveFolderId('recent')}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 8v5l3 2"/><path d="M3.5 12a8.5 8.5 0 1 0 2.3-5.8"/><path d="M3 4v5h5"/></svg>
                <span>Recent</span><small>{Math.min(regularDocs.length, 12)}</small>
              </button>
              <button type="button" className={`folder-item${activeFolderId === 'unfiled' ? ' active' : ''}`} onClick={() => setActiveFolderId('unfiled')}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 7h6l2 2h10v10H3z"/></svg>
                <span>Unfiled</span><small>{regularDocs.filter((doc) => !doc.folderId).length}</small>
              </button>
              <div className="folder-sidebar-heading custom">Folders</div>
              {folders.map((folder) => (
                <div key={folder.id} className={`folder-row${activeFolderId === folder.id ? ' active' : ''}`}>
                  <button type="button" className="folder-item custom-folder" onClick={() => setActiveFolderId(folder.id)}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 7h6l2 2h10v10H3z"/></svg>
                    <span>{folder.name}</span><small>{folderCounts.get(folder.id) || 0}</small>
                  </button>
                  <button type="button" className="folder-delete" onClick={() => deleteFolder(folder.id)} title="Delete folder">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                  </button>
                </div>
              ))}
              {creatingFolder ? (
                <form className="folder-create-form" onSubmit={createFolder}>
                  <input autoFocus value={newFolderName} onChange={(event) => setNewFolderName(event.target.value)} placeholder="Folder name" />
                  <div>
                    <button type="submit" disabled={!newFolderName.trim()}>Create</button>
                    <button type="button" onClick={() => { setCreatingFolder(false); setNewFolderName('') }}>Cancel</button>
                  </div>
                </form>
              ) : (
                <button type="button" className="folder-add" onClick={() => setCreatingFolder(true)}>+ Add folder</button>
              )}
            </aside>
            <section className="document-library">
              <div className="home-search-bar">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input className="home-search-input" type="text" placeholder="Search documents..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
              </div>
              <div className="document-section-title">
                <h2>{currentFolderLabel}</h2>
                <span>{visibleDocs.length} item{visibleDocs.length === 1 ? '' : 's'}</span>
              </div>
              <div className="home-grid">
                {!searchQuery.trim() && activeFolderId !== 'recent' && (
                  <button type="button" className="doc-card doc-card-new" onClick={createNewDoc}>
                    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    <span>Blank document</span>
                  </button>
                )}
                {visibleDocs.map((doc, index) => {
                  const preview = getDocumentPreview(doc)
                  return (
                  <div
                    key={doc.id}
                    className="doc-card"
                    style={{ animationDelay: `${Math.min(index + 1, 8) * 34}ms` }}
                    onClick={() => openDoc(doc.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter') openDoc(doc.id) }}
                    role="button"
                    tabIndex={0}
                  >
                    <div className="doc-card-preview">
                      {preview ? <p className="doc-preview-text">{preview}</p> : (
                        <div className="doc-preview-empty" aria-hidden="true"><span /><span /><span /></div>
                      )}
                    </div>
                    <div className="doc-card-info">
                      <div className="doc-card-title">{doc.title || 'Untitled document'}</div>
                      <div className="doc-card-meta">{doc.tabs.length} tab{doc.tabs.length !== 1 ? 's' : ''} &middot; {new Date(doc.updatedAt).toLocaleDateString()}</div>
                      <select
                        className="doc-folder-select"
                        value={doc.folderId || ''}
                        aria-label={`Folder for ${doc.title || 'Untitled document'}`}
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => event.stopPropagation()}
                        onChange={(event) => { event.stopPropagation(); moveDocToFolder(doc.id, event.target.value) }}
                      >
                        <option value="">Unfiled</option>
                        {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                      </select>
                    </div>
                    <button type="button" className="doc-card-delete" title="Delete document" onClick={(e) => { e.stopPropagation(); deleteDocFromHome(doc.id) }}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                  </div>
                  )
                })}
                {visibleDocs.length === 0 && searchQuery.trim() && <div className="home-empty">No documents match your search.</div>}
              </div>
            </section>
            </div>
          </>
          ) : (
            <>
              <div className="home-hero diary-home-hero">
                <div>
                  <h1>Diary</h1>
                  <p>{diaryDocs.length} entr{diaryDocs.length === 1 ? 'y' : 'ies'} recorded</p>
                </div>
                <button type="button" className="home-new-btn diary-write-today" onClick={() => openOrCreateDiaryEntry(getDateKey(new Date()))}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>
                  Write today
                </button>
              </div>
              <div className="diary-layout">
                <aside className="diary-dashboard">
                  <div className="diary-calendar">
                    <div className="diary-calendar-header">
                      <button type="button" onClick={() => setDiaryMonth(new Date(diaryMonth.getFullYear(), diaryMonth.getMonth() - 1, 1))} aria-label="Previous month">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6"/></svg>
                      </button>
                      <strong>{new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(diaryMonth)}</strong>
                      <button type="button" onClick={() => setDiaryMonth(new Date(diaryMonth.getFullYear(), diaryMonth.getMonth() + 1, 1))} aria-label="Next month">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6"/></svg>
                      </button>
                    </div>
                    <div className="diary-weekdays" aria-hidden="true">
                      {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}
                    </div>
                    <div className="diary-calendar-grid">
                      {diaryCalendarCells.map((dateKey, index) => dateKey ? (
                        <button
                          type="button"
                          key={dateKey}
                          className={`${dateKey === selectedDiaryDate ? 'selected' : ''}${diaryEntriesByDate.has(dateKey) ? ' has-entry' : ''}${dateKey === getDateKey(new Date()) ? ' today' : ''}`}
                          onClick={() => chooseDiaryDate(dateKey)}
                          aria-label={formatDiaryDate(dateKey)}
                        >
                          {getDateFromKey(dateKey).getDate()}
                        </button>
                      ) : <span className="empty" key={`empty-${index}`} />)}
                    </div>
                  </div>
                  <div className="diary-stats">
                    <div><strong>{diaryStreak}</strong><span>day streak</span></div>
                    <div><strong>{diaryTotalWords.toLocaleString()}</strong><span>words</span></div>
                    <div><strong>{diaryDocs.length}</strong><span>active days</span></div>
                  </div>
                </aside>
                <section className="diary-entries">
                  <div className="diary-selected">
                    <div>
                      <span className="diary-label">Selected date</span>
                      <h2>{formatDiaryDate(selectedDiaryDate)}</h2>
                      {selectedDiaryEntry && <p>{getDocumentPreview(selectedDiaryEntry) || 'This entry is ready for writing.'}</p>}
                    </div>
                    <button type="button" className="diary-entry-action" onClick={() => openOrCreateDiaryEntry(selectedDiaryDate)}>
                      {selectedDiaryEntry ? 'Open entry' : 'Start entry'}
                    </button>
                  </div>
                  <div className="diary-list-heading">
                    <h2>Recent entries</h2>
                    <span>{diaryDocs.length}</span>
                  </div>
                  {diaryDocs.length === 0 ? (
                    <div className="diary-empty">
                      <h3>No diary entries yet</h3>
                      <p>Select a date and begin your first entry.</p>
                    </div>
                  ) : (
                    <div className="diary-entry-list">
                      {diaryDocs.map((entry) => (
                        <div className="diary-entry-row" key={entry.id}>
                          <button type="button" className="diary-entry-card" onClick={() => openDoc(entry.id)}>
                            <time>{formatDiaryDate(entry.diaryDate as string)}</time>
                            <strong>{entry.title}</strong>
                            <p>{getDocumentPreview(entry) || 'Empty entry'}</p>
                            <small>{getWordCount(getDocumentText(entry))} words</small>
                          </button>
                          <button type="button" className="diary-entry-delete" title="Delete diary entry" onClick={() => deleteDocFromHome(entry.id)}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
        </div>
        {showSettings && <SettingsPanel backendUrl={backendUrl} onBackendUrlChange={(v) => setBackendUrl(v)} aiTone={aiTone} onAiToneChange={setAiTone} onClose={() => setShowSettings(false)} />}
      </div>
    )
  }

  /* ================================================================ */
  /*  EDITOR VIEW                                                      */
  /* ================================================================ */
  return (
    <div className={`editor-shell ${formatPainterActive ? 'format-painter-cursor' : ''}${focusMode ? ' focus-mode' : ''}`}>
      {/* ── Top bar ── */}
      <header className="ed-header">
        <button type="button" className="ed-back" onClick={() => setView('home')} title={activeDoc?.kind === 'diary' ? 'Back to diary' : 'Back to documents'}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        <div className="logo-mark sm">T</div>
        {activeDoc?.kind === 'diary' && <span className="ed-diary-badge">Diary</span>}
        <input className="ed-title-input" value={activeDoc?.title ?? ''} onChange={(e) => renameDoc(e.target.value)} placeholder="Untitled document" />
        <div className="ed-header-right">
          <span className="ed-meta">{wordCount} words · {charCount} chars · {pageCount} pg</span>
          <span className={`ed-save ${saveStatus === 'saved' ? 'saved' : ''}`}><span className="ed-save-dot" />{saveStatus === 'saved' ? 'Saved' : 'Saving…'}</span>
          {ghostStatus === 'loading' && <span className="ed-ai-badge"><AISpinner />AI</span>}
          {isVoiceTyping && <span className="ed-voice-badge"><span className="voice-pulse" />Voice</span>}
          <button type="button" className="theme-toggle focus-mode-button" onClick={() => setFocusMode(true)} title="Focus mode" aria-label="Focus mode">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 3H5a2 2 0 0 0-2 2v3" />
              <path d="M16 3h3a2 2 0 0 1 2 2v3" />
              <path d="M8 21H5a2 2 0 0 1-2-2v-3" />
              <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
            </svg>
          </button>
          <button type="button" className="theme-toggle" onClick={cycleTheme} title={`Switch to ${nextThemeLabel} mode`} aria-label={`Switch to ${nextThemeLabel} mode`} style={{ width: 30, height: 30 }}>
            <ThemeIcon theme={theme} size={16} />
          </button>
        </div>
      </header>

      {/* ── Toolbar ── */}
      <Toolbar
        editor={editor}
        onSettingsOpen={() => setShowSettings(true)}
        onTranslate={handleTranslate}
        isTranslating={false}
        onExport={handleExport}
        onInsertEquation={handleInsertEquation}
        onToggleTOC={() => setShowTOC(!showTOC)}
        showTOC={showTOC}
        onInsertReference={() => setShowRefDialog(true)}
        columns={columns}
        onColumnsChange={setColumns}
        formatPainterActive={formatPainterActive}
        onFormatPainter={handleFormatPainter}
        isVoiceTyping={isVoiceTyping}
        onToggleVoice={handleToggleVoice}
        onPageBreak={handlePageBreak}
        onInsertImage={handleInsertImage}
        showHeaderFooter={showHeaderFooter}
        onToggleHeaderFooter={() => setShowHeaderFooter(!showHeaderFooter)}
        showPageNumbers={showPageNumbers}
        onTogglePageNumbers={() => setShowPageNumbers(!showPageNumbers)}
        onAIIdeas={handleAIIdeas}
        aiIdeasLoading={aiIdeasLoading}
        showRightSidebar={showRightSidebar}
        onToggleRightSidebar={() => setShowRightSidebar(!showRightSidebar)}
      />

      {/* ── Tabs bar ── */}
      <div className="tabs-bar">
        {activeDoc?.tabs.map((tab) => (
          <div key={tab.id} className={`tab-item${tab.id === activeDoc.activeTabId ? ' active' : ''}`} onClick={() => switchTab(tab.id)} onKeyDown={(e) => { if (e.key === 'Enter') switchTab(tab.id) }} role="tab" tabIndex={0}>
            <span className="tab-label" contentEditable suppressContentEditableWarning onBlur={(e) => renameTab(tab.id, e.currentTarget.textContent || tab.title)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}>{tab.title}</span>
            {activeDoc.tabs.length > 1 && <button type="button" className="tab-close" onClick={(e) => { e.stopPropagation(); deleteTab(tab.id) }} title="Close tab">×</button>}
          </div>
        ))}
        <button type="button" className="tab-add" onClick={addTab} title="Add tab">+</button>
      </div>

      {/* ── Main area with optional TOC sidebar ── */}
      <div className="ed-main-wrapper">
        {showTOC && (
          <aside className="toc-panel">
            <div className="toc-header">
              <span>Table of Contents</span>
              <button type="button" onClick={() => setShowTOC(false)} className="toc-close">×</button>
            </div>
            <div className="toc-list">
              {tocItems.length === 0 && <p className="toc-empty">Add headings (H1, H2, H3) to see the table of contents.</p>}
              {tocItems.map((item, i) => (
                <button key={i} type="button" className={`toc-item toc-level-${item.level}`} onClick={() => {
                  editor?.chain().focus().setTextSelection(item.pos + 1).run()
                  setTimeout(() => {
                    const el = editor?.view.domAtPos(item.pos + 1)
                    if (el?.node) (el.node as HTMLElement).scrollIntoView?.({ behavior: 'smooth', block: 'center' })
                  }, 50)
                }}>
                  {item.text || '(empty heading)'}
                </button>
              ))}
            </div>
          </aside>
        )}

        {/* ── Editor ── */}
        <main className="ed-main">
          <div
            ref={paperRef}
            className="ed-paper"
            style={{
              ...(columns > 1 ? { columnCount: columns, columnGap: '2em' } : {}),
              position: 'relative',
            }}
          >
            {/* Header area */}
            {showHeaderFooter && (
              <div className="paper-header">
                <div className="paper-hf-bar">
                  <div className="paper-hf-align-btns">
                    {(['left', 'center', 'right'] as const).map((a) => (
                      <button key={a} type="button" className={`paper-hf-align-btn${(activeDoc?.headerAlign || 'center') === a ? ' active' : ''}`} onClick={() => updateHeaderAlign(a)} title={`Align ${a}`}>
                        {a === 'left' ? '◁' : a === 'center' ? '◇' : '▷'}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  className="paper-header-input"
                  style={{ textAlign: activeDoc?.headerAlign || 'center' }}
                  value={activeDoc?.headerText || ''}
                  onChange={(e) => updateHeaderText(e.target.value)}
                  placeholder="Header text…"
                  rows={1}
                  onInput={(e) => { const t = e.currentTarget; t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px' }}
                />
              </div>
            )}

            {/* Page boundary gaps + per-page footnotes */}
            {pageBoundaries.map((boundaryTop, i) => {
              const fn = pageFootnotes.get(i) || []
              const fnBlockH = fn.length > 0 ? fn.length * 18 + 14 : 0
              return (
                <div key={`pb-${i}`}>
                  {/* Per-page footnotes (references cited on this page) */}
                  {fn.length > 0 && (
                    <div className="page-footnotes" style={{ top: `${boundaryTop - fnBlockH - 4}px` }}>
                      <div className="page-footnotes-divider" />
                      {fn.map((f) => (
                        <div key={f.num} className="page-footnote-entry">{f.text}</div>
                      ))}
                    </div>
                  )}
                  {/* General (non-reference) footer text overlay */}
                  {showHeaderFooter && parsedFooter.general && (
                    <div
                      className="page-hf-overlay page-hf-footer"
                      style={{ top: `${boundaryTop - fnBlockH - 22}px`, textAlign: activeDoc?.footerAlign || 'center' }}
                    >
                      {parsedFooter.general}
                    </div>
                  )}
                  {/* Per-page header overlay (top of page i+1) */}
                  {showHeaderFooter && activeDoc?.headerText && (
                    <div
                      className="page-hf-overlay page-hf-header"
                      style={{ top: `${boundaryTop + 30}px`, textAlign: activeDoc?.headerAlign || 'center' }}
                    >
                      {activeDoc.headerText}
                    </div>
                  )}
                </div>
              )
            })}

            {/* Last page: footnotes */}
            {(() => {
              const lastFn = pageFootnotes.get(pageCount - 1) || []
              const lastFnH = lastFn.length > 0 ? lastFn.length * 18 + 14 : 0
              const lastBottom = pageBoundaries.length > 0
                ? pageBoundaries[pageBoundaries.length - 1] + PAGE_GAP + PAGE_HEIGHT
                : PAGE_HEIGHT + 48
              return (
                <>
                  {lastFn.length > 0 && (
                    <div className="page-footnotes" style={{ top: `${lastBottom - lastFnH - 4}px` }}>
                      <div className="page-footnotes-divider" />
                      {lastFn.map((f) => (
                        <div key={f.num} className="page-footnote-entry">{f.text}</div>
                      ))}
                    </div>
                  )}
                </>
              )
            })()}

          <EditorContent editor={editor} />

            {/* Footer / references editor area */}
            {showHeaderFooter && (
              <div className="paper-footer">
                <div className="paper-hf-bar">
                  <span style={{ fontSize: 10, color: 'var(--c-text-3)', marginRight: 'auto' }}>References &amp; Footer — entries like [1] appear as footnotes on the cited page</span>
                  <div className="paper-hf-align-btns">
                    {(['left', 'center', 'right'] as const).map((a) => (
                      <button key={a} type="button" className={`paper-hf-align-btn${(activeDoc?.footerAlign || 'center') === a ? ' active' : ''}`} onClick={() => updateFooterAlign(a)} title={`Align ${a}`}>
                        {a === 'left' ? '◁' : a === 'center' ? '◇' : '▷'}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  className="paper-footer-input"
                  style={{ textAlign: activeDoc?.footerAlign || 'center' }}
                  value={activeDoc?.footerText || ''}
                  onChange={(e) => updateFooterText(e.target.value)}
                  placeholder="Footer & references — [1] entries shown as footnotes per page…"
                  rows={1}
                  onInput={(e) => { const t = e.currentTarget; t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px' }}
                />
              </div>
            )}
        </div>
      </main>

        {/* ── Resize handle + Right sidebar ── */}
        {showRightSidebar && (
          <>
            <div
              className={`sidebar-resize-handle${sidebarDragRef.current ? ' dragging' : ''}`}
              onMouseDown={startSidebarDrag}
            />
            <RightSidebar
              editor={editor}
              backendUrl={backendUrl}
              activeTab={rightSidebarTab}
              onTabChange={setRightSidebarTab}
              onClose={() => setShowRightSidebar(false)}
              style={{ width: sidebarWidth }}
            />
          </>
        )}
      </div>

      {/* ── Table context menu ── */}
      {tableCtx.visible && editor && (
        <div
          ref={tableMenuRef}
          className="table-context-menu"
          style={{ position: 'fixed', top: tableCtx.y, left: tableCtx.x, zIndex: 300 }}
        >
          <button type="button" onClick={() => { editor.chain().focus().addRowBefore().run(); setTableCtx({ visible: false, x: 0, y: 0 }) }}>Insert row above</button>
          <button type="button" onClick={() => { editor.chain().focus().addRowAfter().run(); setTableCtx({ visible: false, x: 0, y: 0 }) }}>Insert row below</button>
          <button type="button" onClick={() => { editor.chain().focus().addColumnBefore().run(); setTableCtx({ visible: false, x: 0, y: 0 }) }}>Insert column left</button>
          <button type="button" onClick={() => { editor.chain().focus().addColumnAfter().run(); setTableCtx({ visible: false, x: 0, y: 0 }) }}>Insert column right</button>
          <div className="ctx-sep" />
          <button type="button" onClick={() => { editor.chain().focus().toggleHeaderRow().run(); setTableCtx({ visible: false, x: 0, y: 0 }) }}>Toggle header row</button>
          <button type="button" disabled={!editor.can().mergeCells()} onClick={() => { editor.chain().focus().mergeCells().run(); setTableCtx({ visible: false, x: 0, y: 0 }) }}>Merge cells</button>
          <button type="button" disabled={!editor.can().splitCell()} onClick={() => { editor.chain().focus().splitCell().run(); setTableCtx({ visible: false, x: 0, y: 0 }) }}>Split cell</button>
          <div className="ctx-sep" />
          <button type="button" onClick={() => { editor.chain().focus().deleteRow().run(); setTableCtx({ visible: false, x: 0, y: 0 }) }}>Delete row</button>
          <button type="button" onClick={() => { editor.chain().focus().deleteColumn().run(); setTableCtx({ visible: false, x: 0, y: 0 }) }}>Delete column</button>
          <button type="button" className="ctx-danger" onClick={() => { editor.chain().focus().deleteTable().run(); setTableCtx({ visible: false, x: 0, y: 0 }) }}>Delete table</button>
        </div>
      )}

      {/* ── AI Ideas panel ── */}
      {showAIIdeas && (
        <div className="ai-ideas-overlay" onClick={() => setShowAIIdeas(false)}>
          <div className="ai-ideas-panel" onClick={(e) => e.stopPropagation()}>
            <div className="ai-ideas-header">
              <h3>💡 AI Writing Ideas</h3>
              <button type="button" className="ai-ideas-close" onClick={() => setShowAIIdeas(false)}>×</button>
            </div>
            <div className="ai-ideas-body">
              {aiIdeasLoading ? (
                <div className="ai-ideas-loading"><AISpinner /> Generating ideas…</div>
              ) : (
                <div className="ai-ideas-content">{aiIdeas}</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Hint bar ── */}
      {showHint && (
        <div className="hint-bar">
          {showGhostHint && (<><span><kbd>Tab</kbd> Accept suggestion</span><span className="hint-sep">·</span><span><kbd>Esc</kbd> Dismiss</span></>)}
          {showGrammarHint && (<><span>✏️ Improvement available</span><span className="hint-sep">|</span><span><kbd>Space</kbd> Apply fix</span><span className="hint-sep">·</span><span><kbd>Esc</kbd> Ignore</span></>)}
        </div>
      )}

      {/* ── Keyboard shortcut hint ── */}
      <div className="shortcut-bar">
        <span><kbd>⌘Z</kbd> Undo</span>
        <span><kbd>⌘⇧Z</kbd> Redo</span>
        <span><kbd>Tab</kbd> Accept AI</span>
        <span><kbd>Space</kbd> Accept grammar</span>
        <span><kbd>Esc</kbd> Dismiss</span>
        <span><kbd>⌘↵</kbd> Page break</span>
      </div>

      {/* ── Settings ── */}
      {showSettings && <SettingsPanel backendUrl={backendUrl} onBackendUrlChange={(v) => setBackendUrl(v)} aiTone={aiTone} onAiToneChange={setAiTone} onClose={() => setShowSettings(false)} />}

      {/* ── Reference Dialog ── */}
      {showRefDialog && <ReferenceDialog editor={editor} backendUrl={backendUrl} onClose={() => setShowRefDialog(false)} onAppendToFooter={appendToFooter} />}

      {focusMode && (
        <button type="button" className="focus-mode-exit" onClick={() => setFocusMode(false)} title="Exit focus mode" aria-label="Exit focus mode">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 3v3a2 2 0 0 1-2 2H3" />
            <path d="M16 3v3a2 2 0 0 0 2 2h3" />
            <path d="M8 21v-3a2 2 0 0 0-2-2H3" />
            <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
          </svg>
        </button>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
function AISpinner() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" style={{ animation: 'spin 1s linear infinite' }}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      <circle cx="7" cy="7" r="5.5" stroke="currentColor" strokeWidth="1.5" strokeDasharray="25" strokeDashoffset="10" strokeLinecap="round" />
    </svg>
  )
}

function ThemeIcon({ theme, size }: { theme: ThemeMode; size: number }) {
  if (theme === 'dark') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.75">
        <circle cx="12" cy="12" r="8" />
        <circle cx="12" cy="12" r="3.25" fill="var(--c-surface)" stroke="none" />
      </svg>
    )
  }

  if (theme === 'black') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="5" />
        <line x1="12" y1="1" x2="12" y2="3" />
        <line x1="12" y1="21" x2="12" y2="23" />
        <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
        <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
        <line x1="1" y1="12" x2="3" y2="12" />
        <line x1="21" y1="12" x2="23" y2="12" />
        <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
        <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
      </svg>
    )
  }

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  )
}
