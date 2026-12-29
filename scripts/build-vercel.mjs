import {mkdir,copyFile,writeFile,readFile,rm} from 'node:fs/promises'
await rm('dist-vercel',{recursive:true,force:true})
await mkdir('dist-vercel/ui',{recursive:true})
await copyFile('runner/web/index.html','dist-vercel/index.html')
for(const name of ['runner.js','style.css','pairing.js'])await copyFile('runner/web/'+name,'dist-vercel/ui/'+name)
await copyFile('public/favicon.svg','dist-vercel/favicon.svg')
console.log('SwingLens hosted runner UI built; live data is local-only.')
