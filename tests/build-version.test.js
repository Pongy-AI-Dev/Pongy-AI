import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync('public/app.js','utf8'),version=JSON.parse(fs.readFileSync('package.json','utf8')).version,start=source.indexOf('function checkInterfaceBuild(config){'),part=source.slice(start,source.indexOf('\n}',start)+2);
function check(css,server=version){const span={},reload={},notice={dataset:{},hidden:true,querySelector:()=>span};const ctx={UI_VERSION:version,document:{documentElement:{}},getComputedStyle:()=>({getPropertyValue:()=>css}),$:id=>id==='buildNotice'?notice:reload,authText:(_ru,en)=>en};vm.runInNewContext(part,ctx);return {result:ctx.checkInterfaceBuild({appVersion:server}),notice,span,reload};}
test('stylesheet build marker is a quoted string matching the application version',()=>{const css=fs.readFileSync('public/app.css','utf8'),match=css.match(/--pongy-build:\s*(["'])([^"']+)\1/);assert(match,'Dotted versions must not be unquoted numeric CSS tokens');assert.equal(match[2],version)});
test('both CSS string quote styles produce the same completed matching-build state',()=>{for(const css of ['"'+version+'"',"'"+version+"'",'  "'+version+'"  ',version]){const {result,notice}=check(css);assert.equal(result.mismatch,false);assert.equal(notice.hidden,true);assert.equal(notice.dataset.buildState,'matched');assert.equal(notice.dataset.cssBuild,version);assert.equal(notice.dataset.uiBuild,version);assert.equal(notice.dataset.serverBuild,version)}});
test('different or missing CSS and different server versions keep the warning active',()=>{for(const [css,server] of [['"stale-css"',version],['',version],['""',version],['"'+version+'"','mixed-server']]){const {result,notice,span}=check(css,server);assert.equal(result.mismatch,true);assert.equal(notice.hidden,false);assert.equal(notice.dataset.buildState,'mismatch');assert.match(span.textContent,/update is not complete/)}});
const windowsBuild=fs.readFileSync('native/windows/build.ps1','utf8');
test('Windows native resources and embedded launcher versions are generated from package.json before MSI packaging',()=>{
 assert.match(windowsBuild,/launcher\.generated\.rc/);
 assert.match(windowsBuild,/launcher\.generated\.cpp/);
 assert.match(windowsBuild,/client_version=\\d\+\\\.\\d\+\\\.\\d\+/);
 assert.match(windowsBuild,/launcherSource/);
 assert.match(windowsBuild,/launcher\.generated\.cpp && link/);
 assert.match(windowsBuild,/FILEVERSION/);
 assert.match(windowsBuild,/PRODUCTVERSION/);
 assert.match(windowsBuild,/\$appVersion\.Split\('\.'\)/);
 assert.match(windowsBuild,/FileVersion -ne \$appVersion/);
 assert.match(windowsBuild,/ProductVersion -ne \$appVersion/);
});
test('version comparison does not merge CSS number tokens or remove embedded quotes',()=>{for(const css of [version.replace(/\.(\d+)$/, ' .$1'),version.replace('.',".'")+"'"]){const {result}=check(css);assert.equal(result.mismatch,true)}});
