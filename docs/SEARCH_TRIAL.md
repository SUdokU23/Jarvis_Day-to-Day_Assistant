# Week 4 search provider trial

The provider check passed for general search and TechCrunch. Desktop search remains pending.
The manual workflow has no chat trigger, article downloads, model or Gmail access.

## Live checks on 2026-12-18

Used the public topic “artificial intelligence”. Each provider received one general
request and one request per site filter. No credentials were used or charges incurred.
The probes used `site:` with the domains below, including the BBC path.

| Filter | Bing RSS | DuckDuckGo HTML |
| --- | --- | --- |
| General | RSS response, general ranking not recorded | HTTP 202 challenge, 432 ms |
| nytimes.com | 0/5 in scope, 355 ms | HTTP 202 challenge, 338 ms |
| telegraph.co.uk | 0/5 in scope, 320 ms | HTTP 202 challenge, 294 ms |
| bbc.com/news | 0/5 in scope, 296 ms | HTTP 202 challenge, 294 ms |
| reuters.com | 0/5 in scope, 316 ms | HTTP 202 challenge, 321 ms |

All four restricted Bing responses began with the same ordered destinations.
Descriptions were present but irrelevant to publisher compliance.

1. [Wikipedia overview](https://en.wikipedia.org/wiki/Artificial_intelligence)
2. [IBM explainer](https://www.ibm.com/think/topics/artificial-intelligence)
3. [Britannica overview](https://www.britannica.com/technology/artificial-intelligence)
4. [IBM topic page](https://www.ibm.com/think/artificial-intelligence)
5. [OECD topic page](https://www.oecd.org/en/topics/artificial-intelligence.html)

For [#45](https://github.com/SUdokU23/Jarvis_Day-to-Day_Assistant/issues/45) separately,
the [BBC Technology feed](https://feeds.bbci.co.uk/news/technology/rss.xml) returned
[one BBC News article](https://www.bbc.co.uk/news/articles/cxlyllyzmj93o) and
[another](https://www.bbc.co.uk/news/articles/cm4gnnnyq5pzo) among its entries.
This supports testing recent headlines separately. Article access remains unverified.
Do not use the feed as a search fallback.

## Live Tavily trial on 2026-12-18

The unpublished manual workflow ran once in local n8n with a saved Header Auth
credential. Five Basic POSTs for “artificial intelligence” returned HTTP 200 and
used five credits total. Times are provider-reported. No article was fetched.

| Domain restriction | Seconds | Credits | Outcome |
| --- | ---: | ---: | --- |
| None | 0.49 | 1 | Five distinct relevant links from three hosts |
| nytimes.com | 0.90 | 1 | Empty |
| telegraph.co.uk | 0.89 | 1 | Empty |
| bbc.com, bbc.co.uk | 0.43 | 1 | All five ranks rejected by URL or news scope checks |
| reuters.com | 0.91 | 1 | Empty |

General results in provider order, with shortened titles

1. [Understanding Artificial Intelligence](https://mmcalumni.ca/blog/understanding-the-concept-of-artificial-intelligence-exploring-the-capabilities-and-impact-of-ai)
2. [What is Artificial Intelligence](https://mmcalumni.ca/blog/understanding-artificial-intelligence-unraveling-the-enigma-that-transforms-industries-and-enhances-human-life)
3. [What Is Artificial Intelligence (AI)?](https://www.builtin.com/artificial-intelligence)
4. [A Brief Explanation](https://mmcalumni.ca/blog/understanding-artificial-intelligence-a-brief-explanation-of-this-revolutionary-technology)
5. [Artificial Intelligence Explained](https://searchatlas.com/blog/what-is-artificial-intelligence)

Snippets supplied definitions and examples, with repeated material from one host.
The report kept rejected ranks only, so the exact BBC rejection reasons are unknown.
Empty results establish only what happened for this query. No publisher qualified in this first run.
The original general and restricted probe is available at commit d414d5f.

## Restricted news trial on 2026-12-18

The second run used the same public topic with Tavily Basic, `topic: news` and
`include_domains_mode: restrict`. Each publisher was a separate trial. All five
requests returned HTTP 200 and used one credit each. No retries or fallback searches ran.

| Restriction | Provider seconds | Result |
| --- | ---: | --- |
| nytimes.com | 7.33 | Empty |
| telegraph.co.uk | 8.74 | Empty |
| bbc.com, bbc.co.uk | 5.67 | One article, one topic index, rank 3 outside /news/ |
| reuters.com | 6.18 | Empty |
| techcrunch.com | 4.91 | Five in-domain results, three dated article URLs |

BBC returned [an AI bots article](https://www.bbc.com/news/business-42559967)
and [a topic page](https://www.bbc.co.uk/news/topics/ce1qrvleleqt?page=25).
The new rejection diagnostic identifies a path mismatch at rank 3 in this run.
It cannot establish why the earlier BBC results failed.

TechCrunch results in provider order

1. [Age of AI](https://techcrunch.com/2023/08/04/age-of-ai-everything-you-need-to-know-about-artificial-intelligence)
2. [What you should know about AI](https://techcrunch.com/2017/08/01/what-you-should-know-about-ai)
3. [AI category](https://techcrunch.com/category/artificial-intelligence) (excluded)
4. [AI category page 2](https://techcrunch.com/category/artificial-intelligence/page/2) (excluded)
5. [Even the best AI agents struggle with everyday life](https://techcrunch.com/2026/11/24/even-the-best-ai-agents-struggle-with-everyday-life)

The snippets cover AI concepts and agent limitations. The links span years, so
this does not establish recent coverage for #45. Only the exact techcrunch.com
host and dated article paths qualify for the next retrieval test. No other publisher
should be substituted when the requested publisher is unavailable.

After the live run, replaying the five saved TechCrunch URLs through the final
Code node in Node 24 kept ranks 1, 2 and 5 without refilling. The final index filter
was synced to the unpublished workflow. No additional live calls were made.

## Reproducing the restricted news trial

The [free plan](https://docs.tavily.com/documentation/api-credits) lists one credit
per Basic request. One execution makes five requests. Check remaining free credits
and disable paid usage first.

1. Use an isolated n8n profile with the Node built-in `url` allowed for the JavaScript
   runner (`NODE_FUNCTION_ALLOW_BUILTIN=url`). Import [search_trial.json](../workflows/search_trial.json).
   Leave it unpublished.
2. On **Search once per trial**, bind a dedicated Header Auth credential with name
   `Authorization` and value `Bearer <key>` following the [Search API](https://docs.tavily.com/documentation/api-reference/endpoint/search).
   Keep the key inside n8n credentials.
3. Execute once. Check **Inspect ranked links** for five restricted trials.
   The BBC request covers both bbc.com and bbc.co.uk. Only /news/ paths
   qualify, excluding topic listings. TechCrunch requires the bare host.
4. Record date, actual request count, credits, latency, ordered public titles and safe
   links, snippet quality, rejected ranks and failures. Avoid sharing raw execution data.
   Require multiple distinct relevant results for general and at least one restricted
   trial with no scope violations. A `review` status still needs human relevance checks.

## Controlled verification

On Windows, isolated n8n 2.48.7 executed a temporary copy of the original probe with HTTP authentication
removed and the endpoint replaced by a loopback fixture. The server observed exactly
five POSTs with the fixed topic and expected filters. Each returned eight entries.
All five reports contained only markers 0 through 4 in order. This checks workflow
execution and item pairing. It does not verify provider behavior or article safety.

Run `node --test electron/*.test.cjs` with Node 24. Tests exercise the exported Code
nodes, including a two-result cutoff, duplicate URLs, publisher mismatches and failures.
The [retrieval checks](ARTICLE_RETRIEVAL.md) cover redirects and timeouts separately.
See [synthesis and citation handling](ARTICLE_RETRIEVAL.md#synthesis-and-citations).
The probe checks URL scope for reporting only. Never
use these results directly as download or navigation targets.
