import { NextRequest } from 'next/server'
import { getClient, getModel, isChinese, errorResponse } from '../_lib/openai'

export const runtime = 'nodejs'

interface ChatMessage { role: string; content: string }
interface ChatResource { name?: string; kind?: string; dataUrl?: string }
type ChatInputResource =
  | { type: 'input_image'; image_url: string; detail: 'auto' }
  | { type: 'input_file'; filename: string; file_data: string }
type ClaudeContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
  | { type: 'document'; source: { type: 'base64'; media_type: 'application/pdf'; data: string } }

function normalizeRevision(revised: string | null): string | null {
  if (!revised) return null
  const trimmed = revised.trim()
  const normalized = trimmed.toLowerCase()
  if (!trimmed) return null
  if (['the revised text', 'revised text', '<complete replacement text>', '<revised text>'].includes(normalized)) return null
  if (['修改后的文本', '完整替换文本'].includes(trimmed)) return null
  return trimmed
}

function parseDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:([^;]+);base64,([\s\S]+)$/)
  if (!match) return null
  return { mediaType: match[1], data: match[2] }
}

async function runClaudeChat({
  apiKey,
  messages,
  resources,
  systemContent,
}: {
  apiKey: string
  messages: ChatMessage[]
  resources: ChatResource[]
  systemContent: string
}) {
  const lastMessageIndex = messages.length - 1
  const anthropicMessages = messages.map((message, index) => {
    const role = message.role === 'assistant' ? 'assistant' : 'user'
    if (index !== lastMessageIndex || role !== 'user' || resources.length === 0) {
      return { role, content: message.content }
    }

    const content: ClaudeContentBlock[] = []
    resources.forEach((resource) => {
      const parsed = typeof resource.dataUrl === 'string' ? parseDataUrl(resource.dataUrl) : null
      if (!parsed) return
      if (resource.kind === 'image' && parsed.mediaType.startsWith('image/')) {
        content.push({ type: 'image', source: { type: 'base64', media_type: parsed.mediaType, data: parsed.data } })
      }
      if (resource.kind === 'pdf' && parsed.mediaType === 'application/pdf') {
        content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: parsed.data } })
      }
    })
    content.push({ type: 'text', text: message.content })
    return { role, content }
  })

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.CLAUDE_MODEL || 'claude-sonnet-4-20250514',
      max_tokens: 800,
      temperature: 0.5,
      system: systemContent,
      messages: anthropicMessages,
    }),
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { error?: { message?: string } }
    throw new Error(error.error?.message || `Claude request failed (${response.status})`)
  }

  const result = await response.json() as { content?: Array<{ type?: string; text?: string }> }
  return result.content?.filter((item) => item.type === 'text').map((item) => item.text || '').join('\n').trim() || ''
}

export async function POST(req: NextRequest) {
  let body: { modelProvider?: string; messages?: ChatMessage[]; context?: string; selectedText?: string; resources?: ChatResource[] }
  try { body = await req.json() } catch { return errorResponse('Invalid JSON', 400) }

  const modelProvider = body.modelProvider === 'claude' ? 'claude' : 'gpt'
  const messages = Array.isArray(body.messages) ? body.messages : []
  const context = typeof body.context === 'string' ? body.context : ''
  const selectedText = typeof body.selectedText === 'string' ? body.selectedText : ''
  const resources = (Array.isArray(body.resources) ? body.resources : []).reduce<ChatInputResource[]>((items, resource) => {
    const name = typeof resource.name === 'string' && resource.name.trim() ? resource.name.trim() : 'resource'
    const dataUrl = typeof resource.dataUrl === 'string' ? resource.dataUrl : ''
    if (resource.kind === 'image' && /^data:image\/[^;]+;base64,/.test(dataUrl)) {
      items.push({ type: 'input_image', image_url: dataUrl, detail: 'auto' })
    }
    if (resource.kind === 'pdf' && /^data:application\/pdf;base64,/.test(dataUrl)) {
      items.push({ type: 'input_file', filename: name, file_data: dataUrl })
    }
    return items
  }, [])
  if (messages.length === 0) return errorResponse('Missing messages', 400)

  const chinese = isChinese(context || selectedText || messages[messages.length - 1]?.content || '')

  const systemContent = chinese
    ? `你是TabWrite写作助手。用户正在编辑文档。${context ? `以下是文档部分内容供参考：\n${context.slice(0, 2000)}` : ''}${selectedText ? `\n\n本次消息引用的选中文本如下：\n"${selectedText}"` : ''}\n\n请用清晰的 Markdown 回复：短段落、分开的标题和列表，不要把结构压成一大段。只有当用户明确要求修复、纠正、语法、拼写、标点、润色、修改、优化或改写选中文本时，才返回替换该选区的完整文本，并在回复末尾加上 [REVISED: <这里必须填入完整替换文本，不要照抄这个占位符>] 标记。如果用户要求继续写、扩写、添加、插入、起草、解释、总结、分析或生成内容，请直接输出要插入的新内容，不要使用 [REVISED] 标记，也不要替换选中文本。`
    : `You are the TabWrite writing assistant. The user is editing a document.${context ? `\n\nHere is some context from the document:\n${context.slice(0, 2000)}` : ''}${selectedText ? `\n\nThis message references the following selected text:\n"${selectedText}"` : ''}\n\nFormat replies as readable Markdown with short paragraphs, separate headings, and real lists instead of one dense block. ONLY when the user explicitly asks to fix, correct, polish, improve, edit, revise, rewrite, rephrase, fix grammar, fix spelling, fix typos, adjust punctuation, adjust capitalization, or clean up selected text, return the complete replacement for that selection and append [REVISED: <the complete replacement text, not this placeholder>] at the end of your reply. If the user asks to continue, write, draft, compose, add, insert, expand, explain, summarize, analyze, plan, outline, or generate content, output the new content to insert and do NOT use a [REVISED] marker or replace the selected text. Never use the literal words "the revised text" as the replacement.`

  try {
    let reply = ''
    if (modelProvider === 'claude') {
      const claudeApiKey = req.headers.get('X-Claude-API-Key') || process.env.CLAUDE_API_KEY || ''
      if (!claudeApiKey) return errorResponse('Missing Claude API key. Add it in Settings before selecting Claude.', 400)
      reply = await runClaudeChat({ apiKey: claudeApiKey, messages, resources: Array.isArray(body.resources) ? body.resources : [], systemContent })
    } else {
      let client
      try { client = getClient(req) } catch (e: unknown) {
        return errorResponse((e as Error).message, 400)
      }
      const lastMessageIndex = messages.length - 1
      const response = await client.responses.create({
        model: getModel(),
        temperature: 0.5,
        instructions: systemContent,
        input: messages.map((message, index) => (
          index === lastMessageIndex && message.role === 'user' && resources.length > 0
            ? {
                role: 'user' as const,
                content: [{ type: 'input_text' as const, text: message.content }, ...resources],
              }
            : { role: message.role as 'user' | 'assistant', content: message.content }
        )),
        max_output_tokens: 800,
      })
      reply = response.output_text?.trim() || ''
    }
    const revisedMatch = reply.match(/\[REVISED:\s*([\s\S]+?)\]\s*$/)
    const revised = normalizeRevision(revisedMatch ? revisedMatch[1] : null)
    const cleanReply = revisedMatch ? reply.replace(revisedMatch[0], '').trim() : reply
    return Response.json({ reply: cleanReply, revised })
  } catch (e: unknown) {
    return errorResponse((e as Error).message || 'Chat failed')
  }
}
