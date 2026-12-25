#!/usr/bin/env bash
# Smoke test on an emulator: tonight's map, a planned route, three nights driven with the
# autopilot, the garage, back to the title.
PKG=com.anuragstpl.snowplow
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
shot 01-title
connect
js "JSON.stringify({banner: getComputedStyle(document.documentElement).getPropertyValue('--banner'), top: getComputedStyle(document.documentElement).getPropertyValue('--top'), text: __g.text().slice(0,60)})"
js "__g.autoNight('map')"
shot 02-map
js "__g.autoNight('plan')"
shot 03-plan
js "__g.autoNight('')"
shot 04-results
js "__g.autoNight('')"
shot 05-results-2
js "__g.autoNight('', true, 2500)"
shot 06-driving
js "(async()=>{await new Promise(r=>setTimeout(r,9000)); __g.go.title(); await new Promise(r=>setTimeout(r,800)); [...document.querySelectorAll('button')].find(b=>b.textContent.includes('Garage')).click(); await new Promise(r=>setTimeout(r,1200)); return __g.text().slice(0,120)})()"
shot 07-garage
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,1500)); return __g.core('state',{})})()"
shot 08-title
finish
