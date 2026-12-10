import { NextRequest } from 'next/server'
import { getClient, getModel, errorResponse } from '../_lib/openai'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  let body: { input?: string; format?: string }
  try { body = await req.json() } catch { return errorResponse('Invalid JSON', 400) }

  const input = typeof body.input === 'string' ? body.input : ''
  const format = typeof body.format === 'string' ? body.format : 'APA'
  if (!input.trim()) return errorResponse('Missing input', 400)

  let client
  try { client = getClient(req) } catch (e: unknown) {
    return errorResponse((e as Error).message, 400)
  }

  try {
    const completion = await client.chat.completions.create({
      model: getModel(),
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: `You are an academic reference formatting assistant. Given a URL, DOI, title, or description of a source, generate a properly formatted citation in ${format} format. Return ONLY the formatted reference text, nothing else. If you cannot determine all details, use reasonable placeholders like [Author] or [Date]. Include as much detail as you can infer from the input.`,
        },
        { role: 'user', content: input },
      ],
      max_tokens: 300,
    })

    const reference = completion.choices?.[0]?.message?.content?.trim() || ''
    return Response.json({ reference })
  } catch (e: unknown) {
    return errorResponse((e as Error).message || 'Reference generation failed')
  }
}
