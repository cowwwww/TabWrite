'use client'

import { useState, useRef, useEffect, useCallback, type ReactNode } from 'react'
import type { Editor } from '@tiptap/react'

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  revised?: string | null
  revisionApplied?: boolean
  revisionPreviewActive?: boolean
  revisionPreviewDismissed?: boolean
  insertionPreviewActive?: boolean
  inserted?: boolean
  canInsert?: boolean
  selection?: ChatSelection | null
  resources?: string[]
}

interface ChatSelection {
  text: string
  from: number
  to: number
}

interface ChatResource {
  id: string
  name: string
  kind: 'image' | 'pdf'
  dataUrl: string
  size: number
}

export type SidebarTab = 'links' | 'pdf' | 'translate' | 'chat'

interface RightSidebarProps {
  editor: Editor | null
  backendUrl: string
  onClose: () => void
  activeTab: SidebarTab
  onTabChange: (tab: SidebarTab) => void
  style?: React.CSSProperties
}

/* ------------------------------------------------------------------ */
/*  Word-level diff helper (for chat revised text)                     */
/* ------------------------------------------------------------------ */

interface DiffSeg {
  type: 'equal' | 'remove' | 'add'
  text: string
}

const CJK_DIFF_RANGE = /[\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef]/

function diffTokens(text: string) {
  const tokens: string[] = []
  let buffer = ''
  for (const character of text) {
    if (CJK_DIFF_RANGE.test(character)) {
      if (buffer) { tokens.push(buffer); buffer = '' }
      tokens.push(character)
      continue
    }
    if (/\s/.test(character)) {
      if (buffer) { tokens.push(buffer); buffer = '' }
      if (tokens.length && /^\s+$/.test(tokens[tokens.length - 1])) tokens[tokens.length - 1] += character
      else tokens.push(character)
      continue
    }
    buffer += character
  }
  if (buffer) tokens.push(buffer)
  return tokens
}

function wordDiff(a: string, b: string): DiffSeg[] {
  const aw = diffTokens(a), bw = diffTokens(b)
  const m = aw.length, n = bw.length
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0))
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = aw[i - 1] === bw[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])

  const raw: DiffSeg[] = []
  let i = m, j = n
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && aw[i - 1] === bw[j - 1]) { raw.push({ type: 'equal', text: aw[i - 1] }); i--; j-- }
    else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) { raw.push({ type: 'add', text: bw[j - 1] }); j-- }
    else { raw.push({ type: 'remove', text: aw[i - 1] }); i-- }
  }
  raw.reverse()

  const merged: DiffSeg[] = []
  for (const s of raw) {
    if (merged.length && merged[merged.length - 1].type === s.type) merged[merged.length - 1].text += s.text
    else merged.push({ ...s })
  }
  return merged
}

function renderInlineChatMarkdown(text: string): ReactNode[] {
  return text
    .split(/(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_)/g)
    .filter(Boolean)
    .map((part, index) => {
      if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>
      if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) {
        return <strong key={index}>{part.slice(2, -2)}</strong>
      }
      if ((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_'))) {
        return <em key={index}>{part.slice(1, -1)}</em>
      }
      return <span key={index}>{part}</span>
    })
}

function renderChatMarkdown(markdown: string) {
  const nodes: ReactNode[] = []
  let paragraph: string[] = []
  let listItems: string[] = []
  let listType: 'ol' | 'ul' | null = null

  const flushParagraph = () => {
    if (!paragraph.length) return
    nodes.push(<p key={`p-${nodes.length}`}>{renderInlineChatMarkdown(paragraph.join(' '))}</p>)
    paragraph = []
  }
  const flushList = () => {
    if (!listType || !listItems.length) return
    const items = listItems.map((item, index) => <li key={index}>{renderInlineChatMarkdown(item)}</li>)
    nodes.push(listType === 'ol' ? <ol key={`ol-${nodes.length}`}>{items}</ol> : <ul key={`ul-${nodes.length}`}>{items}</ul>)
    listItems = []
    listType = null
  }

  markdown.replace(/\r/g, '').split('\n').forEach((line) => {
    const trimmed = line.trim()
    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/)
    const unordered = trimmed.match(/^[-*]\s+(.+)$/)
    const ordered = trimmed.match(/^\d+[.)]\s+(.+)$/)

    if (!trimmed) {
      flushParagraph()
      flushList()
      return
    }
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      flushParagraph()
      flushList()
      nodes.push(<hr key={`hr-${nodes.length}`} />)
      return
    }
    if (heading) {
      flushParagraph()
      flushList()
      const content = renderInlineChatMarkdown(heading[2])
      if (heading[1].length === 1) nodes.push(<h3 key={`h-${nodes.length}`}>{content}</h3>)
      else if (heading[1].length === 2) nodes.push(<h4 key={`h-${nodes.length}`}>{content}</h4>)
      else nodes.push(<h5 key={`h-${nodes.length}`}>{content}</h5>)
      return
    }
    if (unordered || ordered) {
      flushParagraph()
      const nextType = ordered ? 'ol' : 'ul'
      if (listType && listType !== nextType) flushList()
      listType = nextType
      listItems.push((unordered || ordered)![1])
      return
    }

    flushList()
    paragraph.push(trimmed)
  })

  flushParagraph()
  flushList()
  return <div className="rs-chat-markdown">{nodes}</div>
}

function chatMarkdownToPlainText(markdown: string) {
  const lines: string[] = []
  let paragraph: string[] = []
  let listItems: string[] = []

  const flushParagraph = () => {
    if (!paragraph.length) return
    lines.push(paragraph.join(' '))
    paragraph = []
  }
  const flushList = () => {
    if (!listItems.length) return
    lines.push(...listItems)
    listItems = []
  }

  markdown.replace(/\r/g, '').split('\n').forEach((line) => {
    const trimmed = line.trim()
    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/)
    const unordered = trimmed.match(/^[-*]\s+(.+)$/)
    const ordered = trimmed.match(/^\d+[.)]\s+(.+)$/)

    if (!trimmed) {
      flushParagraph()
      flushList()
      return
    }
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      flushParagraph()
      flushList()
      return
    }
    if (heading) {
      flushParagraph()
      flushList()
      lines.push(heading[2])
      return
    }
    if (unordered || ordered) {
      flushParagraph()
      listItems.push(ordered ? `${ordered[0].match(/^\d+/)?.[0] ?? listItems.length + 1}. ${ordered[1]}` : `• ${(unordered || ordered)![1]}`)
      return
    }

    flushList()
    paragraph.push(trimmed)
  })

  flushParagraph()
  flushList()
  return lines
    .join('\n')
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/^```[^\n]*\n?|\n?```$/g, ''))
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/_([^_\n]+)_/g, '$1')
    .trim()
}

function stripRevisionWrapper(text: string) {
  const lines = text.replace(/\r/g, '').split('\n').map((line) => line.trim()).filter(Boolean)
  while (lines.length && /^(sure|of course|here('| i)?s|below is|this is|i('| a)?ve|i have|fixed|corrected|revised|polished|edited|updated|改好|修改后|润色后)/i.test(lines[0])) {
    lines.shift()
  }
  return lines.join('\n').replace(/^["“”']+|["“”']+$/g, '').trim()
}

function inferRevisionFromReply(reply: string, selection: ChatSelection | null) {
  if (!selection) return null
  const fenced = reply.match(/```(?:[a-z]+)?\s*([\s\S]+?)```/i)
  const labelled = reply.match(/(?:revised|corrected|fixed|polished|edited|updated)(?:\s+text|\s+version)?\s*:\s*([\s\S]+)/i)
  const candidate = stripRevisionWrapper(chatMarkdownToPlainText(fenced?.[1] || labelled?.[1] || reply))
  if (!candidate) return null
  const selectionLength = selection.text.trim().length
  if (candidate.length > Math.max(selectionLength * 2.5, selectionLength + 600)) return null
  return candidate
}

function isDirectSelectionEdit(prompt: string) {
  const normalized = prompt.trim()
  const insertionIntent = /\b(continue|draft|compose|add|expand|finish|complete|insert|append|extend|write\s+(?:a|an|the|some|more|about|on|for|me|this|that|intro|introduction|paragraph|section|essay|plan|outline|summary))\b/i.test(normalized)
    || /(继续|续写|写一|写个|写一些|扩写|补充|添加|插入|完成|起草|生成)/.test(normalized)
  const editIntent = /\b(fix(?:e[sd])?|correct|rewrite|revise|edit|improve|polish|proofread|rephrase|clean up|make this|change this|grammar|grammer|spelling|spell|typo|punctuation|capitali[sz]e|wording)\b/i.test(normalized)
    || /(修改|改写|润色|纠正|校对|修复|优化|语法|错别字|拼写|标点)/.test(normalized)
  return editIntent && !insertionIntent
}

function isInsertionRequest(prompt: string) {
  return /\b(continue|write|draft|compose|add|expand|finish|complete|insert|append|extend|more|explain|summarize|analyse|analyze|plan|outline|argue|respond)\b/i.test(prompt)
    || /(继续|续写|写|扩写|补充|添加|插入|完成|多写)/.test(prompt)
}

function isUsableRevision(revised: string | null | undefined, selection: ChatSelection | null) {
  if (!revised || !selection) return false
  const normalized = revised.trim().toLowerCase()
  if (!normalized) return false
  if (['the revised text', 'revised text', '<complete replacement text>', '<revised text>'].includes(normalized)) return false
  if (['修改后的文本', '完整替换文本'].includes(revised.trim())) return false
  return true
}

function isRedundantRevisionReply(content: string, revised: string | null | undefined) {
  if (!revised) return false
  const normalizedReply = stripRevisionWrapper(chatMarkdownToPlainText(content)).replace(/\s+/g, ' ').trim()
  const normalizedRevision = revised.replace(/\s+/g, ' ').trim()
  return normalizedReply === normalizedRevision
}

function insertionPositionAfterBlock(editor: Editor, position: number) {
  const resolved = editor.state.doc.resolve(Math.min(position, editor.state.doc.content.size))
  return resolved.depth > 0 && resolved.parent.isTextblock ? resolved.after(resolved.depth) : position
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function RightSidebar({ editor, backendUrl, onClose, activeTab: tab, onTabChange: setTab, style }: RightSidebarProps) {
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [pdfZoom, setPdfZoom] = useState(100)

  /* ── Links ── */
  const [links, setLinks] = useState<{ href: string; text: string }[]>([])
  const [openedLink, setOpenedLink] = useState<string | null>(null)

  /* ── Translate ── */
  const [translateSelection, setTranslateSelection] = useState<ChatSelection | null>(null)
  const [translation, setTranslation] = useState('')
  const [translationTarget, setTranslationTarget] = useState('')
  const [translateLoading, setTranslateLoading] = useState(false)
  const [translateError, setTranslateError] = useState('')

  useEffect(() => {
    if (!editor) return
    const captureSelection = () => {
      const { from, to, empty } = editor.state.selection
      if (empty) return
      const text = editor.state.doc.textBetween(from, to, '\n')
      if (text.trim()) setTranslateSelection({ text, from, to })
    }
    editor.on('selectionUpdate', captureSelection)
    captureSelection()
    return () => { editor.off('selectionUpdate', captureSelection) }
  }, [editor])

  useEffect(() => {
    if (tab !== 'translate' || !translateSelection?.text.trim()) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setTranslateLoading(true)
      setTranslateError('')
      try {
        const apiKey = typeof window !== 'undefined' ? localStorage.getItem('tabwrite_api_key') ?? '' : ''
        const response = await fetch(`${backendUrl}/api/translate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(apiKey ? { 'X-API-Key': apiKey } : {}) },
          body: JSON.stringify({ text: translateSelection.text }),
          signal: controller.signal,
        })
        if (!response.ok) {
          const result = await response.json().catch(() => ({})) as { error?: string }
          throw new Error(result.error || 'Translation failed.')
        }
        const result = await response.json() as { translated?: string; targetLang?: string }
        setTranslation(result.translated || '')
        setTranslationTarget(result.targetLang || '')
      } catch (error) {
        if ((error as Error).name !== 'AbortError') setTranslateError((error as Error).message || 'Translation failed.')
      } finally {
        if (!controller.signal.aborted) setTranslateLoading(false)
      }
    }, 300)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [backendUrl, tab, translateSelection])

  const replaceWithTranslation = useCallback(() => {
    if (!editor || !translateSelection || !translation.trim()) return
    editor.chain().focus().insertContentAt(
      { from: translateSelection.from, to: translateSelection.to },
      translation,
    ).run()
    setTranslateSelection(null)
    setTranslation('')
  }, [editor, translateSelection, translation])

  useEffect(() => {
    if (!editor) return
    const updateLinks = () => {
      const found: { href: string; text: string }[] = []
      editor.state.doc.descendants((node) => {
        node.marks?.forEach((mark) => {
          if (mark.type.name === 'link' && mark.attrs.href) {
            found.push({ href: mark.attrs.href, text: node.textContent })
          }
        })
      })
      // Deduplicate by href
      const unique = Array.from(new Map(found.map((l) => [l.href, l])).values())
      setLinks(unique)
    }
    editor.on('update', updateLinks)
    updateLinks()
    return () => { editor.off('update', updateLinks) }
  }, [editor])

  /* ── PDF ── */
  const handlePdfUpload = useCallback(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.pdf'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return
      const url = URL.createObjectURL(file)
      setPdfUrl(url)
    }
    input.click()
  }, [])

  /* ── Chat ── */
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatInput, setChatInput] = useState('')
  const [chatResources, setChatResources] = useState<ChatResource[]>([])
  const [chatResourceError, setChatResourceError] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [chatModel, setChatModel] = useState<'gpt' | 'claude'>(() => {
    if (typeof window === 'undefined') return 'gpt'
    return localStorage.getItem('tabwrite_ai_chat_model') === 'claude' ? 'claude' : 'gpt'
  })
  const [editingMessageIndex, setEditingMessageIndex] = useState<number | null>(null)
  const [editingMessageText, setEditingMessageText] = useState('')
  const [selectedText, setSelectedText] = useState('')
  const [selectedFrom, setSelectedFrom] = useState(0)
  const [selectedTo, setSelectedTo] = useState(0)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const chatResourceInputRef = useRef<HTMLInputElement>(null)

  const updateChatModel = useCallback((nextModel: 'gpt' | 'claude') => {
    setChatModel(nextModel)
    if (typeof window !== 'undefined') localStorage.setItem('tabwrite_ai_chat_model', nextModel)
  }, [])

  // Listen for editor selection changes to capture selected text
  useEffect(() => {
    if (!editor) return
    const handleSelection = () => {
      // Keep the referenced selection stable while the user is composing a chat turn.
      if (chatInput.trim()) return
      const { from, to, empty } = editor.state.selection
      if (empty) return // Don't clear when clicking normally
      const text = editor.state.doc.textBetween(from, to, '\n')
      if (text.trim()) {
        setSelectedText(text.trim())
        setSelectedFrom(from)
        setSelectedTo(to)
      }
    }
    editor.on('selectionUpdate', handleSelection)
    return () => { editor.off('selectionUpdate', handleSelection) }
  }, [editor, chatInput])

  // Auto-scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatMessages])

  const addChatResources = useCallback(async (files: FileList | File[]) => {
    const candidates = Array.from(files).filter((file) => file.type.startsWith('image/') || file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))
    if (candidates.length === 0) {
      setChatResourceError('Add an image or PDF.')
      return
    }

    const maxFileSize = 8 * 1024 * 1024
    const accepted = candidates.filter((file) => file.size <= maxFileSize).slice(0, Math.max(0, 4 - chatResources.length))
    if (accepted.length !== candidates.length) {
      setChatResourceError('Resources are limited to 4 files and 8 MB per file.')
    } else {
      setChatResourceError('')
    }

    const nextResources = await Promise.all(accepted.map((file) => new Promise<ChatResource>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve({
        id: `${file.name}-${file.lastModified}-${crypto.randomUUID()}`,
        name: file.name,
        kind: file.type.startsWith('image/') ? 'image' : 'pdf',
        dataUrl: String(reader.result),
        size: file.size,
      })
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    }))).catch((error) => {
      console.error('[AIChat resources]', error)
      setChatResourceError('A resource could not be read.')
      return []
    })

    if (nextResources.length) setChatResources((current) => [...current, ...nextResources])
  }, [chatResources.length])

  const submitChatTurn = useCallback(async (
    prompt: string,
    sentSelection: ChatSelection | null,
    sentResources: ChatResource[],
    baseMessages: ChatMessage[],
    displayResources?: string[],
  ) => {
    const userMsg: ChatMessage = {
      role: 'user',
      content: prompt,
      selection: sentSelection,
      resources: displayResources ?? (sentResources.length ? sentResources.map((resource) => resource.name) : undefined),
    }
    const updatedMessages = [...baseMessages, userMsg]
    setChatMessages(updatedMessages)
    setChatResourceError('')
    setChatLoading(true)

    try {
      const apiKey = typeof window !== 'undefined' ? localStorage.getItem('tabwrite_api_key') ?? '' : ''
      const claudeApiKey = typeof window !== 'undefined' ? localStorage.getItem('tabwrite_claude_api_key') ?? '' : ''
      const context = editor?.getText()?.slice(0, 2000) || ''
      const res = await fetch(`${backendUrl}/api/ai-chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { 'X-API-Key': apiKey } : {}),
          ...(claudeApiKey ? { 'X-Claude-API-Key': claudeApiKey } : {}),
        },
        body: JSON.stringify({
          modelProvider: chatModel,
          messages: updatedMessages.map((m) => ({ role: m.role, content: m.content })),
          context,
          selectedText: sentSelection?.text || '',
          resources: sentResources.map(({ name, kind, dataUrl }) => ({ name, kind, dataUrl })),
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        setChatMessages([...updatedMessages, { role: 'assistant', content: `Error: ${(err as { error?: string }).error || 'Unknown'}` }])
        return
      }
      const { reply, revised } = await res.json() as { reply: string; revised: string | null }
      const directSelectionEdit = Boolean(sentSelection && isDirectSelectionEdit(prompt))
      const inferredRevised = directSelectionEdit ? inferRevisionFromReply(reply, sentSelection) : null
      const usableRevised = directSelectionEdit
        ? (isUsableRevision(revised, sentSelection)
            ? revised
            : isUsableRevision(inferredRevised, sentSelection) ? inferredRevised : null)
        : null
      const revisionPreviewActive = Boolean(usableRevised && sentSelection && directSelectionEdit)
      const insertionText = chatMarkdownToPlainText(reply)
      const insertionPreviewActive = Boolean(!directSelectionEdit && sentSelection && insertionText)
      if (usableRevised && sentSelection && revisionPreviewActive && editor) {
        editor.commands.previewAIChatChange({
          from: sentSelection.from,
          to: sentSelection.to,
          original: sentSelection.text,
          replacement: usableRevised,
        })
        setSelectedText('')
      }
      if (!usableRevised && sentSelection && insertionPreviewActive && editor) {
        const insertAt = insertionPositionAfterBlock(editor, sentSelection.to)
        editor.commands.previewAIChatChange({
          from: insertAt,
          to: insertAt,
          original: '',
          replacement: insertionText,
          asBlocks: true,
        })
        setSelectedText('')
      }
      setChatMessages([...updatedMessages.map((message) => ({
        ...message,
        revisionPreviewActive: false,
        insertionPreviewActive: false,
      })), {
        role: 'assistant',
        content: reply,
        revised: usableRevised,
        revisionPreviewActive,
        insertionPreviewActive,
        canInsert: !directSelectionEdit,
        selection: sentSelection,
      }])
    } catch (e) {
      console.error('[AIChat]', e)
      setChatMessages([...updatedMessages, { role: 'assistant', content: 'Failed to get response.' }])
    } finally {
      setChatLoading(false)
    }
  }, [backendUrl, chatModel, editor])

  const sendChat = useCallback(async () => {
    if ((!chatInput.trim() && chatResources.length === 0) || chatLoading) return
    const prompt = chatInput.trim() || 'Review the attached resource.'
    const sentResources = chatResources
    const sentSelection = selectedText
      ? { text: selectedText, from: selectedFrom, to: selectedTo }
      : null
    setChatInput('')
    setChatResources([])
    setEditingMessageIndex(null)
    setEditingMessageText('')
    await submitChatTurn(prompt, sentSelection, sentResources, chatMessages)
  }, [chatInput, chatMessages, chatLoading, chatResources, selectedText, selectedFrom, selectedTo, submitChatTurn])

  const startEditingMessage = useCallback((messageIndex: number) => {
    const message = chatMessages[messageIndex]
    if (chatLoading || message?.role !== 'user') return
    setEditingMessageIndex(messageIndex)
    setEditingMessageText(message.content)
  }, [chatLoading, chatMessages])

  const saveEditedMessage = useCallback(async () => {
    if (editingMessageIndex === null || chatLoading) return
    const original = chatMessages[editingMessageIndex]
    const prompt = editingMessageText.trim()
    if (!original || original.role !== 'user' || !prompt) return
    setEditingMessageIndex(null)
    setEditingMessageText('')
    await submitChatTurn(prompt, original.selection ?? null, [], chatMessages.slice(0, editingMessageIndex), original.resources)
  }, [chatLoading, chatMessages, editingMessageIndex, editingMessageText, submitChatTurn])

  const applyRevision = useCallback((messageIndex: number) => {
    const message = chatMessages[messageIndex]
    if (!editor || !message.revised || !message.selection || message.revisionApplied) return
    if (message.revisionPreviewActive) editor.commands.acceptAIChatPreview()
    else editor.chain().focus().insertContentAt({ from: message.selection.from, to: message.selection.to }, message.revised).run()
    setSelectedText('')
    setChatMessages((current) => current.map((item, index) => (
      index === messageIndex ? { ...item, revisionApplied: true, revisionPreviewActive: false } : item
    )))
  }, [chatMessages, editor])

  const previewRevision = useCallback((messageIndex: number) => {
    const message = chatMessages[messageIndex]
    if (!editor || !message.revised || !message.selection || message.revisionApplied) return
    editor.commands.previewAIChatChange({
      from: message.selection.from,
      to: message.selection.to,
      original: message.selection.text,
      replacement: message.revised,
    })
    setChatMessages((current) => current.map((item, index) => (
      index === messageIndex
        ? { ...item, revisionPreviewActive: true, revisionPreviewDismissed: false }
        : { ...item, revisionPreviewActive: false, insertionPreviewActive: false }
    )))
  }, [chatMessages, editor])

  const dismissRevisionPreview = useCallback((messageIndex: number) => {
    if (!editor) return
    editor.commands.clearAIChatPreview()
    setChatMessages((current) => current.map((item, index) => (
      index === messageIndex ? { ...item, revisionPreviewActive: false, revisionPreviewDismissed: true } : item
    )))
  }, [editor])

  const insertAssistantReply = useCallback((messageIndex: number) => {
    const message = chatMessages[messageIndex]
    if (!editor || message.role !== 'assistant' || message.revised || !message.content.trim()) return
    const insertAt = insertionPositionAfterBlock(editor, message.selection ? message.selection.to : editor.state.selection.to)
    const replacement = chatMarkdownToPlainText(message.content)
    if (!replacement) return
    editor.commands.previewAIChatChange({
      from: insertAt,
      to: insertAt,
      original: '',
      replacement,
      asBlocks: true,
    })
    setChatMessages((current) => current.map((item, index) => (
      index === messageIndex
        ? { ...item, insertionPreviewActive: true }
        : { ...item, revisionPreviewActive: false, insertionPreviewActive: false }
    )))
  }, [chatMessages, editor])

  const acceptAssistantInsertion = useCallback((messageIndex: number) => {
    const message = chatMessages[messageIndex]
    if (!editor || message.role !== 'assistant' || !message.insertionPreviewActive) return
    editor.commands.acceptAIChatPreview()
    setChatMessages((current) => current.map((item, index) => (
      index === messageIndex ? { ...item, inserted: true, insertionPreviewActive: false } : item
    )))
  }, [chatMessages, editor])

  const dismissAssistantInsertion = useCallback((messageIndex: number) => {
    if (!editor) return
    editor.commands.clearAIChatPreview()
    setChatMessages((current) => current.map((item, index) => (
      index === messageIndex ? { ...item, insertionPreviewActive: false } : item
    )))
  }, [editor])

  useEffect(() => {
    if (!editor) return
    const handlePreviewShortcut = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' && event.key !== 'Escape') return
      const activeIndex = chatMessages.findIndex((message) => message.revisionPreviewActive || message.insertionPreviewActive)
      if (activeIndex === -1) return
      event.preventDefault()
      if (event.key === 'Tab') editor.commands.acceptAIChatPreview()
      else editor.commands.clearAIChatPreview()
      window.setTimeout(() => {
        setChatMessages((current) => current.map((item, index) => {
          if (index !== activeIndex) return item
          if (event.key === 'Tab') {
            return {
              ...item,
              revisionApplied: item.revisionPreviewActive ? true : item.revisionApplied,
              inserted: item.insertionPreviewActive ? true : item.inserted,
              revisionPreviewActive: false,
              insertionPreviewActive: false,
            }
          }
          return {
            ...item,
            revisionPreviewActive: false,
            revisionPreviewDismissed: item.revisionPreviewActive ? true : item.revisionPreviewDismissed,
            insertionPreviewActive: false,
          }
        }))
      }, 0)
    }
    window.addEventListener('keydown', handlePreviewShortcut)
    return () => window.removeEventListener('keydown', handlePreviewShortcut)
  }, [chatMessages, editor])

  /* ── Render diff for revised text ── */
  const renderDiff = (original: string, revised: string) => {
    const diff = wordDiff(original, revised)
    return diff.map((seg, i) => {
      if (seg.type === 'equal') return <span key={i}>{seg.text}</span>
      if (seg.type === 'remove') return <span key={i} className="chat-diff-remove">{seg.text}</span>
      return <span key={i} className="chat-diff-add">{seg.text}</span>
    })
  }

  return (
    <aside className="right-sidebar" style={style}>
      <div className="rs-header">
        <div className="rs-tabs">
          <button type="button" className={`rs-tab${tab === 'links' ? ' active' : ''}`} onClick={() => setTab('links')}>Links</button>
          <button type="button" className={`rs-tab${tab === 'pdf' ? ' active' : ''}`} onClick={() => setTab('pdf')}>PDF</button>
          <button type="button" className={`rs-tab${tab === 'translate' ? ' active' : ''}`} onClick={() => setTab('translate')}>Translate</button>
          <button type="button" className={`rs-tab${tab === 'chat' ? ' active' : ''}`} onClick={() => setTab('chat')}>AI Chat</button>
        </div>
        <button type="button" className="rs-close" onClick={onClose}>×</button>
      </div>

      <div className="rs-body" style={(tab === 'chat' || tab === 'translate' || (tab === 'links' && openedLink) || tab === 'pdf') ? { display: 'flex', flexDirection: 'column', padding: '12px 14px', overflow: tab === 'pdf' ? 'hidden' : undefined } : undefined}>
        {/* ── Links tab ── */}
        {tab === 'links' && (
          <>
            {openedLink ? (
              <>
                <div className="rs-link-toolbar">
                  <button type="button" className="rs-link-back" onClick={() => setOpenedLink(null)}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                    Back
                  </button>
                  <span className="rs-link-url-label" title={openedLink}>{openedLink}</span>
                  <a href={openedLink} target="_blank" rel="noopener noreferrer" className="rs-link-external" title="Open in new tab">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                  </a>
                </div>
                <iframe src={openedLink} className="rs-link-iframe" title="Link viewer" sandbox="allow-scripts allow-same-origin allow-forms" />
              </>
            ) : (
              <>
                {links.length === 0 && <p className="rs-empty">No links found in this document. Add links using the Insert menu to view them here.</p>}
                {links.map((link, i) => (
                  <button key={i} type="button" className="rs-link-item" onClick={() => setOpenedLink(link.href)}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                    </svg>
                    <span>{link.text || link.href}</span>
                  </button>
                ))}
              </>
            )}
          </>
        )}

        {/* ── PDF tab ── */}
        {tab === 'pdf' && (
          <>
            {!pdfUrl ? (
              <div className="rs-pdf-upload" onClick={handlePdfUpload}>
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="12" y1="18" x2="12" y2="12" />
                  <line x1="9" y1="15" x2="15" y2="15" />
                </svg>
                <span>Click to open a PDF</span>
              </div>
            ) : (
              <div className="rs-pdf-container">
                <div className="rs-pdf-toolbar">
                  <button type="button" className="rs-pdf-btn" title="Zoom out" onClick={() => setPdfZoom((z) => Math.max(50, z - 25))}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>
                  </button>
                  <span className="rs-pdf-zoom-label">{pdfZoom}%</span>
                  <button type="button" className="rs-pdf-btn" title="Zoom in" onClick={() => setPdfZoom((z) => Math.min(300, z + 25))}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                  </button>
                  <button type="button" className="rs-pdf-btn" title="Reset zoom" onClick={() => setPdfZoom(100)} style={{ fontSize: 11 }}>Reset</button>
                  <div style={{ flex: 1 }} />
                  <button
                    type="button"
                    className="rs-pdf-btn"
                    title="Close PDF"
                    onClick={() => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); setPdfUrl(null); setPdfZoom(100) }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </button>
                </div>
                <div className="rs-pdf-scroll">
                  <iframe
                    src={pdfUrl}
                    className="rs-pdf-viewer"
                    title="PDF Reader"
                    style={{ transform: `scale(${pdfZoom / 100})`, transformOrigin: 'top left', width: `${10000 / pdfZoom}%`, height: `${10000 / pdfZoom}%` }}
                  />
                </div>
              </div>
            )}
          </>
        )}

        {/* ── Translate tab ── */}
        {tab === 'translate' && (
          <div className="rs-translate">
            {!translateSelection ? (
              <p className="rs-empty">Select text in the document to view its translation here.</p>
            ) : (
              <>
                <div className="rs-translate-section">
                  <div className="rs-translate-label">Selected text</div>
                  <div className="rs-translate-source">{translateSelection.text}</div>
                </div>
                <div className="rs-translate-section output">
                  <div className="rs-translate-label">
                    Translation{translationTarget ? ` - ${translationTarget}` : ''}
                  </div>
                  {translateLoading ? (
                    <div className="rs-translate-loading">Translating...</div>
                  ) : translateError ? (
                    <div className="rs-translate-error">{translateError}</div>
                  ) : (
                    <div className="rs-translate-result">{translation}</div>
                  )}
                </div>
                <div className="rs-translate-actions">
                  <button
                    type="button"
                    className="rs-translate-apply"
                    disabled={translateLoading || !translation.trim()}
                    onClick={replaceWithTranslation}
                  >
                    Replace selection
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* ── Chat tab ── */}
        {tab === 'chat' && (
          <div className="rs-chat">
            {/* Selected text indicator */}
            {selectedText && (
              <div className="rs-selected-text">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7V4h16v3" /><path d="M9 20h6" /><path d="M12 4v16" /></svg>
                <span>{selectedText}</span>
                <button type="button" className="rs-selected-clear" onClick={() => setSelectedText('')}>×</button>
              </div>
            )}

            {/* Messages */}
            <div className="rs-chat-messages">
              {chatMessages.length === 0 && (
                <p className="rs-empty">
                  Ask AI about your writing. Select text in the editor to reference it here.
                </p>
              )}
              {chatMessages.map((msg, i) => (
                <div key={i}>
                  <div className={`rs-chat-msg ${msg.role}`}>
                    {msg.role === 'assistant' ? (
                      isRedundantRevisionReply(msg.content, msg.revised)
                        ? <p className="rs-chat-edit-status">{msg.revisionApplied ? 'Change applied in document.' : 'Review the suggested edit below.'}</p>
                        : renderChatMarkdown(msg.content)
                    ) : (
                      editingMessageIndex === i ? (
                        <div className="rs-chat-edit">
                          <textarea
                            className="rs-chat-edit-input"
                            value={editingMessageText}
                            onChange={(e) => setEditingMessageText(e.target.value)}
                            rows={3}
                          />
                          <div className="rs-chat-edit-actions">
                            <button
                              type="button"
                              className="rs-chat-edit-btn ghost"
                              onClick={() => { setEditingMessageIndex(null); setEditingMessageText('') }}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="rs-chat-edit-btn"
                              onClick={() => void saveEditedMessage()}
                              disabled={!editingMessageText.trim() || chatLoading}
                            >
                              Send edit
                            </button>
                          </div>
                        </div>
                      ) : msg.content
                    )}
                    {msg.role === 'user' && msg.selection && (
                      <div className="rs-chat-msg-selection" title={msg.selection.text}>
                        <span>Selected text</span>
                        {msg.selection.text}
                      </div>
                    )}
                    {msg.resources && (
                      <div className="rs-chat-msg-resources">
                        {msg.resources.map((resource, index) => <span key={`${resource}-${index}`}>{resource}</span>)}
                      </div>
                    )}
                    {msg.role === 'user' && editingMessageIndex !== i && (
                      <div className="rs-chat-user-actions">
                        <button
                          type="button"
                          className="rs-chat-user-edit"
                          onClick={() => startEditingMessage(i)}
                          disabled={chatLoading}
                          title="Edit and resend this message"
                        >
                          Edit
                        </button>
                      </div>
                    )}
                  </div>
                  {msg.revised && msg.selection && (
                    <div className="rs-chat-revised">
                      <div className="rs-chat-revised-label">
                        {msg.revisionApplied ? 'Applied change:' : msg.revisionPreviewActive ? 'Previewing in document:' : 'Suggested change:'}
                      </div>
                      <div className={`rs-chat-revised-text${msg.revisionApplied ? ' applied' : ''}`}>
                        {msg.revisionApplied ? msg.revised : renderDiff(msg.selection.text, msg.revised)}
                      </div>
                      {!msg.revisionApplied && msg.revisionPreviewActive && (
                        <div className="rs-chat-preview-actions">
                          <button type="button" className="rs-chat-apply-btn" onClick={() => applyRevision(i)}>
                            Accept change
                          </button>
                          <button type="button" className="rs-chat-dismiss-btn" onClick={() => dismissRevisionPreview(i)}>
                            Dismiss
                          </button>
                        </div>
                      )}
                      {!msg.revisionApplied && !msg.revisionPreviewActive && (
                        <div className="rs-chat-preview-actions">
                          <button type="button" className="rs-chat-apply-btn" onClick={() => previewRevision(i)}>
                            Preview in document
                          </button>
                          <button type="button" className="rs-chat-dismiss-btn" onClick={() => applyRevision(i)}>
                            Apply directly
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {msg.role === 'assistant' && !msg.revised && msg.content.trim() && (msg.canInsert ?? true) && (
                    <div className="rs-chat-actions">
                      {msg.insertionPreviewActive ? (
                        <div className="rs-chat-preview-actions">
                          <button type="button" className="rs-chat-apply-btn" onClick={() => acceptAssistantInsertion(i)}>
                            Accept insert
                          </button>
                          <button type="button" className="rs-chat-dismiss-btn" onClick={() => dismissAssistantInsertion(i)}>
                            Dismiss
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="rs-chat-insert-btn"
                          onClick={() => insertAssistantReply(i)}
                        >
                          {msg.selection ? (msg.inserted ? 'Preview insert again' : 'Preview insert after selection') : (msg.inserted ? 'Preview insert again' : 'Preview insert in document')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {chatLoading && (
                <div className="rs-chat-msg assistant" style={{ opacity: 0.6 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" style={{ animation: 'spin 1s linear infinite' }}>
                      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
                      <circle cx="7" cy="7" r="5.5" stroke="currentColor" strokeWidth="1.5" strokeDasharray="25" strokeDashoffset="10" strokeLinecap="round" />
                    </svg>
                    Thinking…
                  </span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Input */}
            <input
              ref={chatResourceInputRef}
              type="file"
              accept="image/*,.pdf,application/pdf"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) void addChatResources(e.target.files)
                e.target.value = ''
              }}
            />
            <div
              className="rs-chat-resources"
              role="button"
              tabIndex={0}
              onClick={() => chatResourceInputRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); chatResourceInputRef.current?.click() } }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                if (e.dataTransfer.files.length) void addChatResources(e.dataTransfer.files)
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.44 11.05 12.25 20.24a6 6 0 0 1-8.49-8.49l8.57-8.57a4 4 0 1 1 5.66 5.66l-8.59 8.59a2 2 0 0 1-2.83-2.83l8-8" /></svg>
              <span>Add images or PDFs</span>
              <small>Drop here, click, or paste an image</small>
            </div>
            {chatResources.length > 0 && (
              <div className="rs-chat-resource-list">
                {chatResources.map((resource) => (
                  <div key={resource.id} className="rs-chat-resource">
                    {resource.kind === 'image' ? <img src={resource.dataUrl} alt="" /> : <span className="rs-chat-resource-pdf">PDF</span>}
                    <span title={resource.name}>{resource.name}</span>
                    <button
                      type="button"
                      title={`Remove ${resource.name}`}
                      onClick={() => setChatResources((current) => current.filter((item) => item.id !== resource.id))}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            {chatResourceError && <p className="rs-chat-resource-error">{chatResourceError}</p>}
            <div className="rs-chat-model-row">
              <span>Model</span>
              <select
                className="rs-chat-model-select"
                value={chatModel}
                onChange={(event) => updateChatModel(event.target.value === 'claude' ? 'claude' : 'gpt')}
                title="Choose AI chat model"
              >
                <option value="gpt">GPT</option>
                <option value="claude">Claude</option>
              </select>
            </div>
            <div className="rs-chat-input-row">
              <textarea
                className="rs-chat-input"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={selectedText ? 'Ask about the selected text…' : 'Ask about your writing…'}
                rows={1}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat() } }}
                onPaste={(e) => {
                  const images = Array.from(e.clipboardData.files).filter((file) => file.type.startsWith('image/'))
                  if (images.length) void addChatResources(images)
                }}
                onInput={(e) => { const t = e.currentTarget; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 100) + 'px' }}
              />
              <button type="button" className="rs-chat-send" onClick={sendChat} disabled={chatLoading || (!chatInput.trim() && chatResources.length === 0)} title="Send">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
