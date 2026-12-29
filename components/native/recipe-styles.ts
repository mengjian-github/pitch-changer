// The site's own visual recipe, written by the design stage and owned by the
// site's engineer from then on. PageRenderer links it in every page's <head>;
// the platform ships no stylesheet of its own, so the site's look is this
// recipe and the styles its engineer writes. Rules that fetch, execute or
// cover the page are not allowed in it.
export const recipeStyles: string = `:root{--background:#6B1C38;--surface:#4A1228;--text:#F7F1E8;--accent:#F0B429;--secondary:#F3D7A1;--on-accent:#3A1208;--heading-font:"Sofia Sans Condensed","Arial Narrow",sans-serif;--font:Karla,"Segoe UI",sans-serif;--content:1120px;--space-section:96px}html{background:var(--background);color:var(--text)}body{margin:0;font-family:var(--font);font-size:18px;line-height:1.6;background:var(--background);color:var(--text)}h1{font-family:var(--heading-font);font-weight:600;font-size:var(--text-display,44px);line-height:1.05;text-wrap:balance;max-width:60ch}h2{font-family:var(--heading-font);font-weight:600;font-size:28px;line-height:1.1;text-wrap:balance;max-width:60ch}.on-this-page{display:flex;flex-wrap:wrap;gap:8px 20px;margin:16px 0 0;font-size:15px}.on-this-page a{color:var(--accent)}.anchor{display:block;height:0;position:relative;top:-84px}.no-upload-flow{margin:16px 0;max-width:60ch}.flow-steps{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:16px 0}.flow-box{background:#3A0E20;border:2px solid var(--secondary);border-radius:10px;padding:10px 16px;font-size:15px;line-height:1.4}.flow-arrow{color:var(--accent);font-size:15px;font-weight:600}.no-upload-flow .flow-none{margin:8px 0 0;color:var(--secondary);font-size:15px}.stage+.band,.band+.band{margin-top:var(--space-section)}main.page > * + *,section+section{margin-top:var(--space-section)}section.faq{margin-top:var(--space-section)}p,li{text-wrap:pretty;max-width:60ch}.back-to-tool{display:block;padding-bottom:32px}.back-to-tool a{display:inline}.updated{font-size:15px;color:var(--secondary);margin:8px 0 0}.section-media,figure.media{margin:12px 0 20px}.section-media img,figure.media img{display:block;width:min(100%,560px);height:auto;border-radius:10px}.prose-block p,.prose-block .item p,.page-head p,.page-head .lede,main.page .prose-block p,main.page .page-head p{max-width:60ch!important;width:auto}.hero-media,.band-media{margin:16px 0}.band-media{width:100%}.band-media img{width:100%;height:auto;display:block}/* no width, margin or padding here: the kit's Header frames the bar */
.btn{min-height:44px;padding:0 20px;border-radius:8px;border:2px solid var(--secondary);box-sizing:border-box;max-width:100%;font:600 16px/1 var(--font);background:transparent;color:var(--text);cursor:pointer}.btn:hover{border-color:var(--text);background:#5C1830}.btn:active{background:#2A0A16}.btn:disabled{border-color:#8A6070;color:#C9A8B4;cursor:not-allowed}.choose-primary{background:var(--accent);color:var(--on-accent);border-color:transparent}.choose-primary:hover{background:#F6C24A;color:var(--on-accent);border-color:transparent}.choose-primary:active{background:#C9921A;color:var(--on-accent)}.btn-primary{min-height:52px;background:var(--accent);color:var(--on-accent);border-color:transparent;width:auto;min-width:360px;max-width:100%;align-self:flex-start}.btn-primary:hover{background:#F6C24A;color:var(--on-accent)}.btn-primary:active{background:#C9921A}.btn-primary[aria-disabled=true]{background:#C4922A;color:var(--on-accent)}button,button.quiet,[role=button],summary,a.btn{cursor:pointer}button:disabled,[aria-disabled=true]{cursor:not-allowed}.quiet,.exports .quiet,button.quiet{background:none;border:2px solid var(--secondary);border-radius:8px;color:var(--secondary);text-decoration:none;min-height:44px;padding:0 16px;font:600 16px/1 var(--font);cursor:pointer;display:inline-flex;align-items:center}.quiet:hover{color:var(--text)}.quiet:active{color:var(--accent);text-decoration-thickness:3px}.field,select.field{height:48px;border:2px solid var(--secondary);background:#3A0E20;color:var(--text);border-radius:8px;padding:0 12px;font:18px/1.4 var(--font)}select.field{appearance:none}.drop{border:2px dashed var(--secondary);background:#3A0E20;min-height:120px;border-radius:10px;padding:20px}.drop.is-over{border-color:var(--accent);background:#2A0A16}.shift-row{display:grid;grid-template-columns:1fr auto;align-items:center;gap:4px 12px;width:100%;margin:12px 0 0;padding:0;border:0;background:transparent;box-shadow:none}.shift-row output{justify-self:end;font:600 16px/1 var(--font);color:var(--accent)}.shift-row>input[type=range]{grid-column:1 / -1;width:100%;min-width:0}input[type=range]{appearance:none;-webkit-appearance:none;width:100%;height:32px;margin:0;padding:0;border:0;background:#E7D3A8;border-radius:16px;box-shadow:none;cursor:pointer;touch-action:pan-x}input[type=range]::-webkit-slider-runnable-track{height:32px;border:0;background:transparent;border-radius:16px}input[type=range]::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:26px;height:26px;margin-top:0;border-radius:50%;background:var(--accent);border:3px solid #3A0E20;cursor:grab}input[type=range]::-moz-range-track{height:32px;border:0;background:transparent;border-radius:16px}input[type=range]::-moz-range-thumb{width:26px;height:26px;border:3px solid #3A0E20;border-radius:50%;background:var(--accent);cursor:grab}input[type=range]:disabled{opacity:.55;cursor:not-allowed}.play.is-playing .when-paused,.play:not(.is-playing) .when-playing{display:none}.progress-track{height:8px;background:#3A0E20;border-radius:4px}.slip{display:grid;grid-template-columns:1fr auto 1fr;gap:12px;background:#3A0E20;border-radius:10px;padding:20px 28px 14px}.slip .tape{height:8px;background:#E7D3A8;margin:-12px 0 8px}.slip .new{color:var(--accent);font-family:var(--heading-font);font-size:28px}@media(max-width:900px){h1{font-size:28px}}.band,.stage{width:min(var(--content),100%);margin-left:auto;margin-right:auto;padding-left:24px;padding-right:24px;box-sizing:border-box}.band-inner,.stage-inner{width:100%;padding:0;margin:0;box-sizing:border-box}.band .faq,.band-inner.faq{padding-left:0;padding-right:0;margin-left:0;margin-right:0}.band .faq details,.faq details{padding-left:0;padding-right:0;margin-left:0}main.page>section,main.wine>.band-inner,main.wine>.back-to-tool{width:min(var(--content),100%);margin-left:auto;margin-right:auto;padding-left:24px;padding-right:24px;box-sizing:border-box}.prose-block,.page-head{width:100%;max-width:none;margin-left:0;margin-right:0}.prose-block p,.page-head p,.prose-block li{max-width:60ch}.faq summary{list-style:none}.faq summary::-webkit-details-marker{display:none}.capability-actions .btn-primary,.btn-primary{width:auto;min-width:360px;max-width:100%;align-self:flex-start}@media(max-width:800px){.capability-actions .btn-primary,.btn-primary{min-width:0;width:100%;white-space:normal}}.btn.on{background:#5C1830;color:var(--text);border-color:var(--accent)}@media(prefers-reduced-motion:reduce){.slip{animation:none}}.slip-select{appearance:none;font:600 15px/1.3 var(--font);color:var(--text);background:#3A0E20;border:2px solid var(--secondary);border-radius:8px;padding:8px 10px;max-width:100%;min-width:0;cursor:pointer}.chart-scroll,.ss-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%}
.faq-list{margin:16px 0 0;display:grid;gap:10px}.faq-item{background:var(--surface);border-radius:10px;padding:14px 18px}.faq-item summary{cursor:pointer;font-weight:600;min-height:32px;display:flex;align-items:center;list-style:none}.faq-item summary::-webkit-details-marker{display:none}.faq-a{margin:10px 0 0}.faq-a p{margin:0}.key-chart{width:100%;min-width:0}.ss-header .ss-header-row{width:min(var(--content),100%);margin-left:auto;margin-right:auto;padding-left:24px;padding-right:24px;box-sizing:border-box}
.key-chart.compare-table{min-width:620px}.key-chart caption{text-align:left;font-weight:600;padding:0 0 8px}.key-chart td,.key-chart th{border-bottom:1px solid #5C1830}@media(max-width:480px){.key-chart caption{font-size:14px}.key-chart td,.key-chart th,.compare td,.compare th{padding:5px 6px;font-size:13px}.compare thead th{font-size:13px}.pack-row{grid-template-columns:1fr}}
/* header: one left edge, vertically centred controls, no wrapped brand */
.brand span{white-space:nowrap}
/* styled format choice */
.tool [role=radiogroup]{display:flex;flex-wrap:wrap;gap:10px}
.tool [role=radiogroup] label{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border:2px solid var(--secondary);border-radius:999px;font:600 15px/1 var(--font);cursor:pointer;color:var(--text)}
.tool [role=radiogroup] label:hover{border-color:var(--text)}
.tool [role=radiogroup] input[type=radio]{appearance:none;-webkit-appearance:none;width:18px;height:18px;margin:0;padding:0;border:2px solid var(--secondary);border-radius:50%;background:transparent;flex:0 0 18px}
.tool [role=radiogroup] input[type=radio]:checked{border-color:var(--accent);background:var(--accent);box-shadow:inset 0 0 0 3px #3A0E20}
.tool [role=radiogroup] input[type=radio]:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.tool [role=radiogroup] label:has(input:checked){border-color:var(--accent);background:#5C1830}
/* tool area classes with no style yet */
.choose{min-height:44px}
.drop-hint{margin:8px 0 0;color:var(--secondary);font-size:15px}
.format-read{margin:8px 0 0;color:var(--secondary);font-size:15px}
.k{font-family:var(--heading-font);font-size:24px;color:var(--accent)}
.transport{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:12px}
.seek{flex:1 1 220px;min-width:0}
.ab{min-height:44px}
.local-note{margin:12px 0 0;color:var(--secondary);font-size:15px}
/* plan cards: aligned rows across all cards */
.tier{background:var(--surface);border-radius:12px;padding:20px;display:flex;flex-direction:column;gap:8px}
.tier.recommended{outline:3px solid var(--accent)}
.tier .price strong{font-family:var(--heading-font);font-size:40px}
.tier ul{margin:8px 0 16px;padding-left:18px;flex:1}
.tier .badge{background:var(--accent);color:var(--on-accent);font-weight:700;font-size:13px;padding:4px 8px;border-radius:6px;align-self:flex-start}
.tier .btn-primary{min-width:0;width:100%;white-space:normal}
.plan-buy{display:flex;flex-direction:column;gap:10px;margin-top:auto;min-height:11.75rem;justify-content:flex-start}
.offer-terms{font-size:14px;color:var(--secondary);margin:0}
.offer-terms summary{cursor:pointer;color:var(--secondary);font-size:14px;min-height:32px;display:flex;align-items:center}
.pack-row{display:grid;grid-template-columns:repeat(2,1fr);gap:16px;margin-top:16px}
.packs article{background:var(--surface);border-radius:12px;padding:20px;display:flex;flex-direction:column;gap:8px}
.packs article .btn,.packs article .btn-line{margin-top:auto;align-self:stretch;justify-content:center}
.btn-line{background:transparent;border:2px solid var(--secondary);color:var(--text);border-radius:8px;min-height:44px;padding:0 20px;display:inline-flex;align-items:center;justify-content:center;text-decoration:none;cursor:pointer;font:600 16px/1 var(--font)}
.btn-line:hover{border-color:var(--text);background:#5C1830}
/* footer columns */
.foot-title{font-family:var(--heading-font);font-size:18px;font-weight:600;margin:0 0 8px;color:var(--text)}
.foot-col ul{list-style:none;margin:0;padding:0}
.foot-col li{margin:0}
.foot-col a{display:inline-flex;align-items:center;min-height:32px;margin:0 0 8px;color:var(--secondary);text-decoration:none}
.foot-col a:hover{color:var(--text)}
/* footer frame: same content width as the header, columns laid out */
.site-footer{margin-top:var(--space-section);padding:40px 0 48px;border-top:2px solid #5C1830}
.site-footer .inner{width:min(var(--content),100%);margin:0 auto;padding:0 24px;box-sizing:border-box;display:flex;flex-wrap:wrap;gap:24px 64px}
.site-footer .inner+.inner{margin-top:12px}
.foot-note{font-size:14px;color:var(--secondary);margin:0}
/* skip link off-screen until focused */
.skip{position:absolute;left:-9999px}
.skip:focus{left:16px;top:16px;z-index:20;background:var(--accent);color:var(--on-accent);padding:10px 16px;border-radius:8px;text-decoration:none}
/* header account: right end on desktop, folded into the phone menu on mobile */
/* the closed drawer never renders its links; at narrow widths the header row compresses instead of overflowing */
.ss-header-menu:not([open]) .ss-header-drawer,.ss-header-menu:not([open]) .ss-header-drop{display:none}
@container ss-header (max-width:26rem){.ss-header-row{gap:6px}.ss-header-actions{gap:6px}.ss-header-actions [data-shipsite-google-login]{padding-inline:8px;white-space:nowrap}}
/* prose rhythm */
.lede{margin:24px 0 0;color:var(--secondary);font-size:19px}
.below-tool{margin:16px 0 0;color:var(--secondary);font-size:15px}
.item{margin:16px 0 0}
.item h3{margin:0 0 4px;font-family:var(--heading-font);font-size:21px}
.steps{margin:16px 0 0;padding:0;list-style:none;display:grid;gap:12px}
.steps li{background:var(--surface);border-radius:10px;padding:14px 18px}
.steps li p{margin:4px 0 0}
.plain-list{margin:16px 0 0;padding:0;list-style:none;display:grid;gap:10px}
.plain-list li{background:var(--surface);border-radius:10px;padding:12px 18px}
.plain-list li p{margin:4px 0 0}
/* a short list of titled cards scans side by side instead of reading as one stack */
.plain-list.scan-3 li p{margin:4px 0 0}
.split{display:grid;gap:16px;align-items:start;margin:16px 0 0}
.split .plain-list{margin:0}
@media(min-width:900px){.split{grid-template-columns:1.1fr 0.9fr;column-gap:48px}.split>p{max-width:100%;margin:0}.split-list{grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}}
@media(min-width:900px){
  .plain-list.scan-3{grid-template-columns:repeat(3,1fr);gap:16px}
  /* a lone card at the end of a 3-column list spans the row instead of dropping alone */
  .plain-list.scan-3 li:last-child:nth-child(4){grid-column:1/-1}
  .plain-list.scan-3 li:last-child:nth-child(5){grid-column:1/-1}
  .plain-list.scan-3 li:last-child:nth-child(2):not(:only-child){grid-column:span 2}
}
/* each card opens with its key fact so a row of cards scans */
.plain-list .fact-lead{margin:4px 0 0;font-weight:600}
.steps.scan{counter-reset:step}
@media(min-width:900px){.steps.scan{grid-template-columns:repeat(3,1fr);gap:16px}}
.steps.scan li{counter-increment:step;position:relative;padding-top:38px}
.steps.scan li::before{content:counter(step);position:absolute;top:14px;left:18px;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:var(--accent);color:var(--on-accent);font:700 13px/1 var(--font)}
.steps.scan li strong{display:block;margin-top:2px}
.listen-compare{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:16px 0;max-width:60ch}
.listen-compare>div{background:var(--surface);border-radius:10px;padding:14px 18px}
.listen-compare h3{margin:0;font-family:var(--heading-font);font-size:21px}
.listen-compare p{margin:4px 0 0}
/* plan grid: three cards on the shared left edge, rows aligned */
.plans.band-edge{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:var(--space-section);padding-left:4px;padding-right:4px}
.tier{position:relative}
.tier .badge{position:absolute;top:20px;right:20px}
.tier .price{margin:0}
/* breathing room around the page top */
main.page{padding-top:32px;padding-bottom:24px}
.stage{padding-top:16px;padding-bottom:32px}
@media(max-width:900px){.plans.band-edge{grid-template-columns:1fr}.listen-compare{grid-template-columns:1fr}.site-footer .inner{gap:16px 40px}}
/* key-entry selectors on the pitch tool */
.key-entry{display:grid;gap:8px;margin:16px 0 4px;padding:14px 16px;background:#3A0E20;border-radius:10px}
.key-entry-row{display:grid;grid-template-columns:minmax(110px,170px) minmax(0,1fr);gap:8px 12px;align-items:center}
.key-entry-row .semitone-label{font-weight:600}
.key-entry-row select{min-height:44px;min-width:0;max-width:100%}
.key-entry-hint{margin:0;color:var(--secondary);font-size:15px;max-width:60ch}
@media(max-width:640px){.key-entry-row{grid-template-columns:1fr}}
/* editable worked key-shift example */
.key-example{display:grid;gap:8px;margin:16px 0;padding:14px 16px;background:var(--surface);border-radius:10px}
.key-example-row{display:grid;grid-template-columns:minmax(110px,170px) minmax(0,1fr);gap:8px 12px;align-items:center}
.key-example-row label{font-weight:600}
.key-example-row select{min-height:44px;min-width:0;max-width:100%}
.key-example-result{margin:8px 0 0;font-family:var(--heading-font);font-size:24px;color:var(--accent)}
@media(max-width:640px){.key-example-row{grid-template-columns:1fr}}`;
