import { NextRequest } from 'next/server'
import { getClient, getModel, isChinese, errorResponse } from '../_lib/openai'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  let body: { text?: string; tone?: string }
  try { body = await req.json() } catch { return errorResponse('Invalid JSON', 400) }

  const text = typeof body.text === 'string' ? body.text : ''
  const tone = typeof body.tone === 'string' ? body.tone : ''
  if (!text.trim()) return errorResponse('Missing text', 400)

  let client
  try { client = getClient(req) } catch (e: unknown) {
    return errorResponse((e as Error).message, 400)
  }

  const chinese = isChinese(text)
  const toneMap: Record<string, { en: string; zh: string }> = {
    formal:   { en: ' Use a formal, professional tone.', zh: '使用正式、专业的语气。' },
    academic: { en: ' Use an academic, scholarly tone.', zh: '使用学术性的语气。' },
    casual:   { en: ' Use a casual, friendly tone.', zh: '使用轻松友好的语气。' },
    creative: { en: ' Be creative and imaginative.', zh: '提供富有创意和想象力的建议。' },
    legal:    { en: ' Focus on legal analysis: suggest relevant legal principles, case law angles, statutory arguments, counter-arguments, and doctrinal frameworks the writer should address.', zh: '聚焦法律分析：建议相关的法律原则、判例角度、法条论证、反驳观点和法律理论框架。' },
    medical:  { en: ' Focus on clinical and medical angles: suggest differential diagnoses, treatment considerations, evidence-based points, and clinical reasoning pathways.', zh: '聚焦临床和医学角度：建议鉴别诊断、治疗考虑、循证要点和临床推理路径。' },
    business: { en: ' Focus on business analysis: suggest market factors, financial considerations, strategic frameworks, risk assessments, and competitive angles.', zh: '聚焦商业分析：建议市场因素、财务考虑、战略框架、风险评估和竞争角度。' },
    tech:     { en: ' Focus on technical aspects: suggest architectural considerations, implementation details, performance factors, security concerns, and scalability issues.', zh: '聚焦技术方面：建议架构考虑、实现细节、性能因素、安全问题和可扩展性议题。' },
    science:  { en: ' Focus on scientific rigor: suggest hypotheses to test, methodological considerations, related literature, potential confounds, and data interpretation angles.', zh: '聚焦科学严谨性：建议待验证假设、方法论考虑、相关文献、潜在混杂因素和数据解读角度。' },
  }
  const toneInstr = toneMap[tone] ? (chinese ? toneMap[tone].zh : toneMap[tone].en) : ''

  try {
    const completion = await client.chat.completions.create({
      model: getModel(),
      temperature: 0.7,
      messages: [
        {
          role: 'system',
          content: chinese
            ? `你是一个写作助手。根据用户已有的写作内容，提供5-8个写作建议或可以继续发展的要点。每个要点用一行简短描述（15字以内）。只输出要点列表，每行一个，用"• "开头。${toneInstr}`
            : `You are a writing assistant. Based on the user's existing writing, suggest 5-8 writing points or ideas they could develop further. Each point should be a brief one-line description (under 15 words). Output only the list, one per line, prefixed with "• ".${toneInstr}`,
        },
        {
          role: 'user',
          content: chinese
            ? `根据以下内容提供写作建议：\n${text.slice(0, 5000)}`
            : `Suggest writing points based on this content:\n${text.slice(0, 5000)}`,
        },
      ],
      max_tokens: 500,
    })

    const ideas = completion.choices?.[0]?.message?.content?.trim() || ''
    return Response.json({ ideas })
  } catch (e: unknown) {
    return errorResponse((e as Error).message || 'AI ideas generation failed')
  }
}
