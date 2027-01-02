import {createHash} from 'node:crypto'
import {appendFile,mkdir,copyFile,writeFile,readFile,rm} from 'node:fs/promises'
await rm('dist-vercel',{recursive:true,force:true})
await mkdir('dist-vercel/ui',{recursive:true})
// Only the hosted dashboard shows the Runner menu. Pin a published installer
// so a pending Windows build never leaves the download pointing to a missing file.
const published='3.0.100'
const installer=`https://github.com/skmastan9999-3245/SwingLens/releases/download/hybrid-v${published}/SwingLensHybridSetup.exe`
const page=await readFile('runner/web/index.html','utf8')
const localLink='<a id="openLocal" href="http://127.0.0.1:8765/" rel="noreferrer">Open local dashboard</a>'
const hosted=page
 .replace('<div id="repair" hidden>', '<div id="repair" hidden>'+localLink)
 .replace('href="https://github.com/skmastan9999-3245/SwingLens/releases"', 'href="'+installer+'"')
 .replace('Windows installer</a>',`Windows installer · ${published}</a>`)
 .replace('If the runner is installed, open SwingLens Hybrid from Start.', 'If Windows opens a different browser, use Open local dashboard on the PC running SwingLens.')
if(hosted.split(installer).length!==2 || /<details id="menu"[^]*?href=[^]*?<\/details>/.test(hosted.split('</header>')[0]) || !hosted.includes('id="openLocal"'))throw Error('Missing runner recovery controls')

for(const name of ['runner.js','style.css','pairing.js','option-model.js','options.js'])await copyFile('runner/web/'+name,'dist-vercel/ui/'+name)
await appendFile('dist-vercel/ui/style.css',`
#repair{display:grid;gap:10px;justify-items:start}
#openLocal{font-weight:600;color:#145c9e}
#repair #getInstaller{color:#50657d}
#menu div{width:min(245px,90vw)}
`)
await copyFile('public/favicon.svg','dist-vercel/favicon.svg')
console.log('SwingLens hosted runner UI built; live data is local-only.')

await appendFile('dist-vercel/ui/runner.js','\n'+await readFile('scripts/dashboard-refresh.js','utf8'))
const hash=createHash('sha256').update(hosted)
for(const name of ['runner.js','style.css','pairing.js','option-model.js','options.js'])hash.update(await readFile('dist-vercel/ui/'+name))
const build=hash.digest('hex').slice(0,24)
await writeFile('dist-vercel/runner-version.json',JSON.stringify({version:published,build}))
const finalPage=hosted.replace('id="menu"','id="menu" data-published="'+published+'"')
 .replace('</head>', '<meta name="swinglens-build" content="'+build+'"></head>')
 .replace(/\?v=desk[0-9]+/g,'?v='+build)
await writeFile('dist-vercel/index.html',finalPage)
