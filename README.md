# TabWrite

A local-first writing workspace built with Next.js, TypeScript and Tiptap. Start a sentence, pause to see an inline continuation, then press **Tab** to accept it or **Esc** to dismiss it. Sentence-level grammar suggestions use the same keyboard workflow.

## Run locally

Use Node.js 22 and npm. From the repository root:

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000. Drafting and local storage work without a model key. To enable AI tools, set `OPENAI_API_KEY` in an untracked `.env.local` and restart the server. The development and production commands bind to loopback. This workspace is designed for a single local user.

## How suggestions work

The editor extension waits for a typing pause before requesting a continuation. It cancels pending requests when the editing context changes and renders the suggestion as an editor decoration. Accepting the suggestion inserts it into the document. Grammar corrections, translation and the writing sidebar have separate request handlers under `app/api/`.

The editor saves document state in browser storage and writes a filesystem snapshot through the local-store route. The server writes generated files under `tabwrite-local-data/`. OpenAI features send the relevant text to the provider. A key entered through Settings is kept in that browser's local storage.

[Completion extension](extensions/AIGhostTextExtension.ts) · [Grammar extension](extensions/GrammarFixExtension.ts) · [Local document store](app/api/local-store/route.ts)

## Production build

Run `npm run build`, then `npm start` from the same directory. The integrated Next.js routes serve the editor and its API on one origin.
