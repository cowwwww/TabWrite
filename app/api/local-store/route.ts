import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { NextRequest } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const DATA_DIR = path.join(process.cwd(), 'tabwrite-local-data')
const DOCS_DIR = path.join(DATA_DIR, 'documents')
const DIARY_DIR = path.join(DATA_DIR, 'diary')
const SNAPSHOT_PATH = path.join(DATA_DIR, 'snapshot.json')
const FOLDERS_PATH = path.join(DATA_DIR, 'folders.json')

interface DocTab {
  id?: string
  title?: string
  content?: unknown
}

interface LocalDoc {
  id?: string
  title?: string
  tabs?: DocTab[]
  activeTabId?: string
  updatedAt?: number
  createdAt?: number
  kind?: 'document' | 'diary'
  diaryDate?: string
}

interface LocalFolder {
  id?: string
  name?: string
  createdAt?: number
}

interface LocalStorePayload {
  docs?: LocalDoc[]
  folders?: LocalFolder[]
}

const jsonHeaders = { 'Cache-Control': 'no-store' }

const safeSegment = (value: string) => (
  value
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}._ -]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'untitled'
)

const docFilename = (doc: LocalDoc) => {
  const datePrefix = doc.kind === 'diary' && /^\d{4}-\d{2}-\d{2}$/.test(doc.diaryDate || '') ? `${doc.diaryDate} - ` : ''
  const title = safeSegment(doc.title || 'Untitled document')
  const id = safeSegment(doc.id || String(Date.now()))
  return `${datePrefix}${title} - ${id}`
}

const extractText = (node: unknown): string => {
  if (!node || typeof node !== 'object') return ''
  const current = node as { text?: unknown; content?: unknown }
  const ownText = typeof current.text === 'string' ? current.text : ''
  const childText = Array.isArray(current.content)
    ? current.content.map(extractText).filter(Boolean).join(' ')
    : ''
  return `${ownText} ${childText}`.replace(/\s+/g, ' ').trim()
}

const documentText = (doc: LocalDoc) => {
  const activeTab = doc.tabs?.find((tab) => tab.id === doc.activeTabId) || doc.tabs?.[0]
  return extractText(activeTab?.content)
}

const atomicWrite = async (filePath: string, content: string) => {
  const tempPath = `${filePath}.tmp`
  await writeFile(tempPath, content, 'utf8')
  await rename(tempPath, filePath)
}

const ensureDataDirs = async () => {
  await mkdir(DOCS_DIR, { recursive: true })
  await mkdir(DIARY_DIR, { recursive: true })
}

const cleanGeneratedFiles = async (dir: string) => {
  await mkdir(dir, { recursive: true })
  const files = await readdir(dir)
  await Promise.all(files
    .filter((file) => file.endsWith('.json') || file.endsWith('.txt'))
    .map((file) => rm(path.join(dir, file), { force: true })))
}

const writeDocumentFiles = async (docs: LocalDoc[]) => {
  await Promise.all([cleanGeneratedFiles(DOCS_DIR), cleanGeneratedFiles(DIARY_DIR)])
  await Promise.all(docs.map(async (doc) => {
    const dir = doc.kind === 'diary' ? DIARY_DIR : DOCS_DIR
    const base = docFilename(doc)
    const jsonPath = path.join(dir, `${base}.json`)
    const textPath = path.join(dir, `${base}.txt`)
    await atomicWrite(jsonPath, JSON.stringify(doc, null, 2))
    await atomicWrite(textPath, documentText(doc))
  }))
}

export async function GET() {
  try {
    await ensureDataDirs()
    const snapshotText = await import('node:fs/promises')
      .then((fs) => fs.readFile(SNAPSHOT_PATH, 'utf8'))
      .catch(() => '')
    if (!snapshotText) {
      return Response.json({ docs: [], folders: [], exists: false }, { headers: jsonHeaders })
    }
    const snapshot = JSON.parse(snapshotText) as LocalStorePayload
    return Response.json({
      docs: Array.isArray(snapshot.docs) ? snapshot.docs : [],
      folders: Array.isArray(snapshot.folders) ? snapshot.folders : [],
      exists: true,
    }, { headers: jsonHeaders })
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 500, headers: jsonHeaders })
  }
}

export async function POST(req: NextRequest) {
  let body: LocalStorePayload
  try { body = await req.json() as LocalStorePayload } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400, headers: jsonHeaders })
  }

  const docs = Array.isArray(body.docs) ? body.docs : []
  const folders = Array.isArray(body.folders) ? body.folders : []

  try {
    await ensureDataDirs()
    const snapshot = { docs, folders, updatedAt: new Date().toISOString() }
    await atomicWrite(SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2))
    await atomicWrite(FOLDERS_PATH, JSON.stringify(folders, null, 2))
    await writeDocumentFiles(docs)
    return Response.json({
      ok: true,
      dir: DATA_DIR,
      documents: docs.length,
      folders: folders.length,
    }, { headers: jsonHeaders })
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 500, headers: jsonHeaders })
  }
}
