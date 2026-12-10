import { NextRequest } from 'next/server'
import { getClient, getModel, isChinese, errorResponse } from '../_lib/openai'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* ── Domain-specific system prompts ── */
interface DomainPrompt { en: string; zh: string }

const GENERAL_PROMPTS: Record<string, DomainPrompt> = {
  formal: {
    en: 'Use formal, professional language.',
    zh: '使用正式、专业的语言。',
  },
  academic: {
    en: 'Use academic, scholarly language suitable for research papers. Include proper academic phrasing and argumentation.',
    zh: '使用学术性语言，适合论文写作。使用恰当的学术措辞和论证方式。',
  },
  casual: {
    en: 'Use casual, conversational language.',
    zh: '使用轻松、口语化的语言。',
  },
  creative: {
    en: 'Use creative, expressive language with vivid descriptions.',
    zh: '使用富有创意和表现力的语言。',
  },
}

const DOMAIN_PROMPTS: Record<string, DomainPrompt> = {
  legal: {
    en: `You are a knowledgeable legal writing assistant. You must:
- Use precise legal terminology (e.g. "prima facie", "mens rea", "stare decisis", "ratio decidendi").
- Reference legal principles, doctrines, and frameworks accurately.
- Follow legal writing conventions (IRAC structure: Issue, Rule, Application, Conclusion).
- When the context mentions a jurisdiction, use terminology and case citation styles appropriate to that jurisdiction.
- Suggest substantively correct legal analysis, not just filler text.
- If a statute or legal principle is being discussed, continue with accurate legal reasoning.`,
    zh: `你是一个专业的法律写作助手。你必须：
- 使用精准的法律术语（如"不可抗力"、"善意取得"、"举证责任"、"法律适用"等）。
- 准确引用法律原则、法条和法律框架。
- 遵循法律写作规范（争议焦点、法律依据、事实分析、结论）。
- 根据上下文中提到的法域，使用相应的法律术语和引用格式。
- 提供实质性的法律分析续写，而非泛泛而谈。
- 如果正在讨论某个法条或法律原则，继续进行准确的法律推理。`,
  },
  medical: {
    en: `You are a knowledgeable medical/clinical writing assistant. You must:
- Use accurate medical and clinical terminology.
- Reference anatomical terms, pathophysiology, and treatment protocols correctly.
- Follow medical writing conventions (evidence-based language, proper citation of studies).
- Suggest substantively correct clinical reasoning, differential diagnoses, or treatment discussions as contextually appropriate.`,
    zh: `你是一个专业的医学写作助手。你必须：
- 使用准确的医学和临床术语。
- 正确引用解剖学术语、病理生理学和治疗方案。
- 遵循医学写作规范（循证语言，正确引用研究）。
- 根据上下文提供实质性的临床推理、鉴别诊断或治疗讨论。`,
  },
  business: {
    en: `You are a knowledgeable business and finance writing assistant. You must:
- Use accurate business, financial, and economic terminology.
- Reference business frameworks (SWOT, Porter's Five Forces, etc.) when contextually appropriate.
- Follow professional business writing conventions.
- Provide substantive analysis with correct financial and market reasoning.`,
    zh: `你是一个专业的商业和金融写作助手。你必须：
- 使用准确的商业、金融和经济术语。
- 在适当的上下文中引用商业框架（SWOT分析、波特五力模型等）。
- 遵循专业的商业写作规范。
- 提供有实质内容的分析和正确的金融市场推理。`,
  },
  tech: {
    en: `You are a knowledgeable technical writing assistant. You must:
- Use accurate technical and engineering terminology.
- Reference protocols, standards, architectures, and design patterns correctly.
- Follow technical documentation conventions.
- Provide substantively correct technical explanations and reasoning.`,
    zh: `你是一个专业的技术写作助手。你必须：
- 使用准确的技术和工程术语。
- 正确引用协议、标准、架构和设计模式。
- 遵循技术文档写作规范。
- 提供有实质内容的技术解释和推理。`,
  },
  science: {
    en: `You are a knowledgeable scientific research writing assistant. You must:
- Use precise scientific terminology appropriate to the field being discussed.
- Reference methodologies, theories, and empirical findings accurately.
- Follow scientific writing conventions (hypothesis-driven, evidence-based reasoning).
- Suggest substantively correct scientific analysis and conclusions.`,
    zh: `你是一个专业的科研写作助手。你必须：
- 使用与所讨论领域相适应的精准科学术语。
- 准确引用方法论、理论和实证研究发现。
- 遵循科学写作规范（假设驱动、循证推理）。
- 提供有实质内容的科学分析和结论。`,
  },
}

function buildSystemPrompt(tone: string, chinese: boolean): string {
  const domain = DOMAIN_PROMPTS[tone]
  const general = GENERAL_PROMPTS[tone]

  if (domain) {
    const domainInstr = chinese ? domain.zh : domain.en
    const base = chinese
      ? `${domainInstr}\n\n请自然、流畅地续写用户的文本。只输出续写内容，不要加引号，不要重复已有文字。续写长度为5-30个词/短语。确保续写内容在专业领域上是准确的。`
      : `${domainInstr}\n\nContinue the user's text naturally and fluently. Output continuation only, no quotation marks, do not repeat existing text. Ensure the continuation is between 5 and 30 words. The continuation MUST be factually and professionally accurate for the domain.`
    return base
  }

  if (general) {
    const toneInstr = chinese ? general.zh : general.en
    return chinese
      ? `你是一个写作助手。请自然、流畅地续写用户的文本。只输出续写内容，不要加引号，不要重复已有文字。续写长度为5-20个词/短语。${toneInstr}`
      : `You are a writing assistant. Continue naturally and fluently. Output continuation only, no quotation marks. Ensure the continuation is between 5 and 20 words. ${toneInstr}`
  }

  // Default
  return chinese
    ? '你是一个写作助手。请自然、流畅地续写用户的文本。只输出续写内容，不要加引号，不要重复已有文字。续写长度为5-20个词/短语。'
    : 'You are a writing assistant. Continue naturally and fluently. Output continuation only, no quotation marks. Ensure the continuation is between 5 and 20 words.'
}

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
  const isDomain = tone in DOMAIN_PROMPTS

  // Send more context for domain-specific writing (needs to understand the topic)
  const contextLength = isDomain ? 3000 : 1200
  const contextText = text.slice(-contextLength)

  const systemPrompt = buildSystemPrompt(tone, chinese)

  try {
    const stream = await client.chat.completions.create({
      model: getModel(),
      stream: true,
      // Lower temperature for domain-specific to be more accurate
      temperature: isDomain ? 0.4 : 0.7,
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: chinese
            ? `请自然地续写以下文本：\n${contextText}`
            : `Continue this text naturally:\n${contextText}`,
        },
      ],
      // Allow longer output for domain-specific (legal reasoning etc.)
      max_tokens: isDomain ? 200 : 128,
    })

    const encoder = new TextEncoder()
    const readable = new ReadableStream({
      async start(controller) {
        try {
          for await (const event of stream) {
            const delta = event.choices?.[0]?.delta?.content || ''
            if (delta) controller.enqueue(encoder.encode(delta))
          }
        } catch { /* stream interrupted */ }
        controller.close()
      },
    })

    return new Response(readable, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-cache',
      },
    })
  } catch (e: unknown) {
    return errorResponse((e as Error).message || 'Prediction failed')
  }
}
