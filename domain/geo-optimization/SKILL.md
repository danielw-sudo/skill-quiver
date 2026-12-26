---
name: geo-optimization
type: execution
category: domain
source: original
model: any
description: >-
  Generative Engine Optimization (GEO): get a site found, read correctly and cited by AI search (ChatGPT Search, Google AI Overviews / AI Mode, Perplexity, Claude, Gemini, DeepSeek, 豆包, 元宝). Covers crawler access audit, target-question research, citable content, fixed-question measurement with honest metrics, and the hype to refuse. TRIGGER when: user asks about GEO, AEO, "AI SEO", getting cited or recommended by ChatGPT/Perplexity/AI Overviews, llms.txt, AI crawler robots.txt rules, or measuring brand visibility in AI answers.
version: 1.0.0
author: jarvis
pairs_with: []
proven_on: []
reviewed_at: 2026-12-26
model_tested: claude-opus-5-5
metadata:
  hermes:
    tags: [geo, seo, ai-search, marketing, content]
    category: marketing
    related_skills: [seo-specialist]
---

# GEO: get cited by AI search, honestly

GEO = make public information easy for AI to **find, read and cite accurately**. In practice it is **SEO done right, plus verifiable facts and disciplined measurement**. There is no secret AI channel to hack.

Two questions define success:
1. When a buyer asks an AI an unbranded question ("which X for Y?"), does the answer include you?
2. When the AI talks about you, are the facts right, and does it link to you?

Results come in this order: correct facts → on the candidate list → AI-referred visits that convert well (Adobe, Dec 2026: AI referrals convert 72% better than other traffic). Many users never click the citation and search the brand elsewhere, so measure answers, referral traffic and self-reported lead source together.

## Ground rules (state these to the user up front)

- **Nobody can buy or guarantee organic AI recommendations.** Repeated identical queries change the #1 slot about 32% of the time ("Ask Again", RPTU/DFKI 2026). Any "stable top-3" promise is marketing.
- **No special schema and no llms.txt are required.** Google (Dec-2026 generative-AI search guidance) says AI Overviews / AI Mode sit on core ranking, need no AI-specific markup, and do not use llms.txt as a signal.
- **Don't** chop pages into fragments, build one page per long-tail variant, mass-publish rewritten articles, or buy fake mentions. All four trip spam policies (scaled content abuse, doorway pages), and fake reviews or rankings are now treated as **AI data poisoning** (regulated in China since 2026; deceptive advertising everywhere).
- **Don't fabricate stats or sources.** The 2024 KDD "adding stats lifts visibility ~40%" result came from a controlled experiment that let the model invent numbers. Mechanically adding stats doesn't reliably help.

## Workflow

Run it on **one product or section first**, close the loop, then widen.

### 1. Access audit (fix this before writing anything)

Pages that can't be crawled don't get cited.

```bash
SITE=https://example.com
for p in robots.txt sitemap.xml; do curl -sL -o /dev/null -w "$p %{http_code} %{url_effective}\n" "$SITE/$p"; done
for ua in OAI-SearchBot Claude-SearchBot PerplexityBot Googlebot bingbot GPTBot ClaudeBot; do
  printf "%-18s %s\n" "$ua" "$(curl -s -o /dev/null -w '%{http_code}' -A "Mozilla/5.0 (compatible; $ua)" "$SITE/")"
done
curl -sL "$SITE/" | grep -o 'cdn-cgi/[a-z-]*' | sort -u   # Cloudflare challenge / AI Labyrinth traces
```

Checklist:
- `robots.txt` and `sitemap.xml` return 200 (a redirect to a 404 page counts as missing). The sitemap is declared in robots.txt and submitted in Search Console / Bing Webmaster.
- Status 200 alone doesn't prove the bot got content. A CDN/WAF can serve a **captcha page with status 200**. Confirm with Search Console URL Inspection (live test), Bing "Live URL", and the CDN security event logs.
- Spoofed User-Agents don't prove access. Real bots come from published IP ranges. Loosen WAF rules only for verified bots and public pages. On Cloudflare, AI Crawl Control **stacks with** WAF and Bot Fight rules, so check all of them.
- Key facts must be in HTML text: not only in images, PDFs, or JS rendered after load without a server-side render.
- One canonical URL per page; important pages reachable through internal links; `nosnippet` isn't blocking eligibility by accident.

**Separate search from training** (allow citation, optionally refuse training):

```
# Search / citation crawlers: allow
User-agent: OAI-SearchBot
Allow: /
User-agent: Claude-SearchBot
Allow: /
User-agent: PerplexityBot
Allow: /

# Training crawlers: block only if the owner wants to opt out
User-agent: GPTBot
Disallow: /
User-agent: ClaudeBot
Disallow: /
User-agent: Google-Extended
Disallow: /

Sitemap: https://example.com/sitemap.xml
```

- User-triggered fetchers (ChatGPT-User, Claude-User) act on behalf of a person pasting a link. Usually leave them allowed.
- Blocking `Google-Extended` doesn't affect Google Search. AI Overviews / AI Mode citation is a separate Search Console setting.
- Bing: from **2027-02-01**, training opt-out = block `__usage_ai-training`; grounding is allowed by default, with page-level directives to restrict it. NoArchive/NoCache stop counting after 2027-03-01.
- A bot-specific group doesn't inherit the `*` rules. Merge the new rules into the existing file; never overwrite it with a template.

### 2. Target questions

- Gather **real** questions: sales and support logs, Search Console / Bing / Baidu query reports, search autosuggest, and the communities where buyers ask. Don't let an LLM invent the list.
- Cluster variants by intent: **one strong page per intent**, not one page per keyword.
- Score each candidate 0/1/2 on demand evidence, business fit, proof on hand, and room to improve the current answers. Take the top **10–20**.
- **Freeze** the set: number the questions and split unbranded from branded. Later re-tests only mean something if the questions stay the same. Add new questions as a new batch.

### 3. Baseline measurement

- Platforms: the 2–3 your audience actually uses. Western default is ChatGPT Search + Google AI Mode / AI Overviews (Perplexity leans on news, Gemini on brand sites). China: DeepSeek + 元宝 for B2B, 豆包 + 小红书点点 for consumer. **App and web cite different sources**: test the one customers use, and never mix them.
- Every run starts a new chat, logged out or memory off, nothing pasted. Record platform, surface, web search / reasoning mode, region and date.
- At least 2–3 runs per question per platform. Keep the **full raw answer** plus every cited URL.
- Three linked tables: questions (id, type, version, counts toward recommendation denominator?), answers (id, surface, mode, status, full text, mention, recommendation, position, sources visible?, fact checks), sources (answer id → each cited URL, domain, what it supports).

### 4. Fix and create content

Content gets cited when it passes five gates:
1. Answers one **specific** question, including its conditions (scale, environment, constraints).
2. Adds something only you have: your own tests, process, selection or comparison tables, real cases.
3. Every claim traces to a source (test report, standard, doc, dated changelog).
4. Numbers carry units and test conditions, so **any single sentence quoted on its own stays true**.
5. Publicly crawlable (step 1).

Practice:
- Keep **one fact table** (numbered fact, source document, who verified it, public scope). Every page and channel takes its facts from it.
- Use normal heading hierarchy and tables. Use Q&A format only for real FAQs or how-tos.
- Show authorship and first-hand experience where it's real. Keep names identical everywhere (entity consistency).
- One verified source, adapted per platform (site = full guide; Reddit / LinkedIn / YouTube / WeChat = native rewrites). Watch out for duplicate copies elsewhere outranking the original. Use canonicals on-site and keep a list of every off-site copy.
- AI drafting is fine. A human checks every number against the source, looking for **quiet escalation** ("300 units shipped in 3 months" → "300 units/month capacity").
- Third-party proof (independent reviews, directories, press, Reddit / YouTube / LinkedIn, encyclopedia entries) matters, but it has to be earned, never fabricated.
- Date pages and update them when facts change. Stale prices and specs are the most common AI error.

### 5. Re-test and attribute

- Timeline: re-crawl takes days to weeks (re-submitting doesn't speed it up). Branded fact corrections can show up within days. Getting into unbranded recommendation lists takes months.
- Rhythm: baseline → week 1 check indexing and urgent errors → weeks 2–4 first re-test → months 2–3 stability and lead flow.
- **Change one variable at a time.** Snapshot the page before the change and keep a change log.
- Look for **fingerprints**: the AI repeating the exact new detail you added. That is the strongest evidence a change worked.
- Diagnose a stall by stage: not indexed → technical; indexed but not corrected → page text or old off-site copies; facts correct but not recommended → missing comparison or selection content and third-party proof.

## Metrics (fix every denominator before the first test)

| Metric | Formula |
|---|---|
| Mention rate | unbranded valid answers mentioning the brand ÷ unbranded valid answers. Report positive/neutral and negative separately. |
| Recommendation rate | answers listing the brand as a candidate ÷ valid selection-type answers (answers without a recommendation still count in the denominator). Count "top 3" only for ordered lists, and state which denominator. |
| Own-URL citation rate | answers citing ≥1 owned URL ÷ answers that searched the web with visible sources (searched but showed no source = 0; unknown = listed separately) |
| Factual accuracy | correct preset facts ÷ preset facts the answer stated. Also report the completion rate (÷ all preset facts). Log hallucinations outside the preset list separately. |
| Citation support | cited sentences actually supported by their source ÷ cited sentences checked |

Check citations two ways: (a) does the cited page support the sentence? (b) is the sentence actually true? Only ~51% of sentences in generative-search answers were fully supported by their citations (EMNLP 2023 audit). Mark dead links "can't verify", not "false".

Free official data: Google Search Console generative AI reports, Bing Webmaster AI performance data, Baidu webmaster tools. Combine them with the fixed-question tests and site analytics (AI referrers).

**Reject as evidence:** single screenshots, logged-in accounts with memory on, leading prompts, best-of-N cherry-picks, black-box composite scores, and quietly changed question sets.

## When the AI gets your facts wrong

1. Record the evidence: date, product, mode, exact question, the answer, every cited link, and your proof (current spec, certificate).
2. Trace the source: open each citation. If there's none, search "brand + wrong claim" for the earliest copy.
3. Fix it at the source: your own page or old posts (also check old manuals), a third party (ask for a correction with evidence), registry data (official correction route), a name clash (state full name, sector, products and region clearly on your site).
4. Send feedback to the platform. 5. Re-test with the same questions.

## Automation boundary

Automate: collecting questions, scheduled answer sampling, link checks, drafts, comparing answers against the fact table (consistent / inconsistent / unsupported), reports.
Keep a human on: which questions have real business value, settling conflicting facts, expert judgment, approving publication. Put a human-approval step (Dify Human Input, n8n approval) **before anything gets published**.

## Output of a GEO engagement

Leave the owner able to continue alone: the access audit, the frozen question set, the fact table, raw answer logs plus the three tables, a change log with before-change snapshots, and a monthly review (what moved, the fingerprint evidence, the next batch).

## Source

Distilled from 司徒K, "GEO 百问百答" (X Article, 2026-12-24, 100 Q&A, ~40k characters), which cites Google's Dec-2026 generative-AI search guidance, Bing/OpenAI/Anthropic crawler docs, DeepSeek search announcements, KDD 2024 GEO, the NeurIPS citation studies, EMNLP 2023 and "Ask Again" (2026). Full summary memo: llm-wiki `raw/articles/2026-12-24-geo-100-questions-situking.md`.
