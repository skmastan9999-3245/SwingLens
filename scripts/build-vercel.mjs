import {createHash} from 'node:crypto'
import {appendFile,mkdir,copyFile,writeFile,readFile,rm} from 'node:fs/promises'
await rm('dist-vercel',{recursive:true,force:true})
await mkdir('dist-vercel/ui',{recursive:true})
// Only the hosted dashboard shows the Runner menu. Pin a published installer
// so a pending Windows build never leaves the download pointing to a missing file.
const published='3.0.23'
const installer=`https://github.com/skmastan9999-3245/SwingLens/releases/download/hybrid-v${published}/SwingLensHybridSetup.exe`
const page=await readFile('runner/web/index.html','utf8')
const firstItem='<button id="review"'
const download=`<a id="downloadRunner" href="${installer}" download="SwingLensHybridSetup.exe" rel="noreferrer" title="Windows x64 · v${published}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>Download Windows runner</a>`
if(page.split(firstItem).length!==2)throw Error('Expected one Runner menu insertion point')
const localLink='<a id="openLocal" href="http://127.0.0.1:8765/" rel="noreferrer">Open local dashboard</a>'
const hosted=page.replace(firstItem,download+firstItem)
 .replace('<div id="repair" hidden>', '<div id="repair" hidden>'+localLink)
 .replace('href="https://github.com/skmastan9999-3245/SwingLens/releases"', 'href="'+installer+'"')
 .replace('Windows installer ↗',`Windows installer · ${published} ↓`)
 .replace('If the runner is installed, open SwingLens Hybrid from Start.', 'If Windows opens a different browser, use Open local dashboard on the PC running SwingLens.')
if(hosted.split(installer).length!==3 || !hosted.includes('id="openLocal"'))throw Error('Missing runner recovery controls')

for(const name of ['runner.js','style.css','pairing.js'])await copyFile('runner/web/'+name,'dist-vercel/ui/'+name)
await appendFile('dist-vercel/ui/style.css',`
#repair{display:grid;gap:10px;justify-items:start}
#openLocal{font-weight:600;color:#145c9e}
#repair #getInstaller{color:#50657d}
#menu div{width:min(245px,90vw)}
#downloadRunner{display:flex;align-items:center;justify-content:center;gap:7px;padding:9px 4px;background:#eef5ff;color:#1855ad;border-radius:5px;font-weight:600}
#downloadRunner:hover,#downloadRunner:focus-visible{background:#dceaff}
`)
await copyFile('public/favicon.svg','dist-vercel/favicon.svg')
console.log('SwingLens hosted runner UI built; live data is local-only.')

await appendFile('dist-vercel/ui/runner.js','\n'+await readFile('scripts/dashboard-refresh.js','utf8'))
const hash=createHash('sha256').update(hosted)
for(const name of ['runner.js','style.css','pairing.js'])hash.update(await readFile('dist-vercel/ui/'+name))
const build=hash.digest('hex').slice(0,24)
await writeFile('dist-vercel/runner-version.json',JSON.stringify({version:published,build}))
const finalPage=hosted.replace('id="menu"','id="menu" data-published="'+published+'"')
 .replace('</head>', '<meta name="swinglens-build" content="'+build+'"></head>')
 .replace(/\?v=desk[0-9]+/g,'?v='+build)
await writeFile('dist-vercel/index.html',finalPage)
