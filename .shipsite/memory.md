# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-10 · 把十一处已修改的问题在当前线上版本上重做并上线，不要用那版分开的代码上线。 — owner's words: "在现在的线上版本上把这几条重新做一次并上线，不要再上分开的那版" — examples, not rules: Conversion check step 4 (The offer); Conversion check step 6 (Trust); Conversion check step 1 (Measurement truth); 保留现有的 Google 登录域名 — why: 修复过的版本和线上版本分叉了，运营要求改动落在现行线上版本上而不是替换它。 (from owner)
- 2026-12-09 · 站点使用已注册的域名 pitch-changer.app，上线时直接绑定该域名，canonical、站内链接、sitemap 和 OG 全部指向 https://pitch-changer.app。 — owner's words: "域名定了：pitch-changer.app，我已经注册好了。上线时直接绑这个域名（不要再买 songpitchchanger.com）。canonical、站内链接、sitemap、OG 都用 https://pitch-changer.app。" — examples, not rules: songpitchchanger.com — why: 运营者已确定并注册了域名，希望上线时统一使用它，不再购买备选域名。 (from owner)
- 2026-12-09 · 这个站做在线变调：上传歌曲、整体升降半音且保持速度，处理在浏览器本地完成、不上传服务器。 — owner's words: "上传歌曲，整体升降半音，保持速度，浏览器里处理不上传，免费层零成本" — why: 运算本地化既保护访客隐私又让免费层零成本。 (from owner)
- 2026-12-09 · 与 Key Finder、BPM Finder、Mashup Maker、Slowed and Reverb 互相导流，工作流按“先查调再换调”衔接。 — owner's words: "和我的 Key Finder、BPM Finder、Mashup Maker、Slowed and Reverb 互相导流：先查调再换调" — why: 同一套工具矩阵内互相引流、用工作流顺序带动转化。 (from owner)

## Never do
_(none yet)_

## Product decisions
- 2026-12-09 · Pitch Changer 首屏是一整块酒红场，标题一行压在上面，工具通栏在下面；结果画面是原调、半音数、新调三格印，底下一条与原曲等长的波形。空态不预填示例，工具不挤进标题旁的窄栏。 — why: 站长要求首屏即工具且电脑端工具要宽；竞品要么把工具藏在注册后，要么用侧栏挤占。三格印是这个站独有的答案，不是可复用的模板壳。 (from run_6c7120c1-802)
- 2026-12-09 · 导流策略：与 owner 的 Key Finder、BPM Finder、Mashup Maker、Slowed and Reverb 互相导流，用户先查调（Key Finder）再换调（本站）。付费点：整首高音质导出、批量处理、保持音色的高质量算法；免费层浏览器本地处理、零成本。 — why: 规划定价与页面结构时要落实这些付费点和站群互链 (from dijiang:turn_c9d241003cde4b6b944c)

## Open issues
_(none yet)_

## Lessons
- 2026-12-10 · On /pricing/, the 7-day refund sentence is said once on the Pro card only. Yearly Pro shows the monthly equivalent with “save 18% · billed $49 yearly”. The tool has one Download MP3 beside the result, and the no-upload c — why: Post-launch re-check of ver_afebfb62-0c2 flagged the refund line three times, a missing yearly save line, two Download MP3 buttons, and the no-upload claim twice. (from run_2d5e7fde-067)
- 2026-12-10 · Page CSP measurement hosts are added only through withMeasurementHosts in worker.mjs; a later feature adds hosts beside MEASUREMENT_HOSTS instead of rewriting the header. Plausible's origin is read from analyticsTags.pla — why: The live page loaded Plausible but connect-src blocked plausible.shipsolo.io, so analytics reported nothing. (from run_c94c1f05-54c)
- 2026-12-10 · Post-launch visual fixes on this site live in components/native/recipe-styles.ts (PageRenderer links that sheet), not app/globals.css. CTA labels that touch need a separator character between them, not only a CSS gap. Pl — why: Re-check of ver_8f59cb7c-76c flagged touching CTAs, six unused planned images, a missing last-updated marker, one outbound citation, and 78–88ch body lines on contact, privacy, terms, and cookies. Editing globals.css did not change the rendered pages. (from run_c94e947f-df1)
- 2026-12-10 · On the home tool, “Add a song” stays a solid accent primary with min-width 360px (about a third of the 1072px panel, never full tool width). The “New key” slip stays hidden until phase is done. Body copy on / names “pitc — why: Post-launch re-check of ver_51e5be4f-ce0 flagged a 128×52 primary (12% of the panel), an empty “— New key” readout before input, and 0% keyword density in body copy. Label-sized buttons and a pending stamp fail those checks. (from run_8f59cb7c-76c)
- 2026-12-10 · First-screen explanation is counted on visible text above the tool bottom, excluding headings, labels, field hints and button words. Keep one lede and one drop hint there (about 148 characters); limits and privacy stay i — why: Post-launch re-check of ver_4f2e73a8-96d measured 377 characters (351 lede plus “or drop an MP3 or WAV here”) and a default cursor on Start over at 390px. Shortening heroText and adding the pointer rule in both stylesheets cleared both; Playwright measured poi (from run_51e5be4f-ce0)
- 2026-12-10 · On the home tool, only “Add a song” is a solid accent primary. “Shifted” stays tonal, “Add a song” sizes to its label (never full tool width), the FAQ band shares the page edge (x=184), “Start over” is a pointer with a 4 — why: Post-launch re-check of ver_01ae8223-689 flagged two solid buttons, a 1032px banner button, a 16px FAQ inset, a default cursor on Start over, and 377 characters of first-screen explanation. Those rules live in both app/globals.css and components/native/recipe- (from run_4f2e73a8-96d)
- 2026-12-10 · On /pricing/, state “120 exports a month” once on the Studio card and the $1 intro once as the Pro card price (“$1 first month, then $4.99/mo”). Prose, yearly lines, pack copy and the comparison table must not restate ei — why: Post-launch re-check of ver_b7642f41-94f still saw “120 exports a month” in three places and “$1” in two on the live page. The tree had already removed the prose repeats but had also dropped the $1 intro from the Pro card. (from run_01ae8223-689)
- 2026-12-10 · On /pricing/, state “120 exports a month” and the $1 intro once, on the plan card. The plans prose, meta description, Pro button, yearly line, pack copy and comparison cells must not restate them. — why: Post-launch finding on ver_00d5832b-bc6 said “120 exports a month” appeared in three places and “$1” in two. Cards keep the owner’s prices; prose now points at the card. (from run_b7642f41-94f)
- 2026-12-09 · On /pricing/, the sentence “Pro costs $4.99 a month.” is already gone. State Pro’s $4.99 once, on the plan card only. Do not put that sentence back into the plans prose. — why: Post-launch finding on ver_5fd7c201-81b said the sentence appeared twice (paragraphs 20 and 22). Live https://pitch-changer.app/pricing/ and content/pricing.json both show it zero times; $4.99 appears once, on the Pro card. (from run_00d5832b-bc6)
- 2026-12-09 · On /pricing/, state each price and file limit once, on the plan card where the visitor decides. The plans prose and the comparison table must not restate $4.99, 30 exports, 60 minutes, or 200 MB. — why: Post-launch QA flagged the same Pro sentence twice and those facts in the Free card, the plans list, and the comparison table. The card is the deciding place. (from run_5fd7c201-81b)
- 2026-12-09 · On /pricing/, Pro is always “Pro costs $4.99 a month.” Studio is $12 a month. Do not write Studio’s price as Pro’s. — why: The live page said Pro costs $4.99 in one sentence and $12 in another. The fact sheet’s Pro phrase is the one both sentences use. (from run_2a7ac0c5-819)
- 2026-12-09 · tool-smoke returns no_backend_in_build_check only when the Worker never starts. db/schema.sql must be tracked (git add -f) so the smoke Worker creates shipsite_events; an untracked schema file is not applied. A 500 on PO — why: The smoke Worker applies db/schema.sql, not migrations/. An untracked schema left the events table missing and the check reported a 500, then 404 when the Worker failed to start. (from run_5b4b838b-22f)
- 2026-12-09 · 页眉不要用类名 bar：进度条如果也叫 bar，会把字标裁掉 20px。页眉用 site-header，进度条用 progress-track。播放态必须把可见文字改成 Pause，不能只加一个类。 — why: 首页首屏实测：.bar 同时套在页眉和进度条上，字标被裁切；playing 态按钮仍写 Play。 (from run_6c7120c1-802)
