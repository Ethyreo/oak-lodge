// Guard the private application. Future public guides must use a separate origin.
import {readFileSync, readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'

const root = process.argv[2] || 'dist'
const config = JSON.parse(readFileSync(process.argv[3] || 'firebase.json', 'utf8'))
const policy = config.hosting.headers.find(row=>row.source==='**')?.headers.find(h=>h.key==='Content-Security-Policy')?.value
assert.ok(policy,'Missing app security policy')
const directives = new Map(policy.split(';').filter(d=>d.trim()).map(d=>{
    const [name,...values]=d.trim().split(/\s+/)
    return [name,values]
}))
assert.deepEqual(directives.get('default-src'),["'self'"])
assert.deepEqual(directives.get('frame-ancestors'),["'none'"])
const scripts=new Set(["'self'",'https://www.google.com/recaptcha/','https://www.gstatic.com/recaptcha/','https://www.recaptcha.net/recaptcha/'])
for(const name of ['script-src','script-src-elem']){
    if(name==='script-src-elem'&&!directives.has(name)) continue
    assert.ok(directives.get(name)?.length)
    for(const value of directives.get(name)) assert.ok(scripts.has(value),'Review new executable origin in '+name)
}
const tags=/adsbygoogle|googletagservices|googlesyndication|doubleclick\.net|securepubads|prebid\.js|pbjs\.|googletag\.cmd|amazon-adsystem|ca-pub-\d+/i
assert.ok(!tags.test(policy),'Advertising origin in private CSP')
const files=readdirSync(root,{recursive:true})
assert.ok(files.includes('index.html'))
assert.ok(files.some(f=>f.endsWith('.js')))
for(const file of files.filter(f=>/\.(?:js|html|css|webmanifest)$/.test(f))){
    assert.ok(!tags.test(readFileSync(join(root,file),'utf8')),'Review advertising tag in '+file)
}
console.log('PASS private application policy and ad-tag regression checks')
