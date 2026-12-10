import { NextRequest } from 'next/server'
import { getClient, getModel, isChinese, errorResponse } from '../_lib/openai'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  let body: { text?: string; targetLang?: string }
  try { body = await req.json() } catch { return errorResponse('Invalid JSON', 400) }

  const text = typeof body.text === 'string' ? body.text : ''
  const targetLang = typeof body.targetLang === 'string' ? body.targetLang : ''
  if (!text.trim()) return errorResponse('Missing text', 400)

  let client
  try { client = getClient(req) } catch (e: unknown) {
    return errorResponse((e as Error).message, 400)
  }

  const target = targetLang || (isChinese(text) ? 'English' : 'Chinese')

  try {
    const completion = await client.chat.completions.create({
      model: getModel(),
      temperature: 0.3,
      messages: [
        {
          role: 'system',
          content: `You are a professional translator. Translate the given text into ${target}. Output only the translated text. Preserve the original formatting, tone, and style as much as possible. Do not add explanations or notes.`,
        },
        { role: 'user', content: text },
      ],
      max_tokens: 1024,
    })

    const translated = completion.choices?.[0]?.message?.content?.trim() || text
    return Response.json({ translated, targetLang: target })
  } catch (e: unknown) {
    return errorResponse((e as Error).message || 'Translation failed')
  }
}
