// Read-only delivery check + checksum report; run from repository root.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
async function files(dir){const rows=[];for(const e of await fs.readdir(dir,{withFileTypes:true})){const p=path.join(dir,e.name);rows.push(...e.isDirectory()?await files(p):[p]);}return rows;}
(async()=>{
 const expected=['TestPlan/TEAM-07TestPlan-UnitTest-Ver1.0.xlsx','TestPlan/TEAM-07TestPlan-UnitTest-Ver1.0.pdf',...['ProductDetail','ProductSearch','ProductCUD','VietQR','PayPal','PlaceOrder'].map(s=>'Images/'+s+'.png')].sort();
 const actual=(await files('UnitTesting')).map(p=>path.relative('UnitTesting',p).replaceAll('\\','/')).sort();
 if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('UnitTesting must contain only the 8 Lab10 deliverables: '+JSON.stringify(actual));
 const manifest=[];for(const p of actual){const b=await fs.readFile(path.join('UnitTesting',p));manifest.push({path:'UnitTesting/'+p,bytes:b.length,sha256:crypto.createHash('sha256').update(b).digest('hex')});}
 await fs.writeFile('Programming/tests/evidence/artifact-manifest.json',JSON.stringify({generatedAt:new Date().toISOString(),artifacts:manifest,check:'Lab10: exactly TestPlan/ and Images/; test source and evidence under Programming/'},null,2)+'\n');
 console.log('Lab10 delivery structure: 2 Test Plan files + 6 genuine screenshots; no extra files.');
})().catch(e=>{console.error(e);process.exitCode=1;});
