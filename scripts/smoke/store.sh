#!/usr/bin/env bash
# Store screenshots (1080x1920, no banner).
PKG=com.anuragstpl.snowplow
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
source "$(dirname "$0")/${STORE_HEAD:-store-head.sh}"
store_setup
for i in 1 2 3 4 5 6; do js "__g.autoNight('')"; done
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,1500)); return 'ok'})()"
sshot 1-title 1
js "(async()=>{const r=await __g.autoNight('plan'); await new Promise(r=>setTimeout(r,7500)); return r})()"
sshot 2-plan 0
js "__g.autoNight('', true, 2300)"
sshot 3-plowing 0
js "(async()=>{await new Promise(r=>setTimeout(r,9000)); return __g.text().slice(0,60)})()"
sshot 4-morning 1
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,800)); [...document.querySelectorAll('button')].find(b=>b.textContent.includes('Garage')).click(); await new Promise(r=>setTimeout(r,1200)); return 'ok'})()"
sshot 5-garage 1
finish
