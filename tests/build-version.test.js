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

test('web, installers, release notes and download labels share authoritative release versions',()=>{
 const lock=JSON.parse(fs.readFileSync('package-lock.json','utf8'));
 const html=fs.readFileSync('public/index.html','utf8');
 const manifest=JSON.parse(fs.readFileSync('public/downloads/releases.json','utf8'));
 const notes=JSON.parse(fs.readFileSync('public/release-notes.json','utf8'));
 const downloads=fs.readFileSync('public/downloads.js','utf8');
 const pongx=JSON.parse(fs.readFileSync('pongx/package.json','utf8'));
 const ui=source.match(/var UI_VERSION='([^']+)'/);
 const meta=html.match(/<meta name="pongy-version" content="([^"]+)"/);
 assert.equal(lock.version,version);
 assert(ui,'UI_VERSION marker is missing');
 assert.equal(ui[1],version);
 assert(meta,'HTML version marker is missing');
 assert.equal(meta[1],version);
 assert.equal(manifest.version,version);
 assert.equal(notes.version,version);
 const staticDescription=html.match(/<meta name="description" content="([^"]+)"/);
 const appDescription=source.match(/T\.ru\.siteDescription="([^"]+)"/);
 assert(staticDescription,'static site description is missing');
 assert(appDescription,'localized app description is missing');
 assert.equal(staticDescription[1],appDescription[1]);
 assert(staticDescription[1].includes('напоминания'),'site description is incomplete');
 assert(!notes.ru.join(' ').includes('образцы разными шрифтами'),'release notes contain the duplicated font wording');
 for(const platform of ['windows','android']){
  assert.equal(manifest.files[platform].version,version);
  assert.ok(manifest.files[platform].name.includes(version),platform+' artifact filename is out of sync');
 }
 assert.equal(manifest.files.pongx.version,pongx.version);
 assert.ok(manifest.files.pongx.name.includes(pongx.version),'PongX artifact filename is out of sync');
 assert.doesNotMatch(downloads,/Pongy Desktop 0\.29\.4/);
 assert.match(downloads,/release\?\.files\?\.windows\?\.version/);
});

const androidManifestSource=fs.readFileSync('native/android/AndroidManifest.xml','utf8');
const androidActivitySource=fs.readFileSync('native/android/dev/pongy/app/MainActivity.java','utf8');
const windowsResourceSource=fs.readFileSync('native/windows/launcher.rc','utf8');
const windowsLauncherSource=fs.readFileSync('native/windows/launcher.cpp','utf8');
test('native Android and Windows source templates are aligned to the current release',()=>{
 const version=JSON.parse(fs.readFileSync('package.json','utf8')).version;
 const [major,minor,patch]=version.split('.').map(Number);
 const versionCode=major*1000000+minor*100+patch;
 assert.ok(androidManifestSource.includes('android:versionCode="'+versionCode+'" android:versionName="'+version+'"'));
 assert.ok(androidActivitySource.includes("PongyNative=Object.freeze({platform:'android',version:'"+version+"'"));
 assert.ok(androidActivitySource.includes('pongy_app=android&client_version='+version));
 assert.ok(windowsResourceSource.includes('FILEVERSION '+major+','+minor+','+patch+',0'));
 assert.ok(windowsResourceSource.includes('PRODUCTVERSION '+major+','+minor+','+patch+',0'));
 assert.ok(windowsResourceSource.includes('VALUE "FileVersion", "'+version+'\\0"'));
 assert.ok(windowsResourceSource.includes('VALUE "ProductVersion", "'+version+'\\0"'));
 assert.ok(windowsLauncherSource.includes('client_version='+version));
});
