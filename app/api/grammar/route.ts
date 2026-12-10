import { NextRequest } from 'next/server'
import { getClient, getModel, isChinese, errorResponse } from '../_lib/openai'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  let body: { sentence?: string; tone?: string }
  try { body = await req.json() } catch { return errorResponse('Invalid JSON', 400) }

  const sentence = typeof body.sentence === 'string' ? body.sentence : ''
  const tone = typeof body.tone === 'string' ? body.tone : ''
  if (!sentence.trim()) return errorResponse('Missing sentence', 400)

  let client
  try { client = getClient(req) } catch (e: unknown) {
    return errorResponse((e as Error).message, 400)
  }

  const chinese = isChinese(sentence)

  // Build strictness instructions based on writing type
  const strictMap: Record<string, { en: string; zh: string }> = {
    formal: {
      en: 'This is formal/professional writing. Fix grammar, spelling, and punctuation errors. Also fix word choice issues that would be inappropriate in a formal context. Do NOT suggest changes if the sentence is already grammatically correct and appropriate.',
      zh: '这是正式/专业文稿。仅修正语法、拼写和标点错误，以及在正式场合不恰当的用词。如果句子已经正确且得体，请原样返回。',
    },
    academic: {
      en: 'This is academic writing. Fix grammar, spelling, punctuation, and any wording that is imprecise or too informal for academic prose. Do NOT suggest changes if the sentence is already grammatically correct and suitable for academic writing.',
      zh: '这是学术写作。仅修正语法、拼写、标点错误，以及在学术文章中不够精确或过于口语化的用词。如果句子已经正确且适合学术场合，请原样返回。',
    },
    casual: {
      en: 'This is casual writing. ONLY fix clear grammar or spelling mistakes. Do NOT change style, tone, word choice, or phrasing. If the sentence is understandable and has no real errors, return it unchanged.',
      zh: '这是日常随意写作。仅修正明显的语法或拼写错误。不要改变风格、语气或措辞。如果句子能被理解且没有真正的错误，请原样返回。',
    },
    creative: {
      en: 'This is creative writing. ONLY fix obvious grammar or spelling mistakes. Preserve all stylistic choices, unconventional phrasing, and artistic expression. If there are no real errors, return the sentence unchanged.',
      zh: '这是创意写作。仅修正明显的语法或拼写错误。保留所有风格化选择和创意表达。如果没有真正的错误，请原样返回。',
    },
    legal: {
      en: 'This is legal writing. Fix grammar, spelling, and punctuation errors. Also fix incorrect or imprecise legal terminology and phrasing. Ensure Latin legal terms are used correctly (e.g. prima facie, mens rea, habeas corpus). Do NOT change correct legal phrasing. If the sentence is legally and grammatically correct, return it unchanged.',
      zh: '这是法律写作。修正语法、拼写和标点错误，以及不准确的法律术语和措辞。确保法律术语使用正确。如果句子在法律和语法上都是正确的，请原样返回。',
    },
    medical: {
      en: 'This is medical/clinical writing. Fix grammar, spelling, and punctuation errors. Also fix incorrect medical terminology or imprecise clinical language. Do NOT change correct medical phrasing. If the sentence is medically and grammatically correct, return it unchanged.',
      zh: '这是医学/临床写作。修正语法、拼写和标点错误，以及不正确的医学术语或不精确的临床语言。如果句子在医学和语法上都是正确的，请原样返回。',
    },
    business: {
      en: 'This is business/finance writing. Fix grammar, spelling, punctuation, and any imprecise or incorrect business/financial terminology. Do NOT change correct business phrasing. If the sentence is already correct, return it unchanged.',
      zh: '这是商业/金融写作。修正语法、拼写、标点错误，以及不准确的商业/金融术语。如果句子已经正确，请原样返回。',
    },
    tech: {
      en: 'This is technical writing. Fix grammar, spelling, punctuation, and any incorrect technical terminology. Preserve code terms, API names, and technical jargon. If the sentence is already correct, return it unchanged.',
      zh: '这是技术写作。修正语法、拼写、标点错误和不正确的技术术语。保留代码术语、API名称和技术行话。如果句子已经正确，请原样返回。',
    },
    science: {
      en: 'This is scientific writing. Fix grammar, spelling, punctuation, and any imprecise scientific terminology or phrasing. Ensure proper scientific conventions. If the sentence is already correct, return it unchanged.',
      zh: '这是科学写作。修正语法、拼写、标点错误和不精确的科学术语。确保遵循科学写作规范。如果句子已经正确，请原样返回。',
    },
  }

  const strictInstr = strictMap[tone]
    ? (chinese ? strictMap[tone].zh : strictMap[tone].en)
    : (chinese
        ? '仅修正明显的语法、拼写和标点错误。不要做风格性的修改。如果句子没有真正的错误，请原样返回。'
        : 'ONLY fix clear grammar, spelling, and punctuation errors. Do NOT make stylistic changes. If the sentence has no real errors, return it unchanged.')

  try {
    const completion = await client.chat.completions.create({
      model: getModel(),
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: chinese
            ? `你是一个语法检查助手。${strictInstr} 只返回修正后的句子文本，不要解释。`
            : `You are a grammar checker. ${strictInstr} Return ONLY the corrected sentence text with no explanation.`,
        },
        { role: 'user', content: sentence },
      ],
      max_tokens: 200,
    })

    const corrected = completion.choices?.[0]?.message?.content?.trim() || sentence
    return Response.json({ corrected })
  } catch (e: unknown) {
    return errorResponse((e as Error).message || 'Grammar correction failed')
  }
}
