import OpenAI from 'openai'
import { NextRequest } from 'next/server'

const defaultModel = process.env.OPENAI_MODEL || 'gpt-4.1-mini'

export function getClient(req: NextRequest): OpenAI {
  const requestApiKey = req.headers.get('X-API-Key')
  const apiKey = requestApiKey || process.env.OPENAI_API_KEY
  if (!apiKey) {
    throw new Error('Missing OpenAI API key. Set OPENAI_API_KEY env var or provide your own key in Settings.')
  }
  return new OpenAI({ apiKey })
}

export function getModel(): string {
  return defaultModel
}

/** Detect whether text is predominantly Chinese */
export function isChinese(text: string): boolean {
  const cjk = text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []
  const alphaNum = text.match(/[a-zA-Z0-9]/g) || []
  return cjk.length > alphaNum.length
}

export function errorResponse(message: string, status = 500) {
  return Response.json({ error: message }, { status })
}
