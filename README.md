# Epistle

Turns an exported WhatsApp conversation into a typeset book: a story told in scenes, in which the messages become what people say to each other, a designed cover, and files for reading or printing.

## Start

You need Node 20.19 or newer, pnpm 10 and Docker.

```bash
pnpm install
pnpm run setup      # creates .env with generated secrets
pnpm services       # Postgres, Redis and file storage, on this computer only
pnpm migrate
pnpm build && pnpm start
```

Put your OpenRouter key in `.env` as `OPENROUTER_API_KEY`, then open http://localhost:3100. Use `pnpm dev` while changing code.

Keep a copy of `MASTER_KEY` from `.env` somewhere safe. Without it, no book can be opened again.

## How a book is made

1. **Import** reads the `.txt` or `.zip`, matches media to messages, and reports what is missing.
2. **Remember** reads the conversation in parts. Every memory must cite message numbers, or it is dropped.
3. **Plan** arranges memories into chapters and suggests titles.
4. **Write** works chapter by chapter, using the messages behind that chapter and related ones found by search.
5. **Check** compares each paragraph with its messages. Spoken lines, quotations, dates and times are also checked by rules. What cannot be supported is rewritten once, then flagged in the editor.
6. **Press** typesets the book. The preview shows the actual PDF.

A book is told in one of two ways, chosen on the Story page:

- **A storybook** (the default) is written in scenes with dialogue, in English. The writer must mark every spoken line with the message it was made from. `story/src/scenes.ts` reads the marks, removes them, and rejects a line that has no message, is given to the wrong person, or says far more than was sent. The fact-checker then compares its meaning.
- **Messages with narration** prints the chat as it was typed. Here the AI only picks message numbers, and the app places the original text.

Pages are compact by default: the title and contents share a page, chapters start under a small heading, and nothing is left blank. The spacious layout gives every chapter its own opening page.

## Layout

| Folder | What it does |
| --- | --- |
| `apps/web` | Pages and API (Next.js) |
| `apps/worker` | Background jobs (BullMQ) |
| `packages/whatsapp` | Export parser |
| `packages/story` | Memory, planning, writing, fact-checking |
| `packages/ai` | OpenRouter, Groq, Anthropic, OpenAI, Gemini and Ollama behind one interface |
| `packages/press` | PDF, print and EPUB output (Typst), fonts and drawings |
| `packages/server` | Database, encryption, storage, accounts |
| `packages/domain` | Shared types |

## How a chapter is made

1. The conversation is read into memories, and the plan shares them out across chapters.
2. `story/src/thread.ts` joins a chapter's fragments: short messages sent in one run are read as one line, waits and gaps are written out, and a model orders what is left into linked beats. Only what the messages show may link two beats.
3. The writer tells those beats. Every paragraph is then checked against the messages, mended once or twice, and cut if it still fails.
4. Pictures are placed without AI. Each chapter has its own choice of photographs and of 60 drawings (`domain/src/pictures.ts`, drawn in `press/src/drawings.ts`). Photographs go beside the messages they were sent with, and drawings beside the words that name them.

On Groq's free plan each model has a daily allowance. When one runs out another takes over, then Ollama if the Mac is cool and has memory free, and otherwise the job waits.

## Privacy

- Messages, media, memories, manuscripts and exports are encrypted with a separate key per book. Account names, email addresses, dates and message counts are not.
- Message text goes to the AI service only after consent, which applies to that service alone. Photographs, videos and voice notes are never sent.
- Groq's agreement (section 4.2) says it may not train on what you send. It may keep logs for up to 30 days unless you turn on Zero Data Retention in its Data Controls settings.
- OpenRouter requests ask for hosts that do not collect data. That is OpenRouter's setting, so read its policy if it matters to you.
- Each book has a record of what was sent, a retention setting, and controls to delete the conversation or everything.

## Trying it without a key

```bash
pnpm --filter @epistle/scripts exec tsx dev/stand-in.ts
LLM_PROVIDER=ollama OLLAMA_URL=http://127.0.0.1:11500 pnpm dev
```

The stand-in only knows the invented chat in `packages/story/test/fixtures/chat.txt`.

## Tests

```bash
pnpm test && pnpm typecheck
```

## Before putting it online

Set `APP_URL` to an https address, point `DATABASE_URL`, `REDIS_URL` and the `S3_*` values at managed services, keep `MASTER_KEY` in a secret manager, and add email verification, password reset and rate limits at the edge. Those last three are not built.
