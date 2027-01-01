// The look of the graph card. Colors come from the Home Assistant theme.
export const STYLE = `
:host{display:block;--page:var(--primary-background-color,#F6F5F1);--card:var(--card-background-color,#fff);--line:var(--divider-color,#E3E0D8);--ink:var(--primary-text-color,#1E2227);--soft:var(--secondary-text-color,#5A6270);--accent:var(--primary-color,#0F766E);--on:var(--text-primary-color,#fff);--hover:color-mix(in srgb,var(--ink) 7%,var(--card));--tint:color-mix(in srgb,var(--accent) 17%,var(--card));--edge:var(--secondary-text-color,#8E9399)}
*{box-sizing:border-box;min-width:0}
[hidden]{display:none!important}
.all{display:flex;flex-direction:column;height:calc(100vh - var(--header-height,56px) - var(--safe-area-inset-top,env(safe-area-inset-top,0px)) - var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)));height:calc(100dvh - var(--header-height,56px) - var(--safe-area-inset-top,env(safe-area-inset-top,0px)) - var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)));min-height:320px;overflow:hidden;background:var(--page);color:var(--ink);font:500 14px/1.4 "Plus Jakarta Sans",var(--ha-font-family-body,Inter),system-ui,sans-serif}
button,a.main,input{font:inherit;color:inherit}
button{cursor:pointer;border:0;background:none;padding:0;text-align:start}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
svg{width:20px;height:20px;fill:currentColor;flex:none;display:block}
header{display:flex;align-items:center;gap:12px;padding:8px 16px;background:var(--card);border-bottom:1px solid var(--line);z-index:5}
.seg{display:flex;flex:none;background:var(--hover);border-radius:12px;padding:3px}
.seg button{padding:7px 13px;border-radius:9px;font-weight:600;color:var(--soft);white-space:nowrap}
.seg button[aria-pressed=true]{background:var(--accent);color:var(--on)}
.seg.soft button[aria-pressed=true]{background:var(--card);color:var(--ink);box-shadow:0 1px 3px #0003}
main{position:relative;flex:1;min-height:0;overflow:hidden}
#space,#cards,#labels{position:absolute;inset:0}
#space{touch-action:none;outline-offset:-3px}
#labels{pointer-events:none;overflow:hidden}
#labels span{position:absolute;left:0;top:0;white-space:nowrap;font-size:12.5px;font-weight:600;line-height:17px;color:var(--ink);text-shadow:0 0 3px var(--page),0 0 3px var(--page),0 0 5px var(--page);will-change:transform}
#labels .place{font-weight:700}
#labels .on{font-weight:700;color:var(--accent)}
#labels .group{font-size:14px;font-weight:700}
#wait,#empty{position:absolute;inset:45% 0 auto;text-align:center;margin:0;color:var(--soft)}
#empty p{margin:0 0 12px;font-size:16px;color:var(--ink)}
.main{background:var(--accent);color:var(--on);font-weight:600;border-radius:11px;padding:10px 16px;display:inline-flex;align-items:center;gap:8px;justify-content:center}
.plain{border:1px solid var(--line);font-weight:600;border-radius:11px;padding:10px 14px;display:inline-flex;align-items:center;gap:8px;justify-content:center}
.plain:hover{background:var(--hover)}

#quick{position:absolute;left:304px;right:16px;top:14px;display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:2px}
#quick button{flex:none;background:var(--card);border:1px solid var(--line);border-radius:99px;padding:8px 14px;font-weight:600;font-size:13px}
#quick button:hover{border-color:var(--accent)}
#quick button[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:var(--on)}
main.panel #quick{right:372px}
main.closed #quick{left:16px}

aside{position:absolute;background:var(--card);border:1px solid var(--line);border-radius:16px;box-shadow:0 6px 24px #00000014;overflow-y:auto;overscroll-behavior:contain}
#filters{left:16px;top:16px;width:272px;max-height:calc(100% - 118px);padding:14px 16px 16px}
main.closed #filters{display:none}
.top{display:flex;justify-content:space-between;align-items:center;font-size:15px}
.icon{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;color:var(--soft)}
.icon:hover{background:var(--hover);color:var(--ink)}
.find{position:relative;margin:6px 0 4px}
input[type=search]{width:100%;padding:10px 12px;font-size:14px;border:1px solid var(--line);border-radius:11px;background:var(--page)}
#hits{list-style:none;margin:6px 0 0;padding:4px;border:1px solid var(--line);border-radius:11px}
#hits button{display:block;width:100%;padding:7px 9px;border-radius:8px}
#hits button:hover,#hits [aria-selected=true] button{background:var(--hover)}
#hits small{display:block;color:var(--soft);font-size:12px}
h2{font-size:13px;font-weight:600;color:var(--soft);margin:16px 0 5px;display:flex;justify-content:space-between}
h2 button{color:var(--accent);font-weight:600}
.row{display:flex;align-items:center;gap:10px;width:calc(100% + 16px);margin-inline:-8px;padding:6px 8px;border-radius:9px;font-weight:600}
.row:hover{background:var(--hover)}
.row[aria-pressed=true],.row[aria-checked=true].pick{background:var(--tint)}
.row .dot{width:12px;height:12px;border-radius:50%;background:var(--c);flex:none}
.row.off{color:var(--soft)}.row.off .dot{background:none;box-shadow:inset 0 0 0 2px var(--c)}
.row span{flex:1}.row small{color:var(--soft);font-size:12.5px;font-variant-numeric:tabular-nums}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chips button{border:1px solid var(--line);border-radius:99px;padding:5px 11px;font-size:13px;font-weight:600}
.chips button:hover{border-color:var(--accent)}
.chips button[aria-pressed=true]{background:var(--tint);border-color:var(--accent)}
.switch i{width:34px;height:20px;border-radius:99px;background:var(--line);position:relative;flex:none}
.switch i::after{content:"";position:absolute;width:14px;height:14px;border-radius:50%;background:#fff;left:3px;top:3px;transition:left .15s}
.switch[aria-checked=true] i{background:var(--accent)}.switch[aria-checked=true] i::after{left:17px}
.reset{width:100%;margin-top:14px}
.reset:disabled{opacity:.45;cursor:default}

#panel{right:16px;top:16px;width:340px;max-height:calc(100% - 90px);padding:14px 18px 18px}
#panel .top{margin:-2px -6px 4px}
.who{display:flex;gap:12px;align-items:center}
.who>i,.card>i{display:grid;place-items:center;flex:none;color:#fff;background:var(--c);width:44px;height:44px;border-radius:50%}
i.room{border-radius:12px!important}i.file{border-radius:7px!important}
h3{margin:0;font-size:19px;line-height:1.2;letter-spacing:-.01em}
.who p{margin:2px 0 0;color:var(--soft);font-size:13px}
.about{margin:12px 0 0}
.note{margin:12px 0 0;padding:9px 12px;border:1.5px dashed var(--accent);border-radius:11px;font-size:13px}
.acts{display:flex;gap:8px;margin-top:14px}.acts>*{flex:1;font-size:13.5px;padding-inline:8px}
.link{display:flex;gap:10px;align-items:center;width:calc(100% + 16px);margin-inline:-8px;padding:6px 8px;border-radius:10px}
.link:hover{background:var(--hover)}
.link i{width:28px;height:28px;border-radius:50%;background:var(--c);color:#fff;display:grid;place-items:center;flex:none}
.link i svg{width:16px;height:16px}
.link b{font-weight:600;display:block}.link small{color:var(--soft);font-size:12.5px}

#banner{position:absolute;left:50%;top:64px;transform:translateX(-50%);display:flex;align-items:center;gap:12px;background:var(--ink);color:var(--page);padding:8px 8px 8px 16px;border-radius:13px;font-weight:600;max-width:calc(100% - 32px);z-index:3}
#banner button{background:#8883;border-radius:8px;padding:6px 11px;white-space:nowrap}
footer{position:absolute;left:20px;bottom:14px;right:240px;pointer-events:none}
footer p{margin:0 0 4px;font-size:13px;color:var(--soft)}
footer button{pointer-events:auto}
#legend{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:3px 14px;font-size:13px;font-weight:600}
#legend li{display:flex;align-items:center;gap:6px}
#legend i{width:11px;height:11px;border-radius:50%;background:var(--c)}
#legend i.dash{background:none;border:2px dashed var(--soft);width:13px;height:13px}
#open{display:none;background:var(--card);border:1px solid var(--line);border-radius:11px;padding:9px 13px;font-weight:600;align-items:center;gap:8px}
main.closed #open{display:inline-flex;margin-bottom:8px}
#tools{position:absolute;right:16px;bottom:16px;display:flex;background:var(--card);border:1px solid var(--line);border-radius:13px;padding:3px}
#tools button{width:42px;height:40px;border-radius:10px;display:grid;place-items:center}
#tools button:hover{background:var(--hover)}#tools [aria-pressed=true]{color:var(--accent);background:var(--tint)}
#tip{position:absolute;z-index:9;pointer-events:none;background:var(--ink);color:var(--page);padding:6px 11px;border-radius:9px;font-weight:600;font-size:13px}
#tip small{display:block;font-weight:500;opacity:.75}

.card{display:flex;align-items:center;gap:10px;height:100%;width:100%;padding:8px 12px 8px 9px;background:var(--card);border:1px solid var(--line);border-radius:14px;box-shadow:0 2px 8px #0000000f;text-align:start;transition:opacity .15s}
.card>i{width:36px;height:36px}
.card span{overflow:hidden;flex:1}.card b,.card em,.card small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.card b{font-size:14px;font-weight:700;line-height:1.3}.card em,.card small{font-style:normal;font-size:12px;color:var(--soft);line-height:1.3}
.card small{color:var(--accent);font-weight:600}
.card:hover{border-color:var(--accent)}
.card.focus{border:2px solid var(--c);background:color-mix(in srgb,var(--c) 11%,var(--card))}
.card.lit{outline:2px solid var(--accent);outline-offset:2px}
.card.proposed{border-style:dashed;border-width:2px}
.card.dim{opacity:.3}
.react-flow__node{cursor:pointer}
.react-flow__handle{opacity:0;pointer-events:none}
.react-flow__edge-path{stroke:var(--edge);stroke-width:1.6;fill:none}
.react-flow__edge-path.dashed{stroke-dasharray:6 5}
.react-flow__edge-path.lit{stroke:var(--accent);stroke-width:2.4}.react-flow__edge-path.dim{opacity:.18}
.react-flow__attribution{display:none}
.word{position:absolute;font-size:12px;font-weight:600;color:var(--soft);background:var(--page);padding:1px 7px;border-radius:8px;white-space:nowrap;pointer-events:none}
.word.lit{color:var(--accent)}.word.dim{opacity:.15}

#add{margin-inline-start:auto;padding:8px 14px 8px 10px}
.badge{display:inline-block;min-width:20px;padding:0 6px;border-radius:99px;background:var(--accent);color:var(--on);font-size:12px;line-height:20px;text-align:center}
[aria-pressed=true]>.badge{background:var(--on);color:var(--accent)}
.busy{cursor:progress}.busy #panel,.busy #review{opacity:.6;pointer-events:none}
.line{display:flex;align-items:center;gap:4px}.line .icon{flex:none;margin-inline-end:-8px}.icon.yes{color:var(--accent);margin-inline-end:0!important}
.change{flex-wrap:wrap;border-top:1px solid var(--line);padding-top:14px}.change>*{flex:1 1 90px}
.note{display:flex;align-items:center;gap:8px}.note span{flex:1}.note .plain{padding:6px 10px}
.note.bad{border-color:var(--error-color,#B3261E);color:var(--error-color,#B3261E)}
form label{display:block;margin-top:14px;font-size:13px;font-weight:600;color:var(--soft)}
form input,form select{display:block;width:100%;margin-top:5px;padding:10px 12px;font:inherit;font-size:14px;color:var(--ink);border:1px solid var(--line);border-radius:11px;background:var(--page)}
form input[type=search]{margin:10px 0 6px}
#toast{position:absolute;left:50%;bottom:76px;transform:translateX(-50%);max-width:calc(100% - 32px);background:var(--ink);color:var(--page);padding:10px 16px;border-radius:12px;font-weight:600;z-index:9}
#review{position:absolute;inset:16px;overflow-y:auto;overscroll-behavior:contain}
#review>*{max-width:860px;margin-inline:auto}
main.panel #review{right:372px}
#review section{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px 18px;margin-top:14px}
#review .group,.wait{display:flex;align-items:center;gap:14px}
#review .group>:first-child,.wait>:first-child{flex:1}
#review .group p,.wait small{margin:2px 0 0;color:var(--soft);font-size:13px}
#review .acts{margin:0;flex:none;align-items:center}#review .acts>*{flex:none;padding:8px 12px}
.ask{font-weight:600;padding:0!important}
.wait{border-top:1px solid var(--line);margin-top:12px;padding-top:12px}
.wait p{margin:0;line-height:1.5}
.text{border-top:1px solid var(--line);margin-top:12px;padding-top:12px}
.text p{margin:0;line-height:1.5}.text a{color:inherit;text-underline-offset:3px}.text small{color:var(--soft);font-size:13px}.text h4{margin:12px 0 4px;font-size:13px}.text ul{margin:0;padding-left:18px}
.passages{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:0 14px}
.text .passage{white-space:pre-wrap;overflow-wrap:anywhere;max-height:50vh;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:10px 12px;font-weight:400}
.passage del{background:color-mix(in srgb,var(--error-color,#B3261E) 16%,transparent)}.passage ins{background:color-mix(in srgb,var(--success-color,#2E7D32) 20%,transparent);text-underline-offset:3px}
.end{display:flex;align-items:center;gap:14px;margin-top:12px}.end>small{flex:1}
.name{font-weight:700;text-decoration:underline;text-decoration-color:var(--line);text-underline-offset:3px}.name:hover{color:var(--accent)}
.plain.yes{color:var(--accent);border-color:var(--accent)}
.none{text-align:center;padding-top:18vh;color:var(--soft)}.none h3{color:var(--ink)}

@media(prefers-reduced-motion:reduce){*{transition:none!important}}
#list{position:absolute;inset:16px 16px 16px 304px;overflow-y:auto;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:6px 18px}
main.panel #list{right:372px}main.closed #list{left:16px;bottom:78px}
#list .link{min-height:48px}
#list p{color:var(--soft)}
main.review footer{display:none}
main.list footer p,main.list #legend{display:none}
#wait{padding:0 24px}#wait h3{color:var(--ink);margin-bottom:6px}#wait button{margin-top:12px}
a.main{text-decoration:none;color:var(--on)}
#note{position:absolute;left:304px;right:16px;top:60px;margin:0;color:var(--soft);font-size:13px;pointer-events:none}
main.closed #note{left:20px}
.small header{flex-wrap:wrap;gap:8px;padding:8px 12px}
.small .seg button{padding:0 11px;min-height:44px}
.small #view{flex:1 1 100%}
.small #view button{flex:1;text-align:center}
.small #view button{padding-inline:4px;font-size:13px}
.small #mode,.small #depth,.small #by{flex:1 1 130px}
.small #add{width:44px;height:44px;padding:0;flex:none}.small #add span{display:none}
.small header:has(#by[hidden]) #add{position:absolute;right:12px;bottom:12px;z-index:5;border-radius:14px;box-shadow:0 2px 10px #0004}
.small #mode button,.small #depth button,.small #by button{flex:1;text-align:center;font-size:13px;padding-inline:6px}
.small #quick,.small main.panel #quick,.small main.closed #quick{left:0;right:0;top:8px;padding-inline:12px}
.small #quick button{padding-block:10px}
.small #filters,.small #panel{left:0;right:0;top:auto;bottom:0;width:auto;border-radius:20px 20px 0 0;border-width:1px 0 0;padding-bottom:max(20px,env(safe-area-inset-bottom));z-index:6;box-shadow:0 -8px 30px #0003}
.small #filters{max-height:82%}
.small #panel{max-height:56%}
.small input[type=search]{font-size:16px}
.small form input,.small form select{font-size:16px;min-height:44px}
.small #review,.small main.panel #review{inset:0;padding:4px 12px 24px}
.small #review .group,.small .wait,.small .end{flex-direction:column;align-items:stretch;gap:10px}
.small #review .acts>*{flex:1}.small #review .ask{flex:none}
.small #toast{bottom:auto;top:12px;width:max-content}
.small .row{padding-block:10px}
.small .chips button{padding:9px 14px}
.small .link{padding-block:8px}
.small .icon{width:44px;height:44px}
.small footer{left:12px;right:150px;bottom:12px}
.small #legend{display:none}
.small main.one #count{display:none}
.small footer p{margin:0}
.small #open,.small main.closed #open{display:inline-flex;margin-bottom:6px;min-height:44px}
.small #tools{right:12px;bottom:12px}
.small #tools button{width:44px;height:44px}
.small #tools [data-do=in],.small #tools [data-do=out]{display:none}
.small #banner{top:62px;width:calc(100% - 24px);justify-content:space-between}
.small #list,.small main.panel #list,.small main.closed #list{inset:0;border:0;border-radius:0;padding:4px 14px 76px}
.small main.list #tools{display:none}
.small #note,.small main.closed #note{left:14px;top:62px}
.small .plain,.small .main{min-height:44px}
.quiet header,.quiet main>:not(#wait){display:none!important}
`;
