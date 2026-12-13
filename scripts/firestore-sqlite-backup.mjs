import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {loadConfig} from '../lib/config.js';
import {FirestoreSqliteBackup} from '../lib/firestore-sqlite-backup.js';

const action=process.argv[2],config=loadConfig(process.env,process.cwd());
if(!config.firestoreSqliteBackupEnabled)throw new Error('Enable FIRESTORE_SQLITE_BACKUP_ENABLED and configure the required secrets first.');
if(!['backup','list','restore'].includes(action))throw new Error('Usage: node scripts/firestore-sqlite-backup.mjs backup [database-path] [rolling|daily] | list | restore [database-path] [snapshot-id]');
const databasePath=path.resolve(process.argv[3]||config.databasePath);
const backup=new FirestoreSqliteBackup({projectId:config.firebaseProject,serviceAccount:config.firestoreBackupServiceAccountJson,encryptionKey:config.firestoreBackupEncryptionKey});
if(action==='list'){
 const snapshots=await backup.manifests();
 console.log(JSON.stringify({ok:true,snapshots:snapshots.map(item=>({id:item.id,createdAt:new Date(item.createdAt).toISOString(),retention:item.retention||'rolling',bytes:item.bytes,sha256:item.sha256}))},null,2));
}else if(action==='backup'){
 if(!fs.existsSync(databasePath))throw new Error('SQLite database file does not exist: '+databasePath);
 const retention=process.argv[4]||'rolling';
 const db=new Database(databasePath,{readonly:true,fileMustExist:true});
 try{const result=await backup.backupDatabase(db,{retention});console.log(JSON.stringify({ok:true,...result}));}
 finally{db.close();}
}else{
 const snapshotId=process.argv[4]||undefined;
 const result=await backup.restoreIfMissing(databasePath,{snapshotId});
 if(result.reason==='no_backup')throw new Error('No verified Firestore backup exists; database was not created.');
 if(result.reason==='snapshot_not_found')throw new Error('The requested Firestore snapshot does not exist; database was not created.');
 if(result.reason==='database_exists')throw new Error('Refusing to overwrite an existing non-empty SQLite database.');
 console.log(JSON.stringify({ok:true,...result}));
}
