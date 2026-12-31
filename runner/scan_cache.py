"""Local, replaceable scan results. Keys cover all inputs to the strategy."""
import hashlib,json,sqlite3
from contextlib import closing

def signature(*inputs):
    raw=json.dumps(inputs,separators=(',',':'),sort_keys=True,allow_nan=False).encode()
    return hashlib.sha256(raw).hexdigest()

class ScanCache:
    def __init__(self,path):
        self.path=path
        self.memory={}
    def read(self,slot,key):
        if slot in self.memory:
            old,value=self.memory[slot]
            return json.loads(value) if old==key else None
        try:
            if not self.path.exists():return None
            with closing(sqlite3.connect(self.path,timeout=.15)) as db:
                row=db.execute('SELECT value,checksum FROM scans WHERE slot=? AND token=?',(slot,key)).fetchone()
            if row and signature(key,row[0])==row[1]:
                obj=json.loads(row[0])
                self.memory[slot]=(key,row[0])
                return obj
        except (sqlite3.Error,OSError,ValueError,TypeError):pass
        return None
    def write(self,slot,key,result):
        payload=json.dumps(result,separators=(',',':'),allow_nan=False)
        self.memory[slot]=(key,payload)
        try:
            with closing(sqlite3.connect(self.path,timeout=.15)) as db:
                db.execute('CREATE TABLE IF NOT EXISTS scans(slot TEXT PRIMARY KEY,token TEXT,value TEXT,checksum TEXT)')
                db.execute('INSERT OR REPLACE INTO scans VALUES(?,?,?,?)',(slot,key,payload,signature(key,payload)))
                db.commit()
        except (sqlite3.Error,OSError):pass
