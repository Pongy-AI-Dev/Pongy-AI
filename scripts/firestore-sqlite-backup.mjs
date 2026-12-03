import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {loadConfig} from '../lib/config.js';
import {FirestoreSqliteBackup} from '../lib/firestore-sqlite-backup.js';

const action=process.argv[2],config=loadConfig(process.env,process.cwd());
if(!config.firestoreSqliteBackupEnabled)throw new Error('Enable FIRESTORE_SQLITE_BACKUP_ENABLED and configure the required secrets first.');
if(!['backup','restore'].includes(action))throw new Error('Usage: node scripts/firestore-sqlite-backup.mjs backup|restore [database-path]');
const databasePath=path.resolve(process.argv[3]||config.databasePath);
const backup=new FirestoreSqliteBackup({projectId:config.firebaseProject,serviceAccount:config.firestoreBackupServiceAccountJson,encryptionKey:config.firestoreBackupEncryptionKey});
if(action==='backup'){
 if(!fs.existsSync(databasePath))throw new Error('SQLite database file does not exist: '+databasePath);
 const db=new Database(databasePath,{readonly:true,fileMustExist:true});
 try{const result=await backup.backupDatabase(db);console.log(JSON.stringify({ok:true,...result}));}
 finally{db.close();}
}else{
 const result=await backup.restoreIfMissing(databasePath);
 if(result.reason==='no_backup')throw new Error('No verified Firestore backup exists; database was not created.');
 if(result.reason==='database_exists')throw new Error('Refusing to overwrite an existing non-empty SQLite database.');
 console.log(JSON.stringify({ok:true,...result}));
}
